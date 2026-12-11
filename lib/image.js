// Product photo dhoondhna: admin ki di hui website par SKU search karke photo ka link nikalta hai.
// Shopify, WooCommerce aur normal website (og:image) teeno try hote hain.
const UA = "Mozilla/5.0 (compatible; PickListBot/1.0)";

async function get(url, ms = 6000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { "User-Agent": UA, Accept: "text/html,application/json" }, redirect: "follow" });
    if (!r.ok) return null;
    return await r.text();
  } catch (e) { return null; } finally { clearTimeout(t); }
}
const json = async (u) => { const t = await get(u); try { return t ? JSON.parse(t) : null; } catch (e) { return null; } };
const abs = (u, base) => { try { return new URL(u, base).href; } catch (e) { return null; } };

// Site ka logo / default photo kabhi product photo nahi maanni
const isLogo = (u) => !u || /logo|favicon|default|placeholder|no[-_]?image|cart|sprite|banner/i.test(u);

// Photo ki unique pehchaan: query hata ke (size/version wale ?v=123 se duplicate na bane)
const keyOf = (u) => { try { const x = new URL(u); return (x.origin + x.pathname).toLowerCase(); } catch (e) { return String(u).toLowerCase(); } };
function uniq(list) {
  const seen = new Set(), out = [];
  for (const u of list) { if (!u || isLogo(u)) continue; const k = keyOf(u); if (seen.has(k)) continue; seen.add(k); out.push(u); }
  return out;
}
const MAX_PHOTOS = 12;

// Page ke HTML/JSON mein SKU wali SAARI image links (product ki slider ki saari photos)
function skuImages(html, sku, base) {
  if (!html || !sku) return [];
  const text = html.replace(/\\\//g, "/").replace(/&amp;/g, "&");
  const esc = String(sku).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("(?:https?:)?//[^\"'\\s<>\\\\]*" + esc + "[^\"'\\s<>\\\\]*\\.(?:jpe?g|png|webp)", "ig");
  const out = [];
  for (const m of text.matchAll(re)) {
    let u = m[0];
    if (u.startsWith("//")) u = "https:" + u;
    const a = abs(u, base); if (a) out.push(a);
  }
  return uniq(out);
}
const skuImage = (html, sku, base) => skuImages(html, sku, base)[0] || null;

// Product schema (JSON-LD) mein aksar saari photos ki list hoti hai
function jsonLdImages(html, base) {
  if (!html) return [];
  const out = [];
  const add = (v) => { if (!v) return; if (typeof v === "string") { const a = abs(v, base); if (a) out.push(a); } else if (Array.isArray(v)) v.forEach(add); else if (typeof v === "object") add(v.url || v.contentUrl); };
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    const t = [].concat(n["@type"] || []).join(" ");
    if (/Product/i.test(t)) add(n.image);
    if (n["@graph"]) walk(n["@graph"]);
  };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch (e) {}
  }
  return uniq(out);
}

function ogImages(html, base) {
  if (!html) return [];
  const out = [];
  for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]*content=["']([^"']+)["']/gi)) out.push(abs(m[1].replace(/&amp;/g, "&"), base));
  for (const m of html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/gi)) out.push(abs(m[1].replace(/&amp;/g, "&"), base));
  return uniq(out);
}
const ogImage = (html, base) => ogImages(html, base)[0] || null;

// Har function ab photos ki LIST (array) lautata hai - pehli photo main photo hoti hai.
async function viaShopify(site, q) {
  const j = await json(`${site}/search/suggest.json?q=${q}&resources[type]=product&resources[limit]=1`);
  const p = j && j.resources && j.resources.results && j.resources.results.products && j.resources.results.products[0];
  if (!p) return [];
  const first = p.image || (p.featured_image && p.featured_image.url);
  let all = [];
  if (p.url) { // product ki saari photos
    const pj = await json(abs(String(p.url).split("?")[0], site) + ".json");
    all = (pj && pj.product && pj.product.images || []).map((x) => abs(x.src, site));
  }
  return uniq([first ? abs(first, site) : null, ...all]);
}

async function viaWoo(site, q) {
  const j = await json(`${site}/wp-json/wc/store/v1/products?search=${q}&per_page=1`);
  const p = Array.isArray(j) && j[0];
  return uniq(((p && p.images) || []).map((x) => abs(x.src || x.thumbnail, site)));
}

