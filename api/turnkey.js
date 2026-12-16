import { analyzeWindow, walkthrough } from "../lib/walkthrough.js";
import { subscription } from "../lib/subscriptions.js";
import { dispatch, autoAssign, flush } from "../lib/dispatch.js";
import { syncCRM } from "../lib/crm.js";
import { validateTwin } from "../lib/twins.js";
export const config = { api: { bodyParser: false } };
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { read, save, putImage, getImage } from "../lib/store.js";
import { inspect } from "../lib/vision.js";
import { checkout, verify, email, webhookSession } from "../lib/billing.js";
const env = process.env,
  id = randomUUID;
const fail = (message = "Invalid request", status = 400) => {
  throw Object.assign(Error(message), { status, public: true });
};
const check = (ok, ...args) => {
  if (!ok) fail(...args);
};
const str = (x, max = 200) => {
  check(
    typeof x === "string" && x.trim() && x.length <= max,
    "Missing or invalid field",
  );
  return x.trim();
};
const money = (x) => {
  check(Number.isFinite(x) && x >= 0 && x <= 1000000, "Invalid price");
  return Math.round(x * 100) / 100;
};
const same = (a, b) =>
  Boolean(
    a &&
    b &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b)),
  );
const sign = (x) =>
  createHmac("sha256", env.TURNKEY_PASSWORD).update(x).digest("hex");
const now = () => new Date().toISOString();
const origin = () =>
  env.APP_URL ||
  (!env.VERCEL && env.NODE_ENV !== "production"
    ? "http://localhost:" + (env.PORT || 3000)
    : fail("Set APP_URL", 503));
