import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { read, save, putImage, getImage } from "../lib/store.js";

const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const empty = { properties: [], turns: [], invoices: [], vendors: [] };

test.beforeEach(async (t) => {
  const saved = { ...process.env };
  const dir = await mkdtemp(join(tmpdir(), "turnkey-test-"));
  process.env.TURNKEY_DATA_DIR = dir;
  process.env.NODE_ENV = "test";
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.VERCEL;
  t.after(async () => {
    process.env = saved;
    await rm(dir, { force: true, recursive: true });
  });
});

test("local parallel saves only commit once per version", async () => {
  assert.deepEqual(await read(), { version: 0, data: empty });
  const writes = await Promise.allSettled(
    [1, 2, 3].map((i) => save(0, { ...empty, vendors: [i] })),
  );
  assert.equal(writes.filter((w) => w.value === 1).length, 1);
  assert.equal(writes.filter((w) => w.reason?.status === 409).length, 2);
  const winner = writes.findIndex((w) => w.value === 1);
  assert.deepEqual((await read()).data.vendors, [winner + 1]);
  assert.equal(await save(1, empty), 2);
  await assert.rejects(save("2", empty), { status: 400 });
});

test("private image IDs, format and size limits", async () => {
  const id = await putImage(png);
  assert.equal(await getImage(id), png);
  await assert.rejects(getImage("../state.json"), { status: 400 });
  await assert.rejects(getImage(crypto.randomUUID()), { status: 404 });
  for (const image of [
    "data:image/svg+xml;base64,abcd",
    png.replace("png", "jpeg"),
    "X".repeat(3000001),
  ]) {
    await assert.rejects(putImage(image), { status: 400 });
  }
});

test("production fails closed with missing settings", async () => {
  process.env.NODE_ENV = "production";
  await assert.rejects(read(), { status: 503 });
  process.env.SUPABASE_URL = "https://example.test";
  await assert.rejects(putImage(png), { status: 503 });
});

test("PostgREST version filters, image storage and errors", async (t) => {
  process.env.SUPABASE_URL = "https://example.test/";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
  const results = [
    [{ version: 0, data: empty }],
    [{ version: 1 }],
    [],
    [{ id: "abc" }],
    [{ data_url: png }],
  ];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push([url, opts]);
    if (!results.length) return new Response("error", { status: 403 });
    return Response.json(results.shift());
  });
  assert.deepEqual(await read(), { version: 0, data: empty });
  assert.equal(await save(0, empty), 1);
  await assert.rejects(save(0, empty), { status: 409 });
  assert.equal(
    calls[1][0],
    "https://example.test/rest/v1/turnkey_state?id=eq.1&version=eq.0&select=version",
  );
  assert.equal(calls[1][1].headers.apikey, "sb_secret_test");
  assert.equal(calls[1][1].method, "PATCH");
  const id = await putImage(png);
  assert.equal(await getImage(id), png);
  assert.equal(JSON.parse(calls[3][1].body).id, id);
  await assert.rejects(read(), { status: 503 });
});
