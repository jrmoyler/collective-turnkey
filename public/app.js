import { review, isMovie, timeline, clock } from "./video.js";
import {
  subscriptions,
  subscriptionPortal,
  subAction,
} from "./subscriptions.js";
import { dispatchUI, dispatchAction } from "./dispatch.js";
import { mountTwin } from "./twins.js";
import { capture } from "./capture.js";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  header = $("header"),
  dialog = $("dialog");
let d, route, id, role, key;
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const usd = (x) =>
  x.toLocaleString("en-US", { style: "currency", currency: "USD" });
const prop = (x) => d.properties.find((p) => p.id === x.propertyId);
const btn = (action, text, arg = "", style = "secondary") =>
  `<button type="button" class="${style}" data-action="${action}" data-arg="${arg}">${text}</button>`;
const field = (name, label, type = "text", value = "", attrs = "required") =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const files = `<label class="wide">Authorized photos or walkthrough video<input type="file" name="media" multiple accept="image/*,video/*,.mp4,video/mp4"></label>`;
const form = (action, inner, label) =>
  `<form class="grid" data-form="${action}">${inner}<div class="wide"><button>${label}</button></div></form>`;
const select = (name, label, xs, choice) =>
  `<label>${label}<select required name="${name}"><option value="">Select…</option>${xs.map((x) => `<option ${x.id === choice ? "selected" : ""} value="${x.id}">${esc(x.name)} ${esc(x.trade)}</option>`).join("")}</select></label>`;
const hero = (title, sub, action = "") =>
  `<div class="hero"><div><small>COLLECTIVE AI / TURNKEY</small><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${action}</div>`;
const empty = (text) => `<p class="empty">${text}</p>`;
const brand = "<strong>Collective TurnKey</strong>";
async function api(a, p) {
  const r = await fetch(
    "/api/turnkey?action=" + a,
    p
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ version: d?.version, id, ...p }),
        }
      : {},
  );
  const x = await r.json();
  if (!r.ok) throw Object.assign(Error(x.error), { status: r.status });
  return x;
}
function alertBox(message) {
  dialog.innerHTML = `<div class="stack"><p>${esc(message)}</p>${btn("close", "Close")}</div>`;
  dialog.showModal();
}
function list(xs) {
  return xs.length
    ? `<div class="list">${[...xs]
        .sort((a, b) => a.due.localeCompare(b.due))
        .map(
          (t) =>
            `<div class="entry"><div><strong>${esc(prop(t).name)}</strong><p>${esc(prop(t).client)} · Due ${esc(t.due)}</p></div><span class="badge">${esc(t.status)}</span><b>${usd(t.total)}</b><a href="#turn/${t.id}">Open</a></div>`,
        )
        .join("")}</div>`
    : empty("No turnovers here yet.");
}
function dashboard() {
  const active = d.turns.filter((t) => t.status !== "Ready");
  const stats = [
    ["Active", active.length, "Open turnovers"],
    [
      "Approvals",
      active.filter((t) => t.status === "Awaiting approval").length,
      "Waiting on owners",
    ],
    ["Ready", d.turns.length - active.length, "Verified turnovers"],
    [
      "Outstanding",
      usd(d.invoices.reduce((s, i) => s + (i.paid ? 0 : i.amount), 0)),
      "Unpaid invoices",
    ],
  ];
  return (
    hero(
      "Turnover desk",
      "Property readiness across your portfolio.",
      d.properties.length
        ? '<a class="button" href="#new">New turnover</a>'
        : '<a class="button" href="#properties">Add first property</a>',
    ) +
    '<div class="stats">' +
    stats
      .map(
        ([k, v, l]) =>
          `<article><small>${k}</small><b>${v}</b><p>${l}</p></article>`,
      )
      .join("") +
    "</div>" +
    `<section><h2>Upcoming work</h2>${list(active)}</section><section><h2>Ready for occupancy</h2>${list(d.turns.filter((t) => t.status === "Ready"))}</section><p class="muted">${Object.entries(
      d.config,
    )
      .map(([k, v]) => k.toUpperCase() + (v ? " configured" : " offline"))
      .join(" · ")}</p>`
  );
}
function links(x, r) {
  const token = x[r + "Key"] && x[r + "Until"] > Date.now();
  return `<div class="row no-print">${token ? btn("link", "Open " + r + " link", x.id + "/" + r) + (d.config.email ? btn("notify", "Email link", x.id + "/" + r) : "") + btn("revoke", "Revoke", x.id + "/" + r, "danger") + "<small>Expires " + new Date(x[r + "Until"]).toLocaleDateString() + "</small>" : r !== "vendor" ? btn("renew", "Issue " + r + " link", x.id + "/" + r) : ""}</div>`;
}
function billing() {
  return (
    subscriptions(d) +
    hero("Invoices", "Collect a pilot fee or invoice approved work.") +
    "<section>" +
    form(
      "invoice",
      field("description", "Service", "text", "Five-turnover pilot") +
        field("email", "Customer email", "email") +
        field(
          "amount",
          "Amount in USD",
          "number",
          299,
          'required step=".01" min=".50" max="999999.99"',
        ),
      "Create invoice",
    ) +
    "</section>" +
    d.invoices
      .slice()
      .reverse()
      .map(
        (i) =>
          `<section><small>${esc(i.created.slice(0, 10))} · ${i.paid ? "Paid" : "Open"}</small><h2>${esc(i.description)} · ${usd(i.amount)}</h2><p>${esc(i.email)}</p>${i.subscriptionId ? "Recurring payment" : links(i, "bill")}${!d.config.stripe && !i.paid && !i.url ? btn("settle", "Record external payment", i.id) : ""}${i.receipt ? "<p>Receipt · " + esc(i.receipt) + "</p>" : ""}</section>`,
      )
      .join("")
  );
}
const thumbs = (xs) =>
  `<div class="thumbs">${xs.map((x, i) => `<a target="_blank" rel="noopener"><img data-image="${x}" alt="Frame ${i + 1}">${i + 1}</a>`).join("")}</div>`;
