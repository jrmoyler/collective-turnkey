import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { syncCRM } from "../lib/crm.js";

test("signed CRM export minimizes sensitive fields and requires acknowledgement", async (t) => {
  const old = { ...process.env };
  t.after(() => {
    process.env = old;
  });
  delete process.env.COMMAND_CENTER_URL;
  const data = {
    properties: [
      {
        id: "p",
        client: "JR",
        email: "jr@example.com",
        name: "A",
        address: "private",
      },
    ],
    turns: [
      {
        id: "t",
        propertyId: "p",
        due: "2026-11-25",
        status: "Ready",
        ownerKey: "private",
        notes: "private",
      },
    ],
    invoices: [
      {
        id: "i",
        description: "First",
        amount: 25.79,
        email: "jr@example.com",
        paid: "2026-11-25T12:00:00Z",
        subscriptionId: "sub",
        billKey: "private",
      },
    ],
  };
  assert.deepEqual(await syncCRM(data, 2), { configured: false });
  process.env.COMMAND_CENTER_URL = "https://center.example";
  process.env.TURNKEY_SYNC_KEY = "test".repeat(10);
  const mock = t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(url, "https://center.example/api/hooks/turnkey");
    assert.equal(opts.redirect, "manual");
    assert.ok(!opts.body.includes("private"));
    const mac = createHmac("sha256", process.env.TURNKEY_SYNC_KEY)
      .update("turnkey.v1." + opts.headers["x-turnkey-ts"] + "." + opts.body)
      .digest("hex");
    assert.equal(opts.headers["x-turnkey-signature"], mac);
    assert.equal(JSON.parse(opts.body).invoices[0].subscriptionId, "sub");
    return Response.json({ version: 2 });
  });
  assert.equal((await syncCRM(data, 2)).version, 2);
  await assert.rejects(syncCRM(data, 3), /acknowledgement/);
  mock.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(syncCRM(data, 3), /503/);
  process.env.COMMAND_CENTER_URL = "http://insecure.example";
  await assert.rejects(syncCRM(data, 4), /Invalid CRM/);
});

test("Worker signed ledger is verifiable with only the public key", async (t) => {
  const old = { ...process.env };
  t.after(() => {
    process.env = old;
  });
  const keys = await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ]);
  process.env.CRM_SIGNING_KEY = JSON.stringify(
    await crypto.subtle.exportKey("jwk", keys.privateKey),
  );
  process.env.COMMAND_CENTER_URL = "https://example.org";
  t.mock.method(globalThis, "fetch", async (url, { body, headers }) => {
    const msg = "turnkey.v1." + headers["x-turnkey-ts"] + "." + body;
    assert(
      await crypto.subtle.verify(
        "Ed25519",
        keys.publicKey,
        Buffer.from(headers["x-turnkey-ed25519"], "base64"),
        Buffer.from(msg),
      ),
    );
    return Response.json({ version: 0 });
  });
  assert.equal(
    (await syncCRM({ turns: [], properties: [], invoices: [] }, 0)).configured,
    true,
  );
});
