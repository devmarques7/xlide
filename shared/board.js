// XLIDE boards: a moodboard connected to a mind map. Pure functions shared by
// the app (src/lib/boards.ts), the local server and the Vercel API + MCP.
import { brandSheet, cleanFamily, parseWeights } from "./brand.js";

export const KINDS = ["idea", "stage", "note", "media", "video", "asset", "list", "metric"];

/** Card width per kind (canvas units). */
export const NODE_W = { idea: 340, stage: 250, note: 290, media: 300, video: 200, asset: 170, list: 300, metric: 200 };

/** Rough height per kind, used by the auto layout before the cards are measured. */
export function estimateH(n) {
  return Math.max(n.h ?? 0, baseH(n));
}
function baseH(n) {
  const inner = (n.w ?? NODE_W[n.kind] ?? 280) - 40;
  const longText = Math.ceil(((n.text?.length ?? 0) * 7.5) / inner) * 20;
  // títulos que quebram em mais de uma linha e listas compridas também empurram a altura
  const titleExtra = Math.max(0, Math.ceil(((n.title?.length ?? 0) * 9) / inner) - 1) * 22;
  return titleExtra + kindH(n, longText);
}
function kindH(n, longText) {
  switch (n.kind) {
    case "idea": return 230;
    case "note": return Math.max(150, 90 + longText) + (n.url ? 40 : 0);
    case "stage": return Math.max(170, 130 + longText);
    case "media": return 280;
    case "video": return 400;
    case "asset": return 190;
    case "list": return 70 + 34 * (n.items?.length ?? 1) + Math.ceil((n.items ?? []).reduce((a, it) => a + (it.text?.length ?? 0), 0) / 40) * 6;
    case "metric": return 130;
    default: return 160;
  }
}

const COL_GAP = 120;
const ROW_GAP = 48;

export function newId(prefix = "n_") {
  return prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}

/* ───────── video links ───────── */

/**
 * Reads a video link. Instagram (reel, p, tv), YouTube (shorts, watch, youtu.be),
 * TikTok and direct files. `embed` asks for autoplay where the provider allows it.
 */
