const B = "http://localhost:3000/api/";
const call = async (a, body, tok) => { const r = await fetch(B + a, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body || {}) }); return { s: r.status, j: await r.json() }; };
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
(async () => {
  const a = (await call("login", { id: "admin", password: "admin123" })).j.token;
  ok(!!a, "admin login");
  ok((await call("login", { id: "admin", password: "bad" })).s === 401, "bad login rejected");
  ok((await call("user-save", { id: "ram", name: "Ram", password: "1234" }, a)).s === 200, "create user ram");
  ok((await call("user-save", { id: "sham", name: "Sham", password: "1234" }, a)).s === 200, "create user sham");
  const ram = (await call("login", { id: "ram", password: "1234" })).j.token, sham = (await call("login", { id: "sham", password: "1234" })).j.token;
  ok((await call("lists", {}, ram)).s === 200 && (await call("users", {}, ram)).s === 403, "picker cannot admin");
  const rows = [
    { bin: "A-01", sku: "SKU1", qty: 2, name: "Shirt" }, { bin: "A-01", sku: "SKU2", qty: 1, name: "Pant" },
    { bin: "A-02", sku: "SKU3", qty: 1, name: "Cap" }, { bin: "", sku: "X", qty: 1 },
  ];
  const c = await call("list-create", { date: "2026-12-08", type: "India Pick List", warehouse: "Delhi", rows }, a);
  ok(c.s === 200 && c.j.bins === 2 && c.j.skipped === 1, "list create " + JSON.stringify(c.j));
  const id = c.j.created[0].id;
  let l = (await call("lists", { warehouse: "Delhi" }, ram)).j.lists;
  ok(l.length === 1 && l[0].totalUnits === 4, "list visible to picker");
  ok((await call("bin-open", { id, bin: "a-01" }, ram)).s === 200, "ram opens A-01 (case-insens)");
  ok((await call("bin-open", { id, bin: "A-01" }, sham)).s === 423, "sham blocked from A-01");
  ok((await call("bin-open", { id, bin: "ZZ" }, sham)).s === 404, "unknown bin");
  let p = await call("pick", { id, idx: 0, i: 0, qty: 1, code: "SKU9", method: "scan" }, ram);
  ok(p.s === 422, "wrong product rejected: " + p.j.error);
  p = await call("pick", { id, idx: 0, i: 0, qty: 3, code: "sku1", method: "scan" }, ram);
  ok(p.s === 400, "over-qty rejected");
  p = await call("pick", { id, idx: 0, i: 0, qty: 2, code: "sku1", method: "scan" }, ram);
  ok(p.s === 200 && !p.j.binDone, "pick line 1");
  let g = (await call("list", { id }, sham)).j;
  ok(g.bins[0].busy && !g.bins[0].holder && g.bins[0].state === "partial", "sham sees busy, no name");
  g = (await call("list", { id }, a)).j;
  ok(g.bins[0].holder === "ram", "admin sees holder");
  p = await call("pick", { id, idx: 0, i: 1, qty: 1, code: "SKU2", method: "manual" }, ram);
  ok(p.j.binDone === true && !p.j.listDone, "bin closed");
  ok((await call("bin-open", { id, bin: "A-01" }, sham)).s === 409, "closed bin cannot reopen");
  ok((await call("bin-open", { id, bin: "A-02" }, sham)).s === 200, "sham opens A-02");
  p = await call("pick", { id, idx: 1, i: 0, qty: 1, code: "STK01SKU3", method: "scan" }, sham);
  ok(p.s === 200, "STK01 prefix scan accepted");
  ok(p.j.listDone === true, "list auto completed");
  ok((await call("bin-open", { id, bin: "A-02" }, sham)).s === 409, "completed list locked");
  const r = (await call("report", {}, a)).j.rows;
  ok(r.length === 3 && r.every((x) => x.status === "Done") && r[0].by === "ram", "report rows " + r.length);
  ok((await call("report", {}, ram)).s === 403, "report admin only");
  const up = (await call("uploads", {}, a)).j.rows;
  ok(up.length >= 1 && up[0].uploadedBy && up[0].units === 4, "uploads report rows");
  ok((await call("uploads", {}, ram)).s === 403, "uploads admin only");
  // short flow
  const c2 = (await call("list-create", { date: "2026-12-08", type: "DF Pick List", rows: [{ bin: "B1", sku: "S9", qty: 3, warehouse: "Delhi" }, { bin: "M1", sku: "S7", qty: 1, warehouse: "Mumbai" }] }, a)).j.created.find((x) => x.warehouse === "Delhi");
  ok((await call("lists", { warehouse: "Mumbai" }, a)).j.lists.length === 1, "one file -> separate list per warehouse");
  await call("bin-open", { id: c2.id, bin: "B1" }, ram);
  await call("pick", { id: c2.id, idx: 0, i: 0, qty: 1, code: "S9", method: "scan" }, ram);
  const sh = await call("short", { id: c2.id, idx: 0, i: 0 }, ram);
  ok(sh.j.binDone && sh.j.listDone, "short closes line");
  const r2 = (await call("report", { ids: [c2.id] }, a)).j.rows;
  ok(r2[0].status === "Short" && r2[0].shortQty === 2, "report shows Short");
  ok((await call("list-delete", { id: c2.id }, a)).s === 200, "delete list");
})();
