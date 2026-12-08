// Prévia do link do cliente (/c/<id>) para WhatsApp, iMessage, Slack, e-mail…
//  sharepage: devolve o index.html do app com as meta tags og:* do link (título, cliente, capa).
//  sharecover: a capa 1200×630 em PNG (resvg), a mesma arte da página de entrada.
import { Resvg } from "@resvg/resvg-js";
import { fileURLToPath } from "node:url";
import { getShare, shareState } from "./_shares.js";
import { originOf } from "./_boards.js";
import { coverDate, coverSvg, COVER_LABELS } from "../shared/share-cover.js";

const FONTS = [
  fileURLToPath(new URL("./_fonts/Inter_400Regular.ttf", import.meta.url)),
  fileURLToPath(new URL("./_fonts/Inter_600SemiBold.ttf", import.meta.url)),
];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const langOf = (q) => (["pt", "en", "nl"].includes(q) ? q : "pt");
const parts = (s) => ({ deck: !!(s.show_deck && (s.deck_ids || []).length), map: !!(s.board_id && s.show_map), mood: !!(s.board_id && s.show_mood) });

export async function shareCover(req, res) {
  const id = String(req.query.id || "");
  const s = id ? await getShare(id).catch(() => null) : null;
  const lang = langOf(req.query.lang);
  const live = s && shareState(s) === "active";
  const image = live && s.cover_image ? await asDataUri(s.cover_image, req) : null;
  const svg = coverSvg({
    title: s ? s.title : "XLIDE",
    client: live ? s.client : null,
    parts: live ? parts(s) : {},
    until: live ? coverDate(s.expires_at, lang) : null,
    lang,
    font: "Inter",
    image,
    mode: s?.cover_mode,
  });
  const png = new Resvg(svg, { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: "Inter" }, fitTo: { mode: "width", value: 1200 } }).render().asPng();
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
  res.status(200).send(Buffer.from(png));
}

/** resvg não busca imagens: a foto da capa entra como data URI (até 6 MB, 6 s). */
async function asDataUri(src, req) {
  try {
    const url = src.startsWith("/") ? originOf(req) + src : src;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(timer);
    const type = (r.headers.get("content-type") || "").split(";")[0];
    if (!r.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 6_000_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

let shell = { at: 0, html: "" };
async function appHtml(origin) {
  if (shell.html && Date.now() - shell.at < 60_000) return shell.html;
  const r = await fetch(`${origin}/index.html`);
  const html = await r.text();
  if (r.ok && html.includes("<head")) shell = { at: Date.now(), html };
  return html;
}

export async function sharePage(req, res) {
  const origin = originOf(req);
  const id = String(req.query.id || "");
  const [html, s] = await Promise.all([appHtml(origin), id ? getShare(id).catch(() => null) : null]);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60");
  if (!s || shareState(s) !== "active") return res.status(200).send(html);
  const L = COVER_LABELS.pt;
  const p = parts(s);
  const title = s.client ? `${s.title} · ${L.for} ${s.client}` : s.title;
  const desc = [[p.deck && L.deck, p.map && L.map, p.mood && L.mood].filter(Boolean).join(" · "), L.login].filter(Boolean).join(" — ");
  const img = `${origin}/api/x/sharecover?id=${encodeURIComponent(s.id)}&v=${encodeURIComponent(String(s.updated_at || s.created_at || "").slice(0, 19))}`;
  const url = `${origin}/c/${s.id}`;
  const meta = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="XLIDE" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(img)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${esc(img)}" />`,
    `<meta name="description" content="${esc(desc)}" />`,
  ].join("\n    ");
  const out = html
    .replace(/<meta\s+(property|name)="(og:[^"]+|twitter:[^"]+|description)"[^>]*>\s*/g, "")
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace("</head>", `    ${meta}\n  </head>`);
  res.status(200).send(out);
}
