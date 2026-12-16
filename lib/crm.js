import { createHmac } from "node:crypto";

// Explicit projection: no photos, addresses, free-form notes or customer access tokens.
export async function syncCRM(d, version) {
  const base = process.env.COMMAND_CENTER_URL?.trim();
  if (!base) return { configured: false };
  const key = process.env.TURNKEY_SYNC_KEY?.trim();
  const signing = process.env.CRM_SIGNING_KEY;
  const url = new URL(base);
  if (
    url.protocol !== "https:" ||
    url.origin + "/" !== url.href ||
    (!signing && (!key || key.length < 24))
  )
    throw Error("Invalid CRM settings");
  const payload = JSON.stringify({
    version,
    properties: d.properties.map(({ id, name, client, email }) => ({
      id,
      name,
      client,
      email,
    })),
    turns: d.turns.map(({ id, propertyId, due, status, total }) => ({
      id,
      propertyId,
      total,
      due,
      status,
    })),
    invoices: d.invoices.map(
      ({ id, email, description, amount, paid, subscriptionId }) => ({
        id,
        email,
        description,
        amount,
        paid,
        subscriptionId,
      }),
    ),
  });
  const time = Date.now().toString();
  const signed = "turnkey.v1." + time + "." + payload;
  const headers = {};
  if (signing) {
    const privateKey = await crypto.subtle.importKey(
      "jwk",
      JSON.parse(signing),
      { name: "Ed25519" },
      false,
      ["sign"],
    );
    headers["x-turnkey-ed25519"] = Buffer.from(
      await crypto.subtle.sign("Ed25519", privateKey, Buffer.from(signed)),
    ).toString("base64");
  } else
    headers["x-turnkey-signature"] = createHmac("sha256", key)
      .update(signed)
      .digest("hex");
  const result = await fetch(url.origin + "/api/hooks/turnkey", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-turnkey-ts": time,
      ...headers,
    },
    body: payload,
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  if (!result.ok) throw Error("Command Center sync HTTP " + result.status);
  const reply = await result.json();
  if (!Number.isSafeInteger(reply.version) || reply.version < version)
    throw Error("CRM acknowledgement missing");
  return { configured: true, version: reply.version };
}
