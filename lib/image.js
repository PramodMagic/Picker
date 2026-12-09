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

// Page ke HTML/JSON mein SKU wali image ka link dhundho (sabse sahi photo)
function skuImage(html, sku, base) {
  if (!html || !sku) return null;
  const text = html.replace(/\\\//g, "/").replace(/&amp;/g, "&");
  const esc = String(sku).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("(?:https?:)?//[^\"'\\s<>\\\\]*" + esc + "[^\"'\\s<>\\\\]*\\.(?:jpe?g|png|webp)", "i");
  const m = text.match(re);
  if (!m) return null;
  let u = m[0];
  if (u.startsWith("//")) u = "https:" + u;
  return abs(u, base);
}

function ogImage(html, base) {
  if (!html) return null;
  const m = html.match(/<meta[^>]+(?:property|name)=["']og:image(?::secure_url)?["'][^>]*content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/i);
  const u = m ? abs(m[1].replace(/&amp;/g, "&"), base) : null;
  return isLogo(u) ? null : u;
}

async function viaShopify(site, q) {
  const j = await json(`${site}/search/suggest.json?q=${q}&resources[type]=product&resources[limit]=1`);
  const p = j && j.resources && j.resources.results && j.resources.results.products && j.resources.results.products[0];
  if (!p) return null;
  const img = p.image || (p.featured_image && p.featured_image.url);
  return img ? abs(img, site) : null;
}

async function viaWoo(site, q) {
  const j = await json(`${site}/wp-json/wc/store/v1/products?search=${q}&per_page=1`);
  const p = Array.isArray(j) && j[0];
  const img = p && p.images && p.images[0] && (p.images[0].src || p.images[0].thumbnail);
  return img ? abs(img, site) : null;
}

async function viaHtml(site, q, rawSku) {
  // shopperr jaisi sites: /product/<kuch bhi>/<SKU>
  if (rawSku) {
    const page = await get(`${site}/product/x/${encodeURIComponent(rawSku)}`);
    const found = skuImage(page, rawSku, site) || ogImage(page, site);
    if (found) return found;
  }
  for (const path of [`/search?q=${q}`, `/?s=${q}&post_type=product`, `/search?query=${q}`]) {
    const html = await get(site + path);
    if (!html) continue;
    const link = html.match(/href=["']([^"'#?\s]*\/(?:products?|item|p)\/[^"'#?\s]+)["']/i);
    if (link) {
      const page = await get(abs(link[1], site));
      const og = ogImage(page, site);
      if (og) return og;
    }
    const img = html.match(/<img[^>]+(?:data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i);
    if (img && !isLogo(img[1]) && /product|upload|cdn|image/i.test(img[1])) return abs(img[1].replace(/&amp;/g, "&"), site);
  }
  return null;
}

async function findPhoto(site, terms) {
  site = site.replace(/\/+$/, "");
  for (const term of terms) {
    if (!term) continue;
    const q = encodeURIComponent(term);
    const u = (await viaShopify(site, q)) || (await viaWoo(site, q)) || (await viaHtml(site, q, term));
    if (u) return u;
  }
  return null;
}

// Product ka seedha link ho to usi page se photo nikalo (sabse pakka tareeka)
async function photoFromLink(link, sku) {
  const page = await get(link);
  const og = skuImage(page, sku, link) || ogImage(page, link);
  if (og) return og;
  const clean = link.split("?")[0].replace(/\/$/, "");
  const j = await json(clean + ".json"); // Shopify
  const img = j && j.product && (j.product.image && j.product.image.src || j.product.images && j.product.images[0] && j.product.images[0].src);
  if (img) return abs(img, link);
  if (page) {
    const m = page.match(/<img[^>]+(?:data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/i);
    if (m && !isLogo(m[1])) return abs(m[1].replace(/&amp;/g, "&"), link);
  }
  return null;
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
async function exists(url, ms = 3500) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { method: "HEAD", signal: ac.signal, headers: { "User-Agent": UA } });
    return r.ok && /^image\//i.test(r.headers.get("content-type") || "image/");
  } catch (e) { return false; } finally { clearTimeout(t); }
}

async function probePatterns(patterns, sku, range, known) {
  const [lo, hi] = range;
  const folders = [...known];
  for (let n = lo; n <= hi; n++) if (!folders.includes(n)) folders.push(n);
  const fill = (p, n) => p.replace(/\{sku\}/g, encodeURIComponent(sku)).replace(/\{n\}/g, String(n));
  for (const p of patterns) {
    if (!p.includes("{n}")) { const u = fill(p, 0); if (await exists(u)) return { url: u }; continue; }
    for (let k = 0; k < folders.length; k += 40) {
      const batch = folders.slice(k, k + 40);
      const res = await Promise.all(batch.map((n) => exists(fill(p, n))));
      const hit = res.findIndex(Boolean);
      if (hit >= 0) return { url: fill(p, batch[hit]), n: batch[hit] };
    }
  }
  return null;
}

module.exports = { findPhoto, photoFromLink, viaGoogle, probePatterns, isLogo };
