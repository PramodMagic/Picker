/* Pick List Picker - frontend (vanilla JS, koi build step nahi) */
"use strict";
const $app = document.getElementById("app");
const S = { token: null, user: null, config: { warehouses: [], types: [], imageLinks: [] }, view: "login", timer: null };
try { S.token = localStorage.getItem("pl_token"); } catch (e) {}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s == null ? "" : s).trim().toUpperCase();
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const fmtDate = (d) => { const [y, m, dd] = d.split("-"); return `${dd}-${m}-${y}`; };
const IST = (t) => (t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }) : "");

async function api(action, body) {
  let r;
  try {
    r = await fetch("/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}) },
      body: JSON.stringify(body || {}),
    });
  } catch (e) { throw new Error("Internet / server se connect nahi ho paya"); }
  let j = {};
  try { j = await r.json(); } catch (e) {}
  if (r.status === 401 && action !== "login") { logout(true); throw new Error(j.error || "Dobara login karo"); }
  if (!r.ok) { const e = new Error(j.error || "Kuch gadbad hui"); e.status = r.status; throw e; }
  return j;
}

let toastT;
function toast(msg, kind) {
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const d = document.createElement("div");
  d.className = "toast " + (kind || "");
  d.textContent = msg;
  document.body.appendChild(d);
  clearTimeout(toastT);
  toastT = setTimeout(() => d.remove(), kind === "bad" ? 3800 : 2200);
}
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
function beep(ok) {
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = ok ? 880 : 220; o.type = ok ? "sine" : "square";
    g.gain.value = 0.08; o.connect(g); g.connect(c.destination); o.start();
    setTimeout(() => { o.stop(); c.close(); }, ok ? 120 : 350);
  } catch (e) {}
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) {
    const ta = document.createElement("textarea"); ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (x) {} ta.remove();
  }
  toast("Copy ho gaya: " + t, "good");
}

function topbar(title, back) {
  return `<div class="top">${back ? `<button class="back" data-act="back" aria-label="Back">←</button>` : ""}<h1>${esc(title)}</h1>
  ${S.user ? `<span class="who">${esc(S.user.name)}</span><button class="tbtn" data-act="logout">Logout</button>` : ""}</div>`;
}

function clearTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }
function logout(silent) {
  Scan.stop(); clearTimer();
  S.token = null; S.user = null; store.del("pl_token");
  S.view = "login"; render();
  if (silent) toast("Session khatam, dobara login karo", "bad");
}

