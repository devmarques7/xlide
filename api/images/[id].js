// GET /api/images/<id> -> the stored image (immutable: the id is a hash of the content).
// Old links keep working: Supabase Storage first (images copied there from Redis), then
// Vercel Blob, and Redis only when it is still configured (legacy).
import { list } from "@vercel/blob";
import { hasRedis, redis } from "../_redis.js";
import { hasSupabase, mediaUrl, uploadMedia } from "../_supabase.js";
import { mediaPath } from "../_imagestore.js";

const FOREVER = "public, max-age=31536000, s-maxage=31536000, immutable";

export default async function handler(req, res) {
  const id = String(req.query.id).replace(/[^a-f0-9]/g, "");
  if (!id) return res.status(404).end();
  if (hasSupabase) {
    const url = mediaUrl(mediaPath(id));
    const head = await fetch(url, { method: "HEAD" }).catch(() => null);
    if (head?.ok) {
      // The CDN keeps this redirect, so the function runs about once per image.
      res.setHeader("Cache-Control", FOREVER);
      return res.redirect(308, url);
    }
  }
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { blobs } = await list({ prefix: `xlide/img/${id}.`, limit: 1 });
    if (blobs[0]) {
      res.setHeader("Cache-Control", FOREVER);
      return res.redirect(308, blobs[0].url);
    }
  }
  if (hasRedis) {
    const [raw] = await redis(["GET", `xlide:img:${id}`]).catch(() => [null]);
    if (raw) {
      const { type, data } = JSON.parse(raw);
      // Copy-on-read: the next request is served from Supabase Storage and Redis is left alone.
      if (hasSupabase) await uploadMedia(mediaPath(id), Buffer.from(data, "base64"), type).catch(() => {});
      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", FOREVER);
      return res.status(200).send(Buffer.from(data, "base64"));
    }
  }
  res.setHeader("Cache-Control", "public, s-maxage=300");
  res.status(404).end();
}
