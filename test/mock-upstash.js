// Sirf local testing ke liye: Upstash ki nakal (memory mein)
const http = require("http");
const kv = new Map(), exp = new Map();
const alive = (k) => { if (exp.has(k) && exp.get(k) < Date.now()) { kv.delete(k); exp.delete(k); } return kv.has(k); };
function run([c, ...a]) {
  c = c.toUpperCase();
  switch (c) {
    case "GET": return alive(a[0]) ? kv.get(a[0]) : null;
    case "SET": {
      const nx = a.slice(2).map(String).map((s) => s.toUpperCase()).includes("NX");
      if (nx && alive(a[0])) return null;
      kv.set(a[0], String(a[1]));
      const i = a.findIndex((x) => String(x).toUpperCase() === "EX");
      if (i > 0) exp.set(a[0], Date.now() + a[i + 1] * 1000); else exp.delete(a[0]);
      return "OK";
    }
    case "MGET": return a.map((k) => (alive(k) ? kv.get(k) : null));
    case "DEL": return a.filter((k) => kv.delete(k)).length;
    case "EXPIRE": if (alive(a[0])) { exp.set(a[0], Date.now() + a[1] * 1000); return 1; } return 0;
    case "HGET": return alive(a[0]) ? (kv.get(a[0]).get(a[1]) ?? null) : null;
    case "HSET": { if (!alive(a[0])) kv.set(a[0], new Map()); const h = kv.get(a[0]); const n = h.has(a[1]) ? 0 : 1; h.set(a[1], String(a[2])); return n; }
    case "HMGET": return a.slice(1).map((f) => (alive(a[0]) ? (kv.get(a[0]).get(f) ?? null) : null));
    case "HDEL": return alive(a[0]) && kv.get(a[0]).delete(a[1]) ? 1 : 0;
    case "HGETALL": return alive(a[0]) ? [...kv.get(a[0])].flat() : [];
    case "SADD": { if (!alive(a[0])) kv.set(a[0], new Set()); a.slice(1).forEach((x) => kv.get(a[0]).add(x)); return 1; }
    case "SREM": alive(a[0]) && kv.get(a[0]).delete(a[1]); return 1;
    case "SMEMBERS": return alive(a[0]) ? [...kv.get(a[0])] : [];
  }
  throw new Error("mock: unsupported " + c);
}
function start(port) {
  return new Promise((ok) => {
    const s = http.createServer((req, res) => {
      let d = ""; req.on("data", (x) => (d += x));
      req.on("end", () => {
        const b = JSON.parse(d); const send = (j) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(j)); };
        try {
          if (req.url === "/pipeline") send(b.map((c) => ({ result: run(c) })));
          else send({ result: run(b) });
        } catch (e) { send({ error: e.message }); }
      });
    }).listen(port, () => ok(s));
  });
}
module.exports = { start };
