import { env } from "cloudflare:workers";
import { randomUUID } from "node:crypto";

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

export async function read() {
  const row = await env.DB.prepare(
    "SELECT version, data FROM state WHERE id=1",
  ).first();
  if (!row)
    return {
      version: 0,
      data: { properties: [], turns: [], invoices: [], vendors: [] },
    };
  return { version: row.version, data: JSON.parse(row.data) };
}

export async function save(version, data) {
  if (
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !Number.isSafeInteger(version + 1) ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  )
    throw failure(400, "Invalid TurnKey state");
  const json = JSON.stringify(data);
  if (new TextEncoder().encode(json).length > 1900000)
    throw failure(413, "Workspace full");
  const stmt =
    version === 0
      ? env.DB.prepare(
          "INSERT INTO state (id,version,data) VALUES (1,1,?) ON CONFLICT(id) DO NOTHING",
        ).bind(json)
      : env.DB.prepare(
          "UPDATE state SET version=version+1,data=? WHERE id=1 AND version=?",
        ).bind(json, version);
  const result = await stmt.run();
  if (result.meta.changes !== 1)
    throw failure(
      409,
      "Changes were made in another session. Refresh and try again.",
    );
  return version + 1;
}

function checkImage(value) {
  if (typeof value !== "string" || value.length > 1900000)
    throw failure(400, "Invalid image or image too large");
  const match =
    /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw failure(400, "Expected JPEG, PNG or WebP");
  const [, type, text] = match;
  const bytes = Buffer.from(text, "base64");
  const header = { jpeg: "ffd8ff", png: "89504e470d0a1a0a", webp: "52494646" }[
    type
  ];
  if (
    bytes.length < 12 ||
    bytes.toString("base64") !== text ||
    !bytes.toString("hex", 0, 8).startsWith(header) ||
    (type === "webp" && bytes.toString("ascii", 8, 12) !== "WEBP")
  ) {
    throw failure(400, "Image bytes do not match their declared type");
  }
}

export async function putImage(dataUrl) {
  checkImage(dataUrl);
  const id = randomUUID();
  await env.DB.prepare("INSERT INTO images (id,data) VALUES (?,?)")
    .bind(id, dataUrl)
    .run();
  return id;
}

export async function getImage(id) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      id,
    )
  )
    throw failure(400, "Invalid image ID");
  const row = await env.DB.prepare("SELECT data FROM images WHERE id=?")
    .bind(id)
    .first();
  if (!row) throw failure(404, "Image not found");
  return row.data;
}
