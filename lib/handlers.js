const { cmd, pipe } = require("./redis");
const { sign, verify, hashPw, checkPw, safeEq } = require("./auth");

const CLAIM_SECONDS = 20 * 60; // bin ek user ke naam 20 min tak (har pick par refresh)
const norm = (s) => String(s == null ? "" : s).trim().toUpperCase();
const clean = (s) => String(s == null ? "" : s).trim();
const err = (status, message) => Object.assign(new Error(message), { status });
const parse = (s) => (s ? JSON.parse(s) : null);

const DEFAULT_CONFIG = {
  warehouses: [],
  types: ["India Pick List", "DF Pick List"],
  imageLinks: [{ label: "Google Images", url: "https://www.google.com/search?tbm=isch&q={sku}" }],
};

async function getConfig() {
  const c = parse(await cmd("GET", "cfg")) || {};
  return { ...DEFAULT_CONFIG, ...c };
}

// ---------- login / session ----------
async function login({ id, password }) {
  id = clean(id).toLowerCase();
  if (!id || !password) throw err(400, "User id aur password dalo");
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
  if (!user) throw err(401, "User id ya password galat hai");
  const token = sign({ ...user, exp: Date.now() + 12 * 3600 * 1000 });
  return { token, user };
}

async function authenticate(req) {
  const h = req.headers.authorization || "";
  const p = verify(h.replace(/^Bearer /, ""));
  if (!p) throw err(401, "Dobara login karo");
  const adminId = (process.env.ADMIN_USER || "admin").toLowerCase();
  if (p.id !== adminId) {
    const u = parse(await cmd("HGET", "users", p.id));
    if (!u || u.active === false) throw err(401, "Ye user band kar diya gaya hai");
    p.warehouses = u.warehouses || [];
    p.role = u.role === "admin" ? "admin" : "picker";
    p.name = u.name || p.id;
  }
  return p;
}

const needAdmin = (u) => { if (u.role !== "admin") throw err(403, "Sirf admin ke liye"); };
const canWarehouse = (u, wh) => u.role === "admin" || !u.warehouses || !u.warehouses.length || u.warehouses.includes(wh);

// ---------- progress helpers ----------
const lineId = (idx, i) => idx + "." + i;
const lineDone = (meta, bin, i, rec) => !!rec && (rec.q >= bin.q[i] || rec.short === true);

function binProgress(meta, bin, picks) {
  let doneLines = 0, pickedUnits = 0;
  for (let i = 0; i < bin.lines; i++) {
    const rec = picks[lineId(bin.idx, i)];
    if (rec) pickedUnits += Math.min(rec.q || 0, bin.q[i]);
    if (lineDone(meta, bin, i, rec)) doneLines++;
  }
  return { doneLines, pickedUnits, done: doneLines === bin.lines };
}

async function getPicks(id) {
  const flat = (await cmd("HGETALL", `pl:${id}:p`)) || [];
  const o = {};
  for (let i = 0; i < flat.length; i += 2) o[flat[i]] = parse(flat[i + 1]);
  return o;
}

async function getMeta(id) {
  const m = parse(await cmd("GET", `pl:${id}`));
  if (!m) throw err(404, "Pick list nahi mili");
  return m;
}