export function parseVideo(url) {
  if (typeof url !== "string" || !url.trim()) return null;
  const u = url.trim();
  let m = u.match(/instagram\.com\/(?:[\w.]+\/)?(reels?|p|tv)\/([A-Za-z0-9_-]+)/i);
  if (m) {
    const type = m[1].toLowerCase() === "p" ? "p" : m[1].toLowerCase() === "tv" ? "tv" : "reel";
    const embed = `https://www.instagram.com/${type}/${m[2]}/embed/`;
    // Instagram has no autoplay in embeds: inline shows the embed itself (cover frame), one tap plays.
    return { provider: "instagram", id: m[2], url: `https://www.instagram.com/${type}/${m[2]}/`, embed, inline: embed, play: embed, autoplay: false, poster: null };
  }
  m = u.match(/(?:youtube\.com\/(?:shorts\/|watch\?(?:.*&)?v=|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
  if (m) {
    const id = m[1];
    return {
      provider: "youtube", id, url: u,
      embed: `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&playsinline=1&loop=1&playlist=${id}&rel=0`,
      inline: `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&controls=0&playsinline=1&loop=1&playlist=${id}&rel=0&modestbranding=1&disablekb=1&iv_load_policy=3`,
      // Played inside the card after a click: sound and controls.
      play: `https://www.youtube.com/embed/${id}?autoplay=1&controls=1&playsinline=1&loop=1&playlist=${id}&rel=0&modestbranding=1`,
      autoplay: true,
      poster: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
  }
  m = u.match(/tiktok\.com\/.*\/video\/(\d+)/i);
  if (m) {
    const base = `https://www.tiktok.com/player/v1/${m[1]}?autoplay=1&loop=1&rel=0`;
    return {
      provider: "tiktok", id: m[1], url: u, embed: base,
      inline: `${base}&controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0&timestamp=0&music_info=0&description=0&native_context_menu=0`,
      play: base,
      autoplay: true, poster: null,
    };
  }
  m = u.match(/vimeo\.com\/(?:video\/|channels\/[\w-]+\/)?(\d{6,})/i);
  if (m) {
    const base = `https://player.vimeo.com/video/${m[1]}?autoplay=1&loop=1`;
    return {
      provider: "vimeo", id: m[1], url: u, embed: base,
      inline: `${base}&muted=1&background=1`,
      play: base,
      autoplay: true, poster: null,
    };
  }
  if (/^https?:\/\/.+\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(u) || u.startsWith("/api/")) {
    return { provider: "file", id: u, url: u, embed: u, inline: u, play: u, autoplay: true, poster: null };
  }
  return null;
}

/* ───────── moodboard (free canvas, Milanote-style) ───────── */

export const MOOD_TYPES = ["image", "note", "todo", "color", "link", "video", "text", "draw", "shape", "type", "divider", "gallery"];
/** How many images a gallery block can hold. */
export const GALLERY_COUNTS = [2, 3, 4, 6, 8, 10, 12];
export const SHAPES = ["rect", "ellipse", "triangle", "line", "arrow"];
const MOOD_SIZE = {
  image: [280, 210], note: [260, 140], todo: [280, 150], color: [170, 190], link: [280, 120],
  video: [200, 356], text: [240, 60], draw: [200, 200], shape: [160, 120], type: [560, 340], divider: [800, 40], gallery: [560, 640],
};

/** Folder-style key of a block title: "1 · A batalha" → "a-batalha" (accents and leading numbers dropped). */
export function blockKey(title) {
  return String(title ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^\s*\d+\s*[.·\-_)]+\s*/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The gallery block a name points to: its id, its title, or a folder name like "01-a-batalha". */
export function findGallery(items, name) {
  const g = (items ?? []).filter((i) => i.type === "gallery");
  const q = String(name ?? "").trim();
  if (!q) return null;
  const byId = g.find((i) => i.id === q);
  if (byId) return byId;
  const k = blockKey(q);
  return g.find((i) => blockKey(i.title) === k) ?? g.find((i) => k && blockKey(i.title).includes(k)) ?? null;
}

/** Columns for a gallery block of n slots (2 → 2, 3 → 3, 4 → 2×2, 6 → 3×2, 8 → 4×2, 10 → 5×2, 12 → 4×3). */
export function galleryCols(n) {
  return n <= 2 ? 2 : n === 3 ? 3 : n === 4 ? 2 : n <= 6 ? 3 : n <= 8 ? 4 : n <= 10 ? 5 : 4;
}

export function cleanMoodItem(raw) {
  // A type this version doesn't know (made by a newer XLIDE) is kept as it is, so an
  // older tab never rewrites it into something else when it saves the board.
  if (typeof raw?.type === "string" && !MOOD_TYPES.includes(raw.type) && /^[a-z][a-z0-9_-]{1,24}$/.test(raw.type) && raw?.id) {
    const keep = JSON.parse(JSON.stringify(raw));
    for (const k of ["x", "y", "w", "h"]) keep[k] = num(raw[k]) ?? (k === "w" || k === "h" ? 200 : 0);
    return keep;
  }
  const type = MOOD_TYPES.includes(raw?.type) ? raw.type : "note";
  const [dw, dh] = MOOD_SIZE[type];
  const it = {
    id: str(raw?.id, 64) || newId("m_"),
    type,
    x: num(raw?.x) ?? 0,
    y: num(raw?.y) ?? 0,
    w: Math.max(16, num(raw?.w) ?? dw),
    h: Math.max(16, num(raw?.h) ?? dh),
  };
  for (const k of ["src", "caption", "text", "title", "name", "url", "video", "poster", "color", "fill", "size", "ref"]) {
    const v = str(raw?.[k], k === "src" ? 3_000_000 : 4000);
    if (v) it[k] = v;
  }
  if (type === "shape") it.shape = SHAPES.includes(raw?.shape) ? raw.shape : "rect";
  if (Array.isArray(raw?.items)) {
    it.items = raw.items.map((i) => (typeof i === "string" ? { text: i } : { text: str(i?.text, 300) ?? "", done: !!i?.done })).filter((i) => i.text).slice(0, 40);
  }
  if (Array.isArray(raw?.points)) it.points = raw.points.filter((n) => typeof n === "number" && Number.isFinite(n)).map((n) => Math.round(n * 10) / 10).slice(0, 8000);
  for (const k of ["vw", "vh", "stroke", "rot"]) {
    const v = num(raw?.[k]);
    if (v !== undefined) it[k] = v;
  }
  // Brand typography: a real font family (Google Fonts / Fontshare), weight, size, ground.
  const font = cleanFamily(raw?.font);
  if (font) it.font = font;
  const weight = num(raw?.weight);
  if (weight !== undefined) it.weight = Math.max(100, Math.min(900, Math.round(weight / 100) * 100));
  const fontSize = num(raw?.fontSize);
  if (fontSize !== undefined) it.fontSize = Math.max(8, Math.min(400, Math.round(fontSize)));
  const tracking = num(raw?.tracking);
  if (tracking !== undefined) it.tracking = Math.max(-0.2, Math.min(1, tracking));
  if (raw?.weights !== undefined) it.weights = parseWeights(raw.weights).join(",");
  if (/^#[0-9a-f]{3,8}$/i.test(raw?.bg ?? "")) it.bg = raw.bg;
  if (["left", "center", "right"].includes(raw?.align)) it.align = raw.align;
  if (raw?.upper) it.upper = true;
  if (raw?.search) it.search = true;
  // Search lists: which searches are already done (the query text, as written).
  if (Array.isArray(raw?.checked)) {
    const c = raw.checked.map((q) => str(q, 300)).filter(Boolean).slice(0, 60);
    if (c.length) it.checked = c;
  }
  if (type === "gallery") {
    // A block of image slots: title, keywords (text), vision (caption), up to 12 images.
    const imgs = Array.isArray(raw?.images) ? raw.images : [];
    it.images = imgs.map((u) => str(u, 3_000_000)).filter((u) => u && (/^https?:\/\//.test(u) || u.startsWith("/api/") || u.startsWith("data:image/"))).slice(0, 12);
    const c = num(raw?.count);
    it.count = Math.max(1, Math.min(12, Math.round(c ?? 4)));
    if (it.images.length > it.count) it.count = it.images.length;
  }
  if (type === "color" && (raw?.style === "dot" || raw?.style === "card")) it.style = raw.style;
  const group = str(raw?.group, 40);
  if (group) it.group = group;
  if (raw?.axis === "h" || raw?.axis === "v") it.axis = raw.axis;
  if (raw?.flipX) it.flipX = true;
  if (raw?.flipY) it.flipY = true;
  return it;
}

/** Adds moodboard items; ones without a position go into a tidy grid to the right of what is there. */
export function addMoodItems(board, list) {
  board.mood = board.mood ?? { items: [] };
  const items = board.mood.items;
  const ids = new Set(items.map((i) => i.id));
  const startX = items.length ? Math.max(...items.map((i) => i.x + i.w)) + 80 : 0;
  const colW = 300, gap = 28;
  const colY = [0, 0, 0, 0];
  const added = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const it = cleanMoodItem({ ...raw, id: raw?.id && !ids.has(raw.id) ? raw.id : undefined });
    if (it.type === "text" && it.text) {
      // Room for the lines the text will wrap into (same sizes as the app: sm 14 · md 20 · lg 34 · xl 60).
      const px = it.fontSize ?? { sm: 14, md: 20, lg: 34, xl: 60 }[it.size ?? "md"] ?? 20;
      const perLine = Math.max(1, Math.floor(it.w / (px * 0.52)));
      const lines = it.text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
      it.h = Math.max(it.h, Math.ceil(lines * px * 1.15 + 8));
    }
    if ((num(raw?.x) === undefined || num(raw?.y) === undefined) && it.w > colW * 1.5) {
      // Wide items (titles, banners) take a full row across the columns.
      const top = Math.max(...colY);
      it.w = Math.min(it.w, colW * 4 - gap);
      it.x = startX;
      it.y = top;
      colY.fill(top + it.h + gap);
    } else if (num(raw?.x) === undefined || num(raw?.y) === undefined) {
      // Masonry: the shortest of four columns.
      const c = colY.indexOf(Math.min(...colY));
      if (it.w > colW - gap) {
        it.h = Math.round(it.h * ((colW - gap) / it.w));
        it.w = colW - gap;
      }
      it.x = startX + c * colW;
      it.y = colY[c];
      colY[c] += it.h + gap;
    }
    ids.add(it.id);
    items.push(it);
    added.push(it);
  }
  return added;
}

/* ───────── Instagram profiles mentioned in a board ───────── */

const IG_RESERVED = new Set(["p", "reel", "reels", "tv", "explore", "stories", "accounts", "direct", "about", "legal", "developer", "api", "embed", "s"]);

/** The username when the link is a profile (instagram.com/name), not a post or reel. */
export function parseInstagramProfile(url) {
  const m = String(url ?? "").trim().match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{1,30})\/?(?:\?.*)?$/i);
  if (!m || IG_RESERVED.has(m[1].toLowerCase())) return null;
  return m[1].toLowerCase();
}

/**
 * Every Instagram link on the board, with where it appears. A link names its
 * profile directly (instagram.com/name/…) or only a post (instagram.com/reel/CODE),
 * whose author is looked up later.
 */
export function instagramLinks(board) {
  const out = new Map();
  const add = (raw, source) => {
    const re = /(?:https?:\/\/)?(?:www\.)?instagram\.com\/([A-Za-z0-9_.]{1,30})(?:\/(reels?|p|tv)\/([A-Za-z0-9_-]+))?(?:\/([A-Za-z0-9_-]+))?/gi;
    for (const m of String(raw ?? "").matchAll(re)) {
      let user = m[1], type = m[2], code = m[3];
      if (IG_RESERVED.has(user.toLowerCase())) {
        // instagram.com/reel/CODE: no user in the link
        type = user.toLowerCase() === "reels" ? "reel" : user.toLowerCase();
        code = m[4] ?? (m[2] && !m[3] ? undefined : m[3]);
        if (!["reel", "p", "tv"].includes(type)) continue;
        user = undefined;
        // the second path segment is the shortcode
        const seg = /instagram\.com\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/i.exec(m[0]);
        code = seg?.[1];
        if (!code) continue;
      } else if (type) {
        type = type.toLowerCase() === "reels" ? "reel" : type.toLowerCase();
      }
      const key = code ? `code:${code}` : `user:${user.toLowerCase()}`;
      const entry = out.get(key) ?? { key, user: user?.toLowerCase(), code, type, url: m[0].startsWith("http") ? m[0] : `https://${m[0]}`, sources: [] };
      if (!entry.sources.some((s) => s.id === source.id)) entry.sources.push(source);
      out.set(key, entry);
    }
  };
  for (const n of board.nodes) for (const v of [n.video, n.url, n.text, n.subtitle, ...(n.items ?? []).map((i) => i.text)]) add(v, { kind: "node", id: n.id, title: n.title });
  for (const m of board.mood?.items ?? []) for (const v of [m.video, m.url, m.text, m.caption, m.title]) add(v, { kind: "mood", id: m.id, title: m.caption || m.title || m.type });
  for (const v of [board.idea, board.summary]) add(v, { kind: "board", id: board.id, title: board.title });
  return [...out.values()];
}

/* ───────── normalize ───────── */

const str = (v, max = 4000) => (typeof v === "string" ? v.slice(0, max) : v == null ? undefined : String(v).slice(0, max));
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function cleanNode(raw, fallbackId) {
  const kind = KINDS.includes(raw?.kind) ? raw.kind : "note";
  const n = { id: str(raw?.id, 64) || fallbackId || newId(), kind, title: str(raw?.title, 200) ?? "" };
  const text = str(raw?.text);
  if (text) n.text = text;
  for (const k of ["tag", "url", "file_type", "value", "by", "poster", "subtitle"]) {
    const v = str(raw?.[k], 2000);
    if (v) n[k] = v;
  }
  const video = str(raw?.video, 2000);
  if (video) n.video = video;
  if (kind === "video" && !n.video && n.url) n.video = n.url;
  if (Array.isArray(raw?.tags)) n.tags = raw.tags.map((t) => str(t, 40)).filter(Boolean).slice(0, 8);
  // Where the content gets published (icon keys like "instagram", "tiktok", "youtube", "newsletter") and what that does to reach.
  if (Array.isArray(raw?.platforms)) n.platforms = [...new Set(raw.platforms.map((t) => str(t, 24)?.toLowerCase()).filter(Boolean))].slice(0, 12);
  const reach = str(raw?.reach, 200);
  if (reach) n.reach = reach;
  if (Array.isArray(raw?.images)) n.images = raw.images.map((t) => str(t, 4000)).filter(Boolean).slice(0, 12);
  if (Array.isArray(raw?.items)) {
    n.items = raw.items
      .map((it) => (typeof it === "string" ? { text: it } : { text: str(it?.text, 300) ?? "", done: !!it?.done, by: str(it?.by, 40) }))
      .filter((it) => it.text)
      .slice(0, 30);
  }
  const step = num(raw?.step);
  if (step !== undefined) n.step = step;
  const progress = num(raw?.progress);
  if (progress !== undefined) n.progress = Math.max(0, Math.min(100, progress));
  const x = num(raw?.x), y = num(raw?.y);
  if (x !== undefined && y !== undefined) { n.x = x; n.y = y; }
  // Size set by stretching the card (height is a minimum: the text always fits).
  const w = num(raw?.w), h = num(raw?.h);
  if (w !== undefined) n.w = Math.max(140, Math.min(1200, Math.round(w)));
  if (h !== undefined) n.h = Math.max(60, Math.min(2000, Math.round(h)));
  // Card fixado "para analisar depois" (trechos usam ??texto?? no próprio texto).
  if (raw?.review === true) n.review = true;
  // Comentários internos da equipe no bloco (apagado = lápide, para não voltar de uma aba antiga).
  if (Array.isArray(raw?.comments)) {
    const list = raw.comments
      .map((c) => ({
        id: str(c?.id, 64) || newId("c_"),
        by: str(c?.by, 80) || "?",
        text: c?.gone ? "" : str(c?.text, 2000) ?? "",
        at: num(c?.at) ?? Date.now(),
        ...(num(c?.upd) ? { upd: c.upd } : {}),
        ...(c?.done ? { done: true } : {}),
        ...(c?.gone ? { gone: true } : {}),
        ...(Array.isArray(c?.seen) && c.seen.length ? { seen: [...new Set(c.seen.map((s) => str(s, 80)).filter(Boolean))].slice(0, 20) } : {}),
      }))
      .filter((c) => c.gone || c.text.trim());
    if (list.length) n.comments = list.slice(-200);
  }
  return n;
}

/** Tira os comentários internos (cliente com link nunca os recebe nem os grava). */
export function stripComments(board) {
  return { ...board, nodes: (board.nodes || []).map(({ comments, ...n }) => n) };
}

/**
 * O app grava o board inteiro; duas pessoas a comentar ao mesmo tempo apagariam o comentário uma da outra.
 * Junta os comentários já guardados com os que chegam. Se algo foi recuperado, o board ganha uma hora nova
 * para quem gravou também o receber.
 */
export function mergeComments(prev, next) {
  const old = new Map((prev?.nodes || []).filter((n) => n.comments?.length).map((n) => [n.id, n.comments]));
  if (!old.size) return next;
  let changed = false;
  const nodes = next.nodes.map((n) => {
    const before = old.get(n.id);
    if (!before) return n;
    const all = new Map((n.comments || []).map((c) => [c.id, c]));
    for (const c of before) {
      const mine = all.get(c.id);
      const win = !mine || (c.upd ?? c.at) > (mine.upd ?? mine.at) ? c : mine;
      const seen = [...new Set([...(mine?.seen || []), ...(c.seen || [])])];
      if (win !== mine || seen.length !== (mine.seen || []).length) {
        changed = true;
        all.set(c.id, { ...win, ...(seen.length ? { seen } : {}) });
      }
    }
    return { ...n, comments: [...all.values()].sort((a, b) => a.at - b.at) };
  });
  return changed ? { ...next, nodes, updatedAt: Math.max(Date.now(), (next.updatedAt || 0) + 1) } : next;
}

export function normalizeBoard(raw) {
  const now = Date.now();
  const b = {
    id: str(raw?.id, 64) || newId("b_"),
    title: str(raw?.title, 200) || "Untitled board",
    idea: str(raw?.idea) || "",
    accent: /^#[0-9a-f]{6}$/i.test(raw?.accent ?? "") ? raw.accent : "#e0512b",
    createdAt: num(raw?.createdAt) ?? now,
    updatedAt: num(raw?.updatedAt) ?? now,
    nodes: [],
    edges: [],
  };
  if (raw?.summary) b.summary = str(raw.summary);
  if (raw?.arranged) b.arranged = true;
  if (raw?.layout === "vertical") b.layout = "vertical";
  if (Array.isArray(raw?.mood?.items)) b.mood = { items: raw.mood.items.map((i) => cleanMoodItem(i)) };
  const seen = new Set();
  for (const n of Array.isArray(raw?.nodes) ? raw.nodes : []) {
    const c = cleanNode(n);
    if (seen.has(c.id)) c.id = newId();
    seen.add(c.id);
    b.nodes.push(c);
  }
  for (const e of Array.isArray(raw?.edges) ? raw.edges : []) {
    if (!seen.has(e?.from) || !seen.has(e?.to) || e.from === e.to) continue;
    b.edges.push({ id: str(e.id, 64) || newId("e_"), from: e.from, to: e.to, ...(e.label ? { label: str(e.label, 80) } : {}) });
  }
  // Lines that start folded when the board opens (click a card's toggle to open them).
  if (Array.isArray(raw?.folded)) {
    const f = raw.folded.filter((id) => typeof id === "string" && seen.has(id));
    if (f.length) b.folded = [...new Set(f)];
  }
  return b;
}

/* ───────── layout: a left-to-right mind map ───────── */

/** Places nodes without a position (or every node with `all`). Roots are nodes nobody points to.
 *  board.layout: "horizontal" (default, left → right) or "vertical" (top → bottom). */
export function layoutBoard(board, all = false, sizes = null) {
  const nodes = board.nodes;
  if (!nodes.length) return board;
  const vertical = board.layout === "vertical";
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map(nodes.map((n) => [n.id, []]));
  const hasParent = new Set();
  for (const e of board.edges) {
    if (!byId.has(e.from) || !byId.has(e.to) || hasParent.has(e.to)) continue;
    kids.get(e.from).push(e.to);
    hasParent.add(e.to);
  }
  for (const list of kids.values()) {
    list.sort((a, b) => (byId.get(a).step ?? 1e9) - (byId.get(b).step ?? 1e9));
  }
  const roots = nodes.filter((n) => !hasParent.has(n.id)).sort((a, b) => (a.kind === "idea" ? -1 : 0) - (b.kind === "idea" ? -1 : 0));
  const needs = (n) => all || n.x === undefined || n.y === undefined;
  if (!nodes.some(needs)) return board;
  if (!all && nodes.some((n) => !needs(n))) return placeNew(board, byId);

  // "Depth" runs along the flow (x when horizontal, y when vertical); "breadth" spreads siblings.
  // sizes: alturas/larguras medidas na tela (o botão Organizar do app) — mais certas do que a estimativa
  const W = (n) => n.w ?? sizes?.[n.id]?.w ?? NODE_W[n.kind] ?? 280;
  const H = (n) => Math.max(estimateH(n) * (sizes?.[n.id] ? 0 : 1), n.h ?? 0, sizes?.[n.id]?.h ?? 0);
  const depthSize = (n) => (vertical ? H(n) : W(n));
  const breadthSize = (n) => (vertical ? W(n) : H(n));
  const DEPTH_GAP = vertical ? 110 : COL_GAP;
  const BREADTH_GAP = vertical ? 40 : ROW_GAP;

  const depth = new Map();
  const visited = new Set();
  const walkDepth = (id, d) => {
    if (visited.has(id)) return;
    visited.add(id);
    depth.set(id, d);
    for (const k of kids.get(id)) walkDepth(k, d + 1);
  };
  roots.forEach((r) => walkDepth(r.id, 0));
  const band = [];
  for (const n of nodes) {
    const d = depth.get(n.id) ?? 0;
    band[d] = Math.max(band[d] ?? 0, depthSize(n));
  }
  const bandAt = [0];
  for (let i = 1; i < band.length; i++) bandAt[i] = bandAt[i - 1] + band[i - 1] + DEPTH_GAP;

  const sub = new Map();
  const span = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const own = breadthSize(byId.get(id));
    const total = kids.get(id).reduce((s, k, i) => s + span(k, seen) + (i ? BREADTH_GAP : 0), 0);
    const v = Math.max(own, total);
    sub.set(id, v);
    return v;
  };
  const place = (id, start, placed) => {
    if (placed.has(id)) return;
    placed.add(id);
    const n = byId.get(id);
    const s = sub.get(id) ?? breadthSize(n);
    if (needs(n)) {
      const along = bandAt[depth.get(id) ?? 0];
      const across = Math.round(start + s / 2 - breadthSize(n) / 2);
      if (vertical) {
        n.x = across;
        n.y = along;
      } else {
        n.x = along;
        n.y = across;
      }
    }
    const ch = kids.get(id);
    const total = ch.reduce((acc, k, i) => acc + (sub.get(k) ?? 0) + (i ? BREADTH_GAP : 0), 0);
    let at = start + s / 2 - total / 2;
    for (const k of ch) {
      place(k, at, placed);
      at += (sub.get(k) ?? 0) + BREADTH_GAP;
    }
  };
  let at = 0;
  const placed = new Set();
  for (const r of roots) {
    span(r.id);
    place(r.id, at, placed);
    at += (sub.get(r.id) ?? 0) + BREADTH_GAP * 3;
  }
  // garantia: em cada coluna (ou linha, no vertical) nenhum cartão encosta no anterior;
  // se encostar, ele desce junto com todos os filhos, e o alinhamento da coluna fica igual
  if (all) {
    const across = (n) => (vertical ? n.x : n.y);
    const moveTree = (id, d, seen = new Set()) => {
      if (seen.has(id)) return;
      seen.add(id);
      const n = byId.get(id);
      if (vertical) n.x += d;
      else n.y += d;
      for (const k of kids.get(id)) if (depth.get(k) > depth.get(id)) moveTree(k, d, seen);
    };
    for (let d = 0; d < band.length; d++) {
      const col = nodes.filter((n) => (depth.get(n.id) ?? 0) === d).sort((a, b) => across(a) - across(b));
      for (let i = 1; i < col.length; i++) {
        const prev = col[i - 1], cur = col[i];
        const need = across(prev) + breadthSize(prev) + BREADTH_GAP - across(cur);
        if (need > 0) moveTree(cur.id, need);
      }
    }
  }
  return board;
}

/** Cards added to an arranged board: after their parent along the flow, beside its other branches, never on top of another card. */
function placeNew(board, byId) {
  const vertical = board.layout === "vertical";
  const rect = (n) => ({ x: n.x, y: n.y, w: n.w ?? NODE_W[n.kind] ?? 280, h: estimateH(n) });
  const placed = board.nodes.filter((n) => n.x !== undefined && n.y !== undefined).map(rect);
  const hits = (r) => placed.some((p) => r.x < p.x + p.w + 24 && r.x + r.w + 24 > p.x && r.y < p.y + p.h + 24 && r.y + r.h + 24 > p.y);
  for (const n of board.nodes) {
    if (n.x !== undefined && n.y !== undefined) continue;
    const pe = board.edges.find((e) => e.to === n.id && byId.get(e.from)?.x !== undefined);
    const parent = pe ? byId.get(pe.from) : null;
    const r = { x: 0, y: 0, w: NODE_W[n.kind] ?? 280, h: estimateH(n) };
    if (parent) {
      const sibs = board.edges.filter((e) => e.from === parent.id && e.to !== n.id).map((e) => byId.get(e.to)).filter((s) => s?.x !== undefined);
      if (vertical) {
        r.y = sibs.length ? Math.min(...sibs.map((s) => s.y)) : parent.y + estimateH(parent) + 110;
        r.x = parent.x;
      } else {
        r.x = sibs.length ? Math.min(...sibs.map((s) => s.x)) : parent.x + (NODE_W[parent.kind] ?? 280) + COL_GAP;
        r.y = parent.y;
      }
    } else if (vertical) {
      r.y = Math.min(...placed.map((p) => p.y));
      r.x = Math.max(...placed.map((p) => p.x + p.w)) + 80;
    } else {
      r.x = Math.min(...placed.map((p) => p.x));
      r.y = Math.max(...placed.map((p) => p.y + p.h)) + ROW_GAP * 2;
    }
    for (let i = 0; i < 400 && hits(r); i++) {
      if (vertical) r.x += 32;
      else r.y += 32;
    }
    n.x = Math.round(r.x);
    n.y = Math.round(r.y);
    placed.push(r);
  }
  return board;
}

/* ───────── edits (used by the MCP tools) ───────── */

/** Adds nodes; each may name a `parent` (an existing id or the id of an earlier node in the list). */
export function addNodes(board, list) {
  const ids = new Set(board.nodes.map((n) => n.id));
  const added = [];
  for (const raw of Array.isArray(list) ? list : []) {
    let id = str(raw?.id, 64);
    if (!id || ids.has(id)) id = newId();
    const n = cleanNode({ ...raw, id });
    ids.add(n.id);
    board.nodes.push(n);
    added.push(n);
    const parents = [raw?.parent, ...(Array.isArray(raw?.parents) ? raw.parents : [])].filter(Boolean);
    for (const p of parents) {
      if (ids.has(p) && p !== n.id) board.edges.push({ id: newId("e_"), from: p, to: n.id, ...(raw?.edge_label ? { label: str(raw.edge_label, 80) } : {}) });
    }
  }
  // Until someone arranges the cards by hand, the whole map is re-laid out.
  layoutBoard(board, !board.arranged);
  return added;
}

export function connect(board, edges) {
  const ids = new Set(board.nodes.map((n) => n.id));
  const out = [];
  for (const e of Array.isArray(edges) ? edges : []) {
    if (!ids.has(e?.from) || !ids.has(e?.to) || e.from === e.to) continue;
    if (board.edges.some((x) => x.from === e.from && x.to === e.to)) continue;
    const edge = { id: newId("e_"), from: e.from, to: e.to, ...(e.label ? { label: str(e.label, 80) } : {}) };
    board.edges.push(edge);
    out.push(edge);
  }
  return out;
}

export function updateNode(board, id, patch) {
  const i = board.nodes.findIndex((n) => n.id === id);
  if (i < 0) return null;
  const merged = cleanNode({ ...board.nodes[i], ...patch, id, kind: patch?.kind ?? board.nodes[i].kind });
  board.nodes[i] = merged;
  return merged;
}

export function removeItems(board, nodeIds = [], edgeIds = []) {
  const drop = new Set(nodeIds);
  if (board.mood) board.mood.items = board.mood.items.filter((i) => !drop.has(i.id));
  board.nodes = board.nodes.filter((n) => !drop.has(n.id));
  board.edges = board.edges.filter((e) => !drop.has(e.from) && !drop.has(e.to) && !edgeIds.includes(e.id));
}

/** Point-to-point outline: idea → stages (by step) → what hangs under each stage. */
export function outline(board) {
  const byId = new Map(board.nodes.map((n) => [n.id, n]));
  const kids = (id) => board.edges.filter((e) => e.from === id).map((e) => byId.get(e.to)).filter(Boolean);
  const stages = board.nodes.filter((n) => n.kind === "stage").sort((a, b) => (a.step ?? 1e9) - (b.step ?? 1e9));
  const under = (id, seen = new Set()) => {
    const out = [];
    for (const k of kids(id)) {
      if (seen.has(k.id) || k.kind === "stage") continue;
      seen.add(k.id);
      out.push(k, ...under(k.id, seen));
    }
    return out;
  };
  const assigned = new Set(stages.flatMap((s) => [s.id, ...under(s.id).map((n) => n.id)]));
  return {
    stages: stages.map((s) => ({ stage: s, items: under(s.id) })),
    loose: board.nodes.filter((n) => !assigned.has(n.id) && n.kind !== "idea"),
  };
}

/* ───────── MCP (Streamable HTTP, stateless JSON-RPC) ───────── */

const NODE_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string", description: "Optional short key (e.g. 'stage-1'). Lets later nodes in the same call use it as `parent`." },
    kind: { type: "string", enum: KINDS, description: "idea = the central card · stage = a funnel step · note = insight/copy/brief · media = image moodboard (images[]) · video = a reel to watch (video: Instagram/YouTube/TikTok/mp4 link) · asset = a file or link deliverable (file_type: pdf, link, doc, x, instagram, figma…) · list = checklist (items[]) · metric = KPI (value + title)" },
    title: { type: "string" },
    text: { type: "string", description: "Body text, a few sentences at most. Wrap key words in ==double equals== to highlight them: in the app, clicking a highlight lights up the card that names that word (so name a card's title, e.g. ==Território==)." },
    parent: { type: "string", description: "Id of the node this one branches from (draws a dotted connection)." },
    parents: { type: "array", items: { type: "string" }, description: "Extra parents, for nodes that join two branches." },
    edge_label: { type: "string" },
    step: { type: "number", description: "Order of a stage in the funnel (1 = top)." },
    tag: { type: "string", description: "One short chip, e.g. 'Topo', 'AI'." },
    tags: { type: "array", items: { type: "string" } },
    images: { type: "array", items: { type: "string" }, description: "https image URLs (media cards show up to 3 stacked)." },
    video: { type: "string", description: "Video link: instagram.com/reel/…, youtube.com/shorts/…, tiktok.com/…/video/…, or an .mp4 URL." },
    poster: { type: "string", description: "Optional cover image for a video card." },
    url: { type: "string" },
    file_type: { type: "string" },
    subtitle: { type: "string" },
    platforms: { type: "array", items: { type: "string" }, description: "Where this content is published, shown as icons on the card: instagram, tiktok, youtube, shorts, spotify, applepodcasts, linkedin, whatsapp, substack, newsletter, app." },
    reach: { type: "string", description: "One line on what publishing there does to reach, e.g. 'Same cut on 3 platforms: ×3 reach'." },
    items: { type: "array", items: { type: "object", properties: { text: { type: "string" }, done: { type: "boolean" } }, required: ["text"] } },
    value: { type: "string", description: "Metric value, e.g. '3.2%' or '12k'." },
    progress: { type: "number", description: "0–100, shown on stage cards." },
    review: { type: "boolean", description: "Pin the card to the board's \"To review\" list (false removes it). Mark a passage to review inside text with ??passage??." },
    by: { type: "string", description: "Owner name; shows initials beside the card." },
    x: { type: "number" },
    y: { type: "number" },
  },
  required: ["kind", "title"],
};

const TOOLS = [
  {
    name: "list_boards",
    description: "List XLIDE boards (moodboard + mind map) with id, title, idea, node counts and link.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_board",
    description: "Read one board: every node, edge and the point-to-point outline (idea → funnel stages → items).",
    inputSchema: { type: "object", properties: { board_id: { type: "string" } }, required: ["board_id"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "create_board",
    description:
      "Create a board from an idea. Send the whole map in one call: one `idea` node, `stage` nodes with step 1..n and parent = the idea, " +
      "then notes, media, videos, assets, lists and metrics with parent = their stage. Positions are laid out automatically as a mind map. " +
      "Returns the board id and the link to open it live in XLIDE.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        idea: { type: "string", description: "The idea in one or two sentences, as the user gave it." },
        summary: { type: "string", description: "The strategy in a short paragraph." },
        accent: { type: "string", description: "Hex accent colour, default #e0512b." },
        layout: { type: "string", enum: ["horizontal", "vertical"], description: "Mind map direction: horizontal (left → right, default) or vertical (top → bottom)." },
        nodes: { type: "array", items: NODE_SCHEMA },
      },
      required: ["title", "idea"],
    },
  },
  {
    name: "add_nodes",
    description: "Expand a board: add cards (each may branch from an existing node via `parent`). Open boards update live.",
    inputSchema: { type: "object", properties: { board_id: { type: "string" }, nodes: { type: "array", items: NODE_SCHEMA } }, required: ["board_id", "nodes"] },
  },
  {
    name: "update_node",
    description: "Change fields of one card (title, text, images, video, items, progress, position…).",
    inputSchema: {
      type: "object",
      properties: { board_id: { type: "string" }, node_id: { type: "string" }, patch: { ...NODE_SCHEMA, required: [] } },
      required: ["board_id", "node_id", "patch"],
    },
  },
  {
    name: "connect_nodes",
    description: "Draw dotted connections between existing cards.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        edges: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, required: ["from", "to"] } },
      },
      required: ["board_id", "edges"],
    },
  },
  {
    name: "remove_items",
    description: "Delete mind map cards (and their connections), moodboard items, single connections, or clear the whole moodboard.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        node_ids: { type: "array", items: { type: "string" }, description: "Mind map card ids and/or moodboard item ids." },
        edge_ids: { type: "array", items: { type: "string" } },
        clear_moodboard: { type: "boolean", description: "Remove every moodboard item." },
      },
      required: ["board_id"],
    },
    annotations: { destructiveHint: true },
  },
  {
    name: "add_mood_items",
    description:
      "Add items to the board's moodboard: a free white canvas (like Milanote) next to the mind map. Types: image (src = https image URL, caption), " +
      "note (text), todo (title + items), color (color hex + name), link (url + title + text), video (video = Instagram/YouTube/TikTok/mp4 link), " +
      "text (a free label), shape (shape: rect|ellipse|triangle|line|arrow, color, fill), " +
      "type (a typography specimen: font + weights + color, name = its role), divider (a rule with a small caps label in text), " +
      "gallery (a block of image slots for a moodboard section: title, text = keywords, caption = the vision in one line, count = how many slots 2–12, images = image URLs; the person imports or drops images into it; read it back with read_moodboard). " +
      "Brand typography on text items: font (any Google Fonts or Fontshare family, e.g. 'Space Grotesk', 'Satoshi'), weight (100–900), fontSize (px), " +
      "color, bg (a coloured ground: the item becomes a tile, e.g. a colour application), align, upper, tracking (em). color items take style: dot for round swatches. " +
      "For a whole brand board in one call use brand_sheet. Without x/y the items are arranged in a masonry grid.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: MOOD_TYPES.filter((t) => t !== "draw") },
              src: { type: "string" }, caption: { type: "string" }, text: { type: "string" }, title: { type: "string" },
              items: { type: "array", items: { type: "string" } }, color: { type: "string" }, name: { type: "string" },
              images: { type: "array", items: { type: "string" }, description: "gallery items: image URLs in slot order." },
              count: { type: "number", description: "gallery items: number of image slots (2–12)." },
              url: { type: "string" }, video: { type: "string" }, poster: { type: "string" }, shape: { type: "string", enum: SHAPES },
              fill: { type: "string" }, size: { type: "string", enum: ["sm", "md", "lg", "xl"] },
              font: { type: "string", description: "Font family from Google Fonts or Fontshare (text and type items)." },
              weight: { type: "number", description: "Font weight 100–900." },
              weights: { type: "string", description: "type items: the weights to show, e.g. '300,400,700'." },
              fontSize: { type: "number", description: "Text size in px (overrides size)." },
              bg: { type: "string", description: "Background colour hex for a text tile." },
              align: { type: "string", enum: ["left", "center", "right"] },
              upper: { type: "boolean", description: "Uppercase." },
              checked: { type: "array", items: { type: "string" }, description: "search lists: the searches (query text) already done; shown ticked." },
              search: { type: "boolean", description: "text items: each line after the first becomes a search the person can click (Pinterest, Google Images) or copy. Use for lists of image-search keywords." },
              tracking: { type: "number", description: "Letter spacing in em (e.g. 0.05)." },
              style: { type: "string", enum: ["card", "dot"], description: "color items: dot = round swatch with name + hex underneath." },
              group: { type: "string", description: "Optional tag to find/replace a set of items later." },
              stroke: { type: "number", description: "Line width for shapes, lines and arrows (2–14)." },
              axis: { type: "string", enum: ["h", "v"], description: "Lines/arrows: h = straight horizontal across w, v = straight vertical down h. Omit for a diagonal from the top-left to the bottom-right corner." },
              flipX: { type: "boolean", description: "Lines/arrows point the other way (right→left, or bottom-left→top-right for diagonals)." },
              flipY: { type: "boolean", description: "Lines/arrows point upwards (bottom→top)." },
              x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" },
            },
            required: ["type"],
          },
        },
      },
      required: ["board_id", "items"],
    },
  },
  {
    name: "brand_sheet",
    description:
      "Build a designer-style brand board on the moodboard in one call, in labelled sections: LOGOTYPES (the name set in the display font + logo images), " +
      "COLOR PALETTE (round swatches with name + hex), TYPOGRAPHY (a specimen per font: name, weights, Aa, alphabet; then a heading + paragraph in the brand fonts), " +
      "APPLICATIONS (square tiles: each palette colour as the ground with the tagline in the colour that reads best on it, or your own list), ILLUSTRATIONS (images). " +
      "Fonts are real Google Fonts / Fontshare families and render in the app and in preview_board. Running it again replaces the previous sheet (items with group 'brand'). " +
      "Afterwards tweak any item with update_mood_item (font, weight, fontSize, color, bg, text) and check with preview_board view moodboard.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        name: { type: "string", description: "Brand name: the default wordmark." },
        tagline: { type: "string", description: "Short line used on the application tiles." },
        heading: { type: "string", description: "Heading of the text application (default 'This is <name>')." },
        paragraph: { type: "string", description: "Body text of the text application." },
        wordmarks: { type: "array", items: { type: "object", properties: { text: { type: "string" }, font: { type: "string" }, weight: { type: "number" }, color: { type: "string" } }, required: ["text"] } },
        logos: { type: "array", items: { type: "object", properties: { src: { type: "string" }, caption: { type: "string" } }, required: ["src"] } },
        colors: { type: "array", items: { type: "object", properties: { hex: { type: "string" }, name: { type: "string" } }, required: ["hex"] }, description: "First colour = primary." },
        fonts: { type: "array", items: { type: "object", properties: { family: { type: "string" }, role: { type: "string" }, weights: { type: "array", items: { type: "number" } } }, required: ["family"] }, description: "First = display, second = text/paragraph." },
        applications: { type: "array", items: { type: "object", properties: { text: { type: "string" }, bg: { type: "string" }, color: { type: "string" }, font: { type: "string" }, weight: { type: "number" } } }, description: "Optional: your own tiles (default: one per palette colour)." },
        illustrations: { type: "array", items: { type: "object", properties: { src: { type: "string" }, caption: { type: "string" } }, required: ["src"] } },
        labels: { type: "object", properties: { logos: { type: "string" }, palette: { type: "string" }, typography: { type: "string" }, applications: { type: "string" }, illustrations: { type: "string" } }, description: "Section labels in the user's language." },
        x: { type: "number" }, y: { type: "number" }, width: { type: "number", description: "Sheet width in px (800–2400, default 1200)." },
      },
      required: ["board_id"],
    },
  },
  {
    name: "update_mood_item",
    description: "Change one moodboard item: move/resize (x, y, w, h), text, title, caption, colour, fill, stroke, size, items, image src, video link, shape, axis/flip.",
    inputSchema: {
      type: "object",
      properties: { board_id: { type: "string" }, item_id: { type: "string" }, patch: { type: "object", description: "Any moodboard item fields (see add_mood_items)." } },
      required: ["board_id", "item_id", "patch"],
    },
  },
  {
    name: "arrange",
    description:
      "Reorganise the structure: move, resize or re-stack any mind map card or moodboard item in one call. Give absolute x/y, or dx/dy to shift, " +
      "w/h to resize (map cards: h is a minimum, the text always fits), and front/back to restack moodboard items. Use preview_board to check the result.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" }, x: { type: "number" }, y: { type: "number" }, dx: { type: "number" }, dy: { type: "number" },
              w: { type: "number" }, h: { type: "number" }, front: { type: "boolean" }, back: { type: "boolean" },
            },
            required: ["id"],
          },
        },
      },
      required: ["board_id", "items"],
    },
  },
  {
    name: "draw",
    description:
      "Draw on the moodboard with the pencil: each stroke is a list of [x, y] points in board coordinates (smoothed in the app), with a colour and width. " +
      "For straight lines, arrows and shapes use add_mood_items type shape instead.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        strokes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              points: { type: "array", items: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 }, description: "[[x, y], …] at least 2 points" },
              color: { type: "string", description: "Hex, default #161615" },
              width: { type: "number", description: "2–14, default 4" },
            },
            required: ["points"],
          },
        },
      },
      required: ["board_id", "strokes"],
    },
  },
  {
    name: "gallery_folders",
    description:
      "List the moodboard's image blocks (gallery items) with the folder name to use for each one (e.g. '01-a-batalha'), how many slots and images it has. " +
      "Use it to prepare a references folder: one subfolder per block, named like this, so add_gallery_images can put each image in the right block.",
    inputSchema: { type: "object", properties: { board_id: { type: "string" } }, required: ["board_id"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "add_gallery_images",
    description:
      "Put images into a moodboard image block (gallery). block = the block's id, title or folder name ('a-batalha', '01-a-batalha', '1 · A batalha'). " +
      "images: up to 8 per call, each { url } (https image link) or { data, type } (base64 JPEG/PNG/WebP, max ~3 MB each; compress before sending). " +
      "Images are appended (replace: true clears the block first); the block grows its slot count to fit, up to 12. Returns the block with its images.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        block: { type: "string" },
        images: {
          type: "array",
          items: { type: "object", properties: { url: { type: "string" }, data: { type: "string" }, type: { type: "string" } } },
        },
        replace: { type: "boolean" },
      },
      required: ["board_id", "block", "images"],
    },
  },
  {
    name: "read_moodboard",
    description:
      "Read the moodboard's gallery blocks with their images, to analyse them: for each block its title, keywords, vision line and images (returned as real images you can see, labelled with the block they belong to). " +
      "Use it when the person asks to analyse the references (content, light, typography, colour, mood). Filter by block (title or id) to look at one section.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        block: { type: "string", description: "Optional: part of a block title (e.g. 'batalha') or its id." },
        max_images: { type: "number", description: "Images to return (default 12, max 24). The rest are listed as links." },
      },
      required: ["board_id"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "preview_board",
    description:
      "See the board: returns a PNG of the mind map, the moodboard or the kanban as it is now, plus the drawing bounds. Use it after changes to check layout, overlaps and balance.",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" },
        view: { type: "string", enum: ["map", "moodboard", "kanban"], description: "Default map." },
        width: { type: "number", description: "Image width in px (400–2400, default 1600)." },
      },
      required: ["board_id"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "share_link",
    description: "Links for a board: the editor (passcode), the public live link people follow in their own language (optionally opening in one), and PNG preview links.",
    inputSchema: { type: "object", properties: { board_id: { type: "string" }, lang: { type: "string", enum: ["original", "pt", "en", "nl", "es", "fr", "de", "it"] } }, required: ["board_id"] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "update_board",
    description: "Rename a board, rewrite its idea/summary/accent, switch the mind map direction (layout), or re-run the layout (relayout: true).",
    inputSchema: {
      type: "object",
      properties: {
        board_id: { type: "string" }, title: { type: "string" }, idea: { type: "string" }, summary: { type: "string" }, accent: { type: "string" },
        layout: { type: "string", enum: ["horizontal", "vertical"], description: "Switch the mind map direction (re-lays out the map)." },
        relayout: { type: "boolean" },
      },
      required: ["board_id"],
    },
  },
];

