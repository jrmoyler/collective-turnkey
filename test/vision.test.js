import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "../lib/vision.js";

// Stub bytes test transport validation only. Gemini performs actual decoding.
const img =
  "data:image/jpeg;base64," +
  Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex").toString(
    "base64",
  );
const finding = {
  room: "Hall",
  item: "Mat",
  trade: "Cleaning",
  description: "Mark near edge",
  evidence: 1,
  confidence: 0.91,
};

test("rejects invalid media before transmission", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected request");
  });
  for (const images of [
    [],
    Array(25).fill(img),
    ["https://example.com"],
    ["data:image/jpeg;base64,AA"],
  ]) {
    await assert.rejects(inspect({ images }), /current photos|JPEG/);
  }
  assert.equal(mock.mock.callCount(), 0);
});

test("Gemini structured findings, evidence bounds and upstream failures", async (t) => {
  const key = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "fake";
  t.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  let output = [{ ...finding, cost: 900 }];
  let finishReason = "STOP";
  let status = 200;
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      {
        candidates: [
          {
            finishReason,
            content: { parts: [{ text: JSON.stringify(output) }] },
          },
        ],
      },
      { status },
    ),
  );
  const run = () =>
    inspect({ images: [img], references: [img], notes: "check mat" });
  assert.deepEqual(await run(), [finding]);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.ok(!url.includes("fake"));
  const parts = JSON.parse(options.body).contents[0].parts;
  assert.equal(parts[1].text, "REFERENCE 1");
  assert.equal(parts[3].text, "CURRENT 1");
  for (const change of [
    { evidence: 2 },
    { evidence: 0 },
    { confidence: 1.01 },
    { trade: " " },
    { item: 12 },
  ]) {
    output = [{ ...finding, ...change }];
    await assert.rejects(run(), /invalid inspection/);
  }
  output = [];
  assert.deepEqual(await run(), []);
  finishReason = "MAX_TOKENS";
  await assert.rejects(run(), /Incomplete/);
  status = 429;
  await assert.rejects(run(), /429/);
});
