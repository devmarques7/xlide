// POST { data: base64, type } -> stores one compressed image, returns its URL.
// POST { video: true, type, size } -> a signed URL so the browser sends the video straight to Storage
//   (xlide-media/vid/<id>; up to 50 MB) — { upload, url }.
// Supabase Storage when configured (returns the public Storage URL); otherwise Vercel Blob
// (BLOB_READ_WRITE_TOKEN) or, last, Redis — those two return /api/images/<id>.
import { needRedis, noStore } from "../_redis.js";
import { randomBytes } from "node:crypto";
import { hasSupabase, signMediaUpload } from "../_supabase.js";
import { guard } from "../_auth.js";
import { blobPath, storeImage } from "../_imagestore.js";

export { blobPath };

export default async function handler(req, res) {
  noStore(res);
  if (req.method !== "POST") return res.status(405).end();
  if (!(await guard(req, res))) return;
  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  if (body?.video) {
    const ext = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" }[body.type];
    if (!ext) return res.status(400).json({ error: "video_type", detail: "MP4, WebM ou MOV." });
    if (!(body.size > 0) || body.size > 50 * 1024 * 1024) return res.status(400).json({ error: "video_too_big", detail: "Até 50 MB." });
    if (!hasSupabase) return res.status(501).json({ error: "no_video_storage" });
    try {
      return res.json(await signMediaUpload(`vid/${randomBytes(10).toString("hex")}.${ext}`));
    } catch (e) {
      return res.status(502).json({ error: "video_sign_failed", detail: String(e?.message || e) });
    }
  }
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
