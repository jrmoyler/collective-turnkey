const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const button = (a, label, arg = "") =>
  `<button class="secondary" type="button" data-action="${a}" data-arg="${esc(arg)}">${label}</button>`;
export function subscriptions(d) {
  const rows = (d.subscriptions || [])
    .slice()
    .reverse()
    .map((x) => {
      const act = (a, label) => button(a, label, x.id);
      return `<article><small>${esc(x.status)}${x.ending ? " · ends after current period" : ""}</small><h3>${esc(x.plan)} · $${esc(x.amount)}/mo</h3><p>${esc(x.email)}</p><div class="row">${x.status === "Invited" ? (x.until > Date.now() ? act("sublink", "Get link") + (d.config?.email ? act("subemail", "Email invitation") : "") : "Expired") + act("subrevoke", "Revoke") : x.stripeId ? act("subrefresh", "Refresh") + (!["canceled", "incomplete_expired"].includes(x.status) ? (x.ending ? act("subresume", "Keep subscription") : act("subcancel", "End after this period")) : "") : ""}</div></article>`;
    })
    .join("");
  return `<section><h2>Monthly service</h2>${d.config?.subscriptions ? "" : "<p class=notice>Stripe is offline. Save drafts here and connect Stripe before sharing invitations.</p>"}<p>Invitations expire after 14 days. Billing begins at Stripe Checkout.</p><form class="grid" data-form="subcreate"><label>Customer email<input name="email" type="email" required></label><label>Plan<select name="plan"><option value="Starter">Starter · $299 / 10 reviews</option><option value="Growth">Growth · $749 / 30 reviews</option><option value="Portfolio">Portfolio · $1,499 / 75 reviews</option></select></label><div class="wide"><button>Create invitation</button></div></form><div class="grid">${rows}</div></section>`;
}
function invite() {
  const q = new URLSearchParams(location.search);
  return {
    id: q.get("subscribe"),
    token:
      new URLSearchParams(location.hash.slice(1)).get("token") ||
      q.get("token"),
  };
}
export async function subscriptionPortal(api) {
  const b = invite();
  if (!b.token)
    return "<section><h2>Monthly service</h2><p>Reopen the original private invitation to check the current status or retry checkout. Contact your operator for billing support.</p></section>";
  const x = await api("subview", b);
  return `<section><h1>${esc(x.plan)} monthly service</h1><h2>$${esc(x.amount)} USD per month</h2><p>Includes up to ${{ Starter: 10, Growth: 30, Portfolio: 75 }[x.plan]} turnover reviews per month. Repairs and physical work are separate. Payments repeat automatically. Request cancellation from your operator before renewal to end service after the current billing period.</p>${x.status === "Invited" ? button("subcheckout", "Subscribe with Stripe") : "Status · " + esc(x.status) + (x.ending ? " · ending after this period" : "")}</section>`;
}
export async function subAction(a, b, api, render) {
  if (
    ["subrevoke", "subresume", "subcancel", "subemail"].includes(a) &&
    !confirm("Confirm this change or delivery?")
  )
    return;
  const result = await api(
    a,
    a === "subcheckout" ? invite() : a === "subcreate" ? b : { id: b.arg },
  );
  if (a === "subcheckout") {
    if (result.pending)
      return alert("Checkout submitted. Check back after Stripe confirms.");
    return location.assign(result.url);
  }
  if (a === "sublink") return prompt("Private customer link", result.link);
  if (a === "subemail") return alert("Email accepted for delivery.");
  await render();
}