const proof = (t) =>
  `<section><h2>Walkthrough</h2>${thumbs(t.images)}${t.proof.length ? "<h2>Completion evidence</h2>" + thumbs(t.proof) : ""}</section>`;
function report(t) {
  return (
    "<section><h2>Work scope</h2>" +
    t.items
      .map(
        (x) =>
          `<div class="entry"><div><small>${esc(x.room)} / ${esc(x.trade)} ${x.evidence ? " · Frame " + x.evidence : ""}</small><h3>${esc(x.item)}</h3><p>${esc(x.description)}</p></div><b>${x.price == null ? "" : usd(x.price)}</b></div>`,
      )
      .join("") +
    (t.items.length ? "" : empty("No work listed.")) +
    (t.total == null ? "" : "<h3>Total · " + usd(t.total) + "</h3>") +
    "</section>"
  );
}
function line(x = {}) {
  return `<article class="wide">${x.video ? `<small>AI draft · Clip ${x.video} at ${clock(x.at)} · Verify visually</small>` : ""}${x.confidence != null ? "<small>AI suggestion · " + Math.round(x.confidence * 100) + "% confidence · Verify visually</small>" : ""}<div class="grid">${field("room", "Room", "text", x.room) + field("item", "Item", "text", x.item) + field("trade", "Trade", "text", x.trade) + field("description", "Work required", "text", x.description) + field("evidence", "Frame", "number", x.evidence, 'min="1"') + field("price", "USD", "number", x.price, 'required min="0" step=".01"')}</div>${btn("remove", "Remove", "", "danger")}</article>`;
}
function turn(t) {
  const p = prop(t),
    draft = ["Inspection", "Changes requested"].includes(t.status);
  return (
    hero(p.name, p.address + " · Due " + t.due, btn("print", "Print report")) +
    `<section><span class="badge">${t.status}</span><p>${esc(t.notes)}</p>${t.decision ? "<p>" + esc(t.decision.name) + " · " + esc(t.decision.note) + "</p>" : ""}${t.ownerKey ? links(t, "owner") : !draft ? links(t, "owner") : ""}</section>` +
    (p.references.length
      ? "<section><h2>Reference · " +
        esc(p.inventory) +
        "</h2>" +
        thumbs(p.references) +
        "</section>"
      : "") +
    timeline(t, esc) +
    proof(t) +
    (draft
      ? `<section><h2>Review findings</h2>${d.config.ai && !t.videos?.length && t.images.length && t.status === "Inspection" ? btn("inspect", "Analyze with Gemini") : ""}<p>Check each finding, remove false positives and enter verified prices. An empty scope requests approval for no work.</p>${form("scope", '<div id="lines" class="stack wide">' + (t.status === "Inspection" ? t.suggestions || [] : t.items).map(line).join("") + "</div>" + btn("add", "Add finding"), "Confirm scope and issue owner link")}</section>`
      : report(t)) +
    (["Approved", "Assigned", "Review proof"].includes(t.status)
      ? `<section><h2>Dispatch</h2>${t.vendorKey ? links(t, "vendor") : ""}${d.vendors.length ? form("assign", select("vendorId", "Vendor", d.vendors, t.vendorId), t.vendorId ? "Reassign and replace link" : "Assign work") : '<a href="#vendors">Add a vendor</a>'}${t.status === "Review proof" || (t.status === "Approved" && !t.items.length) ? btn("ready", "Verify and mark ready") : ""}</section>`
      : "") +
    "<section><h2>Activity</h2>" +
    t.log.map((x) => "<p>" + esc(x) + "</p>").join("") +
    "</section>"
  );
}
function page() {
  switch (route) {
    case "twin":
      return '<div id="twin"></div>';
    case "properties":
      return (
        hero(
          "Properties",
          "Save the approved setup before the first turnover.",
        ) +
        "<section>" +
        form(
          "property",
          field("name", "Property name") +
            field("address", "Address") +
            field("client", "Owner") +
            field("email", "Owner email", "email") +
            field("inventory", "Expected inventory", "text", "", "") +
            files,
          "Save property",
        ) +
        "</section>" +
        d.properties
          .map(
            (p) =>
              `<section><div class="row"><h2>${esc(p.name)}</h2><a href="#twin/${p.id}">3D twin</a><a href="#new/${p.id}">New turnover</a></div><p>${esc(p.address)} · ${esc(p.client)}</p>${list(d.turns.filter((t) => t.propertyId === p.id))}</section>`,
          )
          .join("")
      );
    case "new":
      return (
        hero(
          "New turnover",
          "Use authorized footage of vacant rooms only. Include slow, steady views of each room.",
        ) +
        "<section>" +
        form(
          "turn",
          select("propertyId", "Property", d.properties, id) +
            field("due", "Due date", "date") +
            field("notes", "Walkthrough notes", "text", "", "") +
            files +
            (d.config.video
              ? `<div class="wide notice">MP4 · Up to 10 minutes total. TurnKey sends one still per second, notes and up to three reference photos to Cloudflare AI. Keep this tab open. The original file stays on your device. Extra photos are saved for manual review.</div><label class="wide"><input type="checkbox" name="narrate"> Include authorized narration in AI review (clips up to 256 MB)</label>`
              : '<p class="wide">Video AI is offline. Videos will only produce stills for manual review.</p>'),
          "Start inspection",
        ) +
        "</section>"
      );
    case "vendors":
      return (
        hero("Vendors", "Assign one lead vendor to each approved scope.") +
        "<section>" +
        form(
          "vendor",
          field("name", "Name") +
            field("email", "Email", "email") +
            field("trade", "Trade"),
          "Add vendor",
        ) +
        '</section><div class="grid">' +
        d.vendors
          .map(
            (v) =>
              `<article><small>${esc(v.trade)}</small><h2>${esc(v.name)}</h2>${esc(v.email)}</article>`,
          )
          .join("") +
        "</div>" +
        dispatchUI(d)
      );
    case "billing":
      return billing();
    case "turn":
      return turn(d.turns.find((t) => t.id === id));
    default:
      return dashboard();
  }
}
function portal(t) {
  if (role === "bill")
    return (
      hero("Invoice " + id.slice(0, 8), t.description, btn("print", "Print")) +
      `<section><h2>${usd(t.amount)}</h2>${t.paid ? "Paid" : t.online ? btn("pay", "Pay by card", "", "") : esc(t.instructions || "Contact your operator for payment instructions.")}</section>`
    );
  return (
    hero(t.name, t.address + " · Due " + t.due, btn("print", "Print")) +
    '<span class="badge">' +
    esc(t.status) +
    "</span>" +
    report(t) +
    proof(t) +
    (role === "owner" && t.status === "Awaiting approval"
      ? "<section>" +
        form(
          "decision",
          field("name", "Your full name") +
            field("note", "Comments", "text", "", "") +
            '<label>Decision<select name="choice" required><option value="">Choose…</option><option value="yes">Approve scope and total</option><option value="no">Request changes</option></select></label>',
          "Submit decision",
        ) +
        "</section>"
      : "") +
    (role === "vendor" && t.status === "Assigned"
      ? "<section>" +
        form("proof", files, "Submit completion evidence") +
        "</section>"
      : "")
  );
}
async function render() {
  dialog.close();
  [route, id, role, key] = location.hash.slice(1).split("/");
  header.innerHTML = brand;
  main.innerHTML = "<p>Loading…</p>";
  try {
    const q = new URLSearchParams(location.search);
    if (q.has("subscribe")) {
      main.innerHTML = await subscriptionPortal(api);
      return;
    }
    if (route === "inbox") {
      const v = await api("inbox", { id, key: role });
      main.innerHTML =
        hero(
          v.name,
          "Open assignments · Refresh to check for new work",
          btn("reload", "Refresh"),
        ) +
        (v.jobs.length
          ? v.jobs
              .map(
                (j) =>
                  `<section><h2>${esc(j.name)}</h2><p>Due ${esc(j.due)}</p><a class="button" href="#share/${j.id}/vendor/${j.key}">Review assignment</a></section>`,
              )
              .join("")
          : empty("No open assignments."));
      return;
    }
    if (route === "tour") {
      showTour();
      return;
    }
    if (q.has("paid")) {
      await api("paid", { id: q.get("paid"), session: q.get("session_id") });
      main.innerHTML = hero(
        "Payment received",
        "Thank you. You can close this window.",
      );
      return;
    }
    if (route === "share")
      main.innerHTML = portal(await api("share", { role, key }));
    else {
      d = await api("state");
      header.innerHTML += `<nav>${Object.entries({
        desk: "Overview",
        properties: "Properties",
        vendors: "Vendors",
        billing: "Billing",
      })
        .map(
          ([x, label]) =>
            `<a class="${(route || "desk") === x ? "active" : ""}" href="#${x}">${label}</a>`,
        )
        .join("")}</nav>${btn("logout", "Sign out")}`;
      main.innerHTML = page();
      if (route === "twin") mountTwin($("#twin"), d, id, api, render);
      if (!route || route === "desk")
        main.insertAdjacentHTML(
          "beforeend",
          btn("maintenance", "Retry dispatch and sync CRM"),
        );
    }
    for (const img of main.querySelectorAll("[data-image]")) {
      if (!img.isConnected) break;
      const { image } = await api(route === "share" ? "photo" : "image", {
        role,
        key,
        image: img.dataset.image,
      });
      img.src = image;
      img.parentNode.href = image;
      img.parentNode.onclick = (e) => {
        e.preventDefault();
        dialog.innerHTML =
          '<div class="stack"><img class="zoom" alt="Inspection detail">' +
          btn("close", "Close") +
          "</div>";
        $("dialog img").src = image;
        dialog.showModal();
      };
    }
  } catch (e) {
    if (e.status === 503 && !route) {
      main.innerHTML =
        hero(
          "Collective TurnKey",
          "Property inspections, owner approvals and vendor coordination.",
        ) +
        '<section><h2>Explore a property in 3D</h2><p>Open a furnished rental example and edit the floor plan. The operator workspace is awaiting configuration.</p><a class="button" href="#tour">Explore 3D example</a></section>';
      return;
    }
    main.innerHTML =
      e.status === 401
        ? '<section class="login"><strong>Collective TurnKey</strong><h1>Operator sign in</h1>' +
          form(
            "login",
            field("password", "Workspace password", "password") +
              (location.hostname === "collective-turnkey.vercel.app"
                ? '<details class="wide"><summary>First operator sign-in</summary><p>Choose a password of at least 12 characters above and enter the one-time setup code from your private database.</p>' +
                  field(
                    "code",
                    "Setup code",
                    "password",
                    "",
                    "autocomplete=off",
                  ) +
                  "</details>"
                : ""),
            "Sign in",
          ) +
          '<p><a href="#tour">Explore the 3D example</a></p></section>'
        : '<p class="error">' + esc(e.message) + "</p>";
  }
}
async function run(button, fn) {
  if (button.disabled) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Working…";
  try {
    await fn();
  } catch (e) {
    alertBox(e.message);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target,
    a = f.dataset.form;
  run(e.submitter, async () => {
    const b = Object.fromEntries(new FormData(f));
    if (!a) return;
    if (a.startsWith("sub")) return subAction(a, b, api, render);
    if (a.startsWith("dispatch")) return dispatchAction(a, b, api, render);
    delete b.media;
    if (f.elements.media) {
      const frames = [];
      const movies = [];
      for (const file of f.elements.media.files) {
        if (a === "turn" && d.config.video && isMovie(file)) movies.push(file);
        else frames.push(...(await capture(file)));
      }
      if (movies.length > 10) throw Error("Use up to 10 clips per inspection.");
      if (frames.length > (a === "property" ? 12 : 24))
        throw Error("Too many frames. Select fewer files.");
      if (a === "proof") {
        if (!frames.length) throw Error("Select completion photos.");
        for (const [i, image] of frames.entries())
          await api("proof", {
            role,
            key,
            image,
            done: i === frames.length - 1,
          });
        return render();
      }
      b.images = [];
      for (const image of frames)
        b.images.push((await api("upload", { image })).id);
      if (movies.length) {
        b.videos = [];
        let limit = 600;
        for (const [index, file] of movies.entries()) {
          const video = await review(file, {
            b,
            api,
            narrate: b.narrate === "on",
            limit,
            progress: (part) => {
              e.submitter.textContent =
                "Reviewing clip " +
                (index + 1) +
                " / " +
                movies.length +
                " · " +
                part;
            },
          });
          b.videos.push(video);
          limit -= video.duration;
        }
      }
    }
    if (a === "scope") {
      b.items = [...f.querySelectorAll("article")].map((x) =>
        Object.fromEntries(
          [...x.querySelectorAll("input")].map((i) => [
            i.name,
            i.type === "number" ? Number(i.value) : i.value,
          ]),
        ),
      );
    }
    if (a === "invoice") b.amount = Number(b.amount);
    if (a === "decision")
      Object.assign(b, { role, key, approve: b.choice === "yes" });
    const result = await api(a, b);
    if (a === "turn") location.hash = "turn/" + result.id;
    else await render();
  });
});
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const { action: a, arg } = el.dataset;
  if (a === "reload") return render();
  if (a === "inboxLink") {
    const v = d.vendors.find((v) => v.id === arg);
    return prompt(
      "Private link for " +
        v.name +
        " only. Expires " +
        new Date(v.automatic.until).toLocaleDateString(),
      location.origin + "/#inbox/" + arg + "/" + v.automatic.inbox,
    );
  }
  if (a === "close") return dialog.close();
  if (a === "print") return print();
  if (a === "add") return $("#lines").insertAdjacentHTML("beforeend", line());
  if (a === "remove") return el.closest("article").remove();
  run(el, async () => {
    if (a === "sheet") {
      const { image } = await api("image", { image: arg });
      dialog.innerHTML =
        '<div class="stack"><img class="zoom" alt="Timestamped video frames">' +
        btn("close", "Close") +
        "</div>";
      $("dialog img").src = image;
      dialog.showModal();
      return;
    }
    if (a === "maintenance") {
      const result = await api(a, {});
      await render();
      alertBox(
        "Email attempts: " +
          result.sent +
          (result.configured ? ". CRM synced." : ". CRM not configured."),
      );
      return;
    }
    if (a.startsWith("sub")) return subAction(a, { arg }, api, render);
    if (a.startsWith("dispatch"))
      return dispatchAction(a, { arg }, api, render);
    if (a === "settle") {
      const receipt = prompt(
        "Confirm funds received by entering the external payment reference. Do not enter card details.",
      );
      if (receipt) {
        await api("settle", { id: arg, receipt });
        await render();
      }
      return;
    }
    if (a === "pay") {
      location.assign((await api(a, { role, key })).url);
      return;
    }
    if (["link", "notify", "renew", "revoke"].includes(a)) {
      const [target, r] = arg.split("/");
      if (a !== "link" && !confirm(el.textContent + " for " + r + "?")) return;
      const x = await api(a, { id: target, role: r });
      if (a === "notify") return alertBox("Email accepted for delivery.");
      if (a === "link") {
        dialog.innerHTML = `<div class="stack"><h2>Private ${r} link</h2><p>Anyone with this link has access. Share only with the intended recipient.</p><input readonly value="${esc(x.link)}"><a target="_blank" rel="noopener" href="${esc(x.link)}">Preview</a>${btn("copy", "Copy link")}${btn("close", "Close")}</div>`;
        return dialog.showModal();
      }
    } else if (a === "copy") {
      await navigator.clipboard.writeText($("dialog input").value);
      return dialog.close();
    } else {
      if (
        a === "ready" &&
        !confirm("I verified the completed work and confirm readiness.")
      )
        return;
      if (
        a === "inspect" &&
        !confirm(
          "Send images and notes to Gemini? This replaces unsaved findings.",
        )
      )
        return;
      await api(a, {});
      if (a === "logout") {
        d = null;
        location.replace("/");
        return;
      }
    }
    await render();
  });
});
window.addEventListener("hashchange", render);
render();

