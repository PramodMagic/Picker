// Multi-photo test: node test/multi-photo-test.js
const http = require("http");
const { probePatterns, expandPhotos, photoFromLink } = require("../lib/image");
const files = { // path -> size (alag size = alag photo)
  "/product_img/250/SKU1/image.jpg": 1000, "/product_img/250/SKU1/SKU1_1_image.jpg": 1000, // dono ek hi photo (same size) -> ek hi dikhni chahiye
  "/product_img/250/SKU1/SKU1_2_image.jpg": 2000, "/product_img/250/SKU1/SKU1_3_image.jpg": 3000,
};
const srv = http.createServer((q, r) => {
  const p = q.url.split("?")[0];
  if (files[p]) { r.writeHead(200, { "content-type": "image/jpeg", "content-length": files[p] }); return r.end(q.method === "HEAD" ? undefined : Buffer.alloc(files[p])); }
  if (p === "/p/SKU9") { r.setHeader("content-type", "text/html"); return r.end('<script type="application/ld+json">{"@type":"Product","image":["/a/1.jpg","/a/2.jpg","/a/3.jpg"]}</script><meta property="og:image" content="/a/1.jpg"><img src="/related/other.jpg">'); }
  r.statusCode = 404; r.end();
}).listen(8802, async () => {
  const base = "http://127.0.0.1:8802";
  const pats = [base + "/product_img/{n}/{sku}/image.jpg", base + "/product_img/{n}/{sku}/{sku}_1_image.jpg"];
  const hit = await probePatterns(pats, "SKU1", [248, 252], []);
  console.log("first hit:", hit.url);
  const all = await expandPhotos([hit.url], pats, "SKU1");
  console.log("gallery:", all.map((u) => u.replace(base, "")));
  console.log(all.length === 3 ? "PASS pattern gallery (3 unique photos)" : "FAIL expected 3");
  const pg = await photoFromLink(base + "/p/SKU9", "SKU9");
  console.log("page gallery:", pg.map((u) => u.replace(base, "")));
  console.log(pg.length === 3 ? "PASS page gallery (3 photos, related image ignored)" : "FAIL expected 3");
  process.exit(0);
});