function summarize(meta, picks) {
  let doneLines = 0, pickedUnits = 0, doneBins = 0;
  for (const b of meta.bins) {
    const p = binProgress(meta, b, picks);
    doneLines += p.doneLines; pickedUnits += p.pickedUnits; if (p.done) doneBins++;
  }
  return { doneLines, pickedUnits, doneBins };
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
  await cmd("SET", "cfg", JSON.stringify(c));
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
  if (!/^[a-z0-9._-]{2,30}$/.test(id)) throw err(400, "User id 2-30 chhote letters/numbers ka ho (spaces nahi)");
  if (id === (process.env.ADMIN_USER || "admin").toLowerCase()) throw err(400, "Ye id admin ke liye reserved hai");
  const old = parse(await cmd("HGET", "users", id));
  if (!old && (!b.password || String(b.password).length < 4)) throw err(400, "Password kam se kam 4 character ka ho");
  const rec = old || {};
  rec.name = clean(b.name) || id;
  rec.role = b.role === "admin" ? "admin" : "picker";
  rec.active = b.active !== false;
  rec.warehouses = (b.warehouses || []).map(clean).filter(Boolean);
  if (b.password) {
    if (String(b.password).length < 4) throw err(400, "Password kam se kam 4 character ka ho");
    const { salt, h } = hashPw(b.password);
    rec.salt = salt; rec.h = h;
  }
  await cmd("HSET", "users", id, JSON.stringify(rec));
  return { ok: true };
}

async function userDelete(u, b) {
  needAdmin(u);
  await cmd("HDEL", "users", clean(b.id).toLowerCase());
  return { ok: true };
}

// ---------- pick lists ----------
async function listCreate(u, b) {
  needAdmin(u);
  const cfg = await getConfig();
  const date = clean(b.date), type = clean(b.type), warehouse = clean(b.warehouse);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw err(400, "Date sahi nahi hai");
  if (!type) throw err(400, "Pick list type chuno");
  if (!warehouse) throw err(400, "Warehouse chuno");
  const groups = new Map();
  let skipped = 0;
  for (const r of b.rows || []) {
    const bin = clean(r.bin), sku = clean(r.sku);
    if (!bin || !sku) { skipped++; continue; }
    let qty = parseInt(String(r.qty).replace(/[^\d.]/g, ""), 10);
    if (!(qty > 0)) qty = 1;
    const k = norm(bin);
    if (!groups.has(k)) groups.set(k, { name: bin, lines: [] });
    groups.get(k).lines.push({ sku, name: clean(r.name), barcode: clean(r.barcode), qty });
  }
  if (!groups.size) throw err(400, "File mein koi valid row nahi mili (bin aur sku zaroori hain)");
  const sorted = [...groups.values()].sort((a, c) => a.name.localeCompare(c.name, undefined, { numeric: true }));
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const meta = {
    id, date, type, warehouse, status: "open", createdAt: Date.now(), createdBy: u.id,
    totalLines: 0, totalUnits: 0, skipped,
    bins: sorted.map((g, idx) => {
      const q = g.lines.map((l) => l.qty);
      return { idx, name: g.name, lines: g.lines.length, units: q.reduce((a, c) => a + c, 0), q };
    }),
  };
  meta.totalLines = meta.bins.reduce((a, x) => a + x.lines, 0);
  meta.totalUnits = meta.bins.reduce((a, x) => a + x.units, 0);
  if (!cfg.warehouses.includes(warehouse)) { cfg.warehouses.push(warehouse); await cmd("SET", "cfg", JSON.stringify(cfg)); }
  const cmds = sorted.map((g, idx) => ["SET", `pl:${id}:b:${idx}`, JSON.stringify(g.lines)]);
  for (let i = 0; i < cmds.length; i += 200) await pipe(cmds.slice(i, i + 200));
  await pipe([["SET", `pl:${id}`, JSON.stringify(meta)], ["SADD", "lists", id]]);
  return { id, bins: meta.bins.length, lines: meta.totalLines, units: meta.totalUnits, skipped };
}

async function listDelete(u, b) {
  needAdmin(u);
  const meta = await getMeta(b.id);
  const keys = [`pl:${meta.id}`, `pl:${meta.id}:p`, ...meta.bins.map((x) => `pl:${meta.id}:b:${x.idx}`), ...meta.bins.map((x) => `pl:${meta.id}:c:${x.idx}`)];
  for (let i = 0; i < keys.length; i += 200) await cmd("DEL", ...keys.slice(i, i + 200));
  await cmd("SREM", "lists", meta.id);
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
        bins: m.bins.length, totalLines: m.totalLines, totalUnits: m.totalUnits, ...s,
      };
    }),
  };
}

