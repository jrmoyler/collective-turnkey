import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { email } from "./billing.js";
const plans = new Map([
  ["Starter", 299],
  ["Growth", 749],
  ["Portfolio", 1499],
]);
function ensure(cond, status = 400, message = "Invalid subscription request") {
  if (!cond) throw Object.assign(Error(message), { status, public: true });
}
function equal(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    a.length > 0 &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
function signed(bytes, signature) {
  const secret = process.env.STRIPE_SUB_WEBHOOK_SECRET;
  ensure(secret, 503, "Subscription webhook secret missing");
  const fields = (signature || "").split(",").map((x) => x.trim());
  const t = fields.find((x) => x.startsWith("t="))?.slice(2);
  ensure(/^\d{10}$/.test(t) && Math.abs(Date.now() / 1000 - Number(t)) < 300);
  const mac = createHmac("sha256", secret)
    .update(t + ".")
    .update(bytes)
    .digest("hex");
  ensure(fields.some((x) => equal(x, "v1=" + mac)));
  return JSON.parse(bytes.toString("utf8"));
}
async function stripe(path, payload, key) {
  const k = process.env.STRIPE_SECRET_KEY;
  ensure(k, 503, "Stripe is not configured");
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + k,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: payload ? new URLSearchParams(payload) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  ensure(r.ok, 502, "Stripe request failed. Check your Stripe dashboard.");
  return r.json();
}
const publicStatus = (x) => ({
  plan: x.plan,
  amount: x.amount,
  status: x.status,
  ending: x.ending,
});
function update(x, sub) {
  ensure(
    sub.metadata?.turnkey_plan === x.id &&
      (!x.stripeId || x.stripeId === sub.id) &&
      /^sub_\w+$/.test(sub.id),
  );
  x.stripeId = sub.id;
  x.status = sub.status;
  x.ending = !!sub.cancel_at_period_end;
  x.updated = new Date().toISOString();
}
async function receive(event, d, send, commit) {
  const object = event.data?.object;
  const invoice =
    event.type === "invoice.paid" || event.type === "invoice.payment_failed";
  const sid = invoice
    ? object.parent?.subscription_details?.subscription || object.subscription
    : event.type?.startsWith("customer.subscription.")
      ? object.id
      : null;
  if (!sid || !/^sub_\w+$/.test(sid)) return send();
  // Fetch current state so delayed events cannot resurrect canceled plans.
  const sub = await stripe("subscriptions/" + sid);
  const x = d.subscriptions.find((x) => x.id === sub.metadata?.turnkey_plan);
  if (!x) return send();
  update(x, sub);
  if (
    invoice &&
    event.type === "invoice.paid" &&
    object.status === "paid" &&
    object.amount_paid > 0
  ) {
    ensure(
      object.currency === "usd" &&
        Number.isSafeInteger(object.amount_paid) &&
        /^in_\w+$/.test(object.id),
    );
    if (!d.invoices.some((i) => i.id === object.id))
      d.invoices.push({
        id: object.id,
        subscriptionId: x.id,
        description: x.plan + " monthly subscription",
        email: x.email,
        amount: object.amount_paid / 100,
        created: new Date(object.created * 1000).toISOString(),
        paid: new Date(
          (object.status_transitions?.paid_at || event.created) * 1000,
        ).toISOString(),
      });
  }
  await commit({ ok: true });
}
export async function subscription(
  a,
  b,
  { admin, d, commit, send, origin, bytes, req, version },
) {
  if (!a?.startsWith("sub")) return false;
  d.subscriptions ??= [];
  if (a === "subwebhook") {
    await receive(
      signed(bytes, req.headers["stripe-signature"]),
      d,
      send,
      commit,
    );
    return true;
  }
  const x = d.subscriptions.find((x) => x.id === b.id);
  if (a === "subview" || a === "subcheckout") {
    ensure(
      x && equal(b.token, x.token) && Date.now() < x.until,
      403,
      "Link expired or revoked.",
    );
    if (a === "subview") {
      send(publicStatus(x));
      return true;
    }
    ensure(!x.stripeId && x.status === "Invited", 409, "Already subscribed.");
    const base = new URL(origin());
    ensure(
      base.protocol === "https:" ||
        ["localhost", "127.0.0.1"].includes(base.hostname),
    );
    ensure(
      process.env.STRIPE_SUB_WEBHOOK_SECRET,
      503,
      "Subscription webhook not configured.",
    );
    if (x.session) {
      const last = await stripe("checkout/sessions/" + x.session);
      if (last.status === "complete") {
        send({ pending: true });
        return true;
      }
      if (last.status === "open") {
        ensure(last.url?.startsWith("https://"));
        send({ url: last.url });
        return true;
      }
      ensure(last.status === "expired");
    }
    const back = base.origin + "/?subscribe=" + x.id;
    const session = await stripe(
      "checkout/sessions",
      {
        mode: "subscription",
        customer_email: x.email,
        client_reference_id: x.id,
        "subscription_data[metadata][turnkey_plan]": x.id,
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": String(x.amount * 100),
        "line_items[0][price_data][recurring][interval]": "month",
        "line_items[0][price_data][product_data][name]":
          "Collective TurnKey " + x.plan,
        success_url: back + "&returned=1",
        cancel_url: back + "&canceled=1",
      },
      "turnkey-sub-" + x.id + "-" + (x.session || "new"),
    );
    ensure(
      session.url?.startsWith("https://") && /^cs_\w+$/.test(session.id),
      502,
    );
    x.session = session.id;
    await commit({ url: session.url });
    return true;
  }
  ensure(admin, 401);
  ensure(version === b.version, 409, "Refresh the workspace before saving.");
  if (a === "subcreate") {
    ensure(
      plans.has(b.plan) &&
        typeof b.email === "string" &&
        b.email.length < 255 &&
        /^[^@,;\s<>]+@[^@,;\s<>]+\.[^@,;\s<>]+$/.test(b.email),
    );
    const addr = b.email.toLowerCase();
    ensure(
      !d.subscriptions.some(
        (s) =>
          s.email === addr &&
          !["Revoked", "canceled", "incomplete_expired"].includes(s.status),
      ),
      409,
      "Existing plan or invitation for this address.",
    );
    const item = {
      id: randomUUID(),
      plan: b.plan,
      email: addr,
      amount: plans.get(b.plan),
      token: randomUUID(),
      until: Date.now() + 14 * 86400000,
      status: "Invited",
    };
    d.subscriptions.push(item);
    await commit({ id: item.id });
    return true;
  }
  ensure(x, 404);
  if (a === "sublink" || a === "subemail") {
    ensure(
      !x.stripeId && x.token && Date.now() < x.until,
      409,
      "Invitation unavailable. Revoke expired invitations before replacing them.",
    );
    const link = origin() + "/?subscribe=" + x.id + "#token=" + x.token;
    if (a === "subemail")
      await email(
        x.email,
        "Collective TurnKey monthly service",
        "Review your " +
          x.plan +
          " plan at $" +
          x.amount +
          " USD each month and subscribe via Stripe. " +
          link,
      );
    send({ link });
    return true;
  }
  if (a === "subrevoke") {
    ensure(!x.stripeId);
    if (x.session) {
      const session = await stripe("checkout/sessions/" + x.session);
      if (session.status === "open")
        await stripe("checkout/sessions/" + x.session + "/expire", {});
      else
        ensure(
          session.status === "expired",
          409,
          "Completed checkout. Refresh once the Stripe webhook arrives.",
        );
    }
    delete x.token;
    x.status = "Revoked";
  } else if (a === "subcancel" || a === "subresume" || a === "subrefresh") {
    ensure(x.stripeId);
    const sub = await stripe(
      "subscriptions/" + x.stripeId,
      a === "subrefresh"
        ? undefined
        : { cancel_at_period_end: String(a === "subcancel") },
    );
    update(x, sub);
  } else ensure(false);
  await commit({ ok: true });
  return true;
}
