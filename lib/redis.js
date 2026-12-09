// Upstash Redis REST - koi package nahi chahiye, sirf fetch.
const URL_ = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

async function call(path, body) {
  const url = URL_(), token = TOKEN();
  if (!url || !token) throw new Error("Upstash env variables set nahi hain");
  const r = await fetch(url.replace(/\/$/, "") + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("Upstash error: " + (j.error || r.status));
  return j;
}

async function cmd(...args) {
  const j = await call("", args);
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function pipe(cmds) {
  if (!cmds.length) return [];
  const j = await call("/pipeline", cmds);
  return j.map((x) => {
    if (x.error) throw new Error(x.error);
    return x.result;
  });
}

module.exports = { cmd, pipe };
