import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { subscription } from "../lib/subscriptions.js";
import { subscriptions } from "../public/subscriptions.js";
test("monthly invitation, hosted checkout, signed renewals, cancellation and access isolation", async (t) => {
  const d = { invoices: [] };
  let result;
  const ctx = {
    admin: true,
    d,
    send: (x) => (result = x),
    commit: async (x) => (result = x),
    origin: () => "https://example.test",
    req: { headers: {} },
    version: 3,
  };
  const call = async (a, b = {}) => {
    assert.equal(await subscription(a, { version: 3, ...b }, ctx), true);
    return result;
  };
  process.env.STRIPE_SECRET_KEY = "sk_test_mock";
  process.env.STRIPE_SUB_WEBHOOK_SECRET = "whsec_mock";
  await assert.rejects(call("subcreate", { plan: "Custom", email: "x@y.z" }));
  const { id } = await call("subcreate", {
    plan: "Growth",
    email: "x@y.z",
    amount: 1,
  });
  assert.match(subscriptions(d), /749/);
  await assert.rejects(call("subcreate", { plan: "Growth", email: "x@y.z" }));
  const token = (await call("sublink", { id })).link.split("#token=")[1];
  ctx.admin = false;
  await assert.rejects(call("subrevoke", { id }));
  await assert.rejects(call("subview", { id, token: "wrong" }));
  assert.equal((await call("subview", { id, token })).email, undefined);
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    requests++;
    if (url.endsWith("checkout/sessions")) {
      assert.equal(
        opts.body.get("line_items[0][price_data][unit_amount]"),
        "74900",
      );
      assert.equal(opts.body.get("mode"), "subscription");
      assert.equal(
        opts.body.get("subscription_data[metadata][turnkey_plan]"),
        id,
      );
      return Response.json({
        id: "cs_1",
        url: "https://checkout.stripe.com/mock",
      });
    }
    if (url.endsWith("cs_1")) return Response.json({ status: "complete" });
    assert.ok(url.endsWith("subscriptions/sub_1"));
    return Response.json({
      id: "sub_1",
      metadata: { turnkey_plan: id },
      status: "active",
      cancel_at_period_end: opts.body?.get("cancel_at_period_end") === "true",
    });
  });
  assert.ok((await call("subcheckout", { id, token })).url);
  assert.ok((await call("subcheckout", { id, token })).pending);
  function sign(invoice) {
    const ts = Math.floor(Date.now() / 1000);
    ctx.bytes = Buffer.from(
      JSON.stringify({
        type: "invoice.paid",
        created: ts,
        data: {
          object: {
            id: invoice,
            created: ts,
            amount_paid: 74900,
            currency: "usd",
            status: "paid",
            parent: { subscription_details: { subscription: "sub_1" } },
          },
        },
      }),
    );
    ctx.req.headers["stripe-signature"] =
      "t=" +
      ts +
      ",v1=" +
      createHmac("sha256", "whsec_mock")
        .update(ts + ".")
        .update(ctx.bytes)
        .digest("hex");
  }
  sign("in_1");
  const signature = ctx.req.headers["stripe-signature"];
  ctx.req.headers["stripe-signature"] = signature + "b";
  await assert.rejects(call("subwebhook"));
  assert.equal(requests, 2);
  sign("in_1");
  await call("subwebhook");
  await call("subwebhook");
  assert.equal(d.invoices.length, 1);
  assert.equal(d.invoices[0].amount, 749);
  sign("in_2");
  await call("subwebhook");
  assert.equal(d.invoices.length, 2);
  await assert.rejects(call("subcheckout", { id, token }));
  ctx.admin = true;
  await call("subcancel", { id });
  assert.equal(d.subscriptions[0].ending, true);
  await call("subresume", { id });
  assert.equal(d.subscriptions[0].ending, false);
});
