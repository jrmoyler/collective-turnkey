import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Real HTTP endpoints and filesystem. Only outbound provider requests are simulated.
const bootstrap = `
  import {Server} from 'node:http'
  const listen = Server.prototype.listen
  Server.prototype.listen = function (...args) {
    this.once('listening', () => process.send(this.address().port))
    return listen.apply(this, args)
  }
  let invoice
  globalThis.fetch = async (url, opts) => {
    if (url.startsWith('https://generativelanguage.googleapis.com/')) {
      const text = JSON.stringify([{room:'Bath', item:'Towel', description:'Replace towel', trade:'Cleaning', evidence:1, confidence:0.9}])
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]})
    }
    if (url === 'https://api.resend.com/emails') return Response.json({id:'sent'})
    if (url === 'https://api.stripe.com/v1/checkout/sessions') {
      invoice = new URLSearchParams(opts.body).get('client_reference_id')
      return Response.json({url:'https://checkout.stripe.com/example'})
    }
    if (url === 'https://api.stripe.com/v1/checkout/sessions/cs_test_good') {
      return Response.json({id:'cs_test_good',mode:'payment',client_reference_id:invoice,metadata:{invoice_id:invoice},
        status:'complete', payment_status:'paid', currency:'usd', amount_total:29900})
    }
    throw Error('Unexpected provider request')
  }
  await import('./server.js')
`;

test(
  "HTTP pilot from walkthrough to approved proof and paid invoice",
  { timeout: 20000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "turnkey-pilot-"));
    const password = randomUUID(),
      sync = randomUUID();
    const child = spawn(
      process.execPath,
      ["--input-type=module", "-e", bootstrap],
      {
        cwd: new URL("../", import.meta.url),
        stdio: ["ignore", "inherit", "inherit", "ipc"],
        env: {
          PORT: "0",
          NODE_ENV: "test",
          APP_URL: "https://example.test",
          TURNKEY_DATA_DIR: dir,
          TURNKEY_PASSWORD: password,
          TURNKEY_SYNC_KEY: sync,
          STRIPE_SECRET_KEY: "fake",
          GEMINI_API_KEY: "fake",
          RESEND_API_KEY: "fake",
          RESEND_FROM: "team@example.test",
        },
      },
    );
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, "exit");
        child.kill();
        await stopped;
      }
      await rm(dir, { recursive: true, force: true });
    });
    const [port] = await once(child, "message", {
      signal: AbortSignal.timeout(5000),
    });
    let cookie = "";
    async function call(action, body, status = 200, headers = {}) {
      const res = await fetch(
        "http://127.0.0.1:" + port + "/api/turnkey?action=" + action,
        {
          headers: { "Content-Type": "application/json", ...headers },
          method: body === undefined ? "GET" : "POST",
          body: JSON.stringify(body),
        },
      );
      const data = await res.json();
      assert.equal(res.status, status, action + " " + JSON.stringify(data));
      if (res.headers.has("set-cookie"))
        cookie = res.headers.get("set-cookie").split(";")[0];
      return data;
    }
    const state = () => call("state", undefined, 200, { cookie });
    const admin = async (a, b, status) =>
      call(a, { version: (await state()).version, ...b }, status, { cookie });
    const grant = async (id, role) => {
      const { link } = await admin("link", { id, role });
      const key = new URL(link).hash.split("/").pop();
      assert.ok(key);
      return { id, role, key };
    };

    await call("state", undefined, 401);
    await call("summary", undefined, 401, { authorization: "Bearer invalid" });
    await call("login", { password: "wrong" }, 401);
    await call("upload", {}, 401);
    await call("login", { password });
    const image =
      "data:image/jpeg;base64," +
      Buffer.from(
        "ffd8ffe000104a46494600010100000100010000ffd9",
        "hex",
      ).toString("base64");
    const ref = (await admin("upload", { image })).id;
    const photo = (await admin("upload", { image })).id;
    const { id: propertyId } = await admin("property", {
      name: "Short North",
      address: "Unit A",
      client: "Host",
      email: "owner@example.test",
      images: [ref],
    });
    await admin("vendor", { version: 0 }, 409);
    await admin("vendor", {
      name: "Crew",
      email: "crew@example.test",
      trade: "Cleaning",
    });
    const vendorId = (await state()).vendors[0].id;
    const { id } = await admin("turn", {
      propertyId,
      due: "2030-01-01",
      images: [photo],
    });
    await admin("inspect", { id });
    const draft = (await state()).turns[0].suggestions[0];
    assert.equal(draft.item, "Towel");
    const scope = (price) =>
      admin("scope", { id, items: [{ ...draft, price }] });
    await scope(30);
    const first = await grant(id, "owner");
    await admin("notify", { id, role: "owner" });
    await admin("assign", { id, vendorId }, 400);
    await call("share", { ...first, key: "bad" }, 403);
    await call("photo", { ...first, image: ref }, 400);
    assert.equal(
      (await call("photo", { ...first, image: photo })).image,
      image,
    );
    await call("decision", {
      ...first,
      name: "Host",
      approve: false,
      note: "Please revise",
    });
    await scope(20);
    await call("share", first, 403);
    const owner = await grant(id, "owner");
    assert.equal((await call("share", owner)).total, 20);
    await call("decision", { ...owner, name: "Host", approve: true });
    await admin("assign", { id, vendorId });
    const vendor = await grant(id, "vendor");
    const job = await call("share", vendor);
    assert.equal(job.items[0].price, undefined);
    assert.equal(job.total, undefined);
    await call("decision", { ...vendor, name: "Crew", approve: true }, 400);
    await call("proof", { ...owner, image, done: true }, 400);
    await admin("ready", { id }, 400);
    await call("proof", { ...vendor, image, done: true });
    await admin("ready", { id });
    await call("share", vendor, 403);
    assert.equal((await call("share", owner)).proof.length, 1);
    const summary = await call("summary", undefined, 200, {
      authorization: "Bearer " + sync,
    });
    assert.equal(summary.turns[0].status, "Ready");
    assert.equal(summary.turns[0].ownerKey, undefined);
    assert.equal(summary.properties[0].email, undefined);
    await admin("revoke", { id, role: "owner" });
    await call("share", owner, 403);
    await admin("invoice", {
      description: "Founding pilot",
      amount: 299,
      email: "owner@example.test",
    });
    const invoice = (await state()).invoices[0].id;
    const old = await grant(invoice, "bill");
    await admin("renew", { id: invoice, role: "bill" });
    await call("share", old, 403);
    const bill = await grant(invoice, "bill");
    assert.equal((await call("share", bill)).amount, 299);
    assert.equal(
      (await call("pay", bill)).url,
      "https://checkout.stripe.com/example",
    );
    await call("paid", { id: invoice, session: "bad" }, 400);
    await call("paid", { id: invoice, session: "cs_test_good" });
    assert.ok((await call("share", bill)).paid);
    await call("logout", {});
    await call("state", undefined, 401, { cookie });
  },
);
