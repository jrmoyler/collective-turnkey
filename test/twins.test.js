import test from "node:test";
import assert from "node:assert/strict";
import { validateTwin } from "../lib/twins.js";
const room = {
  name: "Kitchen",
  x: 0,
  z: 0,
  w: 10,
  l: 12,
  h: 9,
  level: 1,
  measured: true,
};
test("Room model bounds, adjacency and separation", () => {
  const parse = (...rooms) => validateTwin({ rooms });
  assert.deepEqual(parse({ ...room, unexpected: true }), { rooms: [room] });
  for (const invalid of [
    { x: Infinity },
    { level: 0.5 },
    { w: 0 },
    { name: "  " },
    { z: "5" },
  ])
    assert.throws(() => parse({ ...room, ...invalid }), { status: 400 });
  assert.throws(() => parse(room, { ...room, name: "Entry" }), /overlap/);
  assert.throws(
    () => parse(room, { ...room, x: 10, name: "kitchen" }),
    /uniquely/,
  );
  assert.equal(
    parse(
      room,
      { ...room, x: 10, name: "Dining" },
      { ...room, level: 2, name: "Loft" },
    ).rooms.length,
    3,
  );
});
