import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const mf = new Miniflare({
  scriptPath: "worker/dist/index.js",
  modules: true,
  compatibilityDate: "2026-04-01",
  compatibilityFlags: ["nodejs_compat"],
  d1Databases: ["DB"],
  bindings: {
    NODE_ENV: "production",
    TURNKEY_PASSWORD: crypto.randomUUID(),
    APP_URL: "https://example.test",
  },
});
try {
  const db = await mf.getD1Database("DB");
  await db.exec(readFileSync("worker/schema.sql", "utf8"));
  let cookie = "";
  async function call(a, b, status = 200) {
    const r = await mf.dispatchFetch(
      "https://example.test/api/turnkey?action=" + a,
      {
        method: b ? "POST" : "GET",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(b),
      },
    );
    const data = await r.text();
    if (r.status !== status)
      throw Error(a + " failed " + r.status + data.slice(0, 150));
    if (a === "login" && r.ok)
      cookie = r.headers.get("set-cookie").split(";")[0];
    return JSON.parse(data);
  }
  await call("videoWindow", {}, 401);
  const password = crypto.randomUUID();
  await call("login", { password, code: "wrong" }, 401);
  await call("login", {
    password,
    code: (await db.prepare("select code from access").first()).code,
  });
  assert.equal(
    (await db.prepare("select code from access").first()).code,
    null,
  );
  await call("login", { password });
  const { id } = await call("property", {
    version: 0,
    images: [],
    client: "Example",
    email: "example@example.org",
    address: "Test",
    name: "Test",
  });
  await call("twin", {
    version: 1,
    propertyId: id,
    twin: {
      rooms: [{ name: "Bedroom", x: 0, z: 0, w: 10, h: 10, l: 10, level: 1 }],
    },
  });
  await call("subcreate", {
    version: 2,
    email: "test@example.org",
    plan: "Starter",
  });
  const d = await call("state");
  assert.equal(d.properties[0].twin.rooms[0].name, "Bedroom");
  assert.equal(d.subscriptions[0].amount, 299);
  const write = async (a, b) =>
    call(a, { version: (await call("state")).version, ...b });
  await write("vendor", {
    name: "Example crew",
    email: "crew@example.org",
    trade: "Paint",
  });
  const vendorId = (await call("state")).vendors[0].id;
  await write("dispatchVendor", { vendorId, consent: "on", capacity: 1 });
  await write("dispatchPolicy", { mode: "on", consent: "on", max: 100 });
  const turn = await write("turn", {
    propertyId: id,
    images: [],
    due: "2027-01-01",
  });
  await write("scope", {
    id: turn.id,
    items: [
      {
        trade: "Paint",
        room: "Bedroom",
        item: "Wall",
        description: "Touch up",
        price: 30,
      },
    ],
  });
  const state = await call("state");
  cookie = "";
  await call("decision", {
    id: turn.id,
    role: "owner",
    key: state.turns[0].ownerKey,
    name: "Test",
    approve: true,
  });
  await call("inbox", { id: vendorId, key: "wrong" }, 403);
  const inbox = await call("inbox", {
    id: vendorId,
    key: state.vendors[0].automatic.inbox,
  });
  assert.equal(inbox.jobs[0].id, turn.id);
  const proof =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z9sAAAAASUVORK5CYII=";
  await call("proof", {
    id: turn.id,
    role: "vendor",
    key: inbox.jobs[0].key,
    image: proof,
    done: true,
  });
  await call("login", { password });
  await write("ready", { id: turn.id });
  assert.equal((await call("state")).turns[0].status, "Ready");
  const videoTurn = await write("turn", {
    propertyId: id,
    images: [crypto.randomUUID()],
    due: "2027-01-02",
    videos: [
      {
        duration: 1,
        windows: [
          {
            count: 1,
            sheet: crypto.randomUUID(),
            summary: "Bedroom",
            findings: [
              {
                room: "Bedroom",
                item: "Wall",
                trade: "Paint",
                description: "Inspect scuff",
                frame: 1,
                evidence: 1,
              },
            ],
          },
        ],
      },
    ],
  });
  const videoRecord = (await call("state")).turns.find(
    (x) => x.id === videoTurn.id,
  );
  assert.equal(videoRecord.status, "Inspection");
  assert.equal(videoRecord.suggestions[0].room, "Bedroom");
  assert.equal(videoRecord.total, 0);
  console.log("Dispatch to private inbox, access control and proof verified");
  console.log(
    "Worker D1 activation, re-login, property, geometry, monthly plan passed",
  );
} finally {
  await mf.dispose();
}
