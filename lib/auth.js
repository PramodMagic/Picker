const crypto = require("crypto");

const secret = () => process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || "change-me";
const b64 = (b) => Buffer.from(b).toString("base64url");

function sign(payload) {
  const body = b64(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return body + "." + sig;
}

function verify(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const good = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    if (p.exp < Date.now()) return null;
    return p;
  } catch { return null; }
}

function hashPw(pw, salt) {
  salt = salt || crypto.randomBytes(12).toString("hex");
  const h = crypto.scryptSync(String(pw), salt, 32).toString("hex");
  return { salt, h };
}

function checkPw(pw, salt, h) {
  const x = crypto.scryptSync(String(pw), salt, 32);
  const y = Buffer.from(h, "hex");
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function safeEq(a, b) {
  const x = crypto.createHash("sha256").update(String(a)).digest();
  const y = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

module.exports = { sign, verify, hashPw, checkPw, safeEq };
