import handler from "../api/turnkey.js";
import { read } from "./store.js";
import { flush } from "../lib/dispatch.js";
import { syncCRM } from "../lib/crm.js";
import { timingSafeEqual, createHash } from "node:crypto";

const digest = (x) => createHash("sha256").update(x).digest();
const reply = (obj, status = 200) =>
  Response.json(obj, { status, headers: { "cache-control": "no-store" } });
export default {
  async scheduled(controller, env) {
    await flush(() => process.env.APP_URL);
    const snapshot = await read();
    const last = await env.DB.prepare(
      "SELECT version FROM sync_log WHERE id=1",
    ).first();
    if (last?.version === snapshot.version) return;
    let ack;
    try {
      ack = await syncCRM(snapshot.data, snapshot.version);
    } catch (err) {
      const status = Number(err.message?.match(/HTTP (\d{3})/)?.[1] || 0);
      await env.DB.prepare(
        "INSERT OR REPLACE INTO sync_log(id,version,at) VALUES(2,?,?)",
      )
        .bind(status, new Date().toISOString())
        .run();
      throw err;
    }
    if (ack.configured)
      await env.DB.prepare(
        "INSERT OR REPLACE INTO sync_log(id,version,at) VALUES(1,?,?)",
      )
        .bind(snapshot.version, new Date().toISOString())
        .run();
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/turnkey")
      return new Response("Not found", { status: 404 });
    const a = url.searchParams.get("action");
    if (a === "health") {
      const result = await env.DB.prepare(
        "SELECT count(*) n FROM sqlite_master WHERE type='table' AND name IN ('state','images','access')",
      ).first();
      return reply(
        {
          storage: result.n === 3,
          api: "TurnKey",
          video: !!env.AI,
          version: 3,
        },
        result.n === 3 ? 200 : 503,
      );
    }
    if (!process.env.TURNKEY_PASSWORD)
      return reply({ error: "Runtime secret missing" }, 503);
    if (Number(request.headers.get("content-length")) > 4000000)
      return reply({ error: "Too large" }, 413);
    let body = Buffer.from(await request.arrayBuffer());
    if (a === "login" && request.method === "POST") {
      let b;
      try {
        b = JSON.parse(body);
      } catch {
        return reply({ error: "Invalid input" }, 400);
      }
      const row = await env.DB.prepare(
        "SELECT code,hash,salt FROM access WHERE id=1",
      ).first();
      if (
        !row ||
        typeof b.password !== "string" ||
        b.password.length < 12 ||
        b.password.length > 256
      )
        return reply({ error: "Invalid credentials" }, 401);
      const salt = row.salt || crypto.randomUUID();
      if (
        !row.hash &&
        (!row.code ||
          typeof b.code !== "string" ||
          !timingSafeEqual(digest(row.code), digest(b.code.trim())))
      )
        return reply(
          { error: "First login requires the private setup code." },
          401,
        );
      const key = await crypto.subtle.importKey(
        "raw",
        Buffer.from(b.password),
        "PBKDF2",
        false,
        ["deriveBits"],
      );
      const hash = Buffer.from(
        await crypto.subtle.deriveBits(
          {
            name: "PBKDF2",
            hash: "SHA-256",
            salt: Buffer.from(salt),
            iterations: 100000,
          },
          key,
          256,
        ),
      ).toString("hex");
      if (!row.hash) {
        const result = await env.DB.prepare(
          "UPDATE access SET code=NULL,hash=?,salt=? WHERE id=1 AND code=? AND hash IS NULL",
        )
          .bind(hash, salt, row.code)
          .run();
        if (!result.meta.changes)
          return reply({ error: "Setup code expired" }, 401);
      } else if (!timingSafeEqual(digest(row.hash), digest(hash)))
        return reply({ error: "Invalid credentials" }, 401);
      body = Buffer.from(
        JSON.stringify({ password: process.env.TURNKEY_PASSWORD }),
      );
    }
    const req = {
      videoAI: env.AI,
      url: request.url,
      method: request.method,
      headers: Object.fromEntries(request.headers),
      async *[Symbol.asyncIterator]() {
        yield body;
      },
    };
    const headers = new Headers();
    let response,
      status = 200;
    const res = {
      setHeader(k, v) {
        headers.set(k, v);
      },
      writeHead(n, h) {
        status = n;
        for (const [k, v] of Object.entries(h)) headers.set(k, v);
        return this;
      },
      end(body) {
        response = new Response(body, { status, headers });
      },
    };
    await handler(req, res);
    return response;
  },
};