async function listGet(u, b) {
  const meta = await getMeta(b.id);
  if (!canWarehouse(u, meta.warehouse)) throw err(403, "Is warehouse ka access nahi hai");
  const [picks, claims] = await Promise.all([getPicks(meta.id), cmd("MGET", ...meta.bins.map((x) => `pl:${meta.id}:c:${x.idx}`))]);
  const bins = meta.bins.map((x, k) => {
    const p = binProgress(meta, x, picks);
    const holder = claims[k];
    const o = {
      idx: x.idx, name: x.name, lines: x.lines, units: x.units, doneLines: p.doneLines, pickedUnits: p.pickedUnits,
      state: p.done ? "done" : p.pickedUnits > 0 || p.doneLines > 0 ? "partial" : "pending",
      busy: !!holder && !p.done, mine: holder === u.id,
    };
    // dusre user ka naam sirf admin ko dikhta hai
    if (u.role === "admin" && holder && !p.done) o.holder = holder;
    return o;
  });
  const s = summarize(meta, picks);
  return {
    list: { id: meta.id, date: meta.date, type: meta.type, warehouse: meta.warehouse, status: meta.status, completedAt: meta.completedAt,
      totalLines: meta.totalLines, totalUnits: meta.totalUnits, ...s },
    bins,
  };
}

async function binOpen(u, b) {
  const meta = await getMeta(b.id);
  if (!canWarehouse(u, meta.warehouse)) throw err(403, "Is warehouse ka access nahi hai");
  if (meta.status === "completed") throw err(409, "Ye pick list complete ho chuki hai");
  const bin = meta.bins.find((x) => norm(x.name) === norm(b.bin));
  if (!bin) throw err(404, `Bin "${clean(b.bin)}" is pick list mein nahi hai`);
  const picks = await getPicks(meta.id);
  if (binProgress(meta, bin, picks).done) throw err(409, `Bin ${bin.name} pehle hi close ho chuka hai`);
  const key = `pl:${meta.id}:c:${bin.idx}`;
  const got = await cmd("SET", key, u.id, "NX", "EX", CLAIM_SECONDS);
  if (got !== "OK") {
    const holder = await cmd("GET", key);
    if (holder !== u.id) throw err(423, `Bin ${bin.name} par abhi koi aur user pick kar raha hai`);
    await cmd("EXPIRE", key, CLAIM_SECONDS);
  }
  const lines = parse(await cmd("GET", `pl:${meta.id}:b:${bin.idx}`));
  return {
    bin: { idx: bin.idx, name: bin.name },
    list: { id: meta.id, date: meta.date, type: meta.type, warehouse: meta.warehouse },
    lines: lines.map((l, i) => {
      const r = picks[lineId(bin.idx, i)];
      return { i, sku: l.sku, name: l.name, barcode: l.barcode, qty: l.qty, picked: r ? Math.min(r.q || 0, l.qty) : 0, short: !!(r && r.short) };
    }),
  };
}

async function binRelease(u, b) {
  const key = `pl:${clean(b.id)}:c:${parseInt(b.idx, 10)}`;
  if ((await cmd("GET", key)) === u.id) await cmd("DEL", key);
  return { ok: true };
}

