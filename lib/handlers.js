const { cmd, pipe } = require("./redis");
const { sign, verify, hashPw, checkPw, safeEq } = require("./auth");
const { findPhoto, photoFromLink, viaGoogle, probePatterns, expandPhotos, uniq, isLogo, MAX_PHOTOS } = require("./image");

const CLAIM_SECONDS = 20 * 60; // bin ek user ke naam 20 min tak (har pick par refresh)
const norm = (s) => String(s == null ? "" : s).trim().toUpperCase();
const clean = (s) => String(s == null ? "" : s).trim();
const err = (status, message) => Object.assign(new Error(message), { status });
const parse = (s) => (s ? JSON.parse(s) : null);

const DEFAULT_CONFIG = {
  warehouses: [],
  types: ["India Pick List", "DF Pick List"],
  imageLinks: [],
  imageSite: "https://shopperr.in",
  imagePatterns: [
    "https://i-bosity-com.oss-cn-hongkong.aliyuncs.com/product_img/{n}/{sku}/image.jpg",
    "https://i-bosity-com.oss-cn-hongkong.aliyuncs.com/product_img/{n}/{sku}/{sku}_1_image.jpg",
  ],
  imageRange: "200-350",
  scanPrefixes: ["STK01"],
};

let _cfgC = { v: null, t: 0 };
async function getConfig() {
  if (_cfgC.v && Date.now() - _cfgC.t < 5000) return { ..._cfgC.v };
  const c = parse(await cmd("GET", "cfg")) || {};
  _cfgC = { v: { ...DEFAULT_CONFIG, ...c }, t: Date.now() };
  return { ..._cfgC.v };
}

async function cfgOut() { return { ...(await getConfig()), googlePhotos: !!process.env.GOOGLE_API_KEY && !!process.env.GOOGLE_CX }; }

// ---------- login / session ----------
async function login({ id, password }) {
  id = clean(id).toLowerCase();
  if (!id || !password) throw err(400, "Enter user ID and password");
  const adminId = (process.env.ADMIN_USER || "admin").toLowerCase();
  let user = null;
  if (id === adminId) {
    if (process.env.ADMIN_PASSWORD && safeEq(password, process.env.ADMIN_PASSWORD))
      user = { id, name: "Admin", role: "admin", warehouses: [] };
  } else {
    const u = parse(await cmd("HGET", "users", id));
    if (u && u.active !== false && checkPw(password, u.salt, u.h))
      user = { id, name: u.name || id, role: u.role === "admin" ? "admin" : "picker", warehouses: u.warehouses || [] };
  }
  if (!user) throw err(401, "Wrong user ID or password");
  const token = sign({ ...user, exp: Date.now() + 12 * 3600 * 1000 });
  return { token, user };
}

const _userC = new Map();
async function authenticate(req, check = true) {
  const h = req.headers.authorization || "";
  const p = verify(h.replace(/^Bearer /, ""));
  if (!p) throw err(401, "Please log in again");
  const adminId = (process.env.ADMIN_USER || "admin").toLowerCase();
  if (check && p.id !== adminId) {
    let hit = _userC.get(p.id);
    if (!hit || Date.now() - hit.t > 15000) { hit = { u: parse(await cmd("HGET", "users", p.id)), t: Date.now() }; _userC.set(p.id, hit); }
    const u = hit.u;
    if (!u || u.active === false) throw err(401, "This user has been disabled");
    p.warehouses = u.warehouses || [];
    p.role = u.role === "admin" ? "admin" : "picker";
    p.name = u.name || p.id;
  }
  return p;
}

const needAdmin = (u) => { if (u.role !== "admin") throw err(403, "Admin only"); };
const canWarehouse = (u, wh) => u.role === "admin" || !u.warehouses || !u.warehouses.length || u.warehouses.includes(wh);

// ---------- progress helpers ----------
// Physical label par prefix (jaise STK01) ho sakta hai, upload wali SKU mein nahi
function codeVariants(code, prefixes) {
  const c = norm(code), out = [c];
  for (const p of prefixes || []) {
    const q = norm(p);
    if (q && c.startsWith(q) && c.length > q.length) { const r = c.slice(q.length); out.push(r, r.replace(/^[-_\s]+/, "")); }
  }
  return out;
}
const lineMatches = (code, line, prefixes) => {
  const t = [line.sku, line.barcode].filter(Boolean).map(norm);
  return codeVariants(code, prefixes).some((v) => v && t.includes(v));
};
const lineId = (idx, i) => idx + "." + i;
const lineDone = (meta, bin, i, rec) => !!rec && (rec.q >= bin.q[i] || rec.short === true);

