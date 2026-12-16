const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function dispatchUI(d) {
  const policy = d.dispatchPolicy;
  const queue = d.turns.filter((t) => t.dispatch);
  return `<section><h2>Automatic dispatch</h2>
 <p>On owner approval, send the work to the least busy enrolled vendor who covers every trade. Jobs over your limit or without a match stay open for manual assignment. Check vendor availability before enrollment.</p>
 ${d.config.email ? "" : '<p class="notice">New jobs appear in the vendor inbox. Share the private inbox link with each vendor. Email alerts are offline.</p>'}
 <form data-form="dispatchPolicy" class="grid">
 <label>New approvals<select name="mode"><option value="off">Manual</option><option value="on" ${policy?.enabled ? "selected" : ""}>Automatic</option></select></label>
 <label>Maximum scope in USD<input name="max" type="number" min="1" max="1000000" step=".01" value="${policy?.max ?? 500}"></label>
 <label class="wide"><input type="checkbox" name="consent"> I authorize eligible assignments and vendor emails when automatic mode is enabled.</label>
 <div><button>Save dispatch rules</button></div></form>
 <h3>Vendor enrollment</h3>
 <p>Saving enrollment replaces the private inbox link. It expires in 30 days. Trades must match scope entries. Separate multiple trades with commas when adding vendors. Open assignments and jobs awaiting proof review count against capacity.</p>
 ${d.vendors
   .map(
     (v) => `<form data-form="dispatchVendor" class="grid">
 <input type="hidden" name="vendorId" value="${esc(v.id)}">
 <label><strong>${esc(v.name)} · ${esc(v.trade)}</strong><input type="checkbox" name="consent" ${v.automatic ? "checked" : ""}> Vendor consent confirmed for ${esc(v.email)}</label>
 <label>Maximum open jobs<input type="number" min="1" max="100" name="capacity" value="${v.automatic?.capacity ?? 2}"></label>
 <div><button class="secondary">Save enrollment</button>${v.automatic?.inbox && v.automatic.until > Date.now() ? `<button class="secondary" type="button" data-action="inboxLink" data-arg="${v.id}">Private inbox link</button>` : ""}</div></form>`,
   )
   .join("")}
 <h3>Delivery log</h3>
 ${
   queue.length
     ? queue
         .reverse()
         .map(
           (t) =>
             `<div class="entry"><div><a href="#turn/${t.id}">${esc(d.properties.find((p) => p.id === t.propertyId)?.name)}</a><p>${esc(t.dispatch.to)} · ${t.dispatch.attempts} attempts</p></div><span class="badge">${esc(t.dispatch.status)}</span>${t.dispatch.status === "Pending" ? `<button data-action="dispatchRetry" data-arg="${t.id}" class="secondary">Retry now</button>` : ""}</div>`,
         )
         .join("")
     : "<p>No automatic assignments yet.</p>"
 }
 <p>Accepted means the email provider received the request. Check delivery and vendor acceptance separately. Disabling dispatch stops future sends. Revoke previously issued links on the turnover.</p></section>`;
}
export async function dispatchAction(a, b, api, render) {
  await api(a, b);
  await render();
}
