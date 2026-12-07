// Stores one image (base64) and returns its URL.
// 1) Supabase Storage (bucket xlide-media, img/<id>) when the server has Supabase: the URL is the
//    public Storage URL, served by Supabase's CDN with no XLIDE function in the way.
// 2) Vercel Blob when BLOB_READ_WRITE_TOKEN is set. 3) Redis only as the last, legacy fallback.
import { createHash } from "node:crypto";
import { put } from "@vercel/blob";
import { hasRedis, redis } from "./_redis.js";
import { hasSupabase, uploadMedia } from "./_supabase.js";

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
export const blobPath = (id) => `xlide/img/${id}`;
/** Path inside the xlide-media bucket (no extension: the content type is stored with the file). */
export const mediaPath = (id) => `img/${id}`;
export const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif)$/;

export async function storeImage(data, type = "image/jpeg") {
  if (typeof data !== "string" || !data || data.length > 4_000_000) throw new Error("invalid_image");
  const mime = IMAGE_TYPES.test(type) ? type : "image/jpeg";
  const id = createHash("sha1").update(data).digest("hex").slice(0, 20);
  if (hasSupabase) return uploadMedia(mediaPath(id), Buffer.from(data, "base64"), mime);
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    await put(`${blobPath(id)}.${EXT[mime]}`, Buffer.from(data, "base64"), {
      access: "public", contentType: mime, addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31536000,
    });
    return `/api/images/${id}`;
  }
  if (!hasRedis) throw new Error("no_image_storage");
  await redis(["SET", `xlide:img:${id}`, JSON.stringify({ type: mime, data })]);
  return `/api/images/${id}`;
}