// Product page se saari photos: SKU wali links + Product schema + og:image
function pageGallery(page, sku, base) {
  return uniq([...skuImages(page, sku, base), ...jsonLdImages(page, base), ...ogImages(page, base)]);
}

async function viaHtml(site, q, rawSku) {
  // shopperr jaisi sites: /product/<kuch bhi>/<SKU>
  if (rawSku) {
    const page = await get(`${site}/product/x/${encodeURIComponent(rawSku)}`);
    const found = pageGallery(page, rawSku, site);
    if (found.length) return found;
  }
  for (const path of [`/search?q=${q}`, `/?s=${q}&post_type=product`, `/search?query=${q}`]) {
    const html = await get(site + path);
    if (!html) continue;
    const link = html.match(/href=["']([^"'#?\s]*\/(?:products?|item|p)\/[^"'#?\s]+)["']/i);
    if (link) {
      const href = abs(link[1], site);
      const page = await get(href);
      const g = pageGallery(page, rawSku, href);
      if (g.length) return g;
    }
    const img = html.match(/<img[^>]+(?:data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i);
    if (img && !isLogo(img[1]) && /product|upload|cdn|image/i.test(img[1])) return [abs(img[1].replace(/&amp;/g, "&"), site)];
  }
  return [];
}

async function findPhoto(site, terms) {
  site = site.replace(/\/+$/, "");
  for (const term of terms) {
    if (!term) continue;
    const q = encodeURIComponent(term);
    for (const fn of [() => viaShopify(site, q), () => viaWoo(site, q), () => viaHtml(site, q, term)]) {
      const u = await fn();
      if (u && u.length) return u;
    }
  }
  return [];
}

// Product ka seedha link ho to usi page se saari photos nikalo (sabse pakka tareeka)
async function photoFromLink(link, sku) {
  const page = await get(link);
  const clean = link.split("?")[0].replace(/\/$/, "");
  let list = pageGallery(page, sku, link);
  const j = await json(clean + ".json"); // Shopify
  if (j && j.product) list = uniq([...list, ...(j.product.images || []).map((x) => abs(x.src, link))]);
  if (list.length) return list;
  if (page) {
    const m = page.match(/<img[^>]+(?:data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i);
    if (m && !isLogo(m[1])) return [abs(m[1].replace(/&amp;/g, "&"), link)];
  }
  return [];
}

// Google fallback (optional): Google Programmable Search ki free API (100 search/din), photo cache ho jati hai
async function viaGoogle(term, siteHint) {
  const key = process.env.GOOGLE_API_KEY, cx = process.env.GOOGLE_CX;
  if (!key || !cx || !term) return null;
  const q = encodeURIComponent(term);
  const j = await json(`https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${q}&searchType=image&num=1&safe=active`);
  const it = j && j.items && j.items[0];
  return it ? (it.image && it.image.thumbnailLink) || it.link : null;
}

// Photo ke link mein beech ka number ({n}) har product ka alag ho sakta hai - isliye number ghuma ke dekhte hain.
// Lautata hai { ok, len } - len se pata chalta hai ki do link ek hi photo to nahi.
async function head(url, ms = 2500) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { method: "HEAD", signal: ac.signal, headers: { "User-Agent": UA } });
    const ok = r.ok && /^image\//i.test(r.headers.get("content-type") || "image/");
    return { ok, len: ok ? Number(r.headers.get("content-length")) || 0 : 0 };
  } catch (e) { return { ok: false, len: 0 }; } finally { clearTimeout(t); }
}
const exists = async (url, ms) => (await head(url, ms)).ok;

const fillPattern = (p, sku, n) => p.replace(/\{sku\}/g, encodeURIComponent(sku)).replace(/\{n\}/g, String(n));

// Pehli mili hui photo ka index (baaki ka intezaar nahi) - sab fail ho to -1
const firstOk = (ps) => new Promise((resolve) => {
  let left = ps.length; if (!left) return resolve(-1);
  ps.forEach((pr) => pr.then((ok) => { if (ok) resolve(ps.indexOf(pr)); else if (--left === 0) resolve(-1); }));
});

// Saare patterns x saare folder numbers EK SAATH try hote hain (pehle jo folders pehle mil chuke hain, phir baaki 100-100 ke group mein)
async function probePatterns(patterns, sku, range, known) {
  const [lo, hi] = range;
  const rest = [];
  for (let n = lo; n <= hi; n++) if (!known.includes(n)) rest.push(n);
  const groups = [known];
  for (let k = 0; k < rest.length; k += 120) groups.push(rest.slice(k, k + 120));
  const noN = patterns.filter((p) => !p.includes("{n}")), withN = patterns.filter((p) => p.includes("{n}"));
  if (noN.length) { const i = await firstOk(noN.map((p) => exists(fillPattern(p, sku, 0)))); if (i >= 0) return { url: fillPattern(noN[i], sku, 0) }; }
  for (const grp of groups) {
    if (!grp.length || !withN.length) continue;
    const jobs = [];
    for (const p of withN) for (const n of grp) jobs.push([p, n]);
    const i = await firstOk(jobs.map(([p, n]) => exists(fillPattern(p, sku, n), 2500)));
    if (i >= 0) return { url: fillPattern(jobs[i][0], sku, jobs[i][1]), n: jobs[i][1] };
  }
  return null;
}

// Ek photo mil gayi to uske saath ki baaki photos (_1_, _2_, _3_ ...) bhi dhoondho.
// seeds = jo photos pehle se mili hain; patterns = admin ke URL patterns.
async function expandPhotos(seeds, patterns, sku) {
  const cand = [];
  const have = new Set(seeds.map(keyOf));
  const push = (u) => { if (u && !have.has(keyOf(u))) { have.add(keyOf(u)); cand.push(u); } };
  for (const seed of seeds.slice(0, 3)) {
    // 1) admin ke pattern se: seed ka {n} nikalo, phir har pattern ke saare numbers
    for (const p of patterns || []) {
      const rx = new RegExp("^" + p.split(/(\{sku\}|\{n\})/).map((part) => part === "{sku}" ? "(?:" + String(sku).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "|" + encodeURIComponent(sku).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")" : part === "{n}" ? "(\\d+)" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("") + "$", "i");
      const m = seed.match(rx);
      if (!m) continue;
      const n = p.includes("{n}") ? m[1] : 0;
      for (const q of patterns) {
        push(fillPattern(q, sku, n));
        if (/_1_/.test(q)) for (let k = 2; k <= 10; k++) push(fillPattern(q.replace("_1_", "_" + k + "_"), sku, n));
      }
    }
    // 2) seed ke naam mein khud number ho (jaise ..._1_image.jpg) to uske bhai-behen
    const m2 = seed.match(/^(.*_)(\d+)(_[^\/]*\.(?:jpe?g|png|webp))(\?.*)?$/i);
    if (m2) for (let k = 1; k <= 10; k++) push(m2[1] + k + m2[3] + (m2[4] || ""));
  }
  if (!cand.length) return seeds;
  const [res, seedRes] = await Promise.all([Promise.all(cand.map((u) => head(u))), Promise.all(seeds.map((u) => head(u)))]);
  const lens = new Set(seedRes.map((r) => r.len).filter(Boolean)); // same size = same photo ka duplicate, hata do
  const out = [...seeds];
  cand.forEach((u, i) => { if (!res[i].ok) return; if (res[i].len) { if (lens.has(res[i].len)) return; lens.add(res[i].len); } out.push(u); });
  return sortGallery(out);
}

// Ek hi folder ki photos ho to naam ke number ke hisaab se sahi order (image.jpg pehle, phir _1_, _2_ ...)
function sortGallery(list) {
  const dir = (u) => u.replace(/[^\/]*$/, "").toLowerCase();
  if (new Set(list.map(dir)).size !== 1) return list.slice(0, MAX_PHOTOS);
  const num = (u) => { const m = u.match(/_(\d+)_[^\/]*$/) || u.match(/_(\d+)\.[a-z]+(?:\?.*)?$/i); return m ? Number(m[1]) : 0; };
  return list.map((u, i) => [u, i]).sort((a, b) => num(a[0]) - num(b[0]) || a[1] - b[1]).map((x) => x[0]).slice(0, MAX_PHOTOS);
}

module.exports = { findPhoto, photoFromLink, viaGoogle, probePatterns, expandPhotos, uniq, isLogo, MAX_PHOTOS };
