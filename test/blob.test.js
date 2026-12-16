import { MockAgent, setGlobalDispatcher, getGlobalDispatcher } from "undici";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { read, save, getImage, putImage } from "../lib/store.js";

test("Private Blob state, concurrency, no-cache reads, and evidence", async (t) => {
  const env = { ...process.env };
  const files = new Map(),
    writes = [];
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").searchParams.get(
      "pathname",
    );
    writes.push(req.headers);
    let body = "";
    for await (const c of req) body += c;
    const existing = files.get(path);
    if (existing && req.headers["x-if-match"] !== existing.etag) {
      res
        .writeHead(412, { "content-type": "application/json" })
        .end(
          JSON.stringify({
            error: { code: "precondition_failed", message: "ETag mismatch" },
          }),
        );
      return;
    }
    const etag = "rev" + writes.length;
    files.set(path, { body, etag });
    res
      .writeHead(200, { "content-type": "application/json" })
      .end(
        JSON.stringify({
          url: "https://demo.private.blob.vercel-storage.com/" + path,
          pathname: path,
          etag,
        }),
      );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    process.env = env;
  });
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.VERCEL_BLOB_API_URL = "http://127.0.0.1:" + server.address().port;
  process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_demo_testing";
  const agent = new MockAgent();
  agent.disableNetConnect();
  agent.enableNetConnect(/127\.0\.0\.1/);
  const prev = getGlobalDispatcher();
  setGlobalDispatcher(agent);
  t.after(async () => {
    setGlobalDispatcher(prev);
    await agent.close();
  });
  agent
    .get("https://demo.private.blob.vercel-storage.com")
    .intercept({ path: /cache=0/ })
    .reply(({ path }) => {
      const file = files.get(path.slice(1).split("?")[0]);
      return file
        ? {
            statusCode: 200,
            data: file.body,
            responseOptions: { headers: { etag: file.etag } },
          }
        : { statusCode: 404 };
    })
    .persist();
  const { data, version } = await read();
  assert.equal(version, 0);
  assert.equal(await save(version, data), 1);
  assert.equal((await read()).version, 1);
  await assert.rejects(save(0, data), { status: 409 });
  const results = await Promise.allSettled([save(1, data), save(1, data)]);
  assert.deepEqual(
    results.map((r) => r.reason?.status || r.value).sort(),
    [2, 409],
  );
  assert.equal(writes[1]["x-if-match"], "rev1");
  const image =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  assert.equal(await getImage(await putImage(image)), image);
  assert.ok(writes.every((h) => h["x-vercel-blob-access"] === "private"));
});