/* ================= Scanner (galat scan se bachav) ================= */
const Scan = {
  inst: null, cand: null, n: 0, lastT: 0, mute: 0, onCode: null, torch: null,
  // EAN/UPC ka checksum: kata-fata barcode se galat number aaye to reject
  checksumOk(text, fmt) {
    if (!/EAN|UPC/i.test(fmt || "")) return true;
    if (!/^\d+$/.test(text) || ![8, 12, 13, 14].includes(text.length)) return false;
    const d = text.split("").map(Number), chk = d.pop();
    let s = 0;
    d.reverse().forEach((x, i) => (s += x * (i % 2 === 0 ? 3 : 1)));
    return (10 - (s % 10)) % 10 === chk;
  },
  async start(elId, onCode) {
    await this.stop();
    if (!window.Html5Qrcode) throw new Error("Scanner load nahi hua (internet check karo). Manual dal sakte ho.");
    const F = window.Html5QrcodeSupportedFormats;
    this.onCode = onCode; this.cand = null; this.n = 0;
    this.inst = new Html5Qrcode(elId, {
      formatsToSupport: [F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.ITF, F.QR_CODE, F.DATA_MATRIX],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false,
    });
    await this.inst.start(
      { facingMode: "environment" },
      { fps: 12, qrbox: (w, h) => ({ width: Math.floor(w * 0.92), height: Math.floor(Math.min(h * 0.7, 170)) }) },
      (text, res) => this.handle(text, res),
      () => {}
    );
    try { await this.inst.applyVideoConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
    try {
      const t = this.inst.getRunningTrackCameraCapabilities().torchFeature();
      this.torch = t && t.isSupported() ? t : null;
    } catch (e) { this.torch = null; }
  },
  handle(text, res) {
    const now = Date.now();
    if (now < this.mute) return;
    text = String(text || "").trim();
    if (!text) return;
    const fmt = res && res.result && res.result.format && res.result.format.formatName;
    if (!this.checksumOk(text, fmt)) return; // kharab/adhoora read ignore
    // Ek hi value lagatar 2 baar padhi jaye tabhi maanenge
    if (text === this.cand && now - this.lastT < 1500) this.n++; else { this.cand = text; this.n = 1; }
    this.lastT = now;
    if (this.n >= 2) { this.n = 0; this.cand = null; this.mute = now + 1300; this.onCode && this.onCode(text); }
  },
  pause(ms) { this.mute = Date.now() + (ms || 1e9); },
  resume(ms) { this.cand = null; this.n = 0; this.mute = Date.now() + (ms || 400); },
  async toggleTorch() { if (this.torch) { try { await this.torch.apply(!this.torch.value()); } catch (e) {} } },
  async stop() {
    const i = this.inst; this.inst = null; this.torch = null;
    if (i) { try { await i.stop(); } catch (e) {} try { i.clear(); } catch (e) {} }
  },
};

/* ================= Render router ================= */
function render() {
  if (!S.user) { S.view = "login"; return viewLogin(); }
  if (S.view === "bins") return viewBins();
  if (S.view === "pick") return viewPick();
  if (S.user.role === "admin") return viewAdmin();
  return viewHome();
}
function go(view, extra) { Scan.stop(); clearTimer(); S.view = view; Object.assign(S, extra || {}); render(); window.scrollTo(0, 0); }

/* ================= Login ================= */
function viewLogin() {
  $app.innerHTML = `${topbar("Pick List Picker")}
  <main><div class="card" style="margin-top:30px">
    <h2>Login</h2>
    <label>User ID</label><input id="lid" autocapitalize="none" autocomplete="username" autocorrect="off">
    <label>Password</label><input id="lpw" type="password" autocomplete="current-password">
    <div id="lerr"></div>
    <button class="btn block" style="margin-top:16px" data-act="login">Login</button>
  </div></main>`;
  const enter = (e) => { if (e.key === "Enter") act.login(); };
  document.getElementById("lid").addEventListener("keydown", enter);
  document.getElementById("lpw").addEventListener("keydown", enter);
}
async function boot() {
  if (!S.token) return render();
  try { const r = await api("me"); S.user = r.user; S.config = r.config; } catch (e) { S.token = null; }
  render();
}

/* ================= Picker home ================= */
function allowedWarehouses() {
  const mine = S.user.warehouses || [];
  return mine.length ? mine : S.config.warehouses;
}
async function viewHome() {
  const whs = allowedWarehouses();
  let wh = S.wh || store.get("pl_wh");
  if (!whs.includes(wh)) wh = whs[0] || "";
  S.wh = wh;
  $app.innerHTML = `${topbar("Pick Lists")}<main>
    <div class="card"><label style="margin-top:0">Warehouse</label>
    <select id="whsel">${whs.map((w) => `<option ${w === wh ? "selected" : ""}>${esc(w)}</option>`).join("") || "<option value=''>(koi warehouse nahi)</option>"}</select></div>
    <div id="lists"><p class="muted center">Load ho raha hai…</p></div></main>`;
  document.getElementById("whsel").onchange = (e) => { S.wh = e.target.value; store.set("pl_wh", S.wh); viewHome(); };
  if (!wh) { document.getElementById("lists").innerHTML = `<p class="muted center">Abhi koi warehouse nahi hai. Admin se pick list upload karwao.</p>`; return; }
  try {
    const { lists } = await api("lists", { warehouse: wh });
    const open = lists.filter((l) => l.status !== "completed"), done = lists.filter((l) => l.status === "completed");
    const card = (l) => `<button class="item" data-act="openlist" data-id="${l.id}">
      <div class="t"><span>${esc(l.type)}</span><span class="chip ${l.status === "completed" ? "done" : "partial"}">${l.status === "completed" ? "Complete" : "Open"}</span></div>
      <div class="muted">${fmtDate(l.date)} · ${l.bins} bins · ${l.totalUnits} units</div>
      <div class="s"><div class="bar"><i style="width:${pct(l.pickedUnits, l.totalUnits)}%"></i></div>
      <div class="muted" style="margin-top:4px">${l.pickedUnits}/${l.totalUnits} picked · ${l.doneBins}/${l.bins} bins close</div></div></button>`;
    document.getElementById("lists").innerHTML =
      (open.length ? `<h2>Pick list chuno</h2>${open.map(card).join("")}` : `<p class="muted center">Is warehouse ki koi open pick list nahi hai.</p>`) +
      (done.length ? `<h2 style="margin-top:22px">Complete ho chuki</h2>${done.map(card).join("")}` : "");
  } catch (e) { document.getElementById("lists").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}

/* ================= Bins (pick list ke andar) ================= */
async function viewBins(keep) {
  const isAdmin = S.user.role === "admin";
  if (!keep) {
    $app.innerHTML = `${topbar("Bins", true)}<main><p class="muted center">Load ho raha hai…</p></main>`;
    clearTimer();
    S.timer = setInterval(() => viewBins(true), 15000);
  }
  let d;
  try { d = await api("list", { id: S.listId }); } catch (e) {
    if (!keep) $app.innerHTML = `${topbar("Bins", true)}<main><div class="err">${esc(e.message)}</div></main>`;
    return;
  }
  if (S.view !== "bins") return;
  S.cur = d;
  const L = d.list, filter = S.binFilter || "pending";
  const bins = d.bins.filter((b) => (filter === "all" ? true : filter === "done" ? b.state === "done" : b.state !== "done"));
  const pendingBins = d.bins.filter((b) => b.state !== "done").length;
  const keepFocus = document.activeElement && document.activeElement.id === "binman";
  $app.innerHTML = `${topbar(L.type, true)}<main>
    <div class="card">
      <div class="row"><div><b>${esc(L.warehouse)}</b><div class="muted">${fmtDate(L.date)}</div></div>
      <span class="chip auto ${L.status === "completed" ? "done" : "partial"}">${L.status === "completed" ? "Complete ✓" : "Open"}</span></div>
      <div class="bar" style="margin-top:10px"><i style="width:${pct(L.pickedUnits, L.totalUnits)}%"></i></div>
      <div class="muted" style="margin-top:4px">${L.pickedUnits}/${L.totalUnits} units · ${L.doneBins}/${d.bins.length} bins close</div>
    </div>
    ${L.status === "completed" ? `<div class="card center"><div class="big-ok">🎉</div><b>Pura pick ho gaya. Pick list auto-complete ho gayi.</b></div>` : ""}
    ${!isAdmin && L.status !== "completed" ? `<div class="card"><button class="btn block" data-act="scanbin">📷 Bin scan karo</button>
      <div class="row" style="margin-top:10px"><input id="binman" placeholder="Ya bin ka naam type karo" autocapitalize="characters" autocomplete="off"><button class="btn ghost auto" data-act="binmanual">Kholo</button></div></div>` : ""}
    <div class="stats"><div class="stat"><b>${pendingBins}</b><span>Bin baaki</span></div><div class="stat"><b>${L.doneBins}</b><span>Bin close</span></div><div class="stat"><b>${L.totalUnits - L.pickedUnits}</b><span>Units baaki</span></div></div>
    <div class="tabs">${[["pending", "Pending"], ["done", "Close ho gaye"], ["all", "Sab"]].map(([k, t]) => `<button class="tab ${filter === k ? "on" : ""}" data-act="binfilter" data-f="${k}">${t}</button>`).join("")}</div>
    <div class="bins">${bins.map((b) => {
      const cls = b.state === "done" ? "done" : b.busy && !b.mine ? "busy" : b.state === "partial" ? "partial" : "";
      const chip = b.state === "done" ? `<span class="chip done">Close ✓</span>` : b.busy && !b.mine ? `<span class="chip busy">${b.holder ? esc(b.holder) + " pick kar raha hai" : "Koi pick kar raha hai"}</span>` : b.state === "partial" ? `<span class="chip partial">Adhura${b.mine ? " (aapka)" : ""}</span>` : `<span class="chip pending">Pending</span>`;
      return `<button class="bin ${cls}" data-act="${isAdmin ? "noop" : "openbin"}" data-bin="${esc(b.name)}"><b>${esc(b.name)}</b><div class="m">${b.pickedUnits}/${b.units} units · ${b.doneLines}/${b.lines} items</div>${chip}</button>`;
    }).join("") || `<p class="muted">Is filter mein koi bin nahi.</p>`}</div>
    ${isAdmin ? `<div class="row" style="margin-top:16px"><button class="btn line" data-act="listreport" data-id="${L.id}">⬇ Is list ka report</button><button class="btn bad auto" data-act="listdelete" data-id="${L.id}">Delete</button></div>` : ""}
  </main>`;
  const bm = document.getElementById("binman");
  if (bm) { bm.addEventListener("keydown", (e) => { if (e.key === "Enter") act.binmanual(); }); if (keepFocus) bm.focus(); }
}

function binScanSheet() {
  const bg = document.createElement("div");
  bg.className = "sheet-bg"; bg.id = "binsheet";
  bg.innerHTML = `<div class="sheet"><h3>Bin ka barcode scan karo</h3><p class="muted" style="margin:0 0 10px">Bin ke label par camera lagao</p>
    <div class="scanbox"><div id="reader"></div><div class="scanhint" id="shint">Camera chalu ho raha hai…</div></div>
    <div class="row"><button class="btn line" data-act="torch">🔦 Torch</button><button class="btn line" data-act="closebinsheet">Band karo</button></div></div>`;
  document.body.appendChild(bg);
  Scan.start("reader", (code) => {
    const b = S.cur.bins.find((x) => norm(x.name) === norm(code));
    if (!b) { buzz([120, 60, 120]); beep(false); toast(`"${code}" is pick list ka bin nahi hai`, "bad"); return; }
    if (b.state === "done") { buzz(200); toast(`Bin ${b.name} pehle se close hai`, "bad"); return; }
    beep(true); buzz(60); closeBinSheet(); openBin(b.name);
  }).then(() => { const h = document.getElementById("shint"); if (h) h.textContent = "Barcode ko frame mein rakho"; })
    .catch((e) => { const h = document.getElementById("shint"); if (h) h.textContent = "Camera nahi chala: " + (e.message || e) + " — bin ka naam type karo."; });
}
function closeBinSheet() { Scan.stop(); const s = document.getElementById("binsheet"); if (s) s.remove(); }

async function openBin(name) {
  try {
    const d = await api("bin-open", { id: S.listId, bin: name });
    startPick(d);
  } catch (e) { toast(e.message, "bad"); buzz([100, 50, 100]); viewBins(true); }
}

/* ================= Pick screen ================= */
function startPick(d) {
  const order = d.lines.filter((l) => l.picked < l.qty && !l.short).map((l) => l.i);
  S.P = { d, lines: d.lines, order, binDone: !order.length, listDone: false, manual: false };
  S.view = "pick"; clearTimer(); render(); window.scrollTo(0, 0);
}
const curLine = () => S.P.lines[S.P.order[0]];

function viewPick() {
  const P = S.P, d = P.d;
  $app.innerHTML = `${topbar("Bin " + d.bin.name, true)}<main id="pickmain">
    <div class="muted" style="margin-bottom:8px">${esc(d.list.type)} · ${esc(d.list.warehouse)} · ${fmtDate(d.list.date)}</div>
    <div id="scanwrap" class="scanbox" style="${P.binDone ? "display:none" : ""}"><div id="reader"></div><div class="scanhint" id="shint">Camera chalu ho raha hai…</div></div>
    <div id="card"></div><div id="queue"></div></main>`;
  renderCard();
  if (!P.binDone) startItemScanner();
}

function startItemScanner() {
  Scan.start("reader", (code) => onItemCode(code, "scan"))
    .then(() => { const h = document.getElementById("shint"); if (h) h.textContent = "Product ka barcode scan karo"; })
    .catch((e) => {
      const h = document.getElementById("shint"); if (h) h.textContent = "Camera nahi chala — neeche manual dalo";
      S.P.manual = true; renderCard();
    });
}

function renderCard() {
  const P = S.P, card = document.getElementById("card"), q = document.getElementById("queue");
  if (!card) return;
  if (P.binDone) {
    const sw = document.getElementById("scanwrap"); if (sw) sw.style.display = "none";
    card.innerHTML = `<div class="card center"><div class="big-ok">✅</div><h3 style="margin:6px 0">Bin ${esc(P.d.bin.name)} close ho gaya</h3>
      ${P.listDone ? `<p><b>🎉 Pura pick ho gaya! Pick list auto-complete ho gayi.</b></p>` : `<p class="muted">Ab agla bin scan karo.</p>`}
      <button class="btn block" data-act="backbins">Bins par wapas jao</button></div>`;
    q.innerHTML = ""; return;
  }
  const L = curLine(), total = P.lines.length, doneN = total - P.order.length;
  const remaining = L.qty - L.picked;
  card.innerHTML = `<div class="card">
    <div class="row"><span class="muted">Item ${doneN + 1} / ${total}</span><span class="muted" style="text-align:right">${P.order.length} baaki</span></div>
    <div class="bar" style="margin:6px 0 12px"><i style="width:${pct(doneN, total)}%"></i></div>
    <div class="row" style="align-items:flex-start"><div><div class="muted" style="font-size:12px">SKU (copy kar sakte ho)</div>
      <div class="sku" id="skutext">${esc(L.sku)}</div></div>
      <button class="btn ghost sm auto" data-act="copy" data-t="${esc(L.sku)}">Copy</button></div>
    ${L.name ? `<div class="pname">${esc(L.name)}</div>` : ""}
    <div style="margin:10px 0 2px">${(S.config.imageLinks || []).map((x) => `<a class="btn line sm" style="text-decoration:none;margin:0 6px 6px 0" target="_blank" rel="noopener" href="${esc(x.url.replace("{sku}", encodeURIComponent(L.sku)))}">🖼 ${esc(x.label)}</a>`).join("")}</div>
    <div class="qty">${remaining} <small>${L.picked ? `baaki (${L.picked}/${L.qty} ho chuka)` : "qty uthao"}</small></div>
    ${P.manual ? `<div class="row" style="margin-top:14px"><input id="mancode" placeholder="SKU / barcode type karo" autocapitalize="characters" autocomplete="off" autocorrect="off"><button class="btn auto" data-act="manualgo">Check</button></div>` :
      `<button class="btn line block" style="margin-top:14px" data-act="showmanual">Scan nahi ho raha? Manual dalo</button>`}
    <div class="row" style="margin-top:10px"><button class="btn line sm" data-act="torch">🔦 Torch</button>
      ${P.order.length > 1 ? `<button class="btn line sm" data-act="skip">Skip (baad mein)</button>` : ""}
      <button class="btn line sm" data-act="short" style="color:var(--bad)">Nahi mila</button></div>
  </div>`;
  q.innerHTML = `<h2>Is bin ke items</h2><div class="queue card">${P.lines.map((l) => {
    const isDone = l.picked >= l.qty || l.short;
    return `<div class="${isDone ? "d" : ""}"><span>${esc(l.sku)}${l.short ? " (short)" : ""}</span><span>${Math.min(l.picked, l.qty)}/${l.qty}</span></div>`;
  }).join("")}</div>`;
  const mc = document.getElementById("mancode");
  if (mc) mc.addEventListener("keydown", (e) => { if (e.key === "Enter") act.manualgo(); });
}

function onItemCode(code, method) {
  if (document.getElementById("confirmsheet")) return;
  const L = curLine(); if (!L) return;
  const c = norm(code);
  if (c === norm(L.sku) || (L.barcode && c === norm(L.barcode))) {
    beep(true); buzz(60);
    Scan.pause();
    openConfirm(code, method);
  } else {
    // Galat product - kabhi accept nahi
    beep(false); buzz([150, 70, 150]);
    toast(`❌ Galat product: ${code}\nChahiye: ${L.sku}`, "bad");
    const m = document.getElementById("pickmain"); if (m) { m.classList.remove("flash-bad"); void m.offsetWidth; m.classList.add("flash-bad"); }
  }
}

function openConfirm(code, method) {
  const L = curLine(), remaining = L.qty - L.picked;
  let n = remaining;
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const bg = document.createElement("div");
  bg.className = "sheet-bg"; bg.id = "confirmsheet";
  bg.innerHTML = `<div class="sheet"><h3>✅ Sahi product mila</h3>
    <div class="sku" style="user-select:none;font-size:22px">${esc(L.sku)}</div>${L.name ? `<div class="pname">${esc(L.name)}</div>` : ""}
    <p class="muted" style="margin:10px 0 0">Kitni qty uthayi? (chahiye: ${remaining})</p>
    <div class="stepper"><button data-act="qminus">−</button><b id="qn">${n}</b><button data-act="qplus">+</button></div>
    <div class="row"><button class="btn line" data-act="cancelconfirm">Cancel</button><button class="btn ok" id="okbtn" data-act="okpick">OK, pick kiya</button></div></div>`;
  document.body.appendChild(bg);
  S.confirm = { n, max: remaining, code, method };
}

async function doPick() {
  const c = S.confirm, L = curLine(), P = S.P;
  const btn = document.getElementById("okbtn"); if (btn) btn.disabled = true;
  try {
    const r = await api("pick", { id: P.d.list.id, idx: P.d.bin.idx, i: L.i, qty: c.n, code: c.code, method: c.method });
    L.picked += c.n;
    if (L.picked >= L.qty) P.order.shift();
    document.getElementById("confirmsheet").remove(); S.confirm = null;
    toast("Pick ho gaya ✓", "good");
    if (r.binDone) { P.binDone = true; P.listDone = r.listDone; Scan.stop(); buzz([60, 40, 60]); }
    else Scan.resume(900);
    renderCard();
  } catch (e) {
    if (btn) btn.disabled = false;
    toast(e.message, "bad"); buzz([150, 70, 150]);
    if (e.status === 423 || e.status === 409) { document.getElementById("confirmsheet")?.remove(); S.confirm = null; go("bins"); }
  }
}

async function leavePick() {
  const P = S.P;
  Scan.stop();
  if (P && !P.binDone) { try { await api("bin-release", { id: P.d.list.id, idx: P.d.bin.idx }); } catch (e) {} }
  S.P = null; S.binFilter = "pending";
  go("bins");
}

/* ================= Admin ================= */
async function viewAdmin() {
  const t = S.tab || "lists";
  $app.innerHTML = `${topbar("Admin")}<main class="wide">
    <div class="tabs">${[["lists", "Pick Lists"], ["users", "Users"], ["settings", "Settings"], ["report", "Report"]].map(([k, n]) => `<button class="tab ${t === k ? "on" : ""}" data-act="admintab" data-t="${k}">${n}</button>`).join("")}</div>
    <div id="atab"><p class="muted center">Load ho raha hai…</p></div></main>`;
  try {
    if (t === "lists") await tabLists();
    else if (t === "users") await tabUsers();
    else if (t === "settings") tabSettings();
    else tabReport();
  } catch (e) { document.getElementById("atab").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}

const U = { rows: null, map: {}, fname: "" };
function guessCols(header) {
  const find = (re, ex) => header.findIndex((h, i) => re.test(String(h)) && !(ex || []).includes(i));
  const m = {};
  m.barcode = find(/barcode|ean|upc|gtin/i);
  m.bin = find(/bin|location|\bloc\b|rack|shelf/i);
  m.qty = find(/qty|quantity|units|pcs|pieces/i);
  m.sku = find(/sku|item\s*code|article|product\s*id|\bcode\b/i, [m.barcode]);
  m.name = find(/name|title|desc|product/i, [m.sku, m.barcode, m.bin, m.qty]);
  return m;
}
function parseCSV(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function readFile(f) {
  if (window.XLSX) {
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
  }
  if (/\.csv$/i.test(f.name)) return parseCSV(await f.text());
  throw new Error("Excel reader load nahi hua (internet check karo) ya CSV file do");
}

async function tabLists() {
  const { lists } = await api("lists", {});
  const cfg = S.config;
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const mapSel = (k, label, optional) => `<div><label>${label}${optional ? " (optional)" : ""}</label><select data-map="${k}">${optional ? `<option value="-1">— nahi —</option>` : ""}${(U.rows ? U.rows[0] : []).map((h, i) => `<option value="${i}" ${U.map[k] === i ? "selected" : ""}>${esc(h || "Column " + (i + 1))}</option>`).join("")}</select></div>`;
  document.getElementById("atab").innerHTML = `
  <div class="card"><h2>Nayi pick list upload karo</h2>
    <div class="row"><div><label>Date</label><input type="date" id="udate" value="${today}"></div>
    <div><label>Pick list type</label><select id="utype">${cfg.types.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div></div>
    <label>Warehouse</label><input id="uwh" list="whlist" placeholder="Warehouse ka naam" value="${esc(store.get("pl_uwh") || cfg.warehouses[0] || "")}">
    <datalist id="whlist">${cfg.warehouses.map((w) => `<option value="${esc(w)}">`).join("")}</datalist>
    <label>Excel / CSV file</label><input type="file" id="ufile" accept=".xlsx,.xls,.csv">
    ${U.rows ? `<p class="muted">${esc(U.fname)} — ${U.rows.length - 1} rows mili. Columns check karo:</p>
      <div class="row">${mapSel("bin", "Bin")}${mapSel("sku", "SKU")}${mapSel("qty", "Qty")}</div>
      <div class="row">${mapSel("name", "Product name", 1)}${mapSel("barcode", "Barcode", 1)}</div>
      <div class="tablewrap" style="margin-top:10px"><table><tr>${U.rows[0].map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${U.rows.slice(1, 5).map((r) => `<tr>${U.rows[0].map((_, i) => `<td>${esc(r[i])}</td>`).join("")}</tr>`).join("")}</table></div>
      <button class="btn block" style="margin-top:14px" data-act="uploadlist">Upload karo</button>` : ""}
    <div id="uerr"></div></div>
  <h2>Sabhi pick lists</h2>
  ${lists.map((l) => `<button class="item" data-act="openlist" data-id="${l.id}"><div class="t"><span>${esc(l.type)} · ${esc(l.warehouse)}</span><span class="chip ${l.status === "completed" ? "done" : "partial"}">${l.status === "completed" ? "Complete" : "Open"}</span></div>
    <div class="muted">${fmtDate(l.date)} · ${l.pickedUnits}/${l.totalUnits} units · ${l.doneBins}/${l.bins} bins close</div>
    <div class="s"><div class="bar"><i style="width:${pct(l.pickedUnits, l.totalUnits)}%"></i></div></div></button>`).join("") || `<p class="muted">Abhi koi pick list nahi.</p>`}`;
  const f = document.getElementById("ufile");
  f.onchange = async () => {
    const file = f.files[0]; if (!file) return;
    try {
      const rows = (await readFile(file)).filter((r) => r.some((c) => String(c).trim()));
      if (rows.length < 2) throw new Error("File mein data nahi mila");
      U.rows = rows; U.fname = file.name; U.map = guessCols(rows[0]);
      const keep = { d: document.getElementById("udate").value, t: document.getElementById("utype").value, w: document.getElementById("uwh").value };
      await tabLists();
      document.getElementById("udate").value = keep.d; document.getElementById("utype").value = keep.t; document.getElementById("uwh").value = keep.w;
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
  document.querySelectorAll("[data-map]").forEach((s) => (s.onchange = () => (U.map[s.dataset.map] = parseInt(s.value, 10))));
}

async function tabUsers() {
  const { users } = await api("users");
  S.usersCache = users;
  const whs = S.config.warehouses;
  document.getElementById("atab").innerHTML = `
  <div class="card"><h2 id="uftitle">Naya user banao</h2>
    <div class="row"><div><label>User ID</label><input id="u_id" autocapitalize="none" placeholder="jaise ram01"></div><div><label>Naam</label><input id="u_name"></div></div>
    <label>Password (edit karte time khaali chhodo to purana rahega)</label><input id="u_pw" type="text" autocomplete="off">
    <label>Kaun si warehouse dikhe (kuch na chuno = sab)</label>
    <div>${whs.map((w) => `<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 12px 4px 0;color:var(--ink)"><input type="checkbox" class="u_wh" value="${esc(w)}" style="width:auto"> ${esc(w)}</label>`).join("") || `<span class="muted">Pehle pick list upload ya Settings mein warehouse jodo</span>`}</div>
    <div class="row" style="margin-top:12px"><button class="btn" data-act="usersave">Save</button><button class="btn line" data-act="userclear">Naya form</button></div><div id="uerr"></div></div>
  <h2>Users</h2>
  ${users.map((u) => `<div class="item" style="cursor:default"><div class="t"><span>${esc(u.name)} <span class="muted">(${esc(u.id)})</span></span><span class="chip ${u.active ? "done" : "pending"}">${u.active ? "Active" : "Band"}</span></div>
    <div class="muted">${u.role === "admin" ? "Admin" : "Picker"}${u.warehouses.length ? " · " + esc(u.warehouses.join(", ")) : " · sab warehouse"}</div>
    <div class="row" style="margin-top:8px"><button class="btn line sm" data-act="useredit" data-id="${esc(u.id)}">Edit</button><button class="btn line sm" data-act="usertoggle" data-id="${esc(u.id)}">${u.active ? "Band karo" : "Chalu karo"}</button><button class="btn line sm" style="color:var(--bad)" data-act="userdel" data-id="${esc(u.id)}">Delete</button></div></div>`).join("") || `<p class="muted">Abhi koi picker user nahi.</p>`}`;
}

function tabSettings() {
  const c = S.config;
  document.getElementById("atab").innerHTML = `<div class="card"><h2>Settings</h2>
    <label>Warehouses (ek line mein ek)</label><textarea id="s_wh" rows="4" style="width:100%;padding:10px;border:1.5px solid var(--line);border-radius:11px;font:inherit">${esc(c.warehouses.join("\n"))}</textarea>
    <label>Pick list types (dropdown mein dikhenge)</label><textarea id="s_ty" rows="4" style="width:100%;padding:10px;border:1.5px solid var(--line);border-radius:11px;font:inherit">${esc(c.types.join("\n"))}</textarea>
    <label>Product image links — format: Naam | link  (link mein {sku} zaroor likho)</label>
    <textarea id="s_im" rows="4" style="width:100%;padding:10px;border:1.5px solid var(--line);border-radius:11px;font:inherit">${esc((c.imageLinks || []).map((x) => x.label + " | " + x.url).join("\n"))}</textarea>
    <p class="muted">Example: Shopperr | https://shopperr.in/search?q={sku}</p>
    <button class="btn block" data-act="savesettings">Save</button><div id="uerr"></div></div>`;
}

function tabReport() {
  document.getElementById("atab").innerHTML = `<div class="card"><h2>Report (ek hi Excel)</h2>
    <p class="muted" style="margin-top:0">Har bin / SKU ki line: kitna chahiye, kitna pick hua, kitna baaki, kisne kiya, kab kiya.</p>
    <div class="row"><div><label>Date se</label><input type="date" id="r_from"></div><div><label>Date tak</label><input type="date" id="r_to"></div></div>
    <label>Warehouse</label><select id="r_wh"><option value="">Sab</option>${S.config.warehouses.map((w) => `<option>${esc(w)}</option>`).join("")}</select>
    <button class="btn block" style="margin-top:14px" data-act="dlreport">⬇ Report download karo</button><div id="uerr"></div><div id="rsum"></div></div>`;
}

async function downloadReport(filter, nameHint) {
  const { rows } = await api("report", filter);
  if (!rows.length) { toast("Is filter mein koi data nahi", "bad"); return null; }
  const head = ["Date", "Pick List", "Warehouse", "List Status", "Bin", "SKU", "Product", "Required Qty", "Picked Qty", "Pending Qty", "Short Qty", "Status", "Picked By", "Picked At (IST)", "Method"];
  const data = rows.map((r) => [fmtDate(r.date), r.type, r.warehouse, r.listStatus, r.bin, r.sku, r.name, r.required, r.picked, r.pending, r.shortQty, r.status, r.by, IST(r.at), r.method]);
  const fname = `pick-report-${nameHint || new Date().toISOString().slice(0, 10)}`;
  if (window.XLSX) {
    const ws = XLSX.utils.aoa_to_sheet([head, ...data]);
    ws["!cols"] = head.map((h, i) => ({ wch: [11, 16, 14, 11, 10, 20, 28, 9, 9, 9, 9, 9, 12, 20, 9][i] }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Pick Report");
    XLSX.writeFile(wb, fname + ".xlsx");
  } else {
    const csv = [head, ...data].map((r) => r.map((c) => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = fname + ".csv"; a.click();
  }
  return rows;
}

/* ================= Actions (click delegation) ================= */
const act = {
  noop() {},
  async login() {
    const id = document.getElementById("lid").value, password = document.getElementById("lpw").value;
    try {
      const r = await api("login", { id, password });
      S.token = r.token; S.user = r.user; store.set("pl_token", r.token);
      const m = await api("me"); S.config = m.config; S.view = "home"; render();
    } catch (e) { document.getElementById("lerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  logout() { logout(); },
  back() {
    if (S.view === "pick") return leavePick();
    if (S.view === "bins") { S.binFilter = "pending"; return go("home"); }
  },
  openlist(el) { S.binFilter = "pending"; go("bins", { listId: el.dataset.id }); },
  binfilter(el) { S.binFilter = el.dataset.f; viewBins(true); },
  scanbin() { binScanSheet(); },
  closebinsheet() { closeBinSheet(); },
  openbin(el) { openBin(el.dataset.bin); },
  binmanual() { const v = document.getElementById("binman").value.trim(); if (!v) return toast("Bin ka naam dalo", "bad"); openBin(v); },
  copy(el) { copyText(el.dataset.t); },
  torch() { Scan.toggleTorch(); },
  showmanual() { S.P.manual = true; renderCard(); const m = document.getElementById("mancode"); if (m) m.focus(); },
  manualgo() { const m = document.getElementById("mancode"); const v = m.value.trim(); if (!v) return toast("SKU / barcode dalo", "bad"); m.value = ""; onItemCode(v, "manual"); },
  skip() { const P = S.P; P.order.push(P.order.shift()); renderCard(); },
  short() {
    const L = curLine();
    const bg = document.createElement("div"); bg.className = "sheet-bg"; bg.id = "shortsheet";
    bg.innerHTML = `<div class="sheet"><h3>Item nahi mila?</h3><p>${esc(L.sku)} ko <b>short</b> mark karoge. Admin report mein dikhega ki ye pick nahi hua.</p>
      <div class="row"><button class="btn line" data-act="cancelshort">Cancel</button><button class="btn bad" data-act="okshort">Haan, short mark karo</button></div></div>`;
    document.body.appendChild(bg);
  },
  cancelshort() { document.getElementById("shortsheet").remove(); },
  async okshort() {
    const P = S.P, L = curLine();
    try {
      const r = await api("short", { id: P.d.list.id, idx: P.d.bin.idx, i: L.i });
      L.short = true; P.order.shift();
      document.getElementById("shortsheet").remove();
      if (r.binDone) { P.binDone = true; P.listDone = r.listDone; Scan.stop(); }
      renderCard();
    } catch (e) { toast(e.message, "bad"); }
  },
  qminus() { const c = S.confirm; if (c.n > 1) c.n--; document.getElementById("qn").textContent = c.n; },
  qplus() { const c = S.confirm; if (c.n < c.max) c.n++; document.getElementById("qn").textContent = c.n; },
  cancelconfirm() { document.getElementById("confirmsheet").remove(); S.confirm = null; Scan.resume(1200); },
  okpick() { doPick(); },
  backbins() { S.P = null; S.binFilter = "pending"; go("bins"); },
  /* admin */
  admintab(el) { S.tab = el.dataset.t; viewAdmin(); },
  async uploadlist() {
    const g = (k) => U.map[k], rows = U.rows.slice(1);
    if ([g("bin"), g("sku"), g("qty")].some((x) => x == null || x < 0)) return (document.getElementById("uerr").innerHTML = `<div class="err">Bin, SKU aur Qty columns chuno</div>`);
    const get = (r, k) => (g(k) >= 0 ? r[g(k)] : "");
    const payload = {
      date: document.getElementById("udate").value, type: document.getElementById("utype").value, warehouse: document.getElementById("uwh").value.trim(),
      rows: rows.map((r) => ({ bin: get(r, "bin"), sku: get(r, "sku"), qty: get(r, "qty"), name: get(r, "name"), barcode: get(r, "barcode") })),
    };
    try {
      store.set("pl_uwh", payload.warehouse);
      const r = await api("list-create", payload);
      U.rows = null; U.map = {};
      const m = await api("me"); S.config = m.config;
      toast(`Upload ho gaya: ${r.bins} bins, ${r.lines} items, ${r.units} units${r.skipped ? " (" + r.skipped + " rows chhodi)" : ""}`, "good");
      viewAdmin();
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  async listdelete(el) {
    if (!confirm("Ye pick list aur uska pick data hamesha ke liye delete ho jayega. Pakka?")) return;
    try { await api("list-delete", { id: el.dataset.id }); toast("Delete ho gayi", "good"); S.tab = "lists"; go("home"); } catch (e) { toast(e.message, "bad"); }
  },
  async listreport(el) { try { const l = S.cur.list; await downloadReport({ ids: [el.dataset.id] }, `${l.warehouse}-${l.date}`.replace(/\s+/g, "_")); } catch (e) { toast(e.message, "bad"); } },
  async usersave() {
    const v = (id) => document.getElementById(id).value;
    try {
      await api("user-save", { id: v("u_id"), name: v("u_name"), password: v("u_pw"), active: S.editActive !== false, warehouses: [...document.querySelectorAll(".u_wh:checked")].map((x) => x.value) });
      S.editActive = true; toast("User save ho gaya", "good"); tabUsers();
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  userclear() { S.editActive = true; tabUsers(); },
  useredit(el) {
    const u = S.usersCache.find((x) => x.id === el.dataset.id);
    document.getElementById("u_id").value = u.id; document.getElementById("u_name").value = u.name; document.getElementById("u_pw").value = "";
    document.querySelectorAll(".u_wh").forEach((c) => (c.checked = u.warehouses.includes(c.value)));
    S.editActive = u.active; document.getElementById("uftitle").textContent = "User edit: " + u.id; window.scrollTo(0, 0);
  },
  async usertoggle(el) {
    const u = S.usersCache.find((x) => x.id === el.dataset.id);
    try { await api("user-save", { ...u, active: !u.active }); tabUsers(); } catch (e) { toast(e.message, "bad"); }
  },
  async userdel(el) { if (!confirm("User delete karna hai?")) return; try { await api("user-delete", { id: el.dataset.id }); tabUsers(); } catch (e) { toast(e.message, "bad"); } },
  async savesettings() {
    const lines = (id) => document.getElementById(id).value.split("\n").map((x) => x.trim()).filter(Boolean);
    try {
      const r = await api("config-set", {
        warehouses: lines("s_wh"), types: lines("s_ty"),
        imageLinks: lines("s_im").map((l) => { const i = l.indexOf("|"); return { label: l.slice(0, i).trim(), url: l.slice(i + 1).trim() }; }).filter((x) => x.label && x.url),
      });
      S.config = r; toast("Settings save ho gayi", "good");
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  async dlreport() {
    const v = (id) => document.getElementById(id).value;
    try {
      const rows = await downloadReport({ from: v("r_from") || undefined, to: v("r_to") || undefined, warehouse: v("r_wh") || undefined });
      if (rows) {
        const req = rows.reduce((a, r) => a + r.required, 0), pk = rows.reduce((a, r) => a + r.picked, 0), sh = rows.reduce((a, r) => a + r.shortQty, 0);
        document.getElementById("rsum").innerHTML = `<div class="stats" style="margin-top:14px"><div class="stat"><b>${req}</b><span>Chahiye</span></div><div class="stat"><b>${pk}</b><span>Pick hua</span></div><div class="stat"><b>${req - pk - sh}</b><span>Baaki</span></div></div>${sh ? `<p class="muted">Short (nahi mila): ${sh}</p>` : ""}`;
      }
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
};
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (el && act[el.dataset.act]) { e.preventDefault(); act[el.dataset.act](el, e); }
});

boot();
