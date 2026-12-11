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
// Remark ka badge: har alag remark ka apna rang, taaki picking ke time hi material alag-alag source ke hisaab se sort ho jaye
const remarkColor = (t) => { let x = 0; for (const c of String(t)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
const remarkBadge = (t, big) => t ? `<span class="remark" style="--h:${remarkColor(norm(t))};${big ? "font-size:15px;padding:5px 12px" : ""}">${esc(t)}</span>` : "";
// Picker ne jo remark select kiya wo har screen par filter ki tarah lagta hai (admin par nahi)
const rkSend = () => (!S.user || S.user.role === "admin" || !S.rk || S.rk === "__ALL__" ? undefined : S.rk);
const rkShow = () => (rkSend() ? S.rkName || "" : "");
const plNo = (r) => "PL" + String(r.date).replace(/-/g, "") + "-" + String(r.id).slice(-4).toUpperCase();
const fmtCreated = (t) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const fmtDate = (d) => { const [y, m, dd] = d.split("-"); return `${dd}-${m}-${y}`; };
const IST = (t) => (t ? new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }) : "");

/* Bhaari libraries sirf zarurat par load hoti hain (page jaldi khulta hai) */
const LIBS = { qr: "https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js", xlsx: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js" };
const _libP = {};
function loadLib(k) {
  if (!_libP[k]) _libP[k] = new Promise((res, rej) => { const el = document.createElement("script"); el.src = LIBS[k]; el.onload = res; el.onerror = () => { delete _libP[k]; rej(new Error("Could not load " + k)); }; document.head.appendChild(el); });
  return _libP[k];
}
// Top par patli progress line: har request par turant feedback
let _inflight = 0;
function progress(on) {
  const n = document.getElementById("nprog"); if (!n) return;
  _inflight = Math.max(0, _inflight + (on ? 1 : -1));
  n.className = _inflight ? "on" : "";
}

async function api(action, body) {
  if (action !== "image") progress(true);
  try { return await api2(action, body); } finally { if (action !== "image") progress(false); }
}
async function api2(action, body) {
  let r;
  try {
    r = await fetch("/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: "Bearer " + S.token } : {}) },
      body: JSON.stringify(body || {}),
    });
  } catch (e) { throw new Error("Could not connect to the server. Check your internet."); }
  let j = {};
  try { j = await r.json(); } catch (e) {}
  if (r.status === 401 && action !== "login") { logout(true); throw new Error(j.error || "Please log in again"); }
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
  toast("Copied: " + t, "good");
}


/* ================= Icons ================= */
const IC = {
  back: '<polyline points="15 18 9 12 15 6"/>', left: '<polyline points="15 18 9 12 15 6"/>', right: '<polyline points="9 18 15 12 9 6"/>',
  camera: '<path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  skip: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>',
  scan: '<path d="M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M16 21h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3"/><line x1="7" y1="12" x2="17" y2="12"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  box: '<path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.77 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
};
const ic = (n, sz) => `<svg class="ic" width="${sz || 20}" height="${sz || 20}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ""}</svg>`;

/* ================= Photo gallery (swipe / arrows / dots / thumbs) ================= */
// urls: product ki saari photos. o.big = fullscreen viewer, o.thumbs = neeche chhoti photos, o.start = pehli photo ka number, o.onTap(i)
function galleryEl(urls, o) {
  o = o || {};
  const g = document.createElement("div");
  g.className = "gal";
  g.innerHTML = `<div class="gal-track" tabindex="0" role="group" aria-label="Product photos"></div><span class="gal-count"></span>
    <button class="gal-nav prev" aria-label="Previous photo">${ic("left", 22)}</button><button class="gal-nav next" aria-label="Next photo">${ic("right", 22)}</button><div class="gal-dots"></div>${o.thumbs ? `<div class="gal-thumbs"></div>` : ""}`;
  const track = g.querySelector(".gal-track"), cnt = g.querySelector(".gal-count"), dots = g.querySelector(".gal-dots"), thumbs = g.querySelector(".gal-thumbs");
  const slides = []; // { s: slide, t: thumb }
  let cur = 0, raf = 0;
  const idx = () => Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / (track.clientWidth || 1))));
  function paint() {
    const n = slides.length;
    g.classList.toggle("multi", n > 1);
    cnt.style.display = n > 1 ? "" : "none"; dots.style.display = n > 1 ? "" : "none";
    if (thumbs) thumbs.style.display = n > 1 ? "" : "none";
    cnt.textContent = `${cur + 1} / ${n}`;
    dots.innerHTML = n > 1 ? slides.map((_, i) => `<i class="${i === cur ? "on" : ""}"></i>`).join("") : "";
    slides.forEach((x, i) => { if (x.t) x.t.classList.toggle("on", i === cur); });
    if (slides[cur] && slides[cur].t && thumbs) { try { slides[cur].t.scrollIntoView({ inline: "center", block: "nearest" }); } catch (e) {} }
  }
  function go(i, smooth) {
    i = Math.max(0, Math.min(slides.length - 1, i));
    track.scrollTo({ left: i * track.clientWidth, behavior: smooth === false ? "auto" : "smooth" });
    cur = i; paint();
  }
  function add(u) {
    const s = document.createElement("div"); s.className = "gal-slide skel";
    const img = new Image();
    img.alt = ""; img.referrerPolicy = "no-referrer"; img.decoding = "async"; img.draggable = false;
    const entry = { s, t: null };
    img.onload = () => s.classList.remove("skel");
    img.onerror = () => { // jo photo load na ho use hata do
      const i = slides.indexOf(entry); if (i < 0) return;
      s.remove(); if (entry.t) entry.t.remove(); slides.splice(i, 1);
      if (cur >= slides.length) cur = Math.max(0, slides.length - 1);
      if (!slides.length) g.dispatchEvent(new CustomEvent("empty")); else paint();
    };
    img.addEventListener("click", () => o.onTap && o.onTap(slides.indexOf(entry)));
    img.src = u; s.appendChild(img); track.appendChild(s);
    if (thumbs) {
      const b = document.createElement("button"); b.className = "gal-th"; b.type = "button"; b.setAttribute("aria-label", "Photo");
      const ti = new Image(); ti.src = u; ti.alt = ""; ti.referrerPolicy = "no-referrer"; b.appendChild(ti);
      b.onclick = () => go(slides.indexOf(entry)); thumbs.appendChild(b); entry.t = b;
    }
    slides.push(entry);
  }
  urls.forEach(add);
  track.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const i = idx(); if (i !== cur) { cur = i; paint(); } }); }, { passive: true });
  track.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { go(cur + 1); e.preventDefault(); } else if (e.key === "ArrowLeft") { go(cur - 1); e.preventDefault(); } });
  g.querySelector(".prev").onclick = (e) => { e.stopPropagation(); go(cur - 1); };
  g.querySelector(".next").onclick = (e) => { e.stopPropagation(); go(cur + 1); };
  g.go = go; g.count = () => slides.length; g.index = () => cur;
  paint();
  if (o.start) requestAnimationFrame(() => go(o.start, false));
  return g;
}

function topbar(title, back) {
  return `<div class="top">${back ? `<button class="back" data-act="back" aria-label="Back">${ic("back", 22)}</button>` : `<span class="brand">${ic("box", 18)}</span>`}<h1>${esc(title)}</h1>
  ${S.user ? `<span class="who">${esc(S.user.name)}</span><button class="tbtn" data-act="logout" aria-label="Logout">${ic("logout", 18)}<span class="lbl">Logout</span></button>` : ""}</div>`;
}

function clearTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }
function logout(silent) {
  Scan.stop(); clearTimer();
  S.token = null; S.user = null; store.del("pl_token");
  S.view = "login"; render();
  if (silent) toast("Session expired, please log in again", "bad");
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
  zoom: null,
  async start(elId, onCode) {
    await this.stop();
    try { await loadLib("qr"); } catch (e) {}
    if (!window.Html5Qrcode) throw new Error("Scanner did not load (check internet). You can type the code manually.");
    const F = window.Html5QrcodeSupportedFormats;
    this.onCode = onCode; this.cand = null; this.n = 0; this.zoom = null;
    const make = () => new Html5Qrcode(elId, {
      formatsToSupport: [F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.ITF, F.CODABAR, F.QR_CODE, F.DATA_MATRIX],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false,
    });
    // Bada scan area + HD camera + continuous autofocus = chhote/halke barcode bhi pakad mein aate hain
    const cfg = { fps: 15, disableFlip: true, qrbox: (w, h) => ({ width: Math.floor(w * 0.96), height: Math.floor(Math.max(110, h * 0.8)) }) };
    const onOk = (text, res) => this.handle(text, res);
    try {
      this.inst = make();
      await this.inst.start({ facingMode: "environment" },
        { ...cfg, videoConstraints: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ focusMode: "continuous" }] } }, onOk, () => {});
    } catch (e) {
      try { await this.inst.stop(); } catch (x) {}
      this.inst = make();
      await this.inst.start({ facingMode: "environment" }, cfg, onOk, () => {});
    }
    try { await this.inst.applyVideoConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
    try {
      const caps = this.inst.getRunningTrackCameraCapabilities();
      const t = caps.torchFeature(); this.torch = t && t.isSupported() ? t : null;
      const z = caps.zoomFeature(); this.zoom = z && z.isSupported() ? z : null;
    } catch (e) { this.torch = null; this.zoom = null; }
    this.mountZoom(elId);
  },
  mountZoom(elId) {
    const host = document.getElementById(elId) && document.getElementById(elId).parentNode;
    if (!host || !this.zoom) return;
    const old = host.querySelector(".zoombar"); if (old) old.remove();
    const z = this.zoom, bar = document.createElement("div");
    bar.className = "zoombar";
    bar.innerHTML = `<span>−</span><input type="range" min="${z.min()}" max="${z.max()}" step="${z.step() || 0.1}" value="${z.value() || z.min()}"><span>+</span>`;
    bar.querySelector("input").oninput = (e) => { try { z.apply(parseFloat(e.target.value)); } catch (x) {} };
    host.appendChild(bar);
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
    const i = this.inst; this.inst = null; this.torch = null; this.zoom = null;
    if (i) { try { await i.stop(); } catch (e) {} try { i.clear(); } catch (e) {} }
  },
};

