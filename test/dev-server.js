// Local dev: mock Upstash + static files + /api. Chalane ke liye: node test/dev-server.js
const http = require("http"), fs = require("fs"), path = require("path");
const mock = require("./mock-upstash");
process.env.UPSTASH_REDIS_REST_URL = "http://127.0.0.1:8799";
process.env.UPSTASH_REDIS_REST_TOKEN = "x";
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const { handle } = require("../lib/handlers");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/json" };
mock.start(8799).then(() => {
  http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname.startsWith("/api/")) {
      let d = ""; req.on("data", (x) => (d += x));
      req.on("end", () => {
        req.query = { action: u.pathname.slice(5) }; req.body = d || "{}";
        res.status = (c) => { res.statusCode = c; return res; };
        res.json = (j) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(j)); };
        handle(req, res);
      });
      return;
    }
    let f = path.join(__dirname, "../public", u.pathname === "/" ? "index.html" : u.pathname);
    if (!fs.existsSync(f)) { res.statusCode = 404; return res.end("nf"); }
    res.setHeader("content-type", types[path.extname(f)] || "application/octet-stream");
    res.end(fs.readFileSync(f));
  }).listen(process.env.PORT || 3000, () => console.log("http://localhost:" + (process.env.PORT || 3000)));
});
