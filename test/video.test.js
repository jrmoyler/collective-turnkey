import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeWindow, walkthrough } from "../lib/walkthrough.js";
import { timeline, isMovie } from "../public/video.js";
import { randomUUID } from "node:crypto";
const input = {
  grid: "data:image/jpeg;base64,/9j/AA==",
  count: 2,
  audio: "UklGRg==",
};
const observation = {
  frame: 2,
  room: "Kitchen",
  item: "Sink",
  trade: "Cleaning",
  description: "Check residue",
  price: 900,
  approved: true,
};
const summary = {
  rooms: ["Kitchen"],
  summary: "Sink visible",
  gaps: "Check underside",
  findings: [observation],
};
const shot = {
  ...summary,
  count: 2,
  sheet: randomUUID(),
  findings: [{ ...observation, evidence: 1 }],
};
test("MP4 accepted without explicit MIME type, narration and timed visual evidence stay separate", async () => {
  assert(isMovie({ name: "Tour.MP4", type: "" }));
  const ai = {
    async run(name, b) {
      if (name.includes("whisper")) return { text: "Kitchen sink" };
      assert.match(b.messages[0].content[0].text, /Kitchen sink/);
      return {
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(summary) },
          },
        ],
      };
    },
  };
  const result = await analyzeWindow(ai, input, {});
  assert.equal(result.audio, "processed");
  assert.equal(result.transcript, "Kitchen sink");
  assert.equal(result.findings[0].price, undefined);
  assert.equal(result.findings[0].approved, undefined);
});
test("missing sections and out-of-range references cannot produce a completed timeline", () => {
  const first = { ...shot, findings: [], count: 12 };
  const v = { duration: 13.2, windows: [first, shot] };
  const result = walkthrough([v], [randomUUID()]);
  assert.equal(result.suggestions[0].at, 13);
  assert.match(timeline(result, String), /0:13/);
  assert.throws(() => walkthrough([{ ...v, windows: [first] }], []));
  assert.throws(() => walkthrough([v], []));
  assert.throws(() => walkthrough([{ ...v, duration: 601 }], []));
  assert.throws(() =>
    walkthrough(
      [
        {
          duration: 2,
          windows: [
            { ...shot, findings: [{ ...observation, frame: 3, evidence: 1 }] },
          ],
        },
      ],
      [randomUUID()],
    ),
  );
});
test("failed narration is flagged, broken visual replies fail closed", async () => {
  const ai = {
    async run(name) {
      if (name.includes("whisper")) throw Error();
      return { response: summary };
    },
  };
  assert.equal((await analyzeWindow(ai, input, {})).audio, "failed");
  await assert.rejects(
    analyzeWindow({ run: async () => ({ response: "not JSON" }) }, input, {}),
    { status: 502 },
  );
  await assert.rejects(analyzeWindow(null, input, {}), { status: 503 });
});