// ---------- remark helpers ----------
// Remark index alag key (pl:<id>:rm) mein: {n:[remark names], b:[[name index per line] per bin]}
// Purani lists ke liye pehli baar bin data se ban jaata hai, phir cache.
const rkOf = (x) => { const v = clean(x); if (!v || v === "__ALL__") return null; return v === "__NONE__" ? "" : norm(v); };
const rmKey = (R, bi, i) => norm(R.n[R.b[bi][i]]);
function buildRm(linesPerBin) {
  const names = [], ix = new Map();
  const b = linesPerBin.map((lines) => lines.map((l) => {
    const k = clean(l.remark);
    if (!ix.has(k)) { ix.set(k, names.length); names.push(k); }
    return ix.get(k);
  }));
  return { n: names, b };
}
async function getRm(meta) {
  const key = `pl:${meta.id}:rm`;
  const R = parse(await cmd("GET", key));
  if (R && Array.isArray(R.b) && R.b.length === meta.bins.length) return R;
  const all = [];
  for (let i = 0; i < meta.bins.length; i += 200) {
    const part = meta.bins.slice(i, i + 200);
    const blobs = await pipe(part.map((x) => ["GET", `pl:${meta.id}:b:${x.idx}`]));
    blobs.forEach((bl) => all.push(parse(bl) || []));
  }
  const built = buildRm(all);
  await cmd("SET", key, JSON.stringify(built));
  return built;
}

// rk === null/undefined -> poori list; warna sirf us remark ki lines
function binProgress(meta, bin, picks, R, rk) {
  let doneLines = 0, pickedUnits = 0, lines = 0, units = 0;
  for (let i = 0; i < bin.lines; i++) {
    if (rk != null && rmKey(R, bin.idx, i) !== rk) continue;
    lines++; units += bin.q[i];
    const rec = picks[lineId(bin.idx, i)];
    if (rec) pickedUnits += Math.min(rec.q || 0, bin.q[i]);
    if (lineDone(meta, bin, i, rec)) doneLines++;
  }
  return { doneLines, pickedUnits, lines, units, done: doneLines === lines };
}

async function getPicks(id) {
  const flat = (await cmd("HGETALL", `pl:${id}:p`)) || [];
  const o = {};
  for (let i = 0; i < flat.length; i += 2) o[flat[i]] = parse(flat[i + 1]);
  return o;
}

async function getMeta(id) {
  const m = parse(await cmd("GET", `pl:${id}`));
  if (!m) throw err(404, "Pick list not found");
  return m;
}

function summarize(meta, picks, R, rk) {
  let doneLines = 0, pickedUnits = 0, doneBins = 0, rBins = 0, rLines = 0, rUnits = 0;
  for (const b of meta.bins) {
    const p = binProgress(meta, b, picks, R, rk);
    if (!p.lines) continue;
    rBins++; rLines += p.lines; rUnits += p.units;
    doneLines += p.doneLines; pickedUnits += p.pickedUnits; if (p.done) doneBins++;
  }
  return { doneLines, pickedUnits, doneBins, rBins, rLines, rUnits };
}

