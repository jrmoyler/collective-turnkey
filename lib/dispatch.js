import { randomUUID } from "node:crypto";
import { read, save } from "./store.js";

const stamp = () => new Date().toISOString();
const norm = (s) => s.trim().toLowerCase().replace(/\s+/g, " ");
const available = () =>
  Boolean(
    process.env.RESEND_API_KEY?.trim() && process.env.RESEND_FROM?.trim(),
  );
const validEmail = (s) => /^[^@,;<>\s]+@[^@,;<>\s]+\.[^@,;<>\s]+$/.test(s);
function requireInput(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { status, public: true });
}

export async function dispatch(a, b, { d, admin, commit, origin }) {
  if (!a?.startsWith("dispatch")) return false;
  requireInput(admin, "Sign in required", 401);
  if (a === "dispatchPolicy") {
    const max = Number(b.max);
    const enabled = b.mode === "on";
    requireInput(["on", "off"].includes(b.mode), "Select a dispatch mode.");
    if (enabled) {
      requireInput(
        Number.isFinite(max) && max >= 1 && max <= 1000000,
        "Choose a dispatch ceiling between $1 and $1,000,000.",
      );
      requireInput(
        b.consent === "on",
        "Confirm automatic dispatch authorization.",
      );
      origin();
    }
    d.dispatchPolicy = {
      enabled,
      max: enabled ? max : (d.dispatchPolicy?.max ?? 500),
      updated: stamp(),
    };
  } else if (a === "dispatchVendor") {
    const v = d.vendors.find((x) => x.id === b.vendorId);
    requireInput(v, "Vendor missing.");
    const capacity = Number(b.capacity);
    if (b.consent === "on") {
      requireInput(validEmail(v.email), "Enter a valid vendor email.");
      requireInput(
        Number.isInteger(capacity) && capacity >= 1 && capacity <= 100,
        "Choose a job capacity between 1 and 100.",
      );
      v.automatic = {
        capacity,
        approved: stamp(),
        inbox: randomUUID(),
        until: Date.now() + 30 * 86400000,
      };
    } else delete v.automatic;
  } else if (a === "dispatchRetry") {
    const t = d.turns.find((x) => x.id === b.arg);
    const q = t?.dispatch;
    requireInput(
      q && eligible(d, t) && q.status === "Pending" && available(),
      "This dispatch is unavailable. Check vendor, link, settings and email configuration.",
    );
    q.next = 0;
  } else return false;
  await commit();
  return true;
}

export async function autoAssign(d, t, origin) {
  const policy = d.dispatchPolicy;
  if (
    !policy?.enabled ||
    t.status !== "Approved" ||
    !t.decision?.approved ||
    !t.items.length ||
    t.vendorId
  )
    return false;
  const skip = (reason) => {
    t.log.push(stamp() + " · Manual dispatch required · " + reason);
    return false;
  };

  if (!(t.total >= 0 && t.total <= policy.max && t.decision.total === t.total))
    return skip("Check approved amount and dispatch ceiling");
  const candidates = [];
  for (const v of d.vendors) {
    if (!v.automatic || !validEmail(v.email)) continue;
    if (!available() && !(v.automatic.inbox && v.automatic.until > Date.now()))
      continue;
    const trades = v.trade.split(",").map(norm).filter(Boolean);
    if (!t.items.every((item) => trades.includes(norm(item.trade)))) continue;
    const load = d.turns.filter(
      (x) =>
        x.vendorId === v.id && ["Review proof", "Assigned"].includes(x.status),
    ).length;
    if (load < v.automatic.capacity) candidates.push({ v, load });
  }
  const winner = candidates.sort(
    (x, y) => x.load - y.load || x.v.id.localeCompare(y.v.id),
  )[0]?.v;
  if (!winner) return skip("No available approved vendor covers all trades");
  let base;
  try {
    base = origin();
  } catch {
    return skip("Missing application origin");
  }
  t.vendorId = winner.id;
  t.vendorKey = randomUUID();
  t.vendorUntil = Date.now() + 14 * 86400000;
  t.status = "Assigned";
  t.dispatch = {
    id: randomUUID(),
    vendorId: winner.id,
    to: winner.email,
    token: t.vendorKey,
    base,
    attempts: 0,
    next: 0,
    status: available() ? "Pending" : "Vendor inbox",
    created: stamp(),
  };
  t.log.push(stamp() + " · Automatic assignment · " + winner.name);
  return true;
}

function eligible(d, t) {
  const q = t.dispatch;
  return (
    d.dispatchPolicy?.enabled &&
    t.status === "Assigned" &&
    t.vendorId === q.vendorId &&
    t.vendorKey === q.token &&
    t.vendorUntil > Date.now() &&
    d.vendors.some(
      (v) => v.id === q.vendorId && v.email === q.to && v.automatic,
    )
  );
}

// The same assignment always uses the same provider idempotency key. Never
// retry beyond the bounded delivery window, even after a worker restart.
async function deliver(t, q) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(6000),
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": "turnkey-dispatch-" + q.id,
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM,
      to: [q.to],
      subject: "Collective TurnKey · New work assignment",
      text:
        "Review the approved work and submit completion evidence using your private link. Due " +
        t.due +
        "\n" +
        q.base +
        "/#share/" +
        t.id +
        "/vendor/" +
        q.token,
    }),
  });
  if (!res.ok) throw Error("Delivery failed");
  const data = await res.json();
  if (!data.id) throw Error("Missing confirmation");
  return data.id;
}

export async function flush(origin) {
  let count = 0;
  for (let i = 0; i < 8 && count < 4; i++) {
    const { data: d, version } = await read();
    const t = d.turns.find(
      (x) => x.dispatch?.status === "Pending" && x.dispatch.next <= Date.now(),
    );
    if (!t) break;
    const q = t.dispatch;
    const deadline = Date.parse(q.created) + 23 * 3600000;
    const cancel =
      !eligible(d, t) ||
      Date.now() >= deadline ||
      q.attempts >= 5 ||
      !available() ||
      origin() !== q.base;
    if (cancel) {
      q.status = "Manual review";
      t.log.push(stamp() + " · Automatic email stopped. Review assignment.");
    } else {
      q.attempts++;
      q.next = Date.now() + 90000;
    }
    try {
      await save(version, d);
    } catch (e) {
      if (e.status === 409) continue;
      throw e;
    }
    if (cancel) continue;
    count++;
    let receipt;
    try {
      receipt = await deliver(t, q);
    } catch {}
    for (let j = 0; j < 4; j++) {
      const state = await read();
      const target = state.data.turns.find((x) => x.id === t.id);
      const entry = target?.dispatch;
      if (entry?.id !== q.id || entry.attempts !== q.attempts) break;
      if (receipt) {
        entry.status = "Accepted";
        entry.receipt = receipt;
      } else if (entry.attempts >= 5) entry.status = "Manual review";
      else entry.next = Date.now() + 60000 * 2 ** (entry.attempts - 1);
      target.log.push(stamp() + " · Dispatch email · " + entry.status);
      try {
        await save(state.version, state.data);
        break;
      } catch (e) {
        if (e.status !== 409) throw e;
      }
    }
  }
  return count;
}
