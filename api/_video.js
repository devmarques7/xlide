// Acha o vídeo de um link qualquer (matéria, página de campanha, newsroom…), para o card do mapa tocar ali mesmo.
//   GET /api/video?url=<página>  ->  { video: "<link que o parseVideo entende>" | null }
// Ordem: o próprio link já é vídeo; og:video / twitter:player; YouTube, Vimeo, TikTok ou Instagram embutidos; <video src>.
import { parseVideo } from "../shared/board.js";
import { hasRedis, redis } from "./_redis.js";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const MAX_BYTES = 1_500_000;

/** Só páginas públicas: nada de rede interna (localhost, IPs privados, metadados da nuvem). */
function publicUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  if (
    h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    h.includes(":") // IPv6 literal
  ) return null;
  return u;
}

const decode = (s) => s.replace(/&amp;/g, "&").replace(/\\u0026/g, "&").replace(/\\\//g, "/");

/** Candidatos encontrados no HTML, do mais confiável ao menos. */
function candidates(html, base) {
  const out = [];
  const meta = (prop) => {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, "gi");
    for (const tag of html.match(re) ?? []) {
      const c = tag.match(/content=["']([^"']+)["']/i);
      if (c) out.push(decode(c[1]));
    }
  };
  ["og:video:secure_url", "og:video:url", "og:video", "twitter:player:stream", "twitter:player"].forEach(meta);
  const patterns = [
    /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/)|youtu\.be\/)[A-Za-z0-9_-]{11}/gi,
    /player\.vimeo\.com\/video\/\d+|vimeo\.com\/\d{6,}/gi,
    /tiktok\.com\/(?:@[\w.]+\/video|embed(?:\/v2)?|player\/v1)\/\d+/gi,
    /instagram\.com\/(?:reels?|p|tv)\/[A-Za-z0-9_-]+/gi,
  ];
  for (const re of patterns) for (const m of html.match(re) ?? []) out.push(`https://${m.replace(/^\/\//, "")}`);
  for (const m of html.matchAll(/<(?:video|source)[^>]+src=["']([^"']+\.(?:mp4|webm|m4v|mov)(?:\?[^"']*)?)["']/gi)) {
    try {
      out.push(new URL(decode(m[1]), base).href);
    } catch {
      /* link quebrado */
    }
  }
  return out;
}

/** Normaliza para um link que o parseVideo aceita (embed do TikTok/Vimeo → link canônico). */
function normalize(c) {
  const tk = c.match(/tiktok\.com\/(?:embed(?:\/v2)?|player\/v1)\/(\d+)/i);
  if (tk) return `https://www.tiktok.com/@_/video/${tk[1]}`;
  const ve = c.match(/vimeo\.com\/(?:video\/)?(\d{6,})/i);
  if (ve) return `https://vimeo.com/${ve[1]}`;
  return c;
}

export async function resolveVideo(raw) {
  if (parseVideo(raw)) return raw;
  const u = publicUrl(raw);
  if (!u) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(u.href, { headers: { "User-Agent": UA, Accept: "text/html,*/*" }, redirect: "follow", signal: ctrl.signal });
    if (!res.ok || !String(res.headers.get("content-type") ?? "").includes("html")) return null;
    // Lê só o começo da página (o vídeo quase sempre está nas metas ou no corpo inicial).
    const reader = res.body.getReader();
    let html = "", size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      html += new TextDecoder().decode(value, { stream: true });
      if (size > MAX_BYTES) {
        reader.cancel().catch(() => {});
        break;
      }
    }
    for (const c of candidates(html, u.href)) {
      const v = normalize(c);
      if (parseVideo(v)) return v;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export default async function videoHandler(req, res) {
  const url = String(req.query.url ?? "").slice(0, 2000);
  if (!url) return res.status(400).json({ error: "missing_url" });
  const key = `xlide:vid:${url}`;
  try {
    if (hasRedis) {
      const [hit] = await redis(["GET", key]);
      if (hit !== null && hit !== undefined) {
        res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=3600");
        return res.json({ video: hit || null });
      }
    }
  } catch {
    /* sem cache, segue */
  }
  const video = await resolveVideo(url);
  try {
    // Guarda também o "não tem vídeo" (string vazia), por menos tempo.
    if (hasRedis) await redis(["SET", key, video ?? "", "EX", video ? 60 * 60 * 24 * 30 : 60 * 60 * 24]);
  } catch {
    /* ignore */
  }
  res.setHeader("Cache-Control", "public, s-maxage=86400, max-age=3600");
  return res.json({ video });
}
