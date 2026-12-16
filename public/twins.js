const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const button = (id, text, kind = "secondary") =>
  `<button type="button" class="${kind}" data-tk="${id}">${text}</button>`;
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const room = (name, x, z, level = 1) => ({
  name,
  x,
  z,
  level,
  w: 12,
  l: 10,
  h: 9,
  measured: false,
});
const match = (s) => s.trim().toLowerCase();
export function mountTwin(host, d, propertyId, api, render) {
  const container = document.createElement("div");
  host.replaceChildren(container);
  const p = d.properties.find((x) => x.id === propertyId);
  if (!p) {
    container.textContent = "Property unavailable.";
    return;
  }
  const history = d.turns
    .filter((t) => t.propertyId === propertyId)
    .reverse()
    .flatMap((t) => t.items.map((f) => ({ t, f })));
  const findings = (r) =>
    history.filter((x) => match(x.f.room) === match(r.name));
  const names = [
    ...new Map(history.map(({ f }) => [match(f.room), f.room])).values(),
  ].slice(0, 80);
  const initial = names.length
    ? names
    : ["Living room", "Kitchen", "Bedroom", "Bathroom"];
  const columns = Math.ceil(Math.sqrt(initial.length));
  let rooms =
    p.twin?.rooms.map((r) => ({ ...r })) ||
    initial.map((n, i) =>
      room(n, (i % columns) * 12, Math.floor(i / columns) * 10),
    );
  let current = rooms[0],
    yaw = 0.55,
    elev = 0.78,
    zoom = 1,
    dx = 0,
    dy = 0,
    wire = false,
    drag,
    pick = [];
  const fields = [
    ["level", "Floor", -5, 100],
    ["h", "Height", 1, 100],
    ["x", "East offset", -2000, 2000],
    ["z", "South offset", -2000, 2000],
    ["w", "Width", 1, 500],
    ["l", "Length", 1, 500],
  ];
  container.innerHTML = `<div class="hero"><div><small>PROPERTY MODEL</small><h1>${esc(p.name)}</h1><p>${esc(p.address)}</p></div><a href="#properties">All properties</a></div>
 <div class="tk-model"><div><div class="tk-view"><div class="tk-bar"><select aria-label="Visible floor" id="tk-level"></select>${button("plan", "Plan") + button("home", "3D reset") + button("wire", "Full height")}<output></output></div>
 <canvas tabindex="0" aria-label="3D floor model. Use arrows to orbit, plus and minus to zoom. Select rooms with the room list."></canvas>
 <div class="tk-bar">${button("out", "−") + button("in", "+")}<small>Drag to orbit · Shift-drag to pan · Tap to select</small></div></div>
 <div role="status"></div></div>
 <section class="tk-card"><div class="row"><select id="tk-select" aria-label="Select room"></select>${button("add", "Add room")}</div>
 <div class="tk-fields"><label class="wide">Room name<input maxlength="100" required data-field="name"></label>
 ${fields.map(([k, label, min, max]) => `<label>${label}<input type="number" required min="${min}" max="${max}" step="${k === "level" ? 1 : "any"}" data-field="${k}"></label>`).join("")}</div>
 <small>Feet from a common origin. Use exact room names to match inspection findings.</small>
 <label class="tk-check"><input type="checkbox" data-field="measured">Dimensions verified on site</label>
 <div class="row">${button("save", "Save model", "") + button("delete", "Remove", "danger")}</div>
 </section></div><section id="tk-work"></section><dialog class="tk-pop"></dialog>`;
  const $ = (s) => container.querySelector(s),
    canvas = $("canvas"),
    ctx = canvas.getContext("2d");
  const message = (x) => ($("[role=status]").textContent = x);
  const here = () => rooms.filter((r) => r.level === current.level);
  const inputs = [...container.querySelectorAll("[data-field]")];
  const check = () => inputs.every((i) => i.reportValidity());
  function show() {
    $("#tk-select").innerHTML = rooms
      .map(
        (r, i) =>
          `<option value="${i}" ${r === current ? "selected" : ""}>${esc(r.name)}</option>`,
      )
      .join("");
    $("#tk-level").innerHTML = [...new Set(rooms.map((r) => r.level))]
      .sort((a, b) => a - b)
      .map(
        (l) =>
          `<option value="${l}" ${l === current.level ? "selected" : ""}>Floor ${l}</option>`,
      )
      .join("");
    for (const i of inputs) {
      const k = i.dataset.field;
      if (k === "measured") i.checked = current.measured;
      else i.value = current[k];
    }
    const found = findings(current);
    const missing = names.filter(
      (n) => !rooms.some((r) => match(r.name) === match(n)),
    );
    $("#tk-work").innerHTML =
      `<small>INSPECTION HISTORY</small><h2>${esc(current.name)} · ${found.length} findings</h2>${found.map(({ t, f }, i) => `<div class="tk-work"><div class="row"><b>${esc(f.item)}</b><span class="badge">${esc(t.status)}</span>${d.example ? "" : `<a href="#turn/${encodeURIComponent(t.id)}">Due ${esc(t.due)}</a>`}${t.images[f.evidence - 1] ? button("photo" + i, "View frame " + f.evidence) : ""}</div><p>${esc(f.description)}</p></div>`).join("") || "<p>No linked findings yet.</p>"}${missing.length ? "<p>Unmapped rooms · " + esc(missing.join(", ")) + "</p>" : ""}`;
    draw();
  }
  function draw() {
    const W = canvas.clientWidth,
      H = canvas.clientHeight,
      s = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * s;
    canvas.height = H * s;
    ctx.scale(s, s);
    const set = here(),
      c = Math.cos(yaw),
      sn = Math.sin(yaw),
      sin = Math.sin(elev),
      cos = Math.cos(elev);
    const project = (x, z, h = 0) => [
      x * c - z * sn,
      (x * sn + z * c) * sin - h * cos,
    ];
    const corners = (r, h = 0) =>
      [
        [r.x, r.z],
        [r.x + r.w, r.z],
        [r.x + r.w, r.z + r.l],
        [r.x, r.z + r.l],
      ].map(([x, z]) => project(x, z, h));
    const height = (r) => (wire ? r.h : Math.min(2.35, r.h));
    const all = set.flatMap((r) => [
      ...corners(r, -0.55),
      ...corners(r, height(r)),
    ]);
    const span = (i) => {
      const values = all.map((x) => x[i]);
      return [Math.min(...values), Math.max(...values)];
    };
    const [left, right] = span(0),
      [top, bottom] = span(1);
    const scale =
      Math.min((W - 46) / (right - left), (H - 50) / (bottom - top)) * zoom;
    const ox = (W - (left + right) * scale) / 2 + dx,
      oy = (H - (top + bottom) * scale) / 2 + dy;
    const path = (points, fill, stroke, width = 1) => {
      ctx.beginPath();
      points.forEach(([x, y], i) =>
        ctx[i ? "lineTo" : "moveTo"](ox + x * scale, oy + y * scale),
      );
      if (fill) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    };
    const depth = (r) => (r.x + r.w / 2) * sn + (r.z + r.l / 2) * c;
    set.sort((a, b) => depth(a) - depth(b));
    const face = (a, b, i) => [a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]];
    pick = [];
    for (const r of set) {
      const foot = corners(r, -0.55),
        floor = corners(r),
        edge = corners(r, height(r)),
        sel = r === current;
      const active = findings(r).filter(({ t }) => t.status !== "Ready").length;
      const base = sel ? "#00d9b5" : active ? "#f2c46c" : "#91a8c9";
      for (let i = 0; i < 4; i++)
        path(face(foot, floor, i), "#1d354e", "#0a1d31");
      path(floor, sel ? "#17555c" : active ? "#514837" : "#273e56", "#87a1b3");
      for (let k = 2; k < r.w; k += 2)
        path(
          [project(r.x + k, r.z), project(r.x + k, r.z + r.l)],
          null,
          "#d7f9ff18",
        );
      for (let k = 2; k < r.l; k += 2)
        path(
          [project(r.x, r.z + k), project(r.x + r.w, r.z + k)],
          null,
          "#d7f9ff18",
        );
      for (const i of [c > 0 ? 0 : 2, sn > 0 ? 3 : 1]) {
        const wall = face(floor, edge, i);
        path(wall, base + (wire ? "30" : "68"), base + "c0");
        path([wall[2], wall[3]], null, base, 2);
      }
      if (sel) path([...floor, floor[0]], null, base, 2);
      const [px, py] = project(r.x + r.w / 2, r.z + r.l / 2),
        x = ox + px * scale,
        y = oy + py * scale;
      pick.push({ r, x, y, base, active });
    }
    for (const { r, x, y, base, active } of pick) {
      if (r !== current && Math.min(r.w, r.l) * scale < 74) continue;
      const label = r.name.slice(0, 18) + (active ? " · " + active : "");
      ctx.font = "600 12px Arial";
      ctx.textAlign = "center";
      const w = ctx.measureText(label).width;
      ctx.fillStyle = "#091425e8";
      ctx.fillRect(x - w / 2 - 8, y - 13, w + 16, 26);
      ctx.fillStyle = base;
      ctx.fillText(label, x, y + 4);
    }
    $("output").textContent =
      Math.round(set.reduce((n, r) => n + r.w * r.l, 0)) +
      " ft² · " +
      set.filter((r) => !r.measured).length +
      " unverified";
    $("[data-tk=wire]").setAttribute("aria-pressed", String(wire));
    canvas.onclick = (e) => {
      if (drag?.moved || !check()) return;
      const x = (e.offsetX - ox) / scale,
        z = (e.offsetY - oy) / scale / sin;
      const a = x * c + z * sn,
        b = z * c - x * sn;
      const r = set.find(
        (t) => a >= t.x && a <= t.x + t.w && b >= t.z && b <= t.z + t.l,
      );
      if (r) {
        current = r;
        show();
      }
    };
  }
  const reset = () => {
    zoom = 1;
    dx = dy = 0;
    yaw = 0.55;
    elev = 0.78;
    wire = false;
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, dx, dy, yaw, elev, pan: e.shiftKey };
  };
  canvas.onpointermove = (e) => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y;
    if (Math.abs(x) + Math.abs(y) > 3) drag.moved = true;
    if (!drag.moved) return;
    if (drag.pan) {
      dx = drag.dx + x;
      dy = drag.dy + y;
    } else {
      yaw = drag.yaw + x * 0.009;
      elev = clamp(drag.elev + y * 0.008, 0.19, Math.PI / 2);
    }
    draw();
  };
  function magnify(n) {
    zoom = clamp(zoom * n, 0.5, 5);
    draw();
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(e.deltaY < 0 ? 1.1 : 0.91);
  };
  canvas.onkeydown = (e) => {
    if (
      ![
        "ArrowRight",
        "ArrowLeft",
        "ArrowUp",
        "ArrowDown",
        "+",
        "-",
        "=",
      ].includes(e.key)
    )
      return;
    e.preventDefault();
    if (e.key === "ArrowRight") yaw += 0.16;
    else if (e.key === "ArrowLeft") yaw -= 0.16;
    else if (e.key === "ArrowUp" || e.key === "ArrowDown")
      elev = clamp(
        elev + (e.key === "ArrowUp" ? 0.14 : -0.14),
        0.19,
        Math.PI / 2,
      );
    else magnify(e.key === "-" ? 0.8 : 1.25);
    draw();
  };
  $("#tk-select").onchange = (e) => {
    if (!check()) {
      e.target.value = rooms.indexOf(current);
      return;
    }
    current = rooms[+e.target.value];
    reset();
    show();
  };
  $("#tk-level").onchange = (e) => {
    if (!check()) {
      e.target.value = current.level;
      return;
    }
    current = rooms.find((r) => r.level === +e.target.value);
    reset();
    show();
  };
  for (const i of inputs)
    i.oninput = () => {
      if (!i.validity.valid) return;
      const k = i.dataset.field;
      current[k] =
        k === "measured" ? i.checked : k === "name" ? i.value : +i.value;
      if (k !== "measured" && k !== "name") {
        current.measured = false;
        $("[data-field=measured]").checked = false;
      }
      message("Unsaved changes");
      draw();
    };
  for (const i of inputs)
    i.onchange = () => {
      if (i.validity.valid) show();
    };
  container.addEventListener("click", async (e) => {
    const target = e.target.closest("[data-tk]");
    if (!target) return;
    const action = target.dataset.tk;
    if (action === "home") reset();
    if (action === "plan") {
      reset();
      yaw = 0;
      elev = Math.PI / 2;
    }
    if (action === "wire") wire = !wire;
    if (action === "out") magnify(0.8);
    if (action === "in") magnify(1.25);
    if (action === "close") $("dialog").close();
    if (action === "delete") {
      if (rooms.length === 1) return message("Keep one room in the model.");
      if (
        !confirm(
          "Remove this room from the model? The inspection history remains.",
        )
      )
        return;
      rooms = rooms.filter((r) => r !== current);
      current = rooms[0];
      reset();
      show();
      message("Unsaved changes");
    }
    if (action === "add" && check()) {
      if (rooms.length >= 80) return message("Maximum 80 rooms.");
      current = room(
        "Room " + (rooms.length + 1),
        Math.min(2000, Math.max(...here().map((r) => r.x + r.w))),
        0,
        current.level,
      );
      rooms.push(current);
      reset();
      show();
      message("Unsaved changes");
      $("[data-field=name]").select();
    }
    try {
      if (action.startsWith("photo")) {
        const { t, f } = findings(current)[Number(action.slice(5))];
        const result = await api("image", { image: t.images[f.evidence - 1] });
        const dialog = $("dialog");
        dialog.innerHTML =
          '<img alt="Inspection evidence">' + button("close", "Close");
        dialog.querySelector("img").src = result.image;
        dialog.showModal();
      }
      if (action === "save" && check()) {
        target.disabled = true;
        await api("twin", { propertyId, twin: { rooms } });
        if (container.isConnected) await render();
      }
    } catch (error) {
      message(error.message);
    } finally {
      target.disabled = false;
    }
    draw();
  });
  const observer = new ResizeObserver(() => {
    if (!canvas.isConnected) observer.disconnect();
    else draw();
  });
  observer.observe(canvas);
  message(
    p.twin
      ? "Gold counts show open findings. Teal marks the selected room."
      : "Draft layout · Room positions and dimensions are examples. Enter actual measurements before use.",
  );
  show();
}