export const MCP_INSTRUCTIONS_FULL =
  "Full control of XLIDE boards. A board has three views of the same idea: a mind map (cards + dotted connections, horizontal or vertical), " +
  "a free Milanote-style moodboard (images, notes, to-dos, colour swatches, links, reels, labels, shapes, arrows and pencil drawings) and a kanban by funnel stage. " +
  "Read with get_board (positions, sizes, every item). Build with create_board / add_nodes / add_mood_items / draw. Edit with update_node / update_mood_item / update_board. " +
  "Reorganise with arrange (move, shift, resize, restack) or update_board (layout: vertical|horizontal, relayout). Remove with remove_items. " +
  "ALWAYS check your work with preview_board (map, moodboard or kanban as a PNG) and fix overlaps before you finish. share_link gives the live follow link. " +
  "Highlight key words in card text with ==word== (clicking it in the app lights up the card it names). ";
export const MCP_INSTRUCTIONS =
  "XLIDE boards turn an idea into a visual strategy: a mind map (dotted connections) plus a moodboard and a point-to-point funnel view. " +
  "Workflow: 1) create_board with the whole first version in one call — the idea card at the centre, 3–5 funnel stages (step 1 = top of funnel), " +
  "and under each stage the insight (note), references (media images, video reels), deliverables (asset), tasks (list) and KPI (metric). " +
  "2) Share the returned link; the board updates live while it is open. 3) Expand with add_nodes, refine with update_node. " +
  "Use real https links for images and videos only — never invent URLs. Write in the user's language. " +
  "The moodboard (add_mood_items) is a free white canvas for references: images, notes, to-dos, colour swatches, links, reels, labels and shapes. " +
  "For a visual identity use brand_sheet (logotypes, colour dots, type specimens with real Google Fonts / Fontshare families, colour applications), then refine items with update_mood_item.";

