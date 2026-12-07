// POST { data: base64, type } -> stores one compressed image, returns its URL.
// Supabase Storage when configured (returns the public Storage URL); otherwise Vercel Blob
// (BLOB_READ_WRITE_TOKEN) or, last, Redis — those two return /api/images/<id>.
import { needRedis, noStore } from "../_redis.js";
import { hasSupabase } from "../_supabase.js";
import { guard } from "../_auth.js";
import { blobPath, storeImage } from "../_imagestore.js";

export { blobPath };

export default async function handler(req, res) {
  noStore(res);
  if (req.method !== "POST") return res.status(405).end();
  if (!(await guard(req, res))) return;
  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const data = body?.data;
  const type = /^image\/(jpeg|png|webp|gif)$/.test(body?.type) ? body.type : "image/jpeg";
  if (typeof data !== "string" || data.length > 4_000_000) return res.status(400).json({ error: "invalid_image" });
  if (!hasSupabase && !process.env.BLOB_READ_WRITE_TOKEN && needRedis(res)) return;
  try {
    return res.json({ url: await storeImage(data, type) });
  } catch (e) {
    return res.status(502).json({ error: "image_upload_failed", detail: String(e?.message || e) });
  }
}
