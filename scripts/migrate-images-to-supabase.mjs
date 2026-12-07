// Copies images from Redis (xlide:img:<id>) to Supabase Storage (xlide-media/img/<id>) so that
// /api/images/<id> stops depending on Redis. Copy only: Redis keys are left alone (pass --delete
// to remove each key after its copy is verified).
// Usage: REDIS_URL=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/migrate-images-to-supabase.mjs [--dry] [--delete]
import { createClient } from "redis";

const DRY = process.argv.includes("--dry");
const DEL = process.argv.includes("--delete");
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const auth = KEY.startsWith("sb_") ? { apikey: KEY } : { apikey: KEY, Authorization: `Bearer ${KEY}` };
const r = createClient({ url: process.env.REDIS_URL });
r.on("error", () => {});
await r.connect();
let n = 0, skipped = 0, bytes = 0;
for await (const batch of r.scanIterator({ MATCH: "xlide:img:*", COUNT: 100 })) {
  for (const key of [].concat(batch)) {
    const raw = await r.get(key);
    if (!raw) continue;
    const { type, data } = JSON.parse(raw);
    const id = key.slice("xlide:img:".length);
    const buf = Buffer.from(data, "base64");
    const pub = `${URL_}/storage/v1/object/public/xlide-media/img/${id}`;
    const have = await fetch(pub, { method: "HEAD" });
    if (have.ok && Number(have.headers.get("content-length")) === buf.length) { skipped++; if (DEL && !DRY) await r.del(key); continue; }
    n++; bytes += buf.length;
    if (DRY) continue;
    const up = await fetch(`${URL_}/storage/v1/object/xlide-media/img/${id}`, {
      method: "POST", headers: { ...auth, "Content-Type": type || "image/jpeg", "x-upsert": "true", "cache-control": "max-age=31536000" }, body: buf,
    });
    if (!up.ok) { console.log("FAILED", id, up.status, await up.text()); continue; }
    const h = await fetch(pub, { method: "HEAD" });
    if (DEL && h.ok && Number(h.headers.get("content-length")) === buf.length) await r.del(key);
  }
}
console.log(`${DRY ? "would copy" : "copied"} ${n} images · ${(bytes / 1e6).toFixed(1)} MB · already there ${skipped}`);
await r.quit();
