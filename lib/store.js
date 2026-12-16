import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function config() {
  const {
    SUPABASE_URL: url,
    SUPABASE_SERVICE_ROLE_KEY: key,
    VERCEL,
    NODE_ENV,
    TURNKEY_DATA_DIR,
  } = process.env;
  if (!url && !key && process.env.BLOB_READ_WRITE_TOKEN) return { blob: true };
  if (!url && !key && !VERCEL && NODE_ENV !== "production") {
    return { dir: resolve(TURNKEY_DATA_DIR || ".turnkey-data") };
  }
  if (!key || !/^https:\/\/[a-z0-9.-]+\/?$/i.test(url)) {
    throw failure(503, "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  }
  const headers = {
    apikey: key,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  return { base: url.replace(/\/$/, "") + "/rest/v1/", headers };
}

async function query(cfg, path, method = "GET", payload) {
  try {
    const result = await fetch(cfg.base + path, {
      method,
      headers: cfg.headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(payload),
    });
    if (!result.ok) throw new Error();
    const rows = await result.json();
    if (!Array.isArray(rows)) throw new Error();
    return rows;
  } catch {
    throw failure(
      503,
      "TurnKey storage unavailable. Check Supabase configuration and migration.",
    );
  }
}

async function localRead(dir) {
  try {
    return JSON.parse(await readFile(join(dir, "state.json"), "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    return {
      version: 0,
      data: { properties: [], turns: [], invoices: [], vendors: [] },
    };
  }
}

const statePath = "turnkey/v1/state.json";
const imagePath = (id) => "turnkey/v1/images/" + id + ".txt";

async function blobRead(path) {
  const { get } = await import("@vercel/blob");
  try {
    const file = await get(path, {
      access: "private",
      useCache: false,
      abortSignal: AbortSignal.timeout(15000),
    });
    if (!file) return null;
    if (!file.blob.etag || file.statusCode !== 200) throw Error();
    return {
      etag: file.blob.etag,
      text: await new Response(file.stream).text(),
    };
  } catch {
    throw failure(503, "Private storage unavailable");
  }
}
async function blobWrite(path, body, etag) {
  const { put, BlobPreconditionFailedError } = await import("@vercel/blob");
  try {
    await put(path, body, {
      access: "private",
      addRandomSuffix: false,
      ...(etag
        ? { allowOverwrite: true, ifMatch: etag }
        : { allowOverwrite: false }),
      abortSignal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    if (
      err instanceof BlobPreconditionFailedError ||
      /already exists/i.test(err.message)
    )
      throw conflict();
    throw failure(503, "Private storage write failed");
  }
}
async function blobState() {
  const file = await blobRead(statePath);
  if (!file)
    return {
      version: 0,
      data: { properties: [], turns: [], invoices: [], vendors: [] },
    };
  try {
    const { version, data } = JSON.parse(file.text);
    if (
      !Number.isSafeInteger(version) ||
      version < 1 ||
      !data ||
      typeof data !== "object"
    )
      throw Error();
    return { version, data, etag: file.etag };
  } catch {
    throw failure(503, "Invalid private state");
  }
}

export async function read() {
  const cfg = config();
  if (cfg.blob) {
    const { version, data } = await blobState();
    return { version, data };
  }
  if (cfg.dir) return localRead(cfg.dir);
  const [row] = await query(cfg, "turnkey_state?id=eq.1&select=version,data");
  if (!row)
    throw failure(503, "Missing TurnKey state. Check database migration.");
  return row;
}

function conflict() {
  return failure(
    409,
    "Changes were made in another session. Refresh and try again.",
  );
}

// Serialize compare-and-swap across local processes. Never break another writer's lock.
async function localSave(dir, version, data) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, "write.lock");
  for (let attempts = 0; ; attempts++) {
    try {
      await mkdir(lock);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      if (attempts >= 100) throw failure(503, "Local TurnKey storage locked");
      await delay(20);
    }
  }
  try {
    if ((await localRead(dir)).version !== version) throw conflict();
    const temp = join(lock, "state.tmp");
    await writeFile(temp, JSON.stringify({ version: version + 1, data }), {
      mode: 0o600,
      flush: true,
    });
    await rename(temp, join(dir, "state.json"));
    return version + 1;
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

export async function save(version, data) {
  if (
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !Number.isSafeInteger(version + 1) ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw failure(400, "Invalid TurnKey state");
  }
  const cfg = config();
  if (cfg.blob) {
    const current = await blobState();
    if (current.version !== version) throw conflict();
    await blobWrite(
      statePath,
      JSON.stringify({ version: version + 1, data }),
      current.etag,
    );
    return version + 1;
  }
  if (cfg.dir) return localSave(cfg.dir, version, data);
  const [row] = await query(
    cfg,
    "turnkey_state?id=eq.1&version=eq." + version + "&select=version",
    "PATCH",
    { version: version + 1, data, updated_at: new Date().toISOString() },
  );
  if (!row) throw conflict();
  return row.version;
}

function checkImage(value) {
  if (typeof value !== "string" || value.length > 3000000)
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
  const cfg = config();
  const id = randomUUID();
  if (cfg.blob) {
    await blobWrite(imagePath(id), dataUrl);
    return id;
  }
  if (cfg.dir) {
    await mkdir(cfg.dir, { recursive: true, mode: 0o700 });
    await writeFile(join(cfg.dir, id), dataUrl, { flag: "wx", mode: 0o600 });
  } else {
    await query(cfg, "turnkey_images?select=id", "POST", {
      id,
      data_url: dataUrl,
    });
  }
  return id;
}

export async function getImage(id) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      id,
    )
  ) {
    throw failure(400, "Invalid image ID");
  }
  const cfg = config();
  if (cfg.blob) {
    const image = await blobRead(imagePath(id));
    if (!image) throw failure(404, "Image not found");
    checkImage(image.text);
    return image.text;
  }
  if (cfg.dir) {
    try {
      return await readFile(join(cfg.dir, id), "utf8");
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  } else {
    const [row] = await query(
      cfg,
      "turnkey_images?id=eq." + id + "&select=data_url",
    );
    if (row) return row.data_url;
  }
  throw failure(404, "Image not found");
}
