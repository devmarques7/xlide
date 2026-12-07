// Stores one image (base64) and returns its XLIDE URL (/api/images/<id>).
// Vercel Blob when BLOB_READ_WRITE_TOKEN is set; otherwise Redis (watch its memory).
import { createHash } from "node:crypto";
import { put } from "@vercel/blob";
import { hasRedis, redis } from "./_redis.js";

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
export const blobPath = (id) => `xlide/img/${id}`;
export const IMAGE_TYPES = /^image\/(jpeg|png|webp|gif)$/;

export async function storeImage(data, type = "image/jpeg") {
  if (typeof data !== "string" || !data || data.length > 4_000_000) throw new Error("invalid_image");
  const mime = IMAGE_TYPES.test(type) ? type : "image/jpeg";
  const id = createHash("sha1").update(data).digest("hex").slice(0, 20);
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
