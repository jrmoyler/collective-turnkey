import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { checkout, verify, email } from "../lib/billing.js";

const env = process.env;
const invoice = {
  id: "turn/1",
  amount: 299.01,
  description: "Pilot",
  email: "owner@example.com",
};
const origin = "https://turnkey.example.com";
const session = {
  id: "cs_test_1234",
  mode: "payment",
  payment_status: "paid",
  status: "complete",
  currency: "usd",
  amount_total: 29901,
  client_reference_id: invoice.id,
  metadata: { invoice_id: invoice.id },
};
beforeEach(() => {
  process.env = {
    ...env,
    STRIPE_SECRET_KEY: "testSecret",
    RESEND_FROM: "team@example.com",
    RESEND_API_KEY: "testKey",
  };
});
afterEach(() => {
  process.env = env;
});

test("Checkout uses USD cents, server return URL and stable retry key", async (t) => {
  const url = "https://checkout.stripe.com/c/pay/example";
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ url }),
  );
  assert.equal(await checkout(invoice, origin), url);
  await checkout(invoice, origin);
  const [endpoint, { headers, body }] = mock.mock.calls[0].arguments;
  assert.equal(endpoint, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(headers.Authorization, "Bearer testSecret");
  assert.equal(
    headers["Idempotency-Key"],
    mock.mock.calls[1].arguments[1].headers["Idempotency-Key"],
  );
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "29901");
  assert.equal(
    body.get("success_url"),
    origin + "/?paid=turn%2F1&session_id={CHECKOUT_SESSION_ID}",
  );
  assert.equal(body.get("cancel_url"), origin + "/");
  assert.equal(body.get("customer_email"), invoice.email);
});

test("Only a matching paid Stripe checkout verifies", async (t) => {
  let data = session;
  t.mock.method(globalThis, "fetch", async () => Response.json(data));
  assert.equal(await verify(invoice, session.id), true);
  for (const mismatch of [
    { id: "cs_other" },
    { mode: "setup" },
    { status: "open" },
    { payment_status: "unpaid" },
    { currency: "eur" },
    { amount_total: 5 },
    { metadata: {} },
    { client_reference_id: "other" },
  ]) {
    data = { ...session, ...mismatch };
    assert.equal(await verify(invoice, session.id), false);
  }
});

test("Reject unsafe inputs before calling providers", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({}),
  );
  for (const amount of [0.001, -1, 4.555, Infinity, "299", NaN]) {
    await assert.rejects(checkout({ ...invoice, amount }, origin), {
      status: 400,
    });
  }
  await assert.rejects(checkout(invoice, "http://example.com"), {
    status: 400,
  });
  assert.equal(await verify(invoice, "cs_test_a/../../"), false);
  await assert.rejects(email("x@example.com,y@example.com", "Test", "hello"), {
    status: 400,
  });
  await assert.rejects(email(invoice.email, "Test\nBcc:foo", "hello"), {
    status: 400,
  });
  delete process.env.STRIPE_SECRET_KEY;
  await assert.rejects(checkout(invoice, origin), { status: 503 });
  assert.equal(mock.mock.callCount(), 0);
});

test("Plain text Resend delivery and redacted failure", async (t) => {
  let ok = true;
  const mock = t.mock.method(globalThis, "fetch", async () =>
    ok
      ? Response.json({ id: "accepted" })
      : new Response("testSecret", { status: 500 }),
  );
  await email(invoice.email, "Turn ready", "Check photos");
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, "https://api.resend.com/emails");
  assert.deepEqual(JSON.parse(options.body), {
    to: [invoice.email],
    from: process.env.RESEND_FROM,
    subject: "Turn ready",
    text: "Check photos",
  });
  ok = false;
  await assert.rejects(
    verify(invoice, session.id),
    (e) => e.status === 502 && !e.message.includes("testSecret"),
  );
});

import { createHmac } from "node:crypto";
import { webhook, webhookSession } from "../lib/billing.js";

test("Stripe requires a fresh signature for the exact request and ignores unrelated events", () => {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET = "whsec_example");
  const payload = Buffer.from(
    JSON.stringify({
      type: "checkout.session.completed",
      data: { object: session },
    }),
  );
  const sign = (body, ts = Math.floor(Date.now() / 1000)) =>
    "t=" +
    ts +
    ",v1=old,v1=" +
    createHmac("sha256", secret)
      .update(ts + ".")
      .update(body)
      .digest("hex");
  assert.equal(webhook(payload, sign(payload)), invoice.id);
  assert.deepEqual(webhookSession(payload, sign(payload)), {
    id: invoice.id,
    sessionId: session.id,
  });
  const other = Buffer.from('{"type":"other"}');
  assert.equal(webhook(other, sign(other)), null);
  assert.throws(() => webhook(payload, sign(other)), { status: 400 });
  assert.throws(
    () => webhook(payload, sign(payload, Math.floor(Date.now() / 1000) - 360)),
    { status: 400 },
  );
  assert.throws(() => webhook(payload, undefined), { status: 400 });
});