/* ================= Render router ================= */
function render() {
  if (!S.user) { S.view = "login"; return viewLogin(); }
  if (S.view === "bins") return viewBins();
  if (S.view === "group") return viewGroup();
  if (S.view === "pick") return viewPick();
  if (S.user.role === "admin") return viewAdmin();
  return viewHome();
}
function go(view, extra) { Scan.stop(); clearTimer(); S.view = view; Object.assign(S, extra || {}); render(); window.scrollTo(0, 0); }

/* ================= Login ================= */
function viewLogin() {
  $app.innerHTML = `${topbar("Pick List Picker")}
  <main><div class="login"><div class="login-brand"><div class="logo">${ic("box", 34)}</div><h2>Pick List Picker</h2><p>Sign in to start picking</p></div>
  <div class="card">
    <label style="margin-top:0">User ID</label><input id="lid" autocapitalize="none" autocomplete="username" autocorrect="off">
    <label>Password</label><input id="lpw" type="password" autocomplete="current-password">
    <div id="lerr"></div>
    <button class="btn lg block" style="margin-top:18px" data-act="login">Login</button>
  </div></div></main>`;
  const enter = (e) => { if (e.key === "Enter") act.login(); };
  document.getElementById("lid").addEventListener("keydown", enter);
  document.getElementById("lpw").addEventListener("keydown", enter);
}
async function boot() {
  if (!S.token) return render();
  try { const r = await api("me"); S.user = r.user; S.config = r.config; } catch (e) { S.token = null; }
  render();
  // Phone khali ho tab chupke se zaroori library pehle se le aao (camera / Excel turant khule)
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  idle(() => { if (S.user) loadLib(S.user.role === "admin" ? "xlsx" : "qr").catch(() => {}); });
}