async function pick(u, b) {
  const meta = await getMeta(b.id);
  if (meta.status === "completed") throw err(409, "Ye pick list complete ho chuki hai");
  const bin = meta.bins[parseInt(b.idx, 10)];
  const i = parseInt(b.i, 10);
  if (!bin || !(i >= 0 && i < bin.lines)) throw err(400, "Line nahi mili");
  const key = `pl:${meta.id}:c:${bin.idx}`;
  const holder = await cmd("GET", key);
  if (holder && holder !== u.id) throw err(423, "Ye bin ab kisi aur user ke paas hai");
  if (!holder) await cmd("SET", key, u.id, "EX", CLAIM_SECONDS);
  else await cmd("EXPIRE", key, CLAIM_SECONDS);

  const lines = parse(await cmd("GET", `pl:${meta.id}:b:${bin.idx}`));
  const line = lines[i];
  // Server par bhi exact match check: galat product kabhi accept nahi hoga
  const code = norm(b.code);
  if (!code || (code !== norm(line.sku) && (!line.barcode || code !== norm(line.barcode))))
    throw err(422, `Galat product! Ye "${clean(b.code)}" hai, chahiye ${line.sku}`);

  const field = lineId(bin.idx, i);
  const rec = parse(await cmd("HGET", `pl:${meta.id}:p`, field)) || { q: 0 };
  const remaining = line.qty - rec.q;
  let qty = parseInt(b.qty, 10);
  if (!(qty > 0)) throw err(400, "Qty sahi nahi hai");
  if (qty > remaining) throw err(400, `Sirf ${remaining} qty baaki hai`);
  rec.q += qty;
  rec.by = u.id; rec.at = Date.now(); rec.m = b.method === "scan" ? "scan" : "manual";
  if (b.short === true && rec.q < line.qty) rec.short = true;
  await cmd("HSET", `pl:${meta.id}:p`, field, JSON.stringify(rec));

  const picks = await getPicks(meta.id);
  const bp = binProgress(meta, bin, picks);
  let listDone = false;
  if (bp.done) {
    await cmd("DEL", key);
    const s = summarize(meta, picks);
    if (s.doneBins === meta.bins.length) {
      meta.status = "completed"; meta.completedAt = Date.now();
      await cmd("SET", `pl:${meta.id}`, JSON.stringify(meta));
      listDone = true;
    }
  }
  return { ok: true, picked: Math.min(rec.q, line.qty), binDone: bp.done, listDone };
}

// Line pe "nahi mila / short" mark karna (scan ke bina), sirf jab user ne confirm kiya
async function shortLine(u, b) {
  const meta = await getMeta(b.id);
  if (meta.status === "completed") throw err(409, "Ye pick list complete ho chuki hai");
  const bin = meta.bins[parseInt(b.idx, 10)];
  const i = parseInt(b.i, 10);
  if (!bin || !(i >= 0 && i < bin.lines)) throw err(400, "Line nahi mili");
  const key = `pl:${meta.id}:c:${bin.idx}`;
  if ((await cmd("GET", key)) !== u.id) throw err(423, "Ye bin aapke naam par nahi hai");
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
          date: m.date, type: m.type, warehouse: m.warehouse, listStatus: m.status === "completed" ? "Completed" : "Open",
          bin: x.name, sku: l.sku, name: l.name, required: l.qty, picked, pending: status === "Short" ? 0 : l.qty - picked,
          shortQty: status === "Short" ? l.qty - picked : 0, status, by: r ? r.by : "", at: r ? r.at : null, method: r ? r.m : "",
        });
      });
    });
  }
  return { rows };
}

// ---------- router ----------
const routes = {
  config: async (u) => ({ config: await getConfig() }),
  "config-set": configSet,
  me: async (u) => ({ user: { id: u.id, name: u.name, role: u.role, warehouses: u.warehouses || [] }, config: await getConfig() }),
  users: async (u) => ({ users: await usersList(u) }),
  "user-save": userSave,
  "user-delete": userDelete,
  "list-create": listCreate,
  "list-delete": listDelete,
  lists: listsList,
  list: listGet,
  "bin-open": binOpen,
  "bin-release": binRelease,
  pick,
  short: shortLine,
  report,
};

async function handle(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "POST") throw err(405, "POST use karo");
    const action = req.query.action;
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (action === "login") return res.status(200).json(await login(body));
    const fn = routes[action];
    if (!fn) throw err(404, "Unknown action");
    const user = await authenticate(req);
    res.status(200).json(await fn(user, body));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : "Server error: " + e.message });
  }
}

module.exports = { handle };