// ---------- config / users ----------
async function configSet(u, b) {
  needAdmin(u);
  const list = (a) => [...new Set((a || []).map(clean).filter(Boolean))];
  const c = {
    warehouses: list(b.warehouses),
    types: list(b.types),
    imageLinks: (b.imageLinks || []).filter((x) => x && clean(x.label) && clean(x.url).includes("{sku}"))
      .map((x) => ({ label: clean(x.label), url: clean(x.url) })),
  };
  if (!c.types.length) c.types = DEFAULT_CONFIG.types;
  let site = clean(b.imageSite);
  if (site && !/^https?:\/\//i.test(site)) site = "https://" + site;
  if (site) { try { site = new URL(site).origin; } catch (e) { throw err(400, "Photo website link is not valid"); } }
  const old = await getConfig();
  c.imageSite = site;
  c.scanPrefixes = list(b.scanPrefixes);
  c.imagePatterns = (Array.isArray(b.imagePatterns) ? b.imagePatterns : []).map(clean).filter(Boolean);
  if (c.imagePatterns.some((p) => !p.includes("{sku}"))) throw err(400, "Every photo URL pattern must contain {sku}");
  const rg = clean(b.imageRange) || "200-350";
  const rm = rg.match(/^(\d+)\s*-\s*(\d+)$/);
  if (!rm || +rm[2] < +rm[1] || +rm[2] - +rm[1] > 600) throw err(400, "Folder range must look like 200-350 (max 600 numbers)");
  c.imageRange = rg;
  if (old.imageSite !== site || JSON.stringify(old.imagePatterns) !== JSON.stringify(c.imagePatterns) || old.imageRange !== c.imageRange) { _imgMem.clear(); await cmd("DEL", "imgc3"); await cmd("DEL", "imgc2"); }
  _cfgC.t = 0; await cmd("SET", "cfg", JSON.stringify(c));
  return c;
}

async function usersList(u) {
  needAdmin(u);
  const flat = (await cmd("HGETALL", "users")) || [];
  const out = [];
  for (let i = 0; i < flat.length; i += 2) {
    const x = parse(flat[i + 1]);
    out.push({ id: flat[i], name: x.name, role: x.role || "picker", active: x.active !== false, warehouses: x.warehouses || [] });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

async function userSave(u, b) {
  needAdmin(u);
  const id = clean(b.id).toLowerCase();
  if (!/^[a-z0-9._-]{2,30}$/.test(id)) throw err(400, "User ID must be 2-30 lowercase letters/numbers (no spaces)");
  if (id === (process.env.ADMIN_USER || "admin").toLowerCase()) throw err(400, "This ID is reserved for the admin");
  const old = parse(await cmd("HGET", "users", id));
  if (!old && (!b.password || String(b.password).length < 4)) throw err(400, "Password must be at least 4 characters");
  const rec = old || {};
  rec.name = clean(b.name) || id;
  rec.role = b.role === "admin" ? "admin" : "picker";
  rec.active = b.active !== false;
  rec.warehouses = (b.warehouses || []).map(clean).filter(Boolean);
  if (b.password) {
    if (String(b.password).length < 4) throw err(400, "Password must be at least 4 characters");
    const { salt, h } = hashPw(b.password);
    rec.salt = salt; rec.h = h;
  }
  _userC.delete(id); await cmd("HSET", "users", id, JSON.stringify(rec));
  return { ok: true };
}

async function userDelete(u, b) {
  needAdmin(u);
  _userC.delete(clean(b.id).toLowerCase()); await cmd("HDEL", "users", clean(b.id).toLowerCase());
  return { ok: true };
}

// ---------- pick lists ----------
async function createOne(u, date, type, warehouse, srcRows, fileName, batch) {
  const cfg = await getConfig();
  const groups = new Map();
  let skipped = 0;
  for (const r of srcRows) {
    const bin = clean(r.bin), sku = clean(r.sku);
    if (!bin || !sku) { skipped++; continue; }
    let qty = parseInt(String(r.qty).replace(/[^\d.]/g, ""), 10);
    if (!(qty > 0)) qty = 1;
    const k = norm(bin);
    if (!groups.has(k)) groups.set(k, { name: bin, lines: [] });
    groups.get(k).lines.push({ sku, name: clean(r.name), remark: clean(r.remark).slice(0, 80), barcode: clean(r.barcode), link: /^https?:\/\//i.test(clean(r.link)) ? clean(r.link) : "", qty });
  }
  if (!groups.size) return { warehouse, bins: 0, lines: 0, units: 0, skipped };
  const sorted = [...groups.values()].sort((a, c) => a.name.localeCompare(c.name, undefined, { numeric: true }));
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const meta = {
    id, date, type, warehouse, status: "open", createdAt: Date.now(), createdBy: u.id, createdByName: u.name || u.id, fileName: clean(fileName), batch,
    totalLines: 0, totalUnits: 0, skipped,
    bins: sorted.map((g, idx) => {
      const q = g.lines.map((l) => l.qty);
      return { idx, name: g.name, lines: g.lines.length, units: q.reduce((a, c) => a + c, 0), q };
    }),
  };
  meta.totalLines = meta.bins.reduce((a, x) => a + x.lines, 0);
  meta.totalUnits = meta.bins.reduce((a, x) => a + x.units, 0);
  if (!cfg.warehouses.includes(warehouse)) { cfg.warehouses.push(warehouse); _cfgC.t = 0; await cmd("SET", "cfg", JSON.stringify(cfg)); }
  const cmds = sorted.map((g, idx) => ["SET", `pl:${id}:b:${idx}`, JSON.stringify(g.lines)]);
  for (let i = 0; i < cmds.length; i += 200) await pipe(cmds.slice(i, i + 200));
  await pipe([["SET", `pl:${id}`, JSON.stringify(meta)], ["SET", `pl:${id}:rm`, JSON.stringify(buildRm(sorted.map((g) => g.lines)))], ["SADD", "lists", id]]);
  return { id, warehouse, bins: meta.bins.length, lines: meta.totalLines, units: meta.totalUnits, skipped };
}

// Ek hi file mein kai warehouse ho sakte hain: har warehouse ki alag pick list ban jaati hai
async function listCreate(u, b) {
  needAdmin(u);
  const date = clean(b.date), type = clean(b.type), fallbackWh = clean(b.warehouse);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw err(400, "Invalid date");
  if (!type) throw err(400, "Choose a pick list type");
  const byWh = new Map();
  let noWh = 0;
  for (const r of b.rows || []) {
    const wh = clean(r.warehouse) || fallbackWh;
    if (!wh) { noWh++; continue; }
    const k = norm(wh);
    if (!byWh.has(k)) byWh.set(k, { wh, rows: [] });
    byWh.get(k).rows.push(r);
  }
  if (!byWh.size) throw err(400, "Choose the Warehouse column (or type a warehouse name below)");
  const created = [], batch = Date.now().toString(36);
  for (const g of byWh.values()) created.push(await createOne(u, date, type, g.wh, g.rows, b.fileName, batch));
  const made = created.filter((c) => c.id);
  if (!made.length) throw err(400, "No valid rows found in the file (bin and SKU are required)");
  return {
    created: made, lists: made.length,
    bins: made.reduce((a, c) => a + c.bins, 0), lines: made.reduce((a, c) => a + c.lines, 0), units: made.reduce((a, c) => a + c.units, 0),
    skipped: created.reduce((a, c) => a + c.skipped, 0) + noWh,
  };
}

async function listDelete(u, b) {
  needAdmin(u);
  const meta = await getMeta(b.id);
  const keys = [`pl:${meta.id}`, `pl:${meta.id}:p`, `pl:${meta.id}:rm`, ...meta.bins.map((x) => `pl:${meta.id}:b:${x.idx}`), ...meta.bins.map((x) => `pl:${meta.id}:c:${x.idx}`)];
  for (let i = 0; i < keys.length; i += 200) await cmd("DEL", ...keys.slice(i, i + 200));
  await cmd("SREM", "lists", meta.id);
  return { ok: true };
}

// Admin pick list ki date / type / warehouse badal sakta hai (pick ka data waisa hi rehta hai)
async function listEdit(u, b) {
  needAdmin(u);
  const meta = await getMeta(b.id);
  const date = clean(b.date), type = clean(b.type), warehouse = clean(b.warehouse);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw err(400, "Invalid date");
  if (!type) throw err(400, "Choose a pick list type");
  meta.date = date; meta.type = type;
  if (warehouse) meta.warehouse = warehouse;
  const cfg = await getConfig();
  if (warehouse && !cfg.warehouses.includes(warehouse)) { cfg.warehouses.push(warehouse); _cfgC.t = 0; await cmd("SET", "cfg", JSON.stringify(cfg)); }
  await cmd("SET", `pl:${meta.id}`, JSON.stringify(meta));
  return { ok: true };
}

async function listsList(u, b) {
  const ids = (await cmd("SMEMBERS", "lists")) || [];
  if (!ids.length) return { lists: [] };
  const metas = (await cmd("MGET", ...ids.map((i) => `pl:${i}`))).map(parse).filter(Boolean);
  let rows = metas.filter((m) => canWarehouse(u, m.warehouse));
  if (b.warehouse) rows = rows.filter((m) => m.warehouse === b.warehouse);
  rows.sort((a, c) => c.date.localeCompare(a.date) || c.createdAt - a.createdAt);
  rows = rows.slice(0, 80);
  const open = rows.filter((m) => m.status !== "completed");
  const picks = await pipe(open.map((m) => ["HGETALL", `pl:${m.id}:p`]));
  const pm = {};
  open.forEach((m, k) => {
    const flat = picks[k] || [], o = {};
    for (let i = 0; i < flat.length; i += 2) o[flat[i]] = parse(flat[i + 1]);
    pm[m.id] = o;
  });
  return {
    lists: rows.map((m) => {
      const s = m.status === "completed"
        ? { doneLines: m.totalLines, pickedUnits: m.totalUnits, doneBins: m.bins.length }
        : summarize(m, pm[m.id] || {});
      return {
        id: m.id, date: m.date, type: m.type, warehouse: m.warehouse, status: m.status, completedAt: m.completedAt,
        uploadedAt: m.createdAt, uploadedBy: m.createdByName || m.createdBy || "", fileName: m.fileName || "",
        bins: m.bins.length, totalLines: m.totalLines, totalUnits: m.totalUnits, ...s,
      };
    }),
  };
}

async function listGet(u, b) {
  const lid = clean(b.id);
  const [metaRaw, flat] = await pipe([["GET", `pl:${lid}`], ["HGETALL", `pl:${lid}:p`]]);
  const meta = parse(metaRaw);
  if (!meta) throw err(404, "Pick list not found");
  if (!canWarehouse(u, meta.warehouse)) throw err(403, "You do not have access to this warehouse");
  const rk = rkOf(b.remark);
  const picks = {};
  for (let i = 0; i < (flat || []).length; i += 2) picks[flat[i]] = parse(flat[i + 1]);
  const [R, claims] = await Promise.all([rk == null ? null : getRm(meta), meta.bins.length ? cmd("MGET", ...meta.bins.map((x) => `pl:${meta.id}:c:${x.idx}`)) : []]);
  const bins = [];
  meta.bins.forEach((x, k) => {
    const p = binProgress(meta, x, picks, R, rk);
    if (!p.lines) return; // is remark ki koi line is bin mein nahi
    const holder = claims[k];
    const o = {
      idx: x.idx, name: x.name, lines: p.lines, units: p.units, doneLines: p.doneLines, pickedUnits: p.pickedUnits,
      state: p.done ? "done" : p.pickedUnits > 0 || p.doneLines > 0 ? "partial" : "pending",
      busy: !!holder && !p.done, mine: holder === u.id,
    };
    // dusre user ka naam sirf admin ko dikhta hai
    if (u.role === "admin" && holder && !p.done) o.holder = holder;
    bins.push(o);
  });
  const s = summarize(meta, picks, R, rk);
  return {
    list: { id: meta.id, date: meta.date, type: meta.type, warehouse: meta.warehouse, status: meta.status, completedAt: meta.completedAt,
      totalLines: s.rLines, totalUnits: s.rUnits, doneLines: s.doneLines, pickedUnits: s.pickedUnits, doneBins: s.doneBins },
    bins,
  };
}

// Warehouse ki har pick list mein har remark ka hisaab (home screen par remark select karne ke liye)
async function remarkStats(u, b) {
  const wh = clean(b.warehouse), one = clean(b.id);
  const ids = one ? [one] : (await cmd("SMEMBERS", "lists")) || [];
  if (!ids.length || (!wh && !one)) return { lists: [] };
  let metas = (await cmd("MGET", ...ids.map((i) => `pl:${i}`))).map(parse).filter(Boolean).filter((m) => (one || m.warehouse === wh) && canWarehouse(u, m.warehouse));
  metas.sort((a, c) => c.date.localeCompare(a.date) || c.createdAt - a.createdAt);
  metas = metas.slice(0, 80);
  const lists = await Promise.all(metas.map(async (m) => {
    const R = await getRm(m);
    const completed = m.status === "completed";
    const picks = completed ? {} : await getPicks(m.id);
    const keys = new Map();
    R.n.forEach((n) => { const k = norm(n); if (!keys.has(k)) keys.set(k, clean(n)); });
    const remarks = [...keys].map(([key, name]) => {
      const s = summarize(m, picks, R, key);
      return { key, name, bins: s.rBins, lines: s.rLines, units: s.rUnits, pickedUnits: completed ? s.rUnits : s.pickedUnits, doneBins: completed ? s.rBins : s.doneBins };
    });
    return { id: m.id, remarks };
  }));
  return { lists };
}

async function binOpen(u, b) {
  const lid = clean(b.id), rk = rkOf(b.remark);
  const [metaRaw, flat, rmRaw] = await pipe([["GET", `pl:${lid}`], ["HGETALL", `pl:${lid}:p`], ["GET", `pl:${lid}:rm`]]);
  const meta = parse(metaRaw);
  if (!meta) throw err(404, "Pick list not found");
  if (!canWarehouse(u, meta.warehouse)) throw err(403, "You do not have access to this warehouse");
  if (meta.status === "completed") throw err(409, "This pick list is already completed");
  const bin = meta.bins.find((x) => norm(x.name) === norm(b.bin));
  if (!bin) throw err(404, `Bin "${clean(b.bin)}" is not in this pick list`);
  const picks = {};
  for (let i = 0; i < (flat || []).length; i += 2) picks[flat[i]] = parse(flat[i + 1]);
  let R = null;
  if (rk != null) { R = parse(rmRaw); if (!(R && Array.isArray(R.b) && R.b.length === meta.bins.length)) R = await getRm(meta); }
  const bp = binProgress(meta, bin, picks, R, rk);
  if (!bp.lines) throw err(404, `Bin ${bin.name} has no items for this remark`);
  if (bp.done) throw err(409, `Bin ${bin.name} is already closed`);
  const key = `pl:${meta.id}:c:${bin.idx}`;
  // claim + holder + bin lines: ek hi round trip mein
  const [got, holder, linesRaw] = await pipe([["SET", key, u.id, "NX", "EX", CLAIM_SECONDS], ["GET", key], ["GET", `pl:${meta.id}:b:${bin.idx}`]]);
  if (got !== "OK") {
    if (holder !== u.id) throw err(423, `Another user is picking in bin ${bin.name} right now`);
    await cmd("EXPIRE", key, CLAIM_SECONDS);
  }
  const lines = parse(linesRaw);
  return {
    bin: { idx: bin.idx, name: bin.name },
    list: { id: meta.id, date: meta.date, type: meta.type, warehouse: meta.warehouse },
    lines: lines.map((l, i) => {
      const r = picks[lineId(bin.idx, i)];
      return { i, sku: l.sku, name: l.name, remark: l.remark || "", barcode: l.barcode, link: l.link || "", qty: l.qty, picked: r ? Math.min(r.q || 0, l.qty) : 0, short: !!(r && r.short) };
    }).filter((l) => rk == null || rmKey(R, bin.idx, l.i) === rk),
  };
}

async function binRelease(u, b) {
  const key = `pl:${clean(b.id)}:c:${parseInt(b.idx, 10)}`;
  if ((await cmd("GET", key)) === u.id) await cmd("DEL", key);
  return { ok: true };
}

async function pick(u, b) {
  const id = clean(b.id), idx = parseInt(b.idx, 10), i = parseInt(b.i, 10);
  const key = `pl:${id}:c:${idx}`, field = lineId(idx, i);
  // Ek hi round trip mein sab padh lo (fast)
  const [metaRaw, holder, linesRaw, recRaw, cfgRaw] = await pipe([["GET", `pl:${id}`], ["GET", key], ["GET", `pl:${id}:b:${idx}`], ["HGET", `pl:${id}:p`, field], ["GET", "cfg"]]);
  const prefixes = ({ ...DEFAULT_CONFIG, ...(parse(cfgRaw) || {}) }).scanPrefixes;
  const meta = parse(metaRaw);
  if (!meta) throw err(404, "Pick list not found");
  if (meta.status === "completed") throw err(409, "This pick list is already completed");
  const bin = meta.bins[idx];
  if (!bin || !(i >= 0 && i < bin.lines)) throw err(400, "Line not found");
  if (holder && holder !== u.id) throw err(423, "This bin now belongs to another user");
  const line = parse(linesRaw)[i];
  // Server par bhi exact match check: galat product kabhi accept nahi hoga
  if (!clean(b.code) || !lineMatches(b.code, line, prefixes))
    throw err(422, `Wrong product! Scanned "${clean(b.code)}", expected ${line.sku}`);
  const rec = parse(recRaw) || { q: 0 };
  const remaining = line.qty - rec.q;
  const qty = parseInt(b.qty, 10);
  if (!(qty > 0)) throw err(400, "Invalid quantity");
  if (qty > remaining) throw err(400, `Only ${remaining} qty remaining`);
  rec.q += qty;
  rec.by = u.id; rec.at = Date.now(); rec.m = b.method === "scan" ? "scan" : "manual";
  if (b.short === true && rec.q < line.qty) rec.short = true;
  const ids = bin.q.map((_, k) => lineId(idx, k));
  const res = await pipe([
    ["HSET", `pl:${id}:p`, field, JSON.stringify(rec)],
    holder ? ["EXPIRE", key, CLAIM_SECONDS] : ["SET", key, u.id, "EX", CLAIM_SECONDS],
    ["HMGET", `pl:${id}:p`, ...ids],
  ]);
  const binDone = res[2].every((v, k) => { const r = parse(v); return !!r && (r.q >= bin.q[k] || r.short === true); });
  let listDone = false;
  if (binDone) {
    await cmd("DEL", key);
    const picks = await getPicks(id);
    if (summarize(meta, picks).doneBins === meta.bins.length) {
      meta.status = "completed"; meta.completedAt = Date.now();
      await cmd("SET", `pl:${id}`, JSON.stringify(meta));
      listDone = true;
    }
  }
  return { ok: true, picked: Math.min(rec.q, line.qty), binDone, listDone };
}

// Line pe "nahi mila / short" mark karna (scan ke bina), sirf jab user ne confirm kiya
async function shortLine(u, b) {
  const meta = await getMeta(b.id);
  if (meta.status === "completed") throw err(409, "This pick list is already completed");
  const bin = meta.bins[parseInt(b.idx, 10)];
  const i = parseInt(b.i, 10);
  if (!bin || !(i >= 0 && i < bin.lines)) throw err(400, "Line not found");
  const key = `pl:${meta.id}:c:${bin.idx}`;
  if ((await cmd("GET", key)) !== u.id) throw err(423, "This bin is not assigned to you");
  await cmd("EXPIRE", key, CLAIM_SECONDS);
  const field = lineId(bin.idx, i);
  const rec = parse(await cmd("HGET", `pl:${meta.id}:p`, field)) || { q: 0 };
  rec.short = true; rec.by = u.id; rec.at = Date.now(); rec.m = rec.m || "manual";
  await cmd("HSET", `pl:${meta.id}:p`, field, JSON.stringify(rec));
  const picks = await getPicks(meta.id);
  const bp = binProgress(meta, bin, picks);
  let listDone = false;
  if (bp.done) {
    await cmd("DEL", key);
    if (summarize(meta, picks).doneBins === meta.bins.length) {
      meta.status = "completed"; meta.completedAt = Date.now();
      await cmd("SET", `pl:${meta.id}`, JSON.stringify(meta));
      listDone = true;
    }
  }
  return { ok: true, binDone: bp.done, listDone };
}

// ---------- report (ek hi report) ----------
async function report(u, b) {
  needAdmin(u);
  const ids = (await cmd("SMEMBERS", "lists")) || [];
  let metas = ids.length ? (await cmd("MGET", ...ids.map((i) => `pl:${i}`))).map(parse).filter(Boolean) : [];
  if (Array.isArray(b.ids) && b.ids.length) metas = metas.filter((m) => b.ids.includes(m.id));
  if (b.from) metas = metas.filter((m) => m.date >= b.from);
  if (b.to) metas = metas.filter((m) => m.date <= b.to);
  if (b.warehouse) metas = metas.filter((m) => m.warehouse === b.warehouse);
  metas.sort((a, c) => a.date.localeCompare(c.date) || a.createdAt - c.createdAt);
  const rows = [];
  for (const m of metas) {
    const picks = await getPicks(m.id);
    const blobs = await pipe(m.bins.map((x) => ["GET", `pl:${m.id}:b:${x.idx}`]));
    m.bins.forEach((x, k) => {
      parse(blobs[k]).forEach((l, i) => {
        const r = picks[lineId(x.idx, i)];
        const picked = r ? Math.min(r.q || 0, l.qty) : 0;
        const status = picked >= l.qty ? "Done" : r && r.short ? "Short" : picked > 0 ? "Partial" : "Pending";
        rows.push({
          id: m.id, date: m.date, type: m.type, warehouse: m.warehouse, listStatus: m.status === "completed" ? "Completed" : "Open",
          bin: x.name, sku: l.sku, name: l.name, remark: l.remark || "", required: l.qty, picked, pending: status === "Short" ? 0 : l.qty - picked,
          shortQty: status === "Short" ? l.qty - picked : 0, status, by: r ? r.by : "", at: r ? r.at : null, method: r ? r.m : "",
        });
      });
    });
  }
  return { rows };
}

// Photo: ek baar mil gayi to hamesha ke liye cache; na mile to 1 din baad dobara try.
// Ab product ki SAARI photos (website ki slider jaisi) list mein aati hain: { url (pehli), urls: [...] }
const _imgMem = new Map();
async function image(u, b) {
  const cfg = await getConfig();
  const sku = clean(b.sku);
  const link = clean(b.link);
  if ((!cfg.imageSite && !link && !process.env.GOOGLE_API_KEY && !(cfg.imagePatterns || []).length) || !sku) return { url: null, urls: [] };
  const field = norm(sku) + (link ? "|L" : "");
  const fresh = b.fresh === true && u.role === "admin";
  const mem = _imgMem.get(field);
  if (!fresh && mem) return { url: mem[0] || null, urls: mem, via: "cache" };
  const [hitRaw, knownRaw] = await pipe([["HGET", "imgc3", field], ["SMEMBERS", "imgfolders"]]);
  if (!fresh) {
    const hit = parse(hitRaw);
    if (hit && hit.us && hit.us.length) _imgMem.set(field, hit.us);
    if (hit && ((hit.us && hit.us.length) || (!hit.us?.length && Date.now() - hit.t < 24 * 3600 * 1000))) return { url: (hit.us || [])[0] || null, urls: hit.us || [], via: "cache" };
  }
  let urls = [], via = "";
  const patterns = cfg.imagePatterns || [];
  if (link) {
    let ok = false;
    try {
      const lu = new URL(link);
      const siteHost = cfg.imageSite ? new URL(cfg.imageSite).hostname.replace(/^www\./, "") : "";
      const host = lu.hostname.replace(/^www\./, "");
      ok = lu.protocol === "https:" && !/^(localhost|\d+\.\d+\.\d+\.\d+|\[)/i.test(lu.hostname) && (!siteHost || host === siteHost || host.endsWith("." + siteHost));
    } catch (e) {}
    if (ok) { urls = await photoFromLink(link, sku); via = "product link"; }
  }
  if (!urls.length && patterns.length) {
    const [lo, hi] = String(cfg.imageRange || "200-350").split("-").map(Number);
    const known = (knownRaw || []).map(Number).filter((n) => n >= 0);
    const hit = await probePatterns(patterns, sku, [lo, hi], known);
    if (hit) { urls = [hit.url]; via = "URL pattern"; if (hit.n != null) await cmd("SADD", "imgfolders", String(hit.n)); }
  }
  if (!urls.length && cfg.imageSite) { urls = await findPhoto(cfg.imageSite, [sku, clean(b.name)]); via = "website search"; }
  if (!urls.length) { const g = await viaGoogle(clean(b.name) ? `${sku} ${clean(b.name)}` : sku); if (g) { urls = [g]; via = "Google"; } }
  urls = uniq(urls).slice(0, MAX_PHOTOS);
  // Jo bhi pehli photo mili, uske saath ki baaki photos (_1_, _2_ ...) bhi jod do
  if (urls.length) { try { urls = await expandPhotos(urls, patterns, sku); } catch (e) {} }
  if (!urls.length) via = "";
  if (urls.length) _imgMem.set(field, urls); else _imgMem.delete(field);
  await cmd("HSET", "imgc3", field, JSON.stringify({ us: urls, t: Date.now() }));
  return { url: urls[0] || null, urls, via };
}

// Upload log: admin ko pata rahe kaun si pick list kisne, kab, kis file se upload ki
async function uploads(u, b) {
  needAdmin(u);
  const ids = (await cmd("SMEMBERS", "lists")) || [];
  let metas = ids.length ? (await cmd("MGET", ...ids.map((i) => `pl:${i}`))).map(parse).filter(Boolean) : [];
  if (b.from) metas = metas.filter((m) => m.date >= b.from);
  if (b.to) metas = metas.filter((m) => m.date <= b.to);
  if (b.warehouse) metas = metas.filter((m) => m.warehouse === b.warehouse);
  metas.sort((a, c) => a.createdAt - c.createdAt);
  const flats = await pipe(metas.map((m) => ["HGETALL", `pl:${m.id}:p`]));
  const per = metas.map((m, k) => {
    const picks = {}, f = flats[k] || [];
    for (let i = 0; i < f.length; i += 2) picks[f[i]] = parse(f[i + 1]);
    const s = m.status === "completed" ? { pickedUnits: m.totalUnits, doneBins: m.bins.length } : summarize(m, picks);
    return { m, s };
  });
  // Ek upload (ek file) = ek line, chahe usme kitni bhi warehouse hon
  const groups = [];
  for (const x of per) {
    const m = x.m;
    const g = groups.find((y) => (m.batch && y.batch === m.batch) || (!m.batch && !y.batch && y.createdBy === m.createdBy && y.type === m.type && y.date === m.date && (y.fileName || "") === (m.fileName || "") && Math.abs(m.createdAt - y.createdAt) < 120000));
    if (g) g.items.push(x);
    else groups.push({ batch: m.batch, createdBy: m.createdBy, type: m.type, date: m.date, fileName: m.fileName, createdAt: m.createdAt, items: [x] });
  }
  return {
    rows: groups.map((g) => {
      const ms = g.items.map((x) => x.m), sum = (f) => g.items.reduce((a, x) => a + f(x), 0);
      const units = sum((x) => x.m.totalUnits), picked = sum((x) => x.s.pickedUnits);
      const allDone = ms.every((m) => m.status === "completed");
      return {
        id: ms[0].id, ids: ms.map((m) => m.id), uploadedAt: g.createdAt, uploadedBy: ms[0].createdByName || ms[0].createdBy || "", fileName: ms[0].fileName || "",
        date: g.date, type: g.type, warehouse: [...new Set(ms.map((m) => m.warehouse))].sort((a, c) => a.localeCompare(c, undefined, { numeric: true })).join(", "), warehouseCount: ms.length,
        bins: sum((x) => x.m.bins.length), lines: sum((x) => x.m.totalLines), units, skipped: sum((x) => x.m.skipped || 0),
        pickedUnits: picked, pendingUnits: units - picked, doneBins: sum((x) => x.s.doneBins),
        status: allDone ? "Completed" : picked ? "Partial" : "Not started", completedAt: allDone ? Math.max(...ms.map((m) => m.completedAt || 0)) || null : null,
      };
    }),
  };
}

// ---------- router ----------
const routes = {
  config: async (u) => ({ config: await cfgOut() }),
  "config-set": configSet,
  me: async (u) => ({ user: { id: u.id, name: u.name, role: u.role, warehouses: u.warehouses || [] }, config: await cfgOut() }),
  users: async (u) => ({ users: await usersList(u) }),
  "user-save": userSave,
  "user-delete": userDelete,
  "list-create": listCreate,
  "list-delete": listDelete,
  "list-edit": listEdit,
  lists: listsList,
  remarks: remarkStats,
  list: listGet,
  "bin-open": binOpen,
  "bin-release": binRelease,
  pick,
  short: shortLine,
  report,
  uploads,
  image,
};

async function handle(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") throw err(405, "Use POST");
    const action = req.query.action;
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (action === "login") return res.status(200).json(await login(body));
    const fn = routes[action];
    if (!fn) throw err(404, "Unknown action");
    const user = await authenticate(req, !["pick", "short", "bin-release"].includes(action));
    res.status(200).json(await fn(user, body));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : "Server error: " + e.message });
  }
}

module.exports = { handle };