/* ================= Picker home ================= */
function allowedWarehouses() {
  const mine = S.user.warehouses || [];
  return mine.length ? mine : S.config.warehouses;
}
async function viewHome() {
  $app.innerHTML = `${topbar("Pick Lists")}<main><div id="whcard"></div><div id="lists"><p class="muted center">Loading…</p></div></main>`;
  let lists;
  try { lists = (await api("lists", {})).lists; }
  catch (e) { document.getElementById("lists").innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  // Sirf wahi warehouse dikhao jinki pick list hai; jinki open list hai wo pehle
  const info = {};
  lists.forEach((l) => { const w = (info[l.warehouse] = info[l.warehouse] || { open: 0 }); if (l.status !== "completed") w.open++; });
  // Settings ki saari warehouse bhi dikhao (jinki list abhi nahi hai unpar "no list")
  allowedWarehouses().forEach((w) => { if (!info[w]) info[w] = { open: 0 }; });
  const whs = Object.keys(info).sort((a, b) => (info[b].open > 0) - (info[a].open > 0) || a.localeCompare(b, undefined, { numeric: true }));
  if (!whs.length) { document.getElementById("lists").innerHTML = `<p class="muted center">No pick list yet. Ask the admin to upload one.</p>`; return; }
  let wh = S.wh || store.get("pl_wh");
  if (whs.length === 1) wh = whs[0];
  if (!whs.includes(wh)) wh = "";
  S.wh = wh;
  document.getElementById("whcard").innerHTML = `<div class="card"><label style="margin-top:0">Select your warehouse</label>
    <select id="whsel"><option value="" ${wh ? "" : "selected"}>— Select warehouse —</option>${whs.map((w) => `<option value="${esc(w)}" ${w === wh ? "selected" : ""}>${esc(w)} (${info[w].open ? info[w].open + " open" : "no open list"})</option>`).join("")}</select></div>`;
  document.getElementById("whsel").onchange = (e) => { S.wh = e.target.value; store.set("pl_wh", S.wh); show(); };
  const card = (l) => `<button class="item" data-act="openlist" data-id="${l.id}">
      <div class="t"><span>${esc(l.type)}</span><span class="chip ${l.status === "completed" ? "done" : "partial"}">${l.status === "completed" ? "Complete" : "Open"}</span></div>
      <div class="muted">${fmtDate(l.date)} · ${l.bins} bins · ${l.totalUnits} units</div>
      <div class="s"><div class="bar"><i style="width:${pct(l.pickedUnits, l.totalUnits)}%"></i></div>
      <div class="muted" style="margin-top:4px">${l.pickedUnits}/${l.totalUnits} picked · ${l.doneBins}/${l.bins} bins closed</div></div></button>`;
  function show() {
    if (!S.wh) { document.getElementById("lists").innerHTML = `<p class="muted center">Select your warehouse to see its pick lists.</p>`; return; }
    const mine = lists.filter((l) => l.warehouse === S.wh);
    const open = mine.filter((l) => l.status !== "completed"), done = mine.filter((l) => l.status === "completed");
    document.getElementById("lists").innerHTML =
      (open.length ? `<h2>Choose a pick list</h2>${open.map(card).join("")}` : `<p class="muted center">There is no open pick list for this warehouse.</p>`) +
      (done.length ? `<h2 style="margin-top:22px">Completed</h2>${done.map(card).join("")}` : "");
  }
  show();
}

/* ================= Admin: ek upload ki sab warehouse ===== */
async function viewGroup() {
  const r = (S.uprows || []).find((x) => x.id === S.groupId);
  if (!r) return go("home");
  $app.innerHTML = `${topbar(r.type, true)}<main><p class="muted center">Loading…</p></main>`;
  try {
    const { lists } = await api("lists", {});
    const mine = lists.filter((l) => r.ids.includes(l.id)).sort((a, b) => a.warehouse.localeCompare(b.warehouse, undefined, { numeric: true }));
    $app.innerHTML = `${topbar(r.type, true)}<main>
      <div class="card"><b>${esc(plNo(r))}</b> <span class="muted">· ${fmtDate(r.date)}</span>
        <div class="muted" style="margin-top:4px">${r.pickedUnits}/${r.units} units · ${r.doneBins}/${r.bins} bins closed</div>
        <div class="muted" style="font-size:12px">Uploaded by ${esc(r.uploadedBy)} · ${esc(fmtCreated(r.uploadedAt))}${r.fileName ? " · " + esc(r.fileName) : ""}</div>
        <div class="bar" style="margin-top:8px"><i style="width:${pct(r.pickedUnits, r.units)}%"></i></div></div>
      <h2>Warehouses in this upload</h2>
      ${mine.map((l) => `<button class="item" data-act="openlist" data-id="${l.id}"><div class="t"><span>${esc(l.warehouse)}</span><span class="chip ${l.status === "completed" ? "done" : "partial"}">${l.status === "completed" ? "Completed" : "Open"}</span></div>
        <div class="muted">${l.pickedUnits}/${l.totalUnits} units · ${l.doneBins}/${l.bins} bins closed</div><div class="s"><div class="bar"><i style="width:${pct(l.pickedUnits, l.totalUnits)}%"></i></div></div></button>`).join("")}
      <button class="btn bad block" style="margin-top:14px" data-act="groupdel" data-id="${r.id}">${ic("trash", 18)} Delete this whole upload</button></main>`;
  } catch (e) { $app.innerHTML = `${topbar(r.type, true)}<main><div class="err">${esc(e.message)}</div></main>`; }
}

/* ================= Bins (pick list ke andar) ================= */
// Bin dhoondhna: poora naam, ya aakhri characters (jaise E3C2), ya naam ka koi hissa. '-' aur space ignore.
const binKey = (x) => norm(x).replace(/[^A-Z0-9]/g, "");
function binMatches(t) {
  const q = binKey(t), open = ((S.cur && S.cur.bins) || []).filter((b) => b.state !== "done");
  if (!q) return open;
  const exact = open.filter((b) => binKey(b.name) === q);
  if (exact.length) return exact;
  const ends = open.filter((b) => binKey(b.name).endsWith(q));
  return ends.length ? ends : open.filter((b) => binKey(b.name).includes(q));
}
function binSelHtml(q) {
  const m = binMatches(q);
  return `<option value="">— ${q.trim() ? m.length + " match" + (m.length === 1 ? "" : "es") : "Select bin (" + m.length + " pending)"} —</option>` +
    m.map((b) => { const use = b.busy && !b.mine; return `<option value="${esc(b.name)}" ${use ? "disabled" : ""}>${esc(b.name)} · ${b.units - b.pickedUnits} units left${use ? " (in use)" : ""}</option>`; }).join("");
}

// Agle 3 bins jo pick karne hain: pehle jo user ne adhura chhoda, phir list ke order (alphabetical/serial) mein
function nextBinsHtml() {
  const avail = ((S.cur && S.cur.bins) || []).filter((b) => b.state !== "done" && !(b.busy && !b.mine));
  const nx = [...avail.filter((b) => b.mine), ...avail.filter((b) => !b.mine)].slice(0, 3);
  if (!nx.length) return "";
  return `<div class="card"><label style="margin-top:0">Next bins to pick</label>${nx.map((b, k) => `<button class="item" style="margin:0 0 8px;box-shadow:none;border:2px solid ${k === 0 ? "var(--pri)" : "var(--line)"}" data-act="openbin" data-bin="${esc(b.name)}">
    <div class="t"><span style="font-size:17px">${esc(b.name)}</span>${b.mine && b.state === "partial" ? `<span class="chip partial">Continue</span>` : k === 0 ? `<span class="chip done">Next ➜</span>` : b.state === "partial" ? `<span class="chip partial">Partial</span>` : ""}</div>
    <div class="muted">${b.units - b.pickedUnits} units left · ${b.lines - b.doneLines} items</div></button>`).join("")}</div>`;
}

// Search box ke neeche matching bins ki tappable list
function binResHtml(q) {
  if (!q.trim()) return "";
  const m = binMatches(q);
  if (!m.length) return `<p class="muted" style="margin:10px 0 0">No pending bin matches "${esc(q.trim())}"</p>`;
  const show = m.slice(0, 15);
  return `<div style="margin-top:10px">${show.map((b) => { const use = b.busy && !b.mine;
    return `<button class="item" style="margin-bottom:8px;${use ? "opacity:.55" : ""}" data-act="${use ? "noop" : "openbin"}" data-bin="${esc(b.name)}"><div class="t"><span>${esc(b.name)}</span>${use ? `<span class="chip busy">In use</span>` : b.state === "partial" ? `<span class="chip partial">Partial</span>` : ""}</div><div class="muted">${b.units - b.pickedUnits} units left · ${b.lines - b.doneLines} items</div></button>`; }).join("")}${m.length > show.length ? `<p class="muted" style="margin:0">+${m.length - show.length} more — type more characters</p>` : ""}</div>`;
}

async function viewBins(keep) {
  const isAdmin = S.user.role === "admin";
  if (!keep) {
    $app.innerHTML = `${topbar("Bins", true)}<main><p class="muted center">Loading…</p></main>`;
    clearTimer();
    S.timer = setInterval(() => viewBins(true), 15000);
  }
  let d;
  try {
    const rkNow = rkSend();
    const needRs = !isAdmin && (!keep || !S.rkAt || Date.now() - S.rkAt > 60000);
    // remarks aur list ek saath maango (pehle ek ke baad ek aate the)
    const [rs, d0] = await Promise.all([needRs ? api("remarks", { id: S.listId }).catch(() => null) : null, api("list", { id: S.listId, remark: rkNow })]);
    if (needRs) {
      const m = new Map();
      if (rs && rs.lists[0]) rs.lists[0].remarks.forEach((r) => m.set(r.key === "" ? "__NONE__" : r.key, { key: r.key === "" ? "__NONE__" : r.key, name: r.key === "" ? "No remark" : r.name, left: r.units - r.pickedUnits }));
      S.rkMap = m; S.rkAt = Date.now();
      S.rkOpts = [...m.values()].sort((a, b) => (a.key === "__NONE__") - (b.key === "__NONE__") || a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (S.rkOpts.length < 2) S.rkOpts = [];
    }
    const m = S.rkMap || new Map();
    if (S.rk && S.rk !== "__ALL__" && !m.has(S.rk)) S.rk = "";
    S.rkName = S.rk && S.rk !== "__ALL__" && m.has(S.rk) ? m.get(S.rk).name : "";
    d = rkSend() === rkNow ? d0 : await api("list", { id: S.listId, remark: rkSend() });
  } catch (e) {
    if (!keep) $app.innerHTML = `${topbar("Bins", true)}<main><div class="err">${esc(e.message)}</div></main>`;
    return;
  }
  if (S.view !== "bins") return;
  S.cur = d;
  const sig = JSON.stringify([d, S.rk, S.binFilter, S.rkOpts]);
  if (keep && S.binSig === sig && document.getElementById("binfilter")) return; // kuch badla nahi: dobara draw nahi
  S.binSig = sig;
  const L = d.list, filter = S.binFilter || "";
  const bins = !filter ? [] : d.bins.filter((b) => (filter === "all" ? true : filter === "done" ? b.state === "done" : b.state !== "done"));
  const pendingBins = d.bins.filter((b) => b.state !== "done").length;
  const needRk = !isAdmin && S.rkOpts.length > 0 && !S.rk;
  const remDone = !!rkShow() && d.bins.length > 0 && L.doneBins === d.bins.length;
  const keepFocus = document.activeElement && document.activeElement.id === "binman";
  const oldBin = document.getElementById("binman"), typedBin = oldBin ? oldBin.value : "";
  $app.innerHTML = `${topbar(L.type, true)}<main>
    <div class="card">
      <div class="row"><div><b>${esc(L.warehouse)}</b><div class="muted">${fmtDate(L.date)}</div>${rkShow() ? `<div style="margin-top:6px">${remarkBadge(rkShow(), true)}</div>` : ""}</div>
      <span class="chip auto ${remDone ? "done" : "partial"}">${L.status === "completed" ? "Complete ✓" : remDone ? "Remark done ✓" : "Open"}</span></div>
      <div class="bar" style="margin-top:10px"><i style="width:${pct(L.pickedUnits, L.totalUnits)}%"></i></div>
      <div class="muted" style="margin-top:4px">${L.pickedUnits}/${L.totalUnits} units · ${L.doneBins}/${d.bins.length} bins closed</div>
    </div>
    ${S.rkOpts.length ? `<div class="card"><label style="margin-top:0">Select remark</label><select id="rmsel"><option value="" ${S.rk ? "" : "selected"}>— Select remark —</option><option value="__ALL__" ${S.rk === "__ALL__" ? "selected" : ""}>All remarks</option>${S.rkOpts.map((o) => `<option value="${esc(o.key)}" ${o.key === S.rk ? "selected" : ""}>${esc(o.name)} (${o.left ? o.left + " units left" : "all picked"})</option>`).join("")}</select></div>` : ""}
    ${needRk ? `<p class="muted center">Select a remark to see its bins.</p>` : ""}
    ${needRk ? "" : `${L.status === "completed" ? `<div class="card center"><div class="big-ok">🎉</div><b>Everything is picked. The pick list was completed automatically.</b></div>` : ""}
    ${!isAdmin && L.status !== "completed" ? nextBinsHtml() + `<div class="card"><button class="btn lg block" data-act="scanbin">${ic("scan", 22)} Scan bin</button>
      <label>Select bin</label><select id="binsel">${binSelHtml(typedBin)}</select>
      <div class="row" style="margin-top:10px"><input id="binman" placeholder="Or type bin name / last characters" autocapitalize="characters" autocomplete="off" value="${esc(typedBin)}"><button class="btn ghost auto" data-act="binmanual">Open</button></div><div id="binres">${binResHtml(typedBin)}</div></div>` : ""}
    <div class="stats"><div class="stat"><b>${pendingBins}</b><span>Bins left</span></div><div class="stat"><b>${L.doneBins}</b><span>Bins closed</span></div><div class="stat"><b>${L.totalUnits - L.pickedUnits}</b><span>Units left</span></div></div>
    <div class="card"><label style="margin-top:0">View bins</label><select id="binfilter"><option value="" ${!filter ? "selected" : ""}>— Select —</option><option value="pending" ${filter === "pending" ? "selected" : ""}>Pending</option><option value="done" ${filter === "done" ? "selected" : ""}>Completed (closed)</option><option value="all" ${filter === "all" ? "selected" : ""}>All</option></select></div>
    <div class="bins">${bins.map((b) => {
      const cls = b.state === "done" ? "done" : b.busy && !b.mine ? "busy" : b.state === "partial" ? "partial" : "";
      const chip = b.state === "done" ? `<span class="chip done">Closed ✓</span>` : b.busy && !b.mine ? `<span class="chip busy">${b.holder ? esc(b.holder) + " is picking" : "Someone is picking"}</span>` : b.state === "partial" ? `<span class="chip partial">Partial${b.mine ? " (yours)" : ""}</span>` : `<span class="chip pending">Pending</span>`;
      return `<button class="bin ${cls}" data-act="${isAdmin ? "noop" : "openbin"}" data-bin="${esc(b.name)}"><b>${esc(b.name)}</b><div class="m">${b.pickedUnits}/${b.units} units · ${b.doneLines}/${b.lines} items</div>${chip}</button>`;
    }).join("") || (filter ? `<p class="muted">No bins in this view.</p>` : "")}</div>
    `}
    ${isAdmin ? `<div class="row" style="margin-top:16px"><button class="btn line" data-act="listreport" data-id="${L.id}">${ic("download", 18)} Report for this list</button><button class="btn bad auto" data-act="listdelete" data-id="${L.id}">${ic("trash", 18)} Delete</button></div>` : ""}
  </main>`;
  const rsel = document.getElementById("rmsel");
  if (rsel) rsel.onchange = () => { S.rk = rsel.value; S.binFilter = ""; viewBins(true); };
  const bf = document.getElementById("binfilter"); if (bf) bf.onchange = () => { S.binFilter = bf.value; viewBins(true); };
  const bm = document.getElementById("binman");
  if (bm) {
    bm.addEventListener("keydown", (e) => { if (e.key === "Enter") act.binmanual(); });
    bm.addEventListener("input", () => { const bs = document.getElementById("binsel"); if (bs) bs.innerHTML = binSelHtml(bm.value); const br = document.getElementById("binres"); if (br) br.innerHTML = binResHtml(bm.value); });
    if (keepFocus) { bm.focus(); try { bm.setSelectionRange(bm.value.length, bm.value.length); } catch (e) {} }
  }
  const bsel = document.getElementById("binsel");
  if (bsel) bsel.onchange = () => { if (bsel.value) openBin(bsel.value); };
}

function binScanSheet() {
  const bg = document.createElement("div");
  bg.className = "sheet-bg"; bg.id = "binsheet";
  bg.innerHTML = `<div class="sheet"><h3>Scan the bin barcode</h3><p class="muted" style="margin:0 0 10px">Point the camera at the bin label</p>
    <div class="scanbox"><div id="reader"></div><div class="scanhint" id="shint">Starting camera…</div></div>
    <div class="row"><button class="btn line" data-act="torch">${ic("zap", 18)} Torch</button><button class="btn line" data-act="closebinsheet">Close</button></div></div>`;
  document.body.appendChild(bg);
  Scan.start("reader", (code) => {
    const b = S.cur.bins.find((x) => norm(x.name) === norm(code));
    if (!b) { buzz([120, 60, 120]); beep(false); toast(`"${code}" is not a bin${rkShow() ? " with this remark" : ""} in this pick list`, "bad"); return; }
    if (b.state === "done") { buzz(200); toast(`Bin ${b.name} is already closed`, "bad"); return; }
    beep(true); buzz(60); closeBinSheet(); openBin(b.name);
  }).then(() => { const h = document.getElementById("shint"); if (h) h.textContent = "Keep the barcode inside the frame"; })
    .catch((e) => { const h = document.getElementById("shint"); if (h) h.textContent = "Camera did not start: " + (e.message || e) + " — type the bin name instead."; });
}
function closeBinSheet() { Scan.stop(); const s = document.getElementById("binsheet"); if (s) s.remove(); }

async function openBin(name) {
  try {
    const d = await api("bin-open", { id: S.listId, bin: name, remark: rkSend() });
    startPick(d);
  } catch (e) { toast(e.message, "bad"); buzz([100, 50, 100]); viewBins(true); }
}

/* ================= Pick screen ================= */
function startPick(d) {
  const order = d.lines.filter((l) => l.picked < l.qty && !l.short).map((l) => l.i);
  S.P = { d, lines: d.lines, queue: null, order, binDone: !order.length, listDone: false, manual: true, cam: false, skipped: new Set() };
  S.view = "pick"; clearTimer(); render(); window.scrollTo(0, 0);
  prefetchBin(S.P);
}
// Bin ke pehle kuch items ki photos peeche se pehle hi le aao (browser cache mein bhi)
function prefetchBin(P) {
  P.lines.filter((l) => l.picked < l.qty && !l.short).slice(0, 8).forEach((l, i) => {
    if (!((S.config.imagePatterns || []).length || S.config.imageSite || l.link || S.config.googlePhotos)) return;
    setTimeout(() => Photos.get(l.sku, l.name, l.link).then((u) => { if (u[0]) new Image().src = u[0]; }), i * 200);
  });
}
// Remark filter mein lines ka index (l.i) original bin ke hisaab se hota hai, isliye position se nahi, l.i se dhundo
const curLine = () => S.P.lines.find((l) => l.i === S.P.order[0]);

function viewPick() {
  const P = S.P, d = P.d;
  $app.innerHTML = `${topbar("Bin " + d.bin.name, true)}<main id="pickmain">
    <div class="muted" style="margin-bottom:8px">${esc(d.list.type)} · ${esc(d.list.warehouse)} · ${fmtDate(d.list.date)}${rkShow() ? " " + remarkBadge(rkShow()) : ""}</div>
    <div id="scanwrap" class="scanbox" style="display:none"><div id="reader"></div><div class="scanhint" id="shint">Starting camera…</div></div>
    <div id="card"></div><div id="queue"></div></main>`;
  renderCard();
}

function startItemScanner() {
  Scan.start("reader", (code) => onItemCode(code, "scan"))
    .then(() => { const h = document.getElementById("shint"); if (h) h.textContent = "Hold 15-20 cm away, keep the barcode flat. Use the slider to zoom."; })
    .catch((e) => {
      const h = document.getElementById("shint"); if (h) h.textContent = "Camera did not start — type the code instead";
      toast("Camera did not start. Type the code instead.", "bad"); act.stopcam();
    });
}

function renderCard() {
  const P = S.P, card = document.getElementById("card"), q = document.getElementById("queue");
  if (!card) return;
  if (P.binDone) {
    const sw = document.getElementById("scanwrap"); if (sw) sw.style.display = "none";
    card.innerHTML = `<div class="card center"><div class="big-ok">✅</div><h3 style="margin:6px 0">Bin ${esc(P.d.bin.name)} closed</h3>
      ${P.listDone ? `<p><b>🎉 All picked! The pick list was completed automatically.</b></p>` : `<p class="muted">Now scan the next bin.</p>`}
      <button class="btn block" data-act="backbins">Back to bins</button></div>`;
    q.innerHTML = ""; return;
  }
  const L = curLine(), total = P.lines.length, doneN = total - P.order.length;
  const remaining = L.qty - L.picked;
  const photoOn = (S.config.imagePatterns || []).length || S.config.imageSite || L.link || S.config.googlePhotos;
  card.innerHTML = `<div class="card pickcard">
    <div class="pc-head"><span class="pill">Item ${doneN + 1} of ${total}</span><span>${P.order.length} left</span></div>
    <div class="bar"><i style="width:${pct(doneN, total)}%"></i></div>
    <div class="sku-row"><div style="min-width:0"><div class="eyebrow">SKU</div>
      <div class="sku" id="skutext" data-act="photo">${esc(L.sku)}</div>${L.remark ? `<div style="margin-top:8px">${remarkBadge(L.remark, true)}</div>` : ""}</div>
      <button class="btn ghost sm auto" data-act="copy" data-t="${esc(L.sku)}">${ic("copy", 16)} Copy</button></div>
    ${L.name ? `<div class="pname">${esc(L.name)}</div>` : ""}
    ${photoOn ? `<div id="inlinephoto" class="photo-slot"><div class="photo-ph load">${ic("image", 18)} Loading photos…</div></div>` : ""}
    <div class="qtybox"><div class="qty">${remaining}</div><div class="qty-l">${L.picked ? "left to pick" : "to pick"}<small>${L.picked ? `${L.picked} of ${L.qty} done` : `Quantity ${L.qty}`}</small></div></div>
    <div class="minirow">
      <button class="btn line" data-act="${P.cam ? "stopcam" : "startcam"}">${ic(P.cam ? "x" : "camera", 20)}<span>${P.cam ? "Close camera" : "Scan"}</span></button>
      <button class="btn line" data-act="skip">${ic("skip", 20)}<span>Skip</span></button>
      <button class="btn line warnb" data-act="short">${ic("alert", 20)}<span>Not found</span></button>
    </div>
    ${P.cam ? `<button class="btn line sm block" style="margin-top:8px" data-act="torch">${ic("zap", 16)} Torch</button>` : ""}
    <p class="muted" style="margin:12px 0 0;text-align:center">Tap any item below to pick it first</p>
  </div>
  <div class="actionbar"><div class="in"><button class="btn ok lg block" data-act="pickdirect">${ic("check", 22)} Pick this item</button></div></div>`;
  // Photos: product ki saari photos swipe karke dekho; tap karne par bada viewer. Agla item ki photos peeche se load.
  const ip = document.getElementById("inlinephoto");
  if (ip) {
    Photos.get(L.sku, L.name, L.link).then((urls) => {
      const box = document.getElementById("inlinephoto");
      if (!box || !S.P || curLine() !== L) return;
      if (!urls.length) { box.innerHTML = `<div class="photo-ph">${ic("image", 18)} No photo found for this SKU</div>`; return; }
      box.innerHTML = "";
      const gal = galleryEl(urls, { onTap: (i) => openPhoto(i) });
      gal.addEventListener("empty", () => { box.innerHTML = `<div class="photo-ph">${ic("image", 18)} Photo could not load</div>`; });
      box.appendChild(gal);
    });
    const nxt = P.lines.find((l) => l.i === P.order[1]);
    if (nxt) Photos.get(nxt.sku, nxt.name, nxt.link);
  }
  const isDone = (l) => l.picked >= l.qty || l.short;
  const row = (l, tag) => {
    const d = isDone(l), cur = !d && l.i === P.order[0];
    return `<div class="qrow ${d ? "d" : ""} ${cur ? "cur" : ""}" ${d ? "" : `data-act="selectline" data-i="${l.i}"`}><span class="qmain"><span>${esc(l.sku)}${l.short ? " (not found)" : ""}</span>${l.remark ? remarkBadge(l.remark) : ""}${tag ? `<span class="chip partial">${tag}</span>` : ""}${l.name ? `<span class="muted">${esc(l.name)}</span>` : ""}</span><span class="qn">${Math.min(l.picked, l.qty)}/${l.qty}</span></div>`;
  };
  const pend = P.lines.filter((l) => !isDone(l) && !P.skipped.has(l.i)), skp = P.lines.filter((l) => !isDone(l) && P.skipped.has(l.i)), dn = P.lines.filter(isDone);
  const sec = (t, arr, tag) => arr.length ? `<h2 style="margin:14px 0 4px">${t} (${arr.length})</h2><div class="queue">${arr.map((l) => row(l, tag)).join("")}</div>` : "";
  q.innerHTML = `<h2>Items in this bin</h2><div class="card" style="padding-top:2px">${sec("Pending", pend)}${sec("Skipped — still pending", skp, "Skipped")}${sec("Done / not found", dn)}</div>`;
  const mc = document.getElementById("mancode");
  if (mc) {
    mc.addEventListener("keydown", (e) => { if (e.key === "Enter") act.manualgo(); });
    mc.addEventListener("focus", () => mc.select()); // dusra code type karna ho to seedha overwrite
  }
}

// Physical label par prefix (jaise STK01) ho sakta hai - upload wali SKU mein nahi hota
function codeVariants(code) {
  const c = norm(code), out = [c];
  for (const p of S.config.scanPrefixes || []) {
    const q = norm(p);
    if (q && c.startsWith(q) && c.length > q.length) { const r = c.slice(q.length); out.push(r, r.replace(/^[-_\s]+/, "")); }
  }
  return out;
}
function lineMatches(code, l) {
  const t = [l.sku, l.barcode].filter(Boolean).map(norm);
  return codeVariants(code).some((v) => v && t.includes(v));
}

function onItemCode(code, method) {
  if (document.getElementById("confirmsheet") || document.getElementById("wrongsheet")) return;
  const L = curLine(); if (!L) return;
  if (lineMatches(code, L)) {
    beep(true); buzz(60);
    Scan.pause();
    openConfirm(code, method);
  } else {
    // Sirf chuna hua item hi accept hota hai - baaki sab par wrong popup
    beep(false); buzz([150, 70, 150]); Scan.pause();
    const bg = document.createElement("div");
    bg.className = "sheet-bg"; bg.id = "wrongsheet";
    bg.innerHTML = `<div class="sheet" style="text-align:center"><div class="big-ok">❌</div><h3 style="color:var(--bad)">Wrong product</h3>
      <p class="muted" style="margin:6px 0">You scanned</p><div class="sku" style="user-select:none;font-size:20px">${esc(code)}</div>
      <p class="muted" style="margin:10px 0 6px">Selected item</p><div class="sku" style="user-select:none;font-size:20px">${esc(L.sku)}</div>
      <button class="btn bad lg block" style="margin-top:16px" data-act="closewrong">OK</button></div>`;
    document.body.appendChild(bg);
  }
}

function openConfirm(code, method) {
  const L = curLine(), remaining = L.qty - L.picked;
  let n = remaining;
  document.querySelectorAll(".toast").forEach((x) => x.remove());
  const bg = document.createElement("div");
  bg.className = "sheet-bg"; bg.id = "confirmsheet";
  bg.innerHTML = `<div class="sheet"><h3 style="display:flex;align-items:center;gap:8px;color:var(--ok-d)">${ic("check", 22)} Correct product</h3>
    <div class="sku" style="user-select:none;font-size:22px">${esc(L.sku)}</div>${L.name ? `<div class="pname">${esc(L.name)}</div>` : ""}${L.remark ? `<div style="margin-top:6px">${remarkBadge(L.remark, true)}</div>` : ""}
    <p class="muted" style="margin:10px 0 0">How many did you pick? (needed: ${remaining})</p>
    <div class="stepper"><button data-act="qminus">−</button><b id="qn">${n}</b><button data-act="qplus">+</button></div>
    <div class="row"><button class="btn line lg" data-act="cancelconfirm">Cancel</button><button class="btn ok lg" id="okbtn" data-act="okpick">OK, picked</button></div></div>`;
  document.body.appendChild(bg);
  S.confirm = { n, max: remaining, code, method };
}

function doPick() {
  const c = S.confirm, L = curLine(), P = S.P;
  const body = { id: P.d.list.id, idx: P.d.bin.idx, i: L.i, qty: c.n, code: c.code, method: c.method };
  // Turant agla item dikhao, server ko peeche se bhejo (lineband queue taaki order na bigde)
  L.picked += c.n;
  if (L.picked >= L.qty) P.order.shift();
  document.getElementById("confirmsheet").remove(); S.confirm = null;
  toast("Picked ✓", "good");
  if (!P.order.length) { P.binDone = true; Scan.stop(); buzz([60, 40, 60]); } else Scan.resume(900);
  renderCard();
  const lastOne = !P.order.length;
  P.queue = (P.queue || Promise.resolve()).then(() => api("pick", body)).then((r) => {
    if (r.listDone && S.P === P) { P.listDone = true; renderCard(); }
    // Is remark ki saari lines ho gayi par bin mein dusre remark ka maal baaki hai: bin dusron ke liye chhod do
    if (lastOne && !r.binDone) return api("bin-release", { id: body.id, idx: body.idx }).catch(() => {});
  }).catch((e) => {
    toast(e.message, "bad"); buzz([150, 70, 150]);
    if (S.P === P) { P.queue = null; openBin(P.d.bin.name); } // server ka sahi haal dobara lao
  });
}

async function leavePick() {
  const P = S.P;
  Scan.stop();
  if (P && P.queue) { try { await P.queue; } catch (e) {} }
  if (P && !P.binDone) { try { await api("bin-release", { id: P.d.list.id, idx: P.d.bin.idx }); } catch (e) {} }
  S.P = null; S.binFilter = "";
  go("bins");
}

/* ================= Admin ================= */
async function viewAdmin() {
  const t = S.tab || "lists";
  $app.innerHTML = `${topbar("Admin")}<main class="wide">
    <div class="tabs">${[["lists", "Pick Lists"], ["users", "Users"], ["settings", "Settings"], ["report", "Report"]].map(([k, n]) => `<button class="tab ${t === k ? "on" : ""}" data-act="admintab" data-t="${k}">${n}</button>`).join("")}</div>
    <div id="atab"><p class="muted center">Loading…</p></div></main>`;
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
  m.wh = find(/warehouse|\bwh\b|\bfc\b|plant|ware\s*house/i);
  m.remark = find(/remark|note|comment|source/i);
  m.link = find(/link|url/i);
  m.barcode = find(/barcode|ean|upc|gtin/i);
  m.bin = find(/bin|location|\bloc\b|rack|shelf/i, [m.wh]);
  m.qty = find(/qty|quantity|units|pcs|pieces/i);
  m.sku = find(/sku|item\s*code|article|product\s*id|\bcode\b/i, [m.barcode]);
  m.name = find(/name|title|desc|product/i, [m.sku, m.barcode, m.bin, m.qty, m.wh, m.link, m.remark]);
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
  try { await loadLib("xlsx"); } catch (e) {}
  if (window.XLSX) {
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
  }
  if (/\.csv$/i.test(f.name)) return parseCSV(await f.text());
  throw new Error("Excel reader did not load (check internet) or use a CSV file");
}

async function tabLists() {
  const rows = (await api("uploads", {})).rows.slice().reverse();
  S.uprows = rows;
  const cfg = S.config;
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const mapSel = (k, label, optional) => `<div><label>${label}${optional ? " (optional)" : ""}</label><select data-map="${k}">${optional ? `<option value="-1">— none —</option>` : ""}${(U.rows ? U.rows[0] : []).map((h, i) => `<option value="${i}" ${U.map[k] === i ? "selected" : ""}>${esc(h || "Column " + (i + 1))}</option>`).join("")}</select></div>`;
  document.getElementById("atab").innerHTML = `
  <div class="card"><div class="row"><h2 style="margin:2px 0 10px">Upload a new pick list</h2><a class="btn ghost sm auto" style="text-decoration:none" href="/pick-list-template.xlsx" download="Pick list upload template.xlsx">${ic("download", 16)} Download template</a></div>
    <p class="muted" style="margin:0 0 6px">Columns: sku, bin, qty, Warehouse, Remark (Remark is optional). Open the template to see an example row.</p>
    <div class="row"><div><label>Date</label><input type="date" id="udate" value="${today}"></div>
    <div><label>Pick list type</label><select id="utype">${cfg.types.map((t) => `<option>${esc(t)}</option>`).join("")}</select></div></div>
    <label>Excel / CSV file</label><input type="file" id="ufile" accept=".xlsx,.xls,.csv">
    ${U.rows ? `<p class="muted">${esc(U.fname)} — ${U.rows.length - 1} rows found. Check the columns:</p>
      <div class="row">${mapSel("bin", "Bin")}${mapSel("sku", "SKU")}${mapSel("qty", "Qty")}</div>
      <div class="row">${mapSel("wh", "Warehouse", 1)}${mapSel("name", "Product name", 1)}${mapSel("barcode", "Barcode", 1)}</div>
      <div class="row">${mapSel("remark", "Remark", 1)}${mapSel("link", "Product link (for photo)", 1)}</div>
      <p class="muted">If you map the Warehouse column, a separate pick list is created for each warehouse automatically.</p>
      <label>Only if the file has no warehouse column, type the warehouse name here</label><input id="uwh" placeholder="e.g. 225">
      <div class="tablewrap" style="margin-top:10px"><table><tr>${U.rows[0].map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${U.rows.slice(1, 5).map((r) => `<tr>${U.rows[0].map((_, i) => `<td>${esc(r[i])}</td>`).join("")}</tr>`).join("")}</table></div>
      <button class="btn block" style="margin-top:14px" data-act="uploadlist">Upload</button>` : ""}
    <div id="uerr"></div></div>
  <h2>All pick lists</h2>
  ${rows.map((r) => `<button class="item" data-act="${r.ids.length > 1 ? "opengroup" : "openlist"}" data-id="${r.id}"><div class="t"><span>${esc(r.type)} · ${esc(r.warehouse)}</span><span class="chip ${r.status === "Completed" ? "done" : r.status === "Partial" ? "partial" : "pending"}">${r.status}</span></div>
    <div class="muted">${fmtDate(r.date)} · ${r.pickedUnits}/${r.units} units · ${r.doneBins}/${r.bins} bins closed</div>
    <div class="muted" style="font-size:12px">Uploaded by ${esc(r.uploadedBy || "")} · ${esc(fmtCreated(r.uploadedAt))}${r.fileName ? " · " + esc(r.fileName) : ""}</div>
    <div class="s"><div class="bar"><i style="width:${pct(r.pickedUnits, r.units)}%"></i></div></div></button>`).join("") || `<p class="muted">No pick lists yet.</p>`}`;
  const f = document.getElementById("ufile");
  f.onchange = async () => {
    const file = f.files[0]; if (!file) return;
    try {
      const rows = (await readFile(file)).filter((r) => r.some((c) => String(c).trim()));
      if (rows.length < 2) throw new Error("No data found in the file");
      U.rows = rows; U.fname = file.name; U.map = guessCols(rows[0]);
      const keep = { d: document.getElementById("udate").value, t: document.getElementById("utype").value };
      await tabLists();
      document.getElementById("udate").value = keep.d; document.getElementById("utype").value = keep.t;
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  };
  document.querySelectorAll("[data-map]").forEach((s) => (s.onchange = () => (U.map[s.dataset.map] = parseInt(s.value, 10))));
}

async function tabUsers() {
  const { users } = await api("users");
  S.usersCache = users;
  const whs = S.config.warehouses;
  document.getElementById("atab").innerHTML = `
  <div class="card"><h2 id="uftitle">Create a new user</h2>
    <div class="row"><div><label>User ID</label><input id="u_id" autocapitalize="none" placeholder="e.g. ram01"></div><div><label>Name</label><input id="u_name"></div></div>
    <label>Password (leave blank while editing to keep the old one)</label><input id="u_pw" type="text" autocomplete="off">
    <label>Which warehouses can this user see (none selected = all)</label>
    <div>${whs.map((w) => `<label style="display:inline-flex;gap:6px;align-items:center;margin:4px 12px 4px 0;color:var(--ink)"><input type="checkbox" class="u_wh" value="${esc(w)}" style="width:auto"> ${esc(w)}</label>`).join("") || `<span class="muted">First upload a pick list or add warehouses in Settings</span>`}</div>
    <div class="row" style="margin-top:12px"><button class="btn" data-act="usersave">Save</button><button class="btn line" data-act="userclear">New form</button></div><div id="uerr"></div></div>
  <h2>Users</h2>
  ${users.map((u) => `<div class="item" style="cursor:default"><div class="t"><span>${esc(u.name)} <span class="muted">(${esc(u.id)})</span></span><span class="chip ${u.active ? "done" : "pending"}">${u.active ? "Active" : "Disabled"}</span></div>
    <div class="muted">${u.role === "admin" ? "Admin" : "Picker"}${u.warehouses.length ? " · " + esc(u.warehouses.join(", ")) : " · all warehouses"}</div>
    <div class="row" style="margin-top:8px"><button class="btn line sm" data-act="useredit" data-id="${esc(u.id)}">Edit</button><button class="btn line sm" data-act="usertoggle" data-id="${esc(u.id)}">${u.active ? "Disable" : "Enable"}</button><button class="btn line sm" style="color:var(--bad)" data-act="userdel" data-id="${esc(u.id)}">Delete</button></div></div>`).join("") || `<p class="muted">No picker users yet.</p>`}`;
}

function tabSettings() {
  const c = S.config;
  document.getElementById("atab").innerHTML = `<div class="card"><h2>Settings</h2>
    <label>Warehouses (one per line)</label><textarea id="s_wh" rows="4" style="width:100%;padding:10px;border:1.5px solid var(--line);border-radius:11px;font:inherit">${esc(c.warehouses.join("\n"))}</textarea>
    <label>Pick list types (shown in the dropdown)</label><textarea id="s_ty" rows="4" style="width:100%;padding:10px;border:1.5px solid var(--line);border-radius:11px;font:inherit">${esc(c.types.join("\n"))}</textarea>
    <label>Barcode prefixes to ignore (comma separated)</label>
    <input id="s_pref" value="${esc((c.scanPrefixes || []).join(", "))}" placeholder="STK01">
    <p class="muted">If the physical label has a prefix (e.g. STK01) that the uploaded SKU does not have, add it here. Scanned or typed STK01xxxx will match xxxx.</p>
    <label>Photo URL patterns (one per line). {sku} = SKU, {n} = the number that changes per product</label>
    <textarea id="s_pat" rows="4" style="width:100%;padding:10px;border:1.5px solid var(--line);border-radius:11px;font:inherit">${esc((c.imagePatterns || []).join("\n"))}</textarea>
    <label>Range to try for {n}</label><input id="s_rng" value="${esc(c.imageRange || "200-350")}">
    <p class="muted">The app tries each pattern and each {n} in this range until a photo is found, then remembers it. If a SKU photo is not found, widen the range.</p>
    <label>Product photo website</label>
    <input id="s_site" placeholder="https://shopperr.in" value="${esc(c.imageSite || "")}">
    <p class="muted">When a picker taps a SKU, the app finds the product photo on this website and shows it inside the app. Leave empty to turn photos off.</p>
    <div class="card" style="margin:12px 0;background:#f7f9fc"><label style="margin-top:0">Test a photo</label>
      <div class="row"><input id="t_sku" placeholder="Type a SKU, e.g. 70095419"><button class="btn ghost auto" data-act="testphoto">Test</button></div><div id="t_out" class="muted" style="margin-top:8px"></div></div>
    <button class="btn block" data-act="savesettings">Save</button><div id="uerr"></div></div>`;
}

function tabReport() {
  document.getElementById("atab").innerHTML = `<div class="card"><h2>Report</h2>
    <div class="row"><div><label style="margin-top:0">From date</label><input type="date" id="r_from"></div><div><label style="margin-top:0">To date</label><input type="date" id="r_to"></div></div>
    <label>Warehouse</label><select id="r_wh"><option value="">All</option>${S.config.warehouses.map((w) => `<option>${esc(w)}</option>`).join("")}</select>
    <div class="row" style="margin-top:14px"><button class="btn" data-act="rtfilter">Show</button>
    <button class="btn line" data-act="dlreport">${ic("download", 16)} All items (Excel)</button>
    <button class="btn line" data-act="dluploads">${ic("download", 16)} Upload log (Excel)</button></div>
    <div id="uerr"></div><div id="rsum"></div></div>
    <div class="card" style="padding:0"><div class="tablewrap" id="rtable"><p class="muted center">Loading…</p></div></div>`;
  loadReportTable();
}

async function loadReportTable() {
  const v = (id) => document.getElementById(id).value;
  const box = document.getElementById("rtable"); if (!box) return;
  try {
    const { rows } = await api("uploads", { from: v("r_from") || undefined, to: v("r_to") || undefined, warehouse: v("r_wh") || undefined });
    S.rrows = rows.slice().reverse();
    if (!rows.length) { box.innerHTML = `<p class="muted center">No pick lists for this filter.</p>`; return; }
    const chip = (st) => `<span class="chip ${st === "Completed" ? "done" : st === "Partial" ? "partial" : "pending"}">${st}</span>`;
    box.innerHTML = `<table class="rt"><thead><tr><th>Pick list no.</th><th>Warehouse</th><th>Type</th><th>Status</th><th class="n">Bins</th><th class="n">Items</th><th class="n">Scanned</th><th>Created</th><th>Uploaded by</th><th>Actions</th></tr></thead><tbody>
      ${S.rrows.map((r) => `<tr><td><b class="mono">${esc(plNo(r))}</b></td><td>${esc(r.warehouse)}</td><td>${esc(r.type)}</td><td>${chip(r.status)}</td>
        <td class="n">${r.bins}</td><td class="n">${r.units}</td><td class="n"><b style="color:var(--ok)">${r.pickedUnits}</b><span class="muted">/${r.units}</span></td>
        <td>${esc(fmtCreated(r.uploadedAt))}</td><td>${esc(r.uploadedBy)}</td>
        <td style="white-space:nowrap"><button class="btn line sm" data-act="rtdl" data-id="${r.id}">${ic("download", 16)} Download</button> <button class="btn line sm" data-act="rtpending" data-id="${r.id}">📄 Pending</button> <button class="btn line sm" data-act="rtedit" data-id="${r.id}">✏ Edit</button> <button class="btn line sm" style="color:var(--bad)" data-act="rtdel" data-id="${r.id}">🗑 Delete</button></td></tr>`).join("")}</tbody></table>`;
  } catch (e) { box.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}

async function downloadReport(filter, nameHint, pendingOnly) {
  let { rows } = await api("report", filter);
  if (pendingOnly) rows = rows.filter((r) => r.status === "Pending" || r.status === "Partial");
  if (!rows.length) { toast(pendingOnly ? "Nothing pending in this list" : "No data for this filter", pendingOnly ? "good" : "bad"); return null; }
  const head = ["Date", "Pick List", "Warehouse", "List Status", "Bin", "SKU", "Product", "Remark", "Required Qty", "Picked Qty", "Pending Qty", "Short Qty", "Status", "Picked By", "Picked At (IST)", "Method"];
  const data = rows.map((r) => [fmtDate(r.date), r.type, r.warehouse, r.listStatus, r.bin, r.sku, r.name, r.remark, r.required, r.picked, r.pending, r.shortQty, r.status, r.by, IST(r.at), r.method]);
  const fname = `${pendingOnly ? "pending" : "pick-report"}-${nameHint || new Date().toISOString().slice(0, 10)}`;
  try { await loadLib("xlsx"); } catch (e) {}
  if (window.XLSX) {
    const ws = XLSX.utils.aoa_to_sheet([head, ...data]);
    ws["!cols"] = head.map((h, i) => ({ wch: [11, 16, 14, 11, 10, 20, 28, 14, 9, 9, 9, 9, 9, 12, 20, 9][i] }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Pick Report");
    XLSX.writeFile(wb, fname + ".xlsx");
  } else {
    const csv = [head, ...data].map((r) => r.map((c) => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = fname + ".csv"; a.click();
  }
  return rows;
}

/* ================= Actions (click delegation) ================= */
/* ---- Product photo (shown inside the app, no new window) ---- */
const Photos = { cache: {}, get(sku, name, link) {
  const k = norm(sku) + (link ? "|L" : "");
  if (!this.cache[k]) this.cache[k] = api("image", { sku, name, link }).then((r) => (r.urls && r.urls.length ? r.urls : r.url ? [r.url] : [])).catch(() => []);
  return this.cache[k];
} };
// Full-screen viewer: swipe, arrows, thumbnails. start = kaun si photo se kholni hai
function openPhoto(start) {
  const L = curLine(); if (!L) return;
  closePhotoViewer();
  const bg = document.createElement("div");
  bg.className = "viewer"; bg.id = "photosheet";
  bg.innerHTML = `<div class="viewer-top"><div class="vt"><div class="vt-sku">${esc(L.sku)}</div>${L.name ? `<div class="vt-name">${esc(L.name)}</div>` : ""}</div>
    <button class="vclose" data-act="closephoto" aria-label="Close">${ic("x", 22)}</button></div>
    <div class="viewer-body" id="photobox"><div class="photo-ph load" style="margin:20px">${ic("image", 18)} Loading photos…</div></div>`;
  document.body.appendChild(bg);
  Photos.get(L.sku, L.name, L.link).then((urls) => {
    const box = document.getElementById("photobox"); if (!box) return;
    if (!urls.length) { box.innerHTML = `<div class="photo-ph">No photo found for this SKU</div>`; return; }
    box.innerHTML = "";
    const gal = galleryEl(urls, { big: true, thumbs: true, start: typeof start === "number" ? start : 0 });
    gal.addEventListener("empty", () => { box.innerHTML = `<div class="photo-ph">Photo could not load</div>`; });
    box.appendChild(gal); S.viewerGal = gal;
    gal.querySelector(".gal-track").focus({ preventScroll: true });
  });
}
function closePhotoViewer() { const p = document.getElementById("photosheet"); if (p) p.remove(); S.viewerGal = null; }
document.addEventListener("keydown", (e) => {
  if (!document.getElementById("photosheet")) return;
  if (e.key === "Escape") closePhotoViewer();
  else if (S.viewerGal && e.key === "ArrowRight") S.viewerGal.go(S.viewerGal.index() + 1);
  else if (S.viewerGal && e.key === "ArrowLeft") S.viewerGal.go(S.viewerGal.index() - 1);
});

const act = {
  noop() {},
  rtedit(el) {
    const r = S.rrows.find((x) => x.id === el.dataset.id);
    const bg = document.createElement("div"); bg.className = "sheet-bg"; bg.id = "editsheet";
    bg.innerHTML = `<div class="sheet"><h3>Edit ${esc(plNo(r))}</h3>
      <label>Date</label><input type="date" id="e_date" value="${esc(r.date)}">
      <label>Pick list type</label><select id="e_type">${[...new Set([...S.config.types, r.type])].map((t) => `<option ${t === r.type ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
      ${r.ids.length === 1 ? `<label>Warehouse</label><input id="e_wh" value="${esc(r.warehouse)}">` : `<p class="muted">This upload has ${r.ids.length} warehouses (${esc(r.warehouse)}). Date and type change for all of them.</p>`}
      <p class="muted">Items and pick progress stay as they are.</p><div id="e_err"></div>
      <div class="row" style="margin-top:8px"><button class="btn line" data-act="editcancel">Cancel</button><button class="btn" data-act="editsave" data-id="${r.id}">Save</button></div></div>`;
    document.body.appendChild(bg);
  },
  editcancel() { document.getElementById("editsheet").remove(); },
  async editsave(el) {
    const v = (id) => document.getElementById(id).value.trim();
    try {
      const r = S.rrows.find((x) => x.id === el.dataset.id), wh = document.getElementById("e_wh");
      for (const id of r.ids) await api("list-edit", { id, date: v("e_date"), type: v("e_type"), warehouse: wh ? wh.value.trim() : "" });
      document.getElementById("editsheet").remove();
      const m = await api("me"); S.config = m.config;
      toast("Saved", "good"); loadReportTable();
    } catch (e) { document.getElementById("e_err").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  async rtdel(el) {
    const r = S.rrows.find((x) => x.id === el.dataset.id);
    if (!confirm(`Delete ${plNo(r)} (${r.warehouse}, ${r.units} units, ${r.pickedUnits} picked)?\nThis deletes ${r.ids.length} pick list(s) and all their pick data permanently.`)) return;
    try { for (const id of r.ids) await api("list-delete", { id }); toast("Deleted", "good"); loadReportTable(); } catch (e) { toast(e.message, "bad"); }
  },
  rtfilter() { loadReportTable(); },
  async rtdl(el) { const r = S.rrows.find((x) => x.id === el.dataset.id); try { await downloadReport({ ids: r.ids }, plNo(r)); } catch (e) { toast(e.message, "bad"); } },
  async rtpending(el) { const r = S.rrows.find((x) => x.id === el.dataset.id); try { await downloadReport({ ids: r.ids }, plNo(r), true); } catch (e) { toast(e.message, "bad"); } },
  async dluploads() {
    const v = (id) => document.getElementById(id).value;
    const f = { from: v("r_from") || undefined, to: v("r_to") || undefined, warehouse: v("r_wh") || undefined };
    try {
      const { rows } = await api("uploads", f);
      if (!rows.length) return toast("No uploads for this filter", "bad");
      const head = ["Pick List No.", "Uploaded At (IST)", "Uploaded By", "File Name", "Pick List Date", "Pick List Type", "Warehouse", "Bins", "SKU Lines", "Total Units", "Rows Skipped", "Picked Units", "Pending Units", "Bins Closed", "Status", "Completed At (IST)"];
      const data = rows.map((r) => [plNo(r), IST(r.uploadedAt), r.uploadedBy, r.fileName, fmtDate(r.date), r.type, r.warehouse, r.bins, r.lines, r.units, r.skipped, r.pickedUnits, r.pendingUnits, r.doneBins, r.status, IST(r.completedAt)]);
      const stamp = new Date().toISOString().slice(0, 10);
      try { await loadLib("xlsx"); } catch (e) {}
      if (window.XLSX) {
        const items = (await api("report", f)).rows;
        const h2 = ["Pick List No.", "Pick List Date", "Pick List Type", "Warehouse", "Bin", "SKU", "Product", "Remark", "Required Qty"];
        const d2 = items.map((r) => [plNo(r), fmtDate(r.date), r.type, r.warehouse, r.bin, r.sku, r.name, r.remark, r.required]);
        const wb = XLSX.utils.book_new();
        const w1 = XLSX.utils.aoa_to_sheet([head, ...data]); w1["!cols"] = head.map((x, i) => ({ wch: [18, 20, 14, 26, 13, 16, 14, 7, 9, 10, 11, 11, 12, 11, 13, 20][i] }));
        const w2 = XLSX.utils.aoa_to_sheet([h2, ...d2]); w2["!cols"] = [18, 13, 16, 14, 12, 20, 30, 14, 12].map((wch) => ({ wch }));
        XLSX.utils.book_append_sheet(wb, w1, "Uploads"); XLSX.utils.book_append_sheet(wb, w2, "Uploaded Items");
        XLSX.writeFile(wb, `uploaded-pick-lists-${stamp}.xlsx`);
      } else {
        const csv = [head, ...data].map((r) => r.map((c) => `"${String(c == null ? "" : c).replace(/"/g, '""')}"`).join(",")).join("\n");
        const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })); a.download = `uploaded-pick-lists-${stamp}.csv`; a.click();
      }
    } catch (e) { toast(e.message, "bad"); }
  },
  async testphoto() {
    const sku = document.getElementById("t_sku").value.trim(), out = document.getElementById("t_out");
    if (!sku) return;
    out.textContent = "Searching… (first time can take a few seconds)";
    try {
      const r = await api("image", { sku, fresh: true });
      const urls = r.urls && r.urls.length ? r.urls : r.url ? [r.url] : [];
      delete Photos.cache[norm(sku)];
      if (!urls.length) { out.textContent = "No photo found. Check the patterns and the range above, then Save and test again."; return; }
      out.innerHTML = `Found <b>${urls.length}</b> photo${urls.length > 1 ? "s" : ""} via <b>${esc(r.via)}</b>`;
      const g = galleryEl(urls, { thumbs: false }); g.style.marginTop = "10px";
      out.appendChild(g);
      const ul = document.createElement("div"); ul.style.cssText = "margin-top:8px;font-size:12px;word-break:break-all";
      ul.innerHTML = urls.map((u, i) => `${i + 1}. <a href="${esc(u)}" target="_blank" rel="noopener">${esc(u)}</a>`).join("<br>");
      out.appendChild(ul);
    } catch (e) { out.textContent = e.message; }
  },
  startcam() { const P = S.P; P.cam = true; document.getElementById("scanwrap").style.display = ""; renderCard(); startItemScanner(); },
  stopcam() { const P = S.P; if (!P) return; P.cam = false; Scan.stop(); const w = document.getElementById("scanwrap"); if (w) w.style.display = "none"; renderCard(); },
  closewrong() { document.getElementById("wrongsheet").remove(); Scan.resume(1500); },
  selectline(el) { const i = parseInt(el.dataset.i, 10), P = S.P; P.skipped.delete(i); P.order = [i, ...P.order.filter((x) => x !== i)]; renderCard(); window.scrollTo(0, 0); },
  photo() { openPhoto(0); },
  closephoto() { closePhotoViewer(); },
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
    if (S.view === "bins") { S.binFilter = ""; return go(S.user.role === "admin" && S.groupId ? "group" : "home"); }
    if (S.view === "group") { S.groupId = null; return go("home"); }
  },
  openlist(el) { S.binFilter = ""; S.rk = ""; S.rkName = ""; S.rkOpts = []; if (S.view !== "group") S.groupId = null; go("bins", { listId: el.dataset.id }); },
  opengroup(el) { go("group", { groupId: el.dataset.id }); },
  async groupdel(el) {
    const r = S.uprows.find((x) => x.id === el.dataset.id);
    if (!confirm(`Delete this whole upload (${r.warehouse}, ${r.units} units, ${r.pickedUnits} picked)?\nAll ${r.ids.length} pick lists and their pick data will be deleted permanently.`)) return;
    try { for (const id of r.ids) await api("list-delete", { id }); toast("Deleted", "good"); S.groupId = null; S.tab = "lists"; go("home"); } catch (e) { toast(e.message, "bad"); }
  },
  binfilter(el) { S.binFilter = el.dataset.f; viewBins(true); },
  scanbin() { binScanSheet(); },
  closebinsheet() { closeBinSheet(); },
  openbin(el) { openBin(el.dataset.bin); },
  binmanual() {
    const v = document.getElementById("binman").value.trim(); if (!v) return toast("Enter a bin name", "bad");
    const m = binMatches(v);
    if (m.length === 1) return openBin(m[0].name);
    if (m.length > 1) return toast(`${m.length} bins match "${v}" — choose one from the Select bin list`, "bad");
    openBin(v); // koi match nahi: server saaf message dega (not in list / already closed)
  },
  copy(el) { copyText(el.dataset.t); },
  torch() { Scan.toggleTorch(); },
  showmanual() { S.P.manual = true; renderCard(); const m = document.getElementById("mancode"); if (m) m.focus(); },
  pickdirect() { const L = curLine(); if (L) onItemCode(L.sku, "manual"); }, // scan zaroori nahi: SKU apne aap bhar jata hai
  manualgo() { const m = document.getElementById("mancode"); const v = m.value.trim(); if (!v) return toast("Enter SKU / barcode", "bad"); onItemCode(v, "manual"); },
  skip() {
    const P = S.P, i = P.order[0];
    if (P.order.length < 2) return toast("This is the last pending item in this bin", "bad");
    // Current item ko skip mark karke sabse peeche bhej do; agla item aage aa jata hai.
    // Sab skip ho chuke hon to bhi ghoomta rehta hai (pehla skipped item dobara aata hai).
    P.skipped.add(i);
    P.order = [...P.order.slice(1), i];
    renderCard(); window.scrollTo(0, 0);
    toast("Skipped. It stays in Pending below.", "");
  },
  short() {
    const L = curLine();
    const bg = document.createElement("div"); bg.className = "sheet-bg"; bg.id = "shortsheet";
    bg.innerHTML = `<div class="sheet"><h3>Item not found?</h3><p>You are about to mark ${esc(L.sku)} as <b>short</b>. The admin report will show it was not picked.</p>
      <div class="row"><button class="btn line lg" data-act="cancelshort">Cancel</button><button class="btn bad lg" data-act="okshort">Yes, mark short</button></div></div>`;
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
      else if (!P.order.length) { P.binDone = true; Scan.stop(); api("bin-release", { id: P.d.list.id, idx: P.d.bin.idx }).catch(() => {}); }
      renderCard();
    } catch (e) { toast(e.message, "bad"); }
  },
  qminus() { const c = S.confirm; if (c.n > 1) c.n--; document.getElementById("qn").textContent = c.n; },
  qplus() { const c = S.confirm; if (c.n < c.max) c.n++; document.getElementById("qn").textContent = c.n; },
  cancelconfirm() { document.getElementById("confirmsheet").remove(); S.confirm = null; Scan.resume(1200); },
  okpick() { doPick(); },
  backbins() { S.P = null; S.binFilter = ""; go("bins"); },
  /* admin */
  admintab(el) { S.tab = el.dataset.t; viewAdmin(); },
  async uploadlist() {
    const g = (k) => U.map[k], rows = U.rows.slice(1);
    if ([g("bin"), g("sku"), g("qty")].some((x) => x == null || x < 0)) return (document.getElementById("uerr").innerHTML = `<div class="err">Choose the Bin, SKU and Qty columns</div>`);
    const get = (r, k) => (g(k) >= 0 ? r[g(k)] : "");
    const payload = {
      date: document.getElementById("udate").value, type: document.getElementById("utype").value, warehouse: (document.getElementById("uwh") || { value: "" }).value.trim(),
      rows: rows.map((r) => ({ bin: get(r, "bin"), sku: get(r, "sku"), qty: get(r, "qty"), name: get(r, "name"), barcode: get(r, "barcode"), warehouse: get(r, "wh"), link: get(r, "link"), remark: get(r, "remark") })),
      fileName: U.fname,
    };
    try {
      const r = await api("list-create", payload);
      U.rows = null; U.map = {};
      const m = await api("me"); S.config = m.config;
      toast(`Uploaded: ${r.lists} warehouse list(s), ${r.bins} bins, ${r.lines} items, ${r.units} units${r.skipped ? " (" + r.skipped + " rows skipped)" : ""}`, "good");
      viewAdmin();
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  async listdelete(el) {
    if (!confirm("This pick list and its pick data will be deleted permanently. Are you sure?")) return;
    try { await api("list-delete", { id: el.dataset.id }); toast("Deleted", "good"); S.tab = "lists"; go("home"); } catch (e) { toast(e.message, "bad"); }
  },
  async listreport(el) { try { const l = S.cur.list; await downloadReport({ ids: [el.dataset.id] }, `${l.warehouse}-${l.date}`.replace(/\s+/g, "_")); } catch (e) { toast(e.message, "bad"); } },
  async usersave() {
    const v = (id) => document.getElementById(id).value;
    try {
      await api("user-save", { id: v("u_id"), name: v("u_name"), password: v("u_pw"), active: S.editActive !== false, warehouses: [...document.querySelectorAll(".u_wh:checked")].map((x) => x.value) });
      S.editActive = true; toast("User saved", "good"); tabUsers();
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
  async userdel(el) { if (!confirm("Delete this user?")) return; try { await api("user-delete", { id: el.dataset.id }); tabUsers(); } catch (e) { toast(e.message, "bad"); } },
  async savesettings() {
    const lines = (id) => document.getElementById(id).value.split("\n").map((x) => x.trim()).filter(Boolean);
    try {
      const r = await api("config-set", {
        warehouses: lines("s_wh"), types: lines("s_ty"),
        imageSite: document.getElementById("s_site").value.trim(), scanPrefixes: document.getElementById("s_pref").value.split(",").map((x) => x.trim()).filter(Boolean), imagePatterns: lines("s_pat"), imageRange: document.getElementById("s_rng").value.trim(),
      });
      S.config = r; toast("Settings saved", "good"); tabSettings();
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
  async dlreport() {
    const v = (id) => document.getElementById(id).value;
    try {
      const rows = await downloadReport({ from: v("r_from") || undefined, to: v("r_to") || undefined, warehouse: v("r_wh") || undefined });
      if (rows) {
        const req = rows.reduce((a, r) => a + r.required, 0), pk = rows.reduce((a, r) => a + r.picked, 0), sh = rows.reduce((a, r) => a + r.shortQty, 0);
        document.getElementById("rsum").innerHTML = `<div class="stats" style="margin-top:14px"><div class="stat"><b>${req}</b><span>Required</span></div><div class="stat"><b>${pk}</b><span>Picked</span></div><div class="stat"><b>${req - pk - sh}</b><span>Pending</span></div></div>${sh ? `<p class="muted">Short (not found): ${sh}</p>` : ""}`;
      }
    } catch (e) { document.getElementById("uerr").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  },
};
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (el && act[el.dataset.act]) { e.preventDefault(); act[el.dataset.act](el, e); }
});

boot();
