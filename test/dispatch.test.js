import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autoAssign, dispatch, flush } from "../lib/dispatch.js";
import { read, save } from "../lib/store.js";
import { dispatchUI } from "../public/dispatch.js";
const origin = () => "https://test.example";
const vendor = (id, trade) => ({
  id,
  name: id,
  trade,
  email: id + "@example.test",
  automatic: { capacity: 1 },
});
const turn = () => ({
  id: "new",
  status: "Approved",
  decision: { approved: true, total: 100 },
  total: 100,
  items: [{ trade: " Clean " }, { trade: "Paint" }],
  log: [],
  due: "2026-12-20",
});
const state = () => ({
  properties: [],
  config: { email: true },
  dispatchPolicy: { enabled: true, max: 100 },
  turns: [turn()],
  vendors: [vendor("a", "Clean"), vendor("b", "CLEAN, paint")],
});

test("operator, vendor, approval, ceiling, trade and capacity gates", async () => {
  process.env.RESEND_API_KEY = "mock";
  process.env.RESEND_FROM = "test@example.test";
  for (const block of [
    (d) => (d.dispatchPolicy.enabled = false),
    (d) => (d.dispatchPolicy.max = 90),
    (d) => (d.turns[0].decision.approved = false),
    (d) => delete d.vendors[1].automatic,
    (d) => d.turns.push({ vendorId: "b", status: "Assigned" }),
  ]) {
    const d = state();
    block(d);
    assert.equal(await autoAssign(d, d.turns[0], origin), false);
  }
  const d = state();
  const ctx = { d, admin: true, commit: async () => {}, origin };
  await assert.rejects(
    dispatch("dispatchPolicy", { mode: "on", max: 200 }, ctx),
    { status: 400 },
  );
  await assert.rejects(
    dispatch("dispatchVendor", { vendorId: "a" }, { ...ctx, admin: false }),
    { status: 401 },
  );
  await dispatch("dispatchVendor", { vendorId: "a" }, ctx);
  assert.equal(d.vendors[0].automatic, undefined);
  await dispatch(
    "dispatchVendor",
    { vendorId: "a", consent: "on", capacity: 2 },
    ctx,
  );
  assert.equal(d.vendors[0].automatic.capacity, 2);
  assert.equal(await autoAssign(d, d.turns[0], origin), true);
  assert.equal(d.turns[0].vendorId, "b");
  assert.equal(await autoAssign(d, d.turns[0], origin), false);
  assert.match(dispatchUI(d), /Retry now/);
});
test("failed email retry is idempotent and revoked links never send", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "dispatch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const env of [
    "VERCEL",
    "NODE_ENV",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
  ])
    delete process.env[env];
  process.env.TURNKEY_DATA_DIR = dir;
  process.env.RESEND_API_KEY = "mock";
  process.env.RESEND_FROM = "test@example.test";
  const d = state();
  await autoAssign(d, d.turns[0], origin);
  await save(0, d);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push(opts);
    if (calls.length === 1) return new Response("", { status: 503 });
    return Response.json({ id: "receipt" });
  });
  await flush(origin);
  const first = await read();
  const q = first.data.turns[0].dispatch;
  assert.equal(q.status, "Pending");
  await flush(origin);
  assert.equal(calls.length, 1);
  q.next = 0;
  await save(first.version, first.data);
  await Promise.all([flush(origin), flush(origin)]);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].headers["Idempotency-Key"],
    calls[1].headers["Idempotency-Key"],
  );
  assert.ok(
    JSON.parse(calls[0].body).text.includes(
      "/#share/new/vendor/" + d.turns[0].vendorKey,
    ),
  );
  const final = await read();
  assert.equal(final.data.turns[0].dispatch.receipt, "receipt");
  delete d.turns[0].vendorKey;
  await save(final.version, d);
  await flush(origin);
  assert.equal(calls.length, 2);
  assert.equal((await read()).data.turns[0].dispatch.status, "Manual review");
});
test("inbox serves enrolled vendors when email is unavailable", async () => {
  delete process.env.RESEND_API_KEY;
  const d = state(),
    ctx = { d, admin: true, commit: async () => {}, origin };
  await dispatch(
    "dispatchPolicy",
    { mode: "on", consent: "on", max: 200 },
    ctx,
  );
  await dispatch(
    "dispatchVendor",
    { vendorId: "b", consent: "on", capacity: 1 },
    ctx,
  );
  assert(await autoAssign(d, d.turns[0], origin));
  assert.equal(d.turns[0].dispatch.status, "Vendor inbox");
  assert.equal(d.turns[0].vendorId, "b");
});