function grant(object, role) {
  const key = object[role + "Key"];
  return key ? origin() + "/#share/" + object.id + "/" + role + "/" + key : "";
}
async function raw(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    check(size <= 4000000, "Upload too large", 413);
    chunks.push(Buffer.from(c));
  }
  return Buffer.concat(chunks);
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  const send = (data = { ok: true }, status = 200) => {
    res
      .writeHead(status, { "Content-Type": "application/json" })
      .end(JSON.stringify(data));
  };
  try {
    if (
      env.VERCEL &&
      !env.TURNKEY_PASSWORD &&
      req.headers.host === "collective-turnkey.vercel.app"
    ) {
      const upstream = new URL(
        "https://turnkey-api.collective-turnkey.workers.dev/api/turnkey",
      );
      upstream.search = new URL(req.url, "https://localhost").search;
      const headers = {};
      for (const key of [
        "content-type",
        "cookie",
        "stripe-signature",
        "authorization",
      ])
        if (req.headers[key]) headers[key] = req.headers[key];
      const response = await fetch(upstream, {
        method: req.method,
        headers,
        body: req.method === "POST" ? await raw(req) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(55000),
      });
      const cookie = response.headers.get("set-cookie");
      if (cookie) res.setHeader("Set-Cookie", cookie);
      return res
        .writeHead(response.status, { "Content-Type": "application/json" })
        .end(Buffer.from(await response.arrayBuffer()));
    }
    const url = new URL(req.url, "http://localhost"),
      a = url.searchParams.get("action");
    const post = req.method === "POST";
    check(post || req.method === "GET", "Method", 405);
    check(
      env.TURNKEY_PASSWORD?.length >= 24,
      "Set TURNKEY_PASSWORD (24+ characters)",
      503,
    );
    if (post)
      check(
        req.headers["content-type"]?.startsWith("application/json"),
        "JSON required",
        415,
      );
    const bytes = post ? await raw(req) : null;
    let b = {};
    if (post && !["subwebhook", "webhook"].includes(a)) {
      try {
        b = JSON.parse(bytes);
      } catch {
        fail();
      }
    }
    const cookie = req.headers.cookie?.match(/(?:^|; )tk=(\d+)\.([a-f0-9]+)/);
    const admin =
      cookie && +cookie[1] > Date.now() && same(cookie[2], sign(cookie[1]));
    if (post && (a === "login" || a === "logout")) {
      const exp = String(Date.now() + 43200000);
      if (a === "login")
        check(
          typeof b.password === "string" &&
            same(b.password, env.TURNKEY_PASSWORD),
          "Invalid credentials",
          401,
        );
      res.setHeader(
        "Set-Cookie",
        "tk=" +
          (a === "login" ? exp + "." + sign(exp) : "") +
          "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
          (a === "login" ? 43200 : 0) +
          (env.VERCEL || env.NODE_ENV === "production" ? "; Secure" : ""),
      );
      return send();
    }
    if (a === "maintenance") {
      check(
        (admin && post) ||
          (env.CRON_SECRET?.length >= 24 &&
            same(req.headers.authorization, "Bearer " + env.CRON_SECRET)),
        "Unauthorized",
        401,
      );
      const sent = await flush(origin);
      const snapshot = await read();
      const crm = await syncCRM(snapshot.data, snapshot.version);
      return send({ sent, configured: crm.configured });
    }
    const sync =
      a === "summary" &&
      env.TURNKEY_SYNC_KEY?.length >= 24 &&
      same(req.headers.authorization, "Bearer " + env.TURNKEY_SYNC_KEY);
    check(
      admin ||
        sync ||
        (post &&
          [
            "share",
            "decision",
            "inbox",
            "subview",
            "subcheckout",
            "subwebhook",
            "proof",
            "pay",
            "paid",
            "webhook",
            "photo",
          ].includes(a)),
      "Sign in required",
      401,
    );
    if (admin && post && a === "upload")
      return send({ id: await putImage(b.image) });
    const { data: d, version } = await read();
    const { properties, turns, invoices, vendors } = d;
    if (a === "inbox" && post) {
      const v = vendors.find((v) => v.id === b.id);
      check(
        v?.automatic?.until > Date.now() &&
          typeof b.key === "string" &&
          same(v.automatic.inbox, b.key),
        "Inbox unavailable",
        403,
      );
      return send({
        name: v.name,
        jobs: turns
          .filter(
            (t) =>
              t.vendorId === v.id &&
              t.vendorKey &&
              t.vendorUntil > Date.now() &&
              t.status === "Assigned",
          )
          .map((t) => ({
            id: t.id,
            key: t.vendorKey,
            due: t.due,
            name: properties.find((p) => p.id === t.propertyId)?.name,
          })),
      });
    }
    if (sync)
      return send({
        properties: properties.map(({ id, name, address, client }) => ({
          id,
          name,
          address,
          client,
        })),
        turns: turns.map(({ id, propertyId, status, due, total }) => ({
          id,
          propertyId,
          status,
          due,
          total,
        })),
      });
    const commit = async (result) => {
      const next = await save(version, d);
      if (a === "decision" || a === "dispatchRetry")
        await flush(origin).catch(() =>
          console.error("TurnKey dispatch retry pending"),
        );
      await syncCRM(d, next).catch(() =>
        console.error("TurnKey CRM retry pending"),
      );
      send(result);
    };
    if (admin && post && a === "videoWindow") {
      const property = properties.find((p) => p.id === b.propertyId);
      check(property, "Property missing", 404);
      const refs = await Promise.all(
        property.references.slice(0, 3).map((x) => getImage(x)),
      );
      const analysis = await analyzeWindow(req.videoAI, b, property, refs);
      return send({ ...analysis, sheet: await putImage(b.grid) });
    }
    if (admin && a === "state")
      return send({
        ...d,
        version,
        config: {
          crm: !!(
            env.COMMAND_CENTER_URL &&
            (env.TURNKEY_SYNC_KEY || env.CRM_SIGNING_KEY)
          ),
          subscriptions: !!(
            env.STRIPE_SECRET_KEY && env.STRIPE_SUB_WEBHOOK_SECRET
          ),
          video: !!req.videoAI,
          ai: !!env.GEMINI_API_KEY,
          stripe: !!env.STRIPE_SECRET_KEY,
          email: !!(env.RESEND_API_KEY && env.RESEND_FROM),
        },
      });
    check(post);
    if (
      await subscription(a, b, {
        admin,
        d,
        commit,
        send,
        origin,
        bytes,
        req,
        version,
      })
    )
      return;
    if (a === "webhook" || a === "paid") {
      const event =
        a === "webhook"
          ? webhookSession(bytes, req.headers["stripe-signature"])
          : null;
      if (a === "webhook" && !event) return send();
      const inv = invoices.find((x) => x.id === (event?.id || event || b.id));
      if (!inv && event) return send();
      check(
        inv && (await verify(inv, event?.sessionId || b.session)),
        "Payment unconfirmed",
      );
      if (inv.paid) return send();
      inv.paid = now();
      return commit();
    }
    const t = turns.find((x) => x.id === b.id),
      p = properties.find((x) => x.id === (t?.propertyId || b.propertyId));
    const inv = invoices.find((x) => x.id === b.id);
    const role = b.role,
      obj = role === "bill" ? inv : t;
    const shared =
      ["bill", "owner", "vendor"].includes(role) &&
      obj &&
      obj[role + "Until"] > Date.now() &&
      typeof b.key === "string" &&
      same(b.key, obj[role + "Key"]);
    if (
      a === "share" ||
      a === "decision" ||
      a === "proof" ||
      a === "pay" ||
      a === "photo"
    ) {
      check(shared, "Link expired or revoked", 403);
      if (a === "share") {
        if (role === "bill")
          return send({
            description: inv.description,
            amount: inv.amount,
            paid: inv.paid,
            instructions: env.PAYMENT_INSTRUCTIONS,
            online: !!env.STRIPE_SECRET_KEY,
          });
        return send({
          name: p.name,
          address: p.address,
          due: t.due,
          status: t.status,
          images: t.images,
          proof: t.proof,
          items: t.items.map(
            ({ room, item, description, trade, evidence, price }) => ({
              room,
              item,
              description,
              trade,
              evidence,
              price: role === "owner" ? price : undefined,
            }),
          ),
          total: role === "owner" ? t.total : undefined,
        });
      }
      if (a === "pay") {
        check(role === "bill" && !inv.paid);
        if (inv.url && inv.expires > Date.now()) return send({ url: inv.url });
        inv.url = await checkout(inv, origin());
        inv.expires = Date.now() + 86400000;
        return commit({ url: inv.url });
      }
      check(role !== "bill");
      if (a === "photo") {
        check([...t.images, ...t.proof].includes(b.image));
        return send({ image: await getImage(b.image) });
      }
      if (a === "decision") {
        check(
          role === "owner" &&
            t.status === "Awaiting approval" &&
            typeof b.approve === "boolean",
        );
        t.status = b.approve ? "Approved" : "Changes requested";
        t.decision = {
          name: str(b.name),
          at: now(),
          note: String(b.note || "").slice(0, 1000),
          approved: b.approve,
          total: t.total,
        };
        (t.history ??= []).push({ ...t.decision, items: t.items });
        if (b.approve) await autoAssign(d, t, origin);
      } else {
        check(
          role === "vendor" && t.status === "Assigned" && t.proof.length < 24,
        );
        t.proof.push(await putImage(b.image));
        if (b.done) t.status = "Review proof";
      }
      t.log.push(now() + " · " + t.status);
      return commit();
    }
    check(admin, "Sign in required", 401);
    if (a === "image") return send({ image: await getImage(b.image) });
    check(
      b.version === version,
      "Workspace changed. Refresh before saving.",
      409,
    );
    if (await dispatch(a, b, { d, admin, commit, origin })) return;
    if (a === "twin") {
      const property = properties.find((x) => x.id === b.propertyId);
      check(property, "Property not found", 404);
      property.twin = validateTwin(b.twin);
      return commit();
    }
    const images = (xs) => {
      check(
        Array.isArray(xs) &&
          xs.length <= (a === "turn" && b.videos?.length ? 100 : 24) &&
          xs.every((x) => typeof x === "string" && /^[\w.-]+$/.test(x)),
      );
      return xs;
    };
    if (a === "property") {
      const x = {
        id: id(),
        name: str(b.name),
        address: str(b.address),
        client: str(b.client),
        email: str(b.email),
        references: images(b.images),
        inventory: String(b.inventory || "").slice(0, 2000),
      };
      properties.push(x);
      return commit({ id: x.id });
    }
    if (a === "vendor") {
      vendors.push({
        id: id(),
        name: str(b.name),
        email: str(b.email),
        trade: str(b.trade),
      });
      return commit();
    }
    if (a === "settle") {
      check(
        inv && !inv.paid && !inv.url && !env.STRIPE_SECRET_KEY,
        "Reconcile online payments through Stripe",
      );
      inv.receipt = str(b.receipt);
      inv.paid = now();
      return commit();
    }
    if (a === "invoice") {
      check(money(b.amount) >= 0.5 && b.amount < 1000000);
      invoices.push({
        id: id(),
        description: str(b.description),
        email: str(b.email),
        amount: money(b.amount),
        created: now(),
        billKey: id(),
        billUntil: Date.now() + 30 * 86400000,
      });
      return commit();
    }
    if (a === "link" || a === "notify" || a === "revoke") {
      check(obj && ["owner", "vendor", "bill"].includes(role));
      if (a === "revoke") {
        delete obj[role + "Key"];
        return commit();
      }
      const link = grant(obj, role);
      check(link && obj[role + "Until"] > Date.now(), "Link unavailable");
      if (a === "notify")
        await email(
          inv?.email ||
            (role === "owner"
              ? p.email
              : vendors.find((x) => x.id === t.vendorId)?.email),
          "Collective TurnKey · " + (inv ? "Invoice" : p.name),
          "Open your private " + role + " link: " + link,
        );
      return send({ link });
    }
    if (a === "turn") {
      check(p && Number.isFinite(Date.parse(b.due)));
      const x = {
        id: id(),
        propertyId: p.id,
        due: b.due,
        notes: String(b.notes || "").slice(0, 1900),
        images: images(b.images),
        status: "Inspection",
        items: [],
        proof: [],
        total: 0,
        log: [now() + " · Inspection"],
      };
      if (b.videos?.length) {
        Object.assign(x, walkthrough(b.videos, x.images));
        x.log.push(
          now() +
            " · MP4 review completed · " +
            x.suggestions.length +
            " candidate findings",
        );
      }
      turns.push(x);
      return commit({ id: x.id });
    }
    if (a === "renew") {
      check(["owner", "bill"].includes(role) && obj);
      obj[role + "Key"] = id();
      obj[role + "Until"] = Date.now() + 14 * 86400000;
      return commit();
    }
    check(t, "Turnover missing", 404);
    if (a === "inspect") {
      check(
        t.status === "Inspection" && t.images.length && !t.videos?.length,
        "Add inspection evidence",
      );
      const load = (ids) => Promise.all(ids.map((x) => getImage(x)));
      t.suggestions = await inspect({
        images: await load(t.images),
        references: await load(p.references.slice(0, 12)),
        notes: p.inventory + "\n" + t.notes,
      });
    } else if (a === "scope") {
      check(
        ["Inspection", "Changes requested"].includes(t.status) &&
          Array.isArray(b.items) &&
          b.items.length <= 100,
      );
      t.items = b.items.map((x) => ({
        room: str(x.room),
        item: str(x.item),
        description: str(x.description, 2000),
        trade: str(x.trade),
        price: money(x.price),
        evidence:
          Number.isInteger(x.evidence) &&
          x.evidence > 0 &&
          x.evidence <= t.images.length
            ? x.evidence
            : null,
      }));
      t.total =
        Math.round(t.items.reduce((s, x) => s + x.price, 0) * 100) / 100;
      t.status = "Awaiting approval";
      t.ownerKey = id();
      t.ownerUntil = Date.now() + 14 * 86400000;
    } else if (a === "assign") {
      check(
        ["Approved", "Review proof", "Assigned"].includes(t.status) &&
          vendors.some((x) => x.id === b.vendorId),
      );
      if (t.proof.length >= 24)
        fail("Proof limit reached. Review the existing evidence first.");
      t.vendorId = b.vendorId;
      t.vendorKey = id();
      t.vendorUntil = Date.now() + 14 * 86400000;
      t.status = "Assigned";
    } else if (a === "ready") {
      check(
        (t.status === "Review proof" && t.proof.length) ||
          (t.status === "Approved" && !t.items.length),
      );
      t.status = "Ready";
      delete t.vendorKey;
    } else fail();
    t.log.push(
      now() + " · " + (a === "inspect" ? "AI draft generated" : t.status),
    );
    return commit();
  } catch (e) {
    send(
      {
        error: e.public
          ? e.message
          : e.status === 409
            ? "Conflict. Reload and retry."
            : "Operation failed. Check configuration and input.",
      },
      e.status || 500,
    );
  }
}