function showTour() {
  const p = {
    id: "example",
    name: "Short North apartment",
    address: "Illustrative two-bedroom layout · Columbus, OH",
    twin: JSON.parse(sessionStorage.getItem("tour-layout") || "null"),
  };
  if (!p.twin)
    p.twin = {
      rooms: [
        ["Living room", 0, 0, 16, 15],
        ["Kitchen", 16, 0, 11, 15],
        ["Bedroom", 0, 15, 11, 12],
        ["Bath", 11, 15, 6, 12],
        ["Guest room", 17, 15, 10, 12],
      ].map(([name, x, z, w, l]) => ({
        name,
        x,
        z,
        w,
        l,
        h: 9,
        level: 0,
        measured: false,
      })),
    };
  const tour = {
    example: true,
    properties: [p],
    turns: [
      {
        id: "example",
        status: "Inspection",
        due: "Example",
        propertyId: p.id,
        images: [],
        items: [
          {
            room: "Kitchen",
            item: "Cabinet handle",
            description: "Tighten loose cabinet handle",
            price: 25,
            trade: "Maintenance",
          },
        ],
      },
    ],
  };
  main.innerHTML =
    '<p class="notice">Example property · Changes stay in this tab. Do not enter customer data.</p><div id="twin"></div>';
  mountTwin(
    $("#twin"),
    tour,
    p.id,
    async (a, b) => {
      if (a === "twin")
        sessionStorage.setItem("tour-layout", JSON.stringify(b.twin));
    },
    showTour,
  );
  for (const link of main.querySelectorAll("a")) {
    if (link.hash === "#properties") {
      link.href = "/";
      link.textContent = "Exit example";
    } else link.remove();
  }
}