function summarize(b, origin) {
  return { id: b.id, title: b.title, idea: b.idea, nodes: b.nodes.length, edges: b.edges.length, updatedAt: b.updatedAt, url: `${origin}/b/${b.id}` };
}

async function callTool(name, args, store, origin, ctx = {}) {
  const load = async () => {
    const b = await store.get(String(args?.board_id ?? ""));
    if (!b) throw new Error(`Board not found: ${args?.board_id}. Use list_boards.`);
    return normalizeBoard(b);
  };
  const save = async (b) => {
    b.updatedAt = Date.now();
    await store.put(b);
    return b;
  };
  switch (name) {
    case "list_boards":
      return { boards: (await store.list()).map((b) => summarize(b, origin)).sort((a, b) => b.updatedAt - a.updatedAt) };
    case "get_board": {
      const b = await load();
      const o = outline(b);
      return {
        ...summarize(b, origin),
        summary: b.summary,
        accent: b.accent,
        outline: o.stages.map((s) => ({ step: s.stage.step, stage: s.stage.title, id: s.stage.id, items: s.items.map((n) => `${n.kind}: ${n.title} (${n.id})`) })),
        layout: b.layout ?? "horizontal",
        arranged: !!b.arranged,
        nodes: b.nodes,
        edges: b.edges,
        preview_urls: { map: `${origin}/api/boards/${b.id}?preview=map`, moodboard: `${origin}/api/boards/${b.id}?preview=moodboard` },
        moodboard: (b.mood?.items ?? []).map((i) => ({ ...i, points: i.points ? `${i.points.length / 2} points` : undefined, src: i.src?.startsWith("data:") ? "(uploaded image)" : i.src })),
      };
    }
    case "create_board": {
      const b = normalizeBoard({ title: args?.title, idea: args?.idea, summary: args?.summary, accent: args?.accent, layout: args?.layout });
      const list = Array.isArray(args?.nodes) ? [...args.nodes] : [];
      if (!list.some((n) => n?.kind === "idea")) list.unshift({ id: "idea", kind: "idea", title: b.title, text: b.idea });
      addNodes(b, list);
      await save(b);
      return { ...summarize(b, origin), node_ids: b.nodes.map((n) => ({ id: n.id, kind: n.kind, title: n.title })) };
    }
    case "add_nodes": {
      const b = await load();
      const added = addNodes(b, args?.nodes);
      await save(b);
      return { added: added.map((n) => ({ id: n.id, kind: n.kind, title: n.title })), url: `${origin}/b/${b.id}` };
    }
    case "update_node": {
      const b = await load();
      const n = updateNode(b, String(args?.node_id), args?.patch ?? {});
      if (!n) throw new Error(`Node not found: ${args?.node_id}`);
      if (args?.patch?.parent) connect(b, [{ from: args.patch.parent, to: n.id }]);
      await save(b);
      return { node: n };
    }
    case "connect_nodes": {
      const b = await load();
      const added = connect(b, args?.edges);
      await save(b);
      return { added };
    }
    case "remove_items": {
      const b = await load();
      const before = [b.nodes.length, b.edges.length, b.mood?.items.length ?? 0];
      removeItems(b, args?.node_ids ?? [], args?.edge_ids ?? []);
      if (args?.clear_moodboard && b.mood) b.mood.items = [];
      await save(b);
      return { removed_nodes: before[0] - b.nodes.length, removed_edges: before[1] - b.edges.length, removed_mood_items: before[2] - (b.mood?.items.length ?? 0) };
    }
    case "update_mood_item": {
      const b = await load();
      const items = b.mood?.items ?? [];
      const i = items.findIndex((x) => x.id === args?.item_id);
      if (i < 0) throw new Error(`Moodboard item not found: ${args?.item_id}`);
      items[i] = cleanMoodItem({ ...items[i], ...(args?.patch ?? {}), id: items[i].id });
      await save(b);
      return { item: { ...items[i], points: items[i].points ? `${items[i].points.length / 2} points` : undefined } };
    }
    case "arrange": {
      const b = await load();
      const moved = [], missing = [];
      let mapMoved = false;
      for (const a of Array.isArray(args?.items) ? args.items : []) {
        const n = b.nodes.find((x) => x.id === a.id);
        const m = b.mood?.items.find((x) => x.id === a.id);
        const t = n ?? m;
        if (!t) {
          missing.push(a.id);
          continue;
        }
        if (typeof a.x === "number") t.x = Math.round(a.x);
        if (typeof a.y === "number") t.y = Math.round(a.y);
        if (typeof a.dx === "number") t.x = Math.round((t.x ?? 0) + a.dx);
        if (typeof a.dy === "number") t.y = Math.round((t.y ?? 0) + a.dy);
        if (typeof a.w === "number") t.w = Math.max(n ? 140 : 16, Math.round(a.w));
        if (typeof a.h === "number") t.h = Math.max(n ? 60 : 16, Math.round(a.h));
        if (m && (a.front || a.back)) {
          b.mood.items = b.mood.items.filter((x) => x !== m);
          if (a.front) b.mood.items.push(m);
          else b.mood.items.unshift(m);
        }
        if (n) mapMoved = true;
        moved.push(a.id);
      }
      if (mapMoved) b.arranged = true;
      await save(b);
      return { moved, missing };
    }
    case "draw": {
      const b = await load();
      const items = [];
      for (const st of Array.isArray(args?.strokes) ? args.strokes.slice(0, 200) : []) {
        const pts = (Array.isArray(st?.points) ? st.points : []).filter((p) => Array.isArray(p) && p.length >= 2 && p.every((v) => typeof v === "number" && Number.isFinite(v))).slice(0, 4000);
        if (pts.length < 2) continue;
        const width = Math.max(1, Math.min(30, typeof st.width === "number" ? st.width : 4));
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const x = Math.min(...xs) - width, y = Math.min(...ys) - width;
        const w = Math.max(8, Math.max(...xs) + width - x), h = Math.max(8, Math.max(...ys) + width - y);
        items.push({ type: "draw", x, y, w, h, vw: w, vh: h, color: /^#[0-9a-f]{6}$/i.test(st.color ?? "") ? st.color : "#161615", stroke: width, points: pts.flatMap(([px, py]) => [px - x, py - y]) });
      }
      const added = addMoodItems(b, items);
      await save(b);
      return { added: added.map((i) => i.id) };
    }
    case "gallery_folders": {
      const b = await load();
      const g = (b.mood?.items ?? []).filter((i) => i.type === "gallery").sort((a, c) => a.y - c.y || a.x - c.x);
      return {
        board_id: b.id,
        blocks: g.map((i) => {
          const num = String(i.title ?? "").match(/^\s*(\d+)\s*[.·\-_)]/)?.[1];
          const key = blockKey(i.title) || i.id;
          return { id: i.id, title: i.title ?? "", folder: num ? `${num.padStart(2, "0")}-${key}` : key, group: i.group, slots: i.count ?? 4, images: (i.images ?? []).length };
        }),
        how: "Create one subfolder per block with these names, put the images inside, then call add_gallery_images with block = the folder name.",
      };
    }
    case "add_gallery_images": {
      const b = await load();
      const g = findGallery(b.mood?.items, args?.block);
      if (!g) throw new Error(`Image block not found: ${args?.block}. Use gallery_folders to see the names.`);
      const list = (Array.isArray(args?.images) ? args.images : []).slice(0, 8);
      const urls = [], skipped = [];
      for (const [k, im] of list.entries()) {
        try {
          if (typeof im?.data === "string" && im.data) {
            if (!ctx.storeImage) throw new Error("upload_not_available");
            const raw = im.data.startsWith("data:") ? im.data.slice(im.data.indexOf(",") + 1) : im.data;
            const mime = im.type || (im.data.startsWith("data:") ? im.data.slice(5, im.data.indexOf(";")) : "image/jpeg");
            urls.push(await ctx.storeImage(raw, mime));
          } else if (typeof im?.url === "string" && /^https?:\/\//.test(im.url.trim())) {
            urls.push(im.url.trim());
          } else throw new Error("no url or data");
        } catch (e) {
          skipped.push({ index: k, error: String(e?.message ?? e) });
        }
      }
      const before = args?.replace ? [] : g.images ?? [];
      const images = [...before, ...urls.filter((u) => !before.includes(u))].slice(0, 12);
      g.images = images;
      g.count = Math.max(g.count ?? 4, GALLERY_COUNTS.find((c) => c >= images.length) ?? 12);
      await save(b);
      return { block: { id: g.id, title: g.title, slots: g.count, images: images.length }, added: urls.length, skipped, full: images.length >= 12 };
    }
    case "read_moodboard": {
      const b = await load();
      const q = String(args?.block ?? "").trim().toLowerCase();
      const blocks = (b.mood?.items ?? [])
        .filter((i) => i.type === "gallery")
        .filter((i) => !q || i.id === q || String(i.title ?? "").toLowerCase().includes(q))
        .sort((a, c) => a.y - c.y || a.x - c.x);
      const max = Math.max(1, Math.min(24, Number(args?.max_images) || 12));
      const abs = (u) => (u.startsWith("/") ? origin + u : u);
      const content = [];
      let sent = 0;
      const summary = [];
      for (const g of blocks) {
        const imgs = g.images ?? [];
        summary.push({ id: g.id, title: g.title ?? "", keywords: g.text ?? "", vision: g.caption ?? "", slots: g.count ?? imgs.length, filled: imgs.length, images: imgs.map((u) => (u.startsWith("data:") ? "(embedded image)" : abs(u))) });
        for (let k = 0; k < imgs.length && sent < max; k++) {
          const src = imgs[k];
          try {
            let data, mime;
            if (src.startsWith("data:image/")) {
              mime = src.slice(5, src.indexOf(";"));
              data = src.slice(src.indexOf(",") + 1);
            } else {
              const ctl = new AbortController();
              const timer = setTimeout(() => ctl.abort(), 8000);
              const res = await fetch(abs(src), { signal: ctl.signal });
              clearTimeout(timer);
              mime = (res.headers.get("content-type") ?? "").split(";")[0];
              if (!res.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(mime)) continue;
              const buf = Buffer.from(await res.arrayBuffer());
              if (buf.length > 3_500_000) continue;
              data = buf.toString("base64");
            }
            content.push({ type: "text", text: `Block "${g.title ?? g.id}" · image ${k + 1} of ${imgs.length}` });
            content.push({ type: "image", data, mimeType: mime });
            sent++;
          } catch {
            /* unreachable image: still listed in the summary */
          }
        }
      }
      const meta = { board_id: b.id, blocks: summary, images_returned: sent, note: blocks.length ? undefined : "No gallery blocks matched." };
      return { __content: [{ type: "text", text: JSON.stringify(meta) }, ...content], ...meta };
    }
    case "preview_board": {
      if (!ctx.renderPreview) throw new Error("Preview is not available on this server.");
      const b = await load();
      const view = ["map", "moodboard", "kanban"].includes(args?.view) ? args.view : "map";
      const { png, width, height, bounds } = await ctx.renderPreview(b, view, origin, Number(args?.width) || 1600);
      const meta = { board_id: b.id, view, width, height, bounds, png_url: `${origin}/api/boards/${b.id}?preview=${view}` };
      return { __content: [{ type: "image", data: Buffer.from(png).toString("base64"), mimeType: "image/png" }, { type: "text", text: JSON.stringify(meta) }], ...meta };
    }
    case "share_link": {
      const b = await load();
      const lang = args?.lang && args.lang !== "original" ? `?lang=${args.lang}` : "";
      return {
        editor_url: `${origin}/b/${b.id}`,
        follow_url: `${origin}/board/${b.id}${lang}`,
        preview_urls: { map: `${origin}/api/boards/${b.id}?preview=map`, moodboard: `${origin}/api/boards/${b.id}?preview=moodboard`, kanban: `${origin}/api/boards/${b.id}?preview=kanban` },
        note: "The follow link needs no passcode: people see it live, read-only, in the language they pick.",
      };
    }
    case "brand_sheet": {
      const b = await load();
      b.mood = b.mood ?? { items: [] };
      const before = b.mood.items.filter((i) => i.group === "brand").length;
      const raw = brandSheet(args ?? {}, b.mood.items);
      b.mood.items = b.mood.items.filter((i) => i.group !== "brand");
      const added = addMoodItems(b, raw);
      await save(b);
      const box = added.length
        ? { x: Math.min(...added.map((i) => i.x)), y: Math.min(...added.map((i) => i.y)), w: Math.max(...added.map((i) => i.x + i.w)) - Math.min(...added.map((i) => i.x)), h: Math.max(...added.map((i) => i.y + i.h)) - Math.min(...added.map((i) => i.y)) }
        : null;
      return { replaced: before, added: added.map((i) => ({ id: i.id, type: i.type, text: i.text ?? i.name ?? i.font })), bounds: box, url: `${origin}/b/${b.id}` };
    }
    case "add_mood_items": {
      const b = await load();
      const added = addMoodItems(b, args?.items);
      await save(b);
      return { added: added.map((i) => ({ id: i.id, type: i.type })), url: `${origin}/b/${b.id}` };
    }
    case "update_board": {
      const b = await load();
      if (args?.title) b.title = String(args.title).slice(0, 200);
      if (args?.idea) b.idea = String(args.idea);
      if (args?.summary !== undefined) b.summary = String(args.summary);
      if (/^#[0-9a-f]{6}$/i.test(args?.accent ?? "")) b.accent = args.accent;
      if (args?.layout === "vertical" || args?.layout === "horizontal") {
        if (args.layout === "vertical") b.layout = "vertical";
        else delete b.layout;
        args.relayout = true;
      }
      if (args?.relayout) {
        layoutBoard(b, true);
        b.arranged = false;
      }
      await save(b);
      return summarize(b, origin);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

/** One JSON-RPC message in, one response out (null for notifications). */
export async function handleMcpMessage(msg, store, origin, ctx = {}) {
  const id = msg?.id;
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(-32600, "Invalid request");
  if (id === undefined || id === null) return null; // notification
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false }, ...(ctx.resources?.length ? { resources: {}, prompts: {} } : {}) },
        serverInfo: { name: "xlide-boards", title: "XLIDE Boards", version: "2.0.0" },
        instructions: MCP_INSTRUCTIONS_FULL + MCP_INSTRUCTIONS + (ctx.extraInstructions || ""),
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: [...TOOLS, ...(ctx.extraTools || [])] });
    case "tools/call": {
      try {
        const tool = msg.params?.name;
        const out = ctx.extraCall && (ctx.extraTools || []).some((t) => t.name === tool)
          ? await ctx.extraCall(tool, msg.params?.arguments ?? {}, origin)
          : await callTool(tool, msg.params?.arguments ?? {}, store, origin, ctx);
        if (out?.__content) {
          const { __content, ...rest } = out;
          return reply({ content: __content, structuredContent: rest, isError: false });
        }
        // structuredContent precisa ser um objeto: listas (ex. list_shares) vão dentro de { items }
        const structured = out && typeof out === "object" && !Array.isArray(out) ? out : { items: out };
        return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 2) }], structuredContent: structured, isError: false });
      } catch (e) {
        return reply({ content: [{ type: "text", text: String(e?.message ?? e) }], isError: true });
      }
    }
    case "resources/list":
      return reply({ resources: (ctx.resources || []).map(({ text, ...r }) => r) });
    case "resources/read": {
      const r = (ctx.resources || []).find((x) => x.uri === msg.params?.uri);
      if (!r) return fail(-32002, "Resource not found");
      return reply({ contents: [{ uri: r.uri, mimeType: r.mimeType, text: r.text }] });
    }
    case "prompts/list":
      return reply({ prompts: (ctx.prompts || []).map(({ text, ...p }) => p) });
    case "prompts/get": {
      const p = (ctx.prompts || []).find((x) => x.name === msg.params?.name);
      if (!p) return fail(-32602, "Prompt not found");
      return reply({ description: p.description, messages: [{ role: "user", content: { type: "text", text: p.text } }] });
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

/** Handles a POST body (single message or batch). Returns { status, body }. */
export async function handleMcpBody(body, store, origin, ctx = {}) {
  const parsed = typeof body === "string" ? safeParse(body) : body;
  if (parsed === undefined) return { status: 400, body: { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } } };
  if (Array.isArray(parsed)) {
    // One after the other: each write reads the board saved by the previous one
    // (in parallel they would overwrite each other).
    const out = [];
    for (const m of parsed) {
      const r = await handleMcpMessage(m, store, origin, ctx);
      if (r) out.push(r);
    }
    return out.length ? { status: 200, body: out } : { status: 202, body: null };
  }
  const out = await handleMcpMessage(parsed, store, origin, ctx);
  return out ? { status: 200, body: out } : { status: 202, body: null };
}

function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

/** Accepts `Authorization: Bearer <key>` or `?key=<key>`. */
export function mcpAuthorized(headers, query, key) {
  const auth = headers?.authorization || headers?.Authorization || "";
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1];
  return bearer === key || query?.key === key;
}
