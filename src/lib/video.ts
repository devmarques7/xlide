import { uploadImage } from "./images";
import { apiFetch } from "./supabase";

/* Videos inside slides: the file goes straight to Storage (signed URL, up to 50 MB) and its
   first frame becomes the element's photo (src) — that is what PDF, print and thumbnails show. */

export const MAX_VIDEO = 50 * 1024 * 1024;
export const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
/** A link the browser can play by itself (a file, not a YouTube page). */
export const isVideoFile = (url: string) => /^https?:\/\/\S+\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url.trim());

export interface VideoInfo {
  /** First frame as a JPEG file (null when the video's host does not allow reading its pixels). */
  frame: File | null;
  w: number;
  h: number;
  duration: number;
}

/** Opens a video (file or link) and grabs its first frame (a little in, to skip a black first frame). */
export function readVideo(src: File | string): Promise<VideoInfo> {
  return new Promise((resolve, reject) => {
    const url = typeof src === "string" ? src : URL.createObjectURL(src);
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    if (typeof src === "string") v.crossOrigin = "anonymous";
    const done = (r: VideoInfo | Error) => {
      if (typeof src !== "string") URL.revokeObjectURL(url);
      v.removeAttribute("src");
      v.load();
      r instanceof Error ? reject(r) : resolve(r);
    };
    const timer = setTimeout(() => done(new Error("video_timeout")), 20000);
    v.onerror = () => (clearTimeout(timer), done(new Error("video_unreadable")));
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.15, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      clearTimeout(timer);
      const w = v.videoWidth || 1920;
      const h = v.videoHeight || 1080;
      const info = { w, h, duration: v.duration || 0 };
      try {
        const scale = Math.min(1, 1920 / Math.max(w, h));
        const c = document.createElement("canvas");
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => done({ ...info, frame: b ? new File([b], "frame.jpg", { type: "image/jpeg" }) : null }), "image/jpeg", 0.85);
      } catch {
        done({ ...info, frame: null }); // a tainted canvas: the link plays, but has no still for the PDF
      }
    };
    v.src = url;
  });
}

/** Sends a video file to Storage with progress (0..1); returns its public URL. */
export async function sendVideo(file: File, onProgress?: (p: number) => void): Promise<string> {
  if (!VIDEO_TYPES.includes(file.type)) throw new Error("video_type");
  if (file.size > MAX_VIDEO) throw new Error("video_too_big");
  const res = await apiFetch("/api/images", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ video: true, type: file.type, size: file.size }) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "video_sign_failed");
  const { upload, url } = (await res.json()) as { upload: string; url: string };
  await new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", upload);
    x.setRequestHeader("content-type", file.type);
    x.setRequestHeader("cache-control", "max-age=31536000");
    x.setRequestHeader("x-upsert", "false");
    const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (anon) x.setRequestHeader("apikey", anon);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`video_upload_${x.status}`)));
    x.onerror = () => reject(new Error("video_upload_network"));
    x.send(file);
  });
  return url;
}

/** MP4 / MOV "fast start": the index (moov) before the picture data (mdat). Without it the browser
 *  must download the whole file before the first frame — the video takes long to start. Reads only
 *  the box headers (a few bytes each), never the whole file. */
export async function fastStart(file: File): Promise<boolean> {
  if (file.type === "video/webm") return true;
  let at = 0;
  for (let i = 0; i < 40 && at + 8 <= file.size; i++) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    let size = head.getUint32(0);
    const type = String.fromCharCode(head.getUint8(4), head.getUint8(5), head.getUint8(6), head.getUint8(7));
    if (type === "moov") return true;
    if (type === "mdat") return false;
    if (size === 1) size = Number(head.getBigUint64(8));
    if (size === 0) return false; // runs to the end of the file
    if (size < 8) return true; // not a box layout we know: do not warn
    at += size;
  }
  return true;
}

/* Warm-up: the next slides' videos start downloading before they are shown (the browser keeps
   them in its media cache, so the real player starts at once). A few hidden players, newest kept. */
const warm = new Map<string, HTMLVideoElement>();
export function warmVideos(urls: string[]) {
  for (const url of urls) {
    if (!url || warm.has(url)) continue;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    v.src = url;
    v.load();
    warm.set(url, v);
  }
  while (warm.size > 4) {
    const [first, v] = warm.entries().next().value as [string, HTMLVideoElement];
    v.removeAttribute("src");
    v.load();
    warm.delete(first);
  }
}

export interface SlideVideo {
  video: string;
  /** False: the file has no fast start (it will take long to begin in the browser). */
  slow?: boolean;
  /** First frame (photo shown in PDF / print / thumbnails); "" when it could not be read. */
  src: string;
  w: number;
  h: number;
}

/** File → Storage + its first frame as the photo. */
export async function importVideoFile(file: File, onProgress?: (p: number) => void): Promise<SlideVideo> {
  const [info, quick] = await Promise.all([readVideo(file), fastStart(file).catch(() => true)]);
  const [video, still] = await Promise.all([sendVideo(file, onProgress), info.frame ? uploadImage(info.frame) : Promise.resolve(null)]);
  return { video, src: still?.url ?? "", w: info.w, h: info.h, slow: !quick };
}

/** Link to a video file: plays from there; the first frame only when its host allows it. */
export async function importVideoLink(url: string): Promise<SlideVideo> {
  const info = await readVideo(url).catch(() => ({ frame: null, w: 1920, h: 1080, duration: 0 }));
  const still = info.frame ? await uploadImage(info.frame) : null;
  return { video: url.trim(), src: still?.url ?? "", w: info.w, h: info.h };
}
