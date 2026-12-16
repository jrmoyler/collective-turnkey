import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const stripe = "https://api.stripe.com/v1/checkout/sessions";

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function setting(name) {
  const value = process.env[name]?.trim();
  if (!value) throw failure(503, name + " is not configured");
  return value;
}

function address(value) {
  if (
    typeof value !== "string" ||
    value.length > 254 ||
    !/^[^@,;<>\s]+@[^@,;<>\s]+\.[^@,;<>\s]+$/u.test(value)
  ) {
    throw failure(400, "Expected one valid email address");
  }
  return value;
}

function details(invoice) {
  const { id, amount } = invoice;
  const cents = Math.round(amount * 100);
  if (
    typeof id !== "string" ||
    !id.trim() ||
    id.length > 200 ||
    typeof amount !== "number" ||
    cents / 100 !== amount ||
    !Number.isSafeInteger(cents) ||
    cents < 50 ||
    cents > 99999999
  ) {
    throw failure(400, "Invalid invoice reference or USD amount");
  }
  return { id, cents };
}

async function request(service, url, key, body, headers = {}) {
  const fail = () =>
    failure(
      502,
      service +
        " request failed. Check the provider dashboard before retrying.",
    );
  let response;
  try {
    response = await fetch(url, {
      method: body ? "POST" : "GET",
      body,
      redirect: "manual",
      headers: { Authorization: "Bearer " + key, ...headers },
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) return await response.json();
  } catch {
    throw fail();
  }
  if (service === "Stripe" && !body && response.status === 404) return null;
  throw fail();
}

// Always supply a server-configured origin. Do not trust arbitrary Host headers.
export async function checkout(invoice, origin) {
  const { id, cents } = details(invoice);
  const base = new URL(origin);
  if (
    base.protocol !== "https:" &&
    !(
      base.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
    )
  ) {
    throw failure(400, "Checkout requires HTTPS");
  }
  const fields = new URLSearchParams({
    mode: "payment",
    client_reference_id: id,
    "metadata[invoice_id]": id,
    "payment_intent_data[metadata][invoice_id]": id,
    customer_email: address(invoice.email),
    "payment_method_types[0]": "card",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": String(
      invoice.description || "Collective TurnKey services",
    ).slice(0, 200),
    "line_items[0][quantity]": "1",
    success_url:
      base.origin +
      "/?paid=" +
      encodeURIComponent(id) +
      "&session_id={CHECKOUT_SESSION_ID}",
    cancel_url: base.origin + "/",
  });
  const result = await request(
    "Stripe",
    stripe,
    setting("STRIPE_SECRET_KEY"),
    fields,
    {
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key":
        "turnkey-" +
        createHash("sha256").update(fields.toString()).digest("hex"),
    },
  );
  if (typeof result?.url !== "string" || !result.url.startsWith("https://")) {
    throw failure(502, "Missing Stripe checkout URL");
  }
  return result.url;
}

export async function verify(invoice, sessionId) {
  const { id, cents } = details(invoice);
  if (
    typeof sessionId !== "string" ||
    !/^cs_[a-zA-Z0-9_]{5,250}$/.test(sessionId)
  )
    return false;
  const session = await request(
    "Stripe",
    stripe + "/" + sessionId,
    setting("STRIPE_SECRET_KEY"),
  );
  return (
    session?.id === sessionId &&
    session.mode === "payment" &&
    session.client_reference_id === id &&
    session.metadata?.invoice_id === id &&
    session.status === "complete" &&
    session.payment_status === "paid" &&
    session.currency === "usd" &&
    session.amount_total === cents
  );
}

export async function email(to, subject, text) {
  if (
    typeof subject !== "string" ||
    !subject.trim() ||
    /[\r\n]/.test(subject) ||
    typeof text !== "string" ||
    !text.trim()
  ) {
    throw failure(400, "Invalid email content");
  }
  const payload = {
    to: [address(to)],
    subject,
    text,
    from: setting("RESEND_FROM"),
  };
  const result = await request(
    "Resend",
    "https://api.resend.com/emails",
    setting("RESEND_API_KEY"),
    JSON.stringify(payload),
    { "Content-Type": "application/json" },
  );
  if (!result?.id) throw failure(502, "Resend did not confirm acceptance");
}

// Use the exact bytes Stripe sent. Re-serializing a parsed object breaks the signature.
// A signed but irrelevant event returns null. Reject bad signatures as HTTP 400.
export function webhookSession(rawBuffer, signature) {
  const secret = setting("STRIPE_WEBHOOK_SECRET");
  const parts =
    typeof signature === "string"
      ? signature.split(",").map((s) => s.trim())
      : [];
  const timestamp = parts.find((p) => p.startsWith("t="))?.slice(2);
  const invalid = () => failure(400, "Invalid Stripe webhook");
  if (
    !Buffer.isBuffer(rawBuffer) ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300
  )
    throw invalid();
  const mac = createHmac("sha256", secret)
    .update(timestamp + ".")
    .update(rawBuffer)
    .digest();
  if (
    !parts.some(
      (p) =>
        /^v1=[a-fA-F0-9]{64}$/.test(p) &&
        timingSafeEqual(mac, Buffer.from(p.slice(3), "hex")),
    )
  )
    throw invalid();
  let event;
  try {
    event = JSON.parse(rawBuffer.toString("utf8"));
  } catch {
    throw invalid();
  }
  if (
    ![
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
    ].includes(event?.type)
  )
    return null;
  const session = event.data?.object;
  const id = session?.metadata?.invoice_id;
  if (
    !id ||
    session.client_reference_id !== id ||
    session.payment_status !== "paid" ||
    session.mode !== "payment" ||
    !session.id
  )
    return null;
  return { id, sessionId: session.id };
}

export function webhook(rawBuffer, signature) {
  return webhookSession(rawBuffer, signature)?.id ?? null;
}
