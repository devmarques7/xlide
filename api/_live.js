// MCP do XLIDE: decks e slides, textos em várias línguas, programas do culto e o relatório de auditoria.
// Tudo no Supabase (xlide_decks, xlide_programs), com a chave de serviço; cada mudança entra em xlide_audit com via = 'mcp'.
// Somado às ferramentas de boards em shared/board.js (ctx.extraTools / ctx.extraCall).
import { auditFeed, auditReport, currentActor, hasSupabase, rest } from "./_supabase.js";
import { CONTEXT_MD, SKILL_MD } from "../shared/skill.js";
import { getLyrics, translateLines } from "./_music.js";
import { addFont, searchFonts } from "./_fonts.js";
import { importBackgrounds, listBackgrounds } from "./_backgrounds.js";
import { searchBackgrounds } from "./_music.js";

const LANGS = ["pt", "en", "nl"];
const TEXT_FIELDS = ["eyebrow", "title", "subtitle", "body", "cta"];
const LAYOUTS = ["aura", "cover", "stats", "services", "gallery", "split", "statement", "contact", "image", "chapter", "questions", "reel", "moodboard", "lyrics", "art"];
const STYLE_FIELDS = ["bg", "font", "tone", "section", "repeat", "at", "notes"];
const FOLDERS = ["avisos", "pregacao", "inicio", "oracao", "versiculo"];
const FILE_STATUS = ["ativo", "padrao", "arquivado", "lixeira"];
const TRANSITIONS = ["fade", "corte", "slide", "sobrepor"];
const ITEM_TYPES = ["wait", "prayer", "song", "notice", "video", "sermon", "pause", "media"];
const PROG_STATUS = ["rascunho", "salvo", "feito", "arquivado", "lixeira"];
const rid = (p) => p + Math.random().toString(36).slice(2, 10);
const enc = encodeURIComponent;

/* ── acesso ── */
async function getRow(table, id) { const r = await rest(`${table}?select=*&id=eq.${enc(id)}`); if (!r[0]) throw new Error(`Não encontrado em ${table}: ${id}`); return r[0]; }
async function upsert(table, row) { await rest(table, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([row]) }); }
const loadDeck = async (id) => (await getRow("xlide_decks", id)).doc;
async function saveDeck(d) { d.updatedAt = Date.now(); await upsert("xlide_decks", { id: d.id, title: txt(d.title, d.defaultLanguage), doc: d, kind: d.music ? "song" : "deck" }); return d; }
async function loadProg(id) { const r = await getRow("xlide_programs", id); return { ...r, doc: r.doc || {} }; }
async function saveProg(p) { const { created_at, updated_at, ...row } = p; await upsert("xlide_programs", row); return p; }

/* ── brand kits (xlide_brands): a identidade de um ministério, evento ou série, reusada em tudo ── */
async function findBrand(ref) {
  if (!ref) throw new Error("Diga qual brand kit (brand_id ou o nome, ex. Cafofo).");
  const byId = await rest(`xlide_brands?select=*&id=eq.${enc(ref)}`);
  if (byId[0]) return byId[0];
  const byName = await rest(`xlide_brands?select=*&title=ilike.*${enc(String(ref).trim())}*&order=updated_at.desc&limit=1`);
  if (byName[0]) return byName[0];
  throw new Error(`Brand kit não encontrado: ${ref}. Veja list_brands.`);
}
const brandOut = (r) => ({ id: r.id, name: r.title, ...r.doc, updated_at: r.updated_at });
/* identidade de deck a partir do kit (mesmos campos de set_deck_identity) */
function identityFromBrand(b, keepBoard) {
  const refs = [...(b.logos || []).map((x) => ({ url: x.url, note: "Logo" + (x.note ? " · " + x.note : "") })), ...(b.references || []), ...(b.images || []).map((x) => ({ url: x.url, note: x.note || "Imagem da marca" }))].filter((x) => x && x.url);
  const rules = [b.voice && "Tom de voz: " + b.voice, b.rules?.do?.length && "Fazer: " + b.rules.do.join("; "), b.rules?.dont?.length && "Evitar: " + b.rules.dont.join("; ")].filter(Boolean).join("\n");
  return { palette: (b.palette || []).map((c) => ({ hex: c.hex, name: c.name, role: ROLES.includes(c.role) ? c.role : "support" })), fonts: b.fonts ? { heading: b.fonts.heading, body: b.fonts.body } : undefined,
    references: refs.slice(0, 24), mood: b.about || b.voice || undefined, notes: rules || undefined, board: b.board_id || keepBoard, brand_id: b.id, apply: true,
    kitTexts: b.texts && Object.keys(b.texts).length ? b.texts : { ...(b.name ? { name: b.name } : {}), ...(b.tagline ? { tagline: b.tagline } : {}) } };
}
/* aplica o kit num deck: identidade + (opcional) fundo/fonte/tom padrão em todos os slides */
function brandDeck(d, b, restyle, k = 0) {
  const keep = d.identity && d.identity.board;
  d.identity = { ...(d.identity || {}), ...Object.fromEntries(Object.entries(identityFromBrand(b, keep)).filter(([, v]) => v !== undefined)) };
  d.brand_id = b.id;
  applyIdentity(d);
  const sl = b.slides || {};
  // restyle: true = todos os slides; "fill" = só os que não trouxeram fundo/fonte próprios
  const fill = restyle === "fill";
  // música: fundos da rotação do kit (slides.song_bgs: [{ lyrics, cover }]), uma por música; letra em Creme, refrão no destaque
  const rot = d.music && Array.isArray(sl.song_bgs) && sl.song_bgs.length ? sl.song_bgs[k % sl.song_bgs.length] : null;
  if (restyle && rot) {
    d.slides.forEach((x, i) => { x.bg = i === 0 && rot.cover ? rot.cover : rot.lyrics || x.bg; if (sl.song_font || sl.font) x.font = sl.song_font || sl.font; x.tone = "dark"; });
    const pick = (r) => ((b.palette || []).find((c) => c.role === r) || {}).hex;
    d.music = { ...d.music, ...(pick("text") ? { ink: pick("text") } : {}), ...(pick("accent") ? { chorusInk: pick("accent") } : {}) };
    return d;
  }
  if (restyle) d.slides.forEach((x) => { if (sl.bg && !x.image && !(fill && x.bg)) x.bg = sl.bg; if (sl.font && !(fill && x.font)) x.font = sl.font; if (sl.tone && !(fill && x.tone)) x.tone = sl.tone; });
  return d;
}
const brandOf = async (ref) => { const r = await findBrand(ref); return { id: r.id, name: r.title, ...r.doc }; };
const BRAND_GUIDE = "Use o kit em tudo o que criar: fundo e fonte dos slides (slides.bg / slides.font / slides.tone), a cor accent só para destaque, o tom de voz nos textos, as regras (rules.do / rules.dont) e só imagens das references/images (URLs reais). Ao criar deck, música ou programa, passe brand_id.";

/* ── textos multilíngues (LText: string ou { pt, en, nl }) ── */
const txt = (v, l = "pt") => (v == null ? "" : typeof v === "string" ? v : v[l] ?? Object.values(v).find(Boolean) ?? "");
// text pode vir já por língua ({ pt, en, nl }): junta em vez de aninhar (antes ficava { pt: { pt, en, nl } } e a app quebrava).
const setText = (v, l, text) => (text && typeof text === "object" ? { ...(v && typeof v === "object" ? v : typeof v === "string" && v ? { pt: v } : {}), ...text } : setTextOne(v, l, text));
const setTextOne = (v, l, text) => (v == null || typeof v === "string" ? (v && l !== "pt" ? { pt: v, [l]: text } : { [l]: text }) : { ...v, [l]: text });
const toLText = (v, l) => (v == null ? undefined : typeof v === "string" ? { [l]: v } : v);
function findSlide(d, ref) {
  const i = typeof ref === "number" || /^\d+$/.test(String(ref)) ? Number(ref) - 1 : d.slides.findIndex((s) => s.id === ref);
  if (i < 0 || i >= d.slides.length) throw new Error(`Slide não encontrado: ${ref} (use o id ou a posição 1..${d.slides.length}).`);
  return i;
}
/* canvas livre (layout art): fundo + elementos em px numa página 1920×1080 */
const EL_KINDS = ["text", "image", "box", "html"];
const NUM = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
function cleanCanvas(c, nested) {
  const els = (c.els || []).filter((e) => e && EL_KINDS.includes(e.kind)).slice(0, 120).map((e, i) => {
    const o = { id: String(e.id || rid("e_")), kind: e.kind, x: NUM(e.x, 0), y: NUM(e.y, 0), w: Math.max(1, NUM(e.w, 400)), h: Math.max(1, NUM(e.h, 200)) };
    for (const k of ["z", "rot", "opacity", "size", "weight", "tracking", "ws", "lh", "radius", "border", "bri", "con", "sat", "blur", "crop", "k"]) if (typeof e[k] === "number") o[k] = e[k];
    if (e.kind === "image") for (const k of ["clipIn", "clipOut", "coverAt"]) if (typeof e[k] === "number" && isFinite(e[k]) && e[k] >= 0) o[k] = e[k];
    if (e.kind === "image" && typeof e.video === "string" && /^https:\/\/\S+$/.test(e.video)) o.video = e.video.slice(0, 2000);
    if (e.kind === "image" && typeof e.embed === "string" && /^https:\/\/\S+$/.test(e.embed)) o.embed = e.embed.slice(0, 2000);
    if (typeof e.group === "string" && e.group) o.group = e.group.slice(0, 40);
    if (FONT_ROLES.includes(e.fontRole)) o.fontRole = e.fontRole;
    for (const k of ["italic", "upper", "stroke", "gray", "lock", "audio", "loop"]) if (typeof e[k] === "boolean") o[k] = e[k];
    for (const k of ["font", "color", "bg", "borderColor", "src", "pos"]) if (typeof e[k] === "string" && e[k]) o[k] = e[k].slice(0, k === "src" ? 3000000 : 200);
    if (["left", "center", "right", "justify"].includes(e.align)) o.align = e.align;
    if (["cover", "contain"].includes(e.fit)) o.fit = e.fit;
    if (e.text != null) o.text = typeof e.text === "string" ? e.text : Object.fromEntries(Object.entries(e.text).filter(([l, v]) => LANGS.includes(l) && typeof v === "string"));
    if (typeof e.html === "string") o.html = e.html.replace(/<script[\s\S]*?<\/script>/gi, "").slice(0, 60000);
    if (o.z == null) o.z = i + 1;
    return o;
  });
  const out = { ...(typeof c.bg === "string" ? { bg: c.bg } : {}), els };
  // the slide's own phone page (1080×1920): same element rules, no nesting
  if (c.phone && Array.isArray(c.phone.els) && !nested) out.phone = cleanCanvas(c.phone, true);
  return out;
}
const FONT_ROLES = ["heading", "body", "accent"];
/* animação de entrada dos itens (deck.entry / slide.entry) */
const ENTRY_STYLES = ["none", "fade", "side", "top", "drop", "reveal"];
const ENTRY_SPEEDS = ["fast", "normal", "slow"];
function cleanEntry(v) {
  if (v == null || v === "" || v === "inherit") return undefined;
  const e = typeof v === "string" ? { style: v } : v;
  if (!ENTRY_STYLES.includes(e.style)) throw new Error(`Animação desconhecida: ${e.style}. Use ${ENTRY_STYLES.join(", ")}.`);
  return { style: e.style, seq: e.seq !== false, speed: ENTRY_SPEEDS.includes(e.speed) ? e.speed : "normal" };
}
/* um elemento do canvas para leitura: o texto na língua pedida (as outras ficam com o id) */
const elBrief = (e, l) => ({ ...e, ...(e.text != null ? { text: typeof e.text === "string" ? e.text : txt(e.text, l), text_langs: typeof e.text === "string" ? undefined : Object.keys(e.text) } : {}), ...(e.src && e.src.startsWith("data:") ? { src: `(imagem embutida, ${Math.round(e.src.length / 1024)} KB)` } : {}), ...(e.html && e.html.length > 4000 ? { html: e.html.slice(0, 4000) + "…(cortado)" } : {}) });
/* linha = bloco fino (box com h ou w ≤ 24) ou desenho com traço (html com stroke-width / border) */
const isLineEl = (e) => (e.kind === "box" && Math.min(e.w, e.h) <= 24) || (e.kind === "html" && /<(line|path|polyline)\b|stroke-width|border(-\w+)?:\s*[\d.]+px/i.test(e.html || ""));
function setLineWidth(e, v) {
  if (e.kind === "box") return e.w >= e.h ? Object.assign(e, { y: Math.round(e.y + (e.h - v) / 2), h: v }) : Object.assign(e, { x: Math.round(e.x + (e.w - v) / 2), w: v });
  const h = e.html || "", SW = /stroke-width(=["']|:\s*)([\d.]+)/g, BW = /(border(?:-(?:top|right|bottom|left))?(?:-width)?:\s*)([\d.]+)px/g;
  const first = [...h.matchAll(SW)][0] || [...h.matchAll(BW)][0];
  if (!first) { e.html = h.replace(/<svg\b/i, `<svg stroke-width="${v}"`); return e; }
  const k = v / (Number(first[2]) || 1), r2 = (n) => Math.round(n * 100) / 100;
  e.html = h.replace(SW, (_, sep, n) => `stroke-width${sep}${r2(Number(n) * k)}`).replace(BW, (_, pre, n) => `${pre}${r2(Number(n) * k)}px`);
  return e;
}
function cleanSlide(raw, lang) {
  const s = { id: raw.id || rid("s_"), layout: LAYOUTS.includes(raw.layout) ? raw.layout : "statement" };
  for (const f of TEXT_FIELDS) if (raw[f] != null) s[f] = toLText(raw[f], lang);
  for (const k of ["image", "tone", "variant", "inverse", "items", "images", "bg", "font", "section", "repeat", "at", "fx"]) if (raw[k] != null) s[k] = raw[k];
  if (raw.canvas && Array.isArray(raw.canvas.els)) s.canvas = cleanCanvas(raw.canvas);
  const fx = fxOf(raw, s.fx); if (fx) s.fx = fx;
  if (raw.notes != null) s.notes = toLText(raw.notes, lang);
  { const en = cleanEntry(raw.entry); if (en) s.entry = en; }
  if (raw.hidden === true) s.hidden = true;
  return s;
}
const deckSummary = (d) => ({ id: d.id, title: txt(d.title, d.defaultLanguage), languages: d.languages, slides: d.slides.length, updatedAt: d.updatedAt, ...(d.folder ? { folder: d.folder } : {}), ...(d.key ? { key: d.key } : {}), ...(d.notes ? { notes: d.notes } : {}) });
/* pasta de músicas (Biblioteca → Músicas): nome livre, ex. "Cafofo" */
const folderName = (v) => String(v || "").trim().replace(/\s+/g, " ").slice(0, 40);
const slideOutline = (d, l) => d.slides.map((s, i) => ({ n: i + 1, id: s.id, layout: s.layout, ...Object.fromEntries(TEXT_FIELDS.filter((f) => s[f] != null).map((f) => [f, txt(s[f], l)])), ...(s.image ? { image: s.image } : {}), ...(s.canvas ? { canvas: `${s.canvas.els.length} elementos (get_slide para ler)` } : {}), ...(s.canvas?.phone ? { phone: `layout próprio no celular, ${s.canvas.phone.els.length} elementos` } : {}), ...(s.entry ? { entry: s.entry } : {}), ...(s.hidden ? { hidden: true } : {}), ...(s.ai ? { ai_request: s.ai } : {}) }));

/* ── identidade do deck (cores, tipografia, referências, tom) e pedidos para a IA ── */
const ROLES = ["primary", "background", "text", "accent", "support"];
const HEX = /^#[0-9a-f]{6}$/i;
/* textos da marca (elementos gráficos: nome, sigla, slogan, produto, versão, ano, local…) */
const TEXT_KEYS = ["name", "short", "tagline", "product", "edition", "year", "place", "coords", "code", "site", "handle", "author", "date"];
function cleanTexts(raw, base = {}) {
  if (!raw || typeof raw !== "object") return base;
  const t = { ...(base || {}) };
  for (const k of TEXT_KEYS) if (raw[k] !== undefined) { const v = raw[k] == null ? "" : String(raw[k]).trim().slice(0, 120); if (v) t[k] = v; else delete t[k]; }
  if (raw.words !== undefined) { const w = (Array.isArray(raw.words) ? raw.words : String(raw.words || "").split(/[,·\n]/)).map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 12); if (w.length) t.words = w; else delete t.words; }
  return t;
}
const TEXTS_SCHEMA = { type: "object", description: "Textos da marca que preenchem os elementos gráficos (etiquetas, lockups, códigos, diagramas). Só dados reais do produto/projeto: name (nome), short (sigla/monograma, 2–4 letras), tagline (slogan/descritor), product (produto, coleção ou peça), edition (versão/série, ex. V3.0), year, place (cidade, país), coords (coordenadas), code (SKU/lote/código), site, handle (@), author (estúdio/designer), date, words (3–4 palavras-chave em ordem, viram as etapas dos diagramas). \"\" apaga um campo.",
  properties: { ...Object.fromEntries(TEXT_KEYS.map((k) => [k, { type: "string" }])), words: { type: "array", items: { type: "string" } } } };

function cleanIdentity(raw = {}, base = {}) {
  const id = { ...base };
  if (Array.isArray(raw.palette)) id.palette = raw.palette.filter((c) => c && HEX.test(c.hex)).slice(0, 12).map((c) => ({ hex: c.hex, ...(c.name ? { name: String(c.name).slice(0, 40) } : {}), ...(ROLES.includes(c.role) ? { role: c.role } : {}) }));
  if (raw.fonts && typeof raw.fonts === "object") id.fonts = { ...(base.fonts || {}), ...Object.fromEntries(["heading", "body"].filter((k) => raw.fonts[k] != null).map((k) => [k, String(raw.fonts[k]).slice(0, 60) || undefined])) };
  if (Array.isArray(raw.references)) id.references = raw.references.filter((r) => r && /^(https?:|data:image\/)/.test(r.url || "")).slice(0, 30).map((r) => ({ url: r.url, ...(r.note ? { note: String(r.note).slice(0, 300) } : {}) }));
  for (const k of ["mood", "notes"]) if (raw[k] != null) id[k] = String(raw[k]).slice(0, 2000) || undefined;
  if (raw.board_id != null) id.board = raw.board_id || undefined;
  if (raw.apply != null) id.apply = !!raw.apply;
  if (raw.texts) id.texts = cleanTexts(raw.texts, base.texts);
  return id;
}
/* o que a identidade muda no visual (igual a lookFromIdentity no app): destaque e tema */
function applyIdentity(d) {
  const id = d.identity || {};
  if (id.apply === false) return;
  const pal = id.palette || [], pick = (r) => (pal.find((c) => c.role === r) || {}).hex;
  const accent = pick("accent") || pick("primary") || (pal[0] && pal[0].hex);
  if (accent) d.accent = accent;
  const th = { light: pick("background"), dark: pick("text"), heading: id.fonts && id.fonts.heading, body: id.fonts && id.fonts.body };
  d.theme = { ...(d.theme || {}), ...Object.fromEntries(Object.entries(th).filter(([, v]) => v)) };
}
async function boardBrief(bid) {
  if (!bid) return null;
  try {
    const b = (await getRow("xlide_boards", bid)).doc || {};
    const items = (b.mood && b.mood.items) || [];
    return {
      id: bid, title: b.title, idea: b.idea,
      map: (b.nodes || []).slice(0, 80).map((n) => ({ kind: n.kind, title: n.title, ...(n.text ? { text: String(n.text).slice(0, 300) } : {}), ...(n.url ? { url: n.url } : {}) })),
      images: items.filter((i) => i.type === "image" && /^https?:/.test(i.src || i.url || "")).slice(0, 24).map((i) => ({ url: i.src || i.url, caption: i.caption })),
      colors: items.filter((i) => i.type === "color" && i.color).slice(0, 12).map((i) => ({ hex: i.color, name: i.name })),
      texts: items.filter((i) => (i.type === "text" || i.type === "note") && (i.text || i.title)).slice(0, 30).map((i) => String(i.title || i.text).slice(0, 200)),
    };
  } catch { return { id: bid, error: "board não encontrado" }; }
}
const IDENTITY_GUIDE = "Use a identidade em todo slide: cores da paleta (accent = destaque; background/text para tom claro/escuro), fontes de títulos/texto (o app já aplica), imagens com a mesma luz, cor e assunto das referências (só URLs https reais), e o tom descrito. Uma ideia por slide, pouco texto. Ao terminar, chame resolve_ai_request.";

/* ajuste do fundo (brilho, saturação, contraste: 1 = original; desfoque em px) a partir dos campos do MCP */
const fxOf = (a, base) => { const fx = Object.fromEntries([["bri", a.brightness], ["sat", a.saturation], ["con", a.contrast], ["blur", a.blur]].filter(([, v]) => v != null && v !== "").map(([k, v]) => [k, Number(v)])); return Object.keys(fx).length ? { ...(base || {}), ...fx } : base; };
const FX_PROPS = { brightness: { type: "number", description: "Brilho do fundo (1 = original; 0.6 = mais escuro)" }, saturation: { type: "number", description: "Saturação (1 = original; 0 = preto e branco)" }, contrast: { type: "number" }, blur: { type: "number", description: "Desfoque do fundo em px (0–12)" } };

/* ── programa ── */
function cleanItem(raw) {
  const type = ITEM_TYPES.includes(raw.type) ? raw.type : "notice";
  const it = { id: raw.id || rid("i_"), type, title: String(raw.title || type), planned: Math.max(10, Math.round((Number(raw.minutes) || Number(raw.planned) / 60 || 3) * 60)), advance: raw.advance || (["wait", "notice", "video", "media"].includes(type) ? "auto" : "manual"), public: raw.public !== false };
  for (const k of ["text", "owner", "area", "deck", "song", "media", "eyebrow", "bg", "font", "hidden", "ink", "layout", "slides", "per", "frame", "vloop", "poster"]) if (raw[k] != null) it[k] = raw[k];
  const fx = fxOf(raw); if (fx) it.fx = fx;
  // vídeo por link (YouTube…) é um item media: é ele que toca o link no projetor
  if (type === "video" && raw.media) it.type = "media";
  if (raw.mute) it.mute = true;
  if (raw.track != null) it.bgm = trackOf(raw.track, raw.track_volume ?? (raw.mute ? 70 : undefined));
  if (raw.deck_id) it.deck = raw.deck_id;
  if (raw.song_id) it.song = raw.song_id;
  return it;
}
function findItem(p, ref) {
  const items = p.doc.items || [];
  const i = typeof ref === "number" || /^\d+$/.test(String(ref)) ? Number(ref) - 1 : items.findIndex((x) => x.id === ref);
  if (i < 0 || i >= items.length) throw new Error(`Item não encontrado: ${ref}`);
  return i;
}
/* Trilha de fundo de uma tela: "off", "mix1"/"mix2" (mix inteira), id ou link do YouTube (uma faixa). */
function trackOf(t, vol) {
  const v = String(t || "off").trim();
  if (v === "off" || v === "mix1" || v === "mix2") return { mode: v, vol: vol ?? 20 };
  const id = (v.match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/) || [])[1] || (/^[\w-]{11}$/.test(v) ? v : null);
  if (!id) throw new Error(`Trilha inválida: ${t}. Use off, mix1, mix2, ou um link/id do YouTube.`);
  return { mode: "track:" + id, vol: vol ?? 20 };
}
const progSummary = (p) => ({ id: p.id, title: p.title, date: p.service_date, starts: p.starts_at, status: p.status, live: p.is_live, items: (p.doc.items || []).length, minutes: Math.round((p.doc.items || []).reduce((a, b) => a + (b.planned || 0), 0) / 60) });

const S = (props, required = []) => ({ type: "object", properties: props, required });
const slideProps = { ...FX_PROPS, bg: { type: "string", description: "Fundo: wash:<ember|amber|crimson|dusk|ocean|midnight|teal|mist|gold>, loop:<id YouTube>, plain:<papel|tinta|grade|coluna|sabado|brasa>, ou URL de imagem/vídeo (inclusive fundos importados do Pinterest: list_backgrounds / import_background)" }, font: { type: "string", description: "Fonte: grotesk, serif, condensed, mono (as 4 da casa) ou o nome de QUALQUER família do catálogo (Google Fonts, Fontshare, Fontsource, ~2100) ou importada pela equipe, ex. \"Lexend\". Use search_fonts para achar." }, tone: { type: "string", enum: ["dark", "light"] }, section: { type: "string", enum: ["intro", "verse", "prechorus", "chorus", "bridge", "tag", "instrumental", "outro"] }, repeat: { type: "number" }, at: { type: "number", description: "Segundo da música em que o slide entra" }, notes: { type: "string", description: "Notas do apresentador" }, layout: { type: "string", enum: LAYOUTS }, eyebrow: { type: "string" }, title: { type: "string" }, subtitle: { type: "string" }, body: { type: "string", description: "Texto. No layout art: o HTML/CSS do slide inteiro (tela de 1920×1080; pode trazer <link> de fontes e <style>; sem scripts). Textos por língua no mesmo HTML: <span lang=\"pt\">…</span><span lang=\"en\">…</span><span lang=\"nl\">…</span>, só a língua escolhida aparece. Mande body igual para todas as línguas." }, cta: { type: "string" }, image: { type: "string", description: "URL https real de imagem" }, canvas: { type: "object", description: "Layout art editável como no Canva: { bg: \"#hex\", els: [{ kind: text|image|box|html, x, y, w, h (px numa página 1920×1080), z, text: { pt, en, nl } ou string (cor em parte do texto: {#FF4D1F}palavras{/}), font, fontRole heading|body|accent (segue as fontes da identidade do deck), size, weight, italic, upper, tracking (em), ws (espaço entre palavras, em), lh, align (left|center|right|justify — justify espalha a frase pela largura toda da caixa, inclusive uma linha só), stroke (contorno), color, bg, radius, border (borda em px) + borderColor, src (imagem), video (URL https de MP4/WebM/MOV num elemento image: toca no navegador já em reprodução; src = primeiro quadro, usado no PDF/impressão), embed (link https de post/reel/perfil do Instagram, YouTube, TikTok ou Vimeo num elemento image: toca no slide; src = capa opcional), audio (true = com som; padrão sem som), loop (false = toca uma vez; padrão em loop), clipIn/clipOut (corte do vídeo em segundos: toca só esse trecho), coverAt (segundo do quadro usado como capa; a capa em si é o src — escolha no editor), fit cover|contain, pos, crop (zoom da foto, 1–4), gray (P&B), bri/con/sat (1 = original), blur (px), html (bloco desenhado: logo, grid; textos por língua com <span lang>), group (mesmo id = movem juntos), lock }] }. LINHA = box fina (h 1–24 para horizontal, w 1–24 para vertical; bg = cor; a espessura é o lado fino) ou html com SVG de traço (stroke-width). Cada elemento se move, redimensiona e troca cor/fonte no editor. Para mudar só alguns elementos use edit_canvas (não precisa reenviar o canvas inteiro). phone: { bg, els } = layout próprio do celular numa página 1080×1920 (só o celular usa; sem ele o celular monta um pôster automático). Mande canvas sem phone e o phone existente fica." }, hidden: { type: "boolean", description: "Oculta o slide (arquivado): fica no editor, mas não é apresentado, impresso nem mostrado no site. false mostra de novo." }, entry: { type: ["object", "string"], description: "Animação de entrada só deste slide: { style: none|fade|side|top|drop|reveal, seq (um de cada vez, padrão true), speed fast|normal|slow }. \"inherit\" ou \"\" volta para a do deck." } };
const itemProps = { ...FX_PROPS, bg: { type: "string", description: "Fundo do item na tela: wash:/plain:/loop:<id YouTube>, ou link de imagem/vídeo (inclusive os importados: list_backgrounds / import_background, ex. pins do Pinterest)" }, font: { type: "string", description: "Fonte: grotesk, serif, condensed, mono ou qualquer família (search_fonts / fontes do brand kit)" }, eyebrow: { type: "string", description: "Rótulo pequeno acima do título" }, ink: { type: "string", description: "Cor do texto (#hex)" }, type: { type: "string", enum: ITEM_TYPES }, title: { type: "string" }, minutes: { type: "number" }, text: { type: "string" }, owner: { type: "string" }, area: { type: "string", enum: ["music", "sound", "comms", "pulpit"] }, deck_id: { type: "string" }, song_id: { type: "string" }, media: { type: "string", description: "Link do YouTube, Vimeo, Spotify ou arquivo, para itens media (o vídeo toca no projetor)" }, mute: { type: "boolean", description: "Só para vídeo (item media): true = toca SEM o áudio original do vídeo; o som da tela vem de `track` (a trilha que a pessoa escolheu). false volta o áudio do vídeo." }, advance: { type: "string", enum: ["auto", "manual"] }, public: { type: "boolean" }, track: { type: "string", description: "Trilha de fundo desta tela (toca no computador do console → mesa de som): off, mix1, mix2, ou link/id do YouTube de uma faixa. Com mute: true, é ela que toca por cima do vídeo sem som." }, track_volume: { type: "number" }, layout: { type: "string", description: "Layout da tela: centro, contagem, esquerda, rodape, ou os do Cafofo: cf-welcome (boas-vindas pôster Sun + contagem), cf-count (boas-vindas com contagem sobre vídeo), cf-cover (capa com a marca), cf-poster (pôster Archivo caixa-alta), cf-quote (frase [ ] em Lexend), cf-info (título + texto). ==palavra== destaca." }, slides: { type: "array", description: "Vários slides no mesmo item (ex. 'O que é o Cafofo'): [{ eyebrow, title, text, bg, ink }]. O primeiro substitui os textos do item na tela (o título do item fica limpo na lista).", items: { type: "object" } }, per: { type: "object", description: "Layout por slide: { \"1\": \"cf-poster\", \"2\": \"cf-quote\" } (índice a partir de 0)" }, frame: { type: "object", description: "Moldura da marca: { foot: \"linha 1\\nlinha 2\", pageLabel: \"Page\", mark: true, dots: true } — rodapé, a marca e o círculo das quatro cores" }, vloop: { type: "boolean", description: "Vídeo de fundo: false = toca uma vez e para no último quadro (ex. intro do Cafofo)" }, poster: { type: "string", description: "Imagem mostrada antes de o vídeo de fundo tocar (e se o navegador não deixar tocar)" } };

export const LIVE_TOOLS = [
  { name: "search_fonts", description: "Busca fontes no catálogo do XLIDE (Google Fonts, Fontshare, Fontsource: ~2100 famílias) e nas importadas pela equipe. Filtros: nome (q), categoria (sans, serif, display, script, mono) e origem. O nome que voltar pode ir direto em font (slides, músicas, brand kit).", inputSchema: S({ q: { type: "string" }, category: { type: "string", enum: ["sans", "serif", "display", "script", "mono"] }, source: { type: "string", enum: ["google", "fontshare", "fontsource", "custom"] }, limit: { type: "number" } }) },
  { name: "add_font", description: "Importa uma fonte por link (arquivo .woff2, .woff, .ttf ou .otf em https) para toda a equipe usar nos slides. Só com fontes que a igreja tem licença para usar.", inputSchema: S({ family: { type: "string" }, url: { type: "string" }, category: { type: "string", enum: ["sans", "serif", "display", "script", "mono"] }, weight: { type: "number" } }, ["family", "url"]) },
  { name: "import_background", description: "Importa fundos para a biblioteca do XLIDE a partir de links: pin do Pinterest (vídeo ou imagem; o vídeo 720p é copiado para o Storage do XLIDE), YouTube (vira loop:) ou link direto .mp4/.webm/.jpg/.png. Até 20 por vez. Devolve o valor `bg` para usar em slides, músicas e brand kits. Só com vídeos que a igreja pode projetar.", inputSchema: S({ urls: { type: "array", items: { type: "string" } }, name: { type: "string" }, tags: { type: "array", items: { type: "string" } } }, ["urls"]) },
  { name: "list_backgrounds", description: "Lista os fundos da equipe: importados (Pinterest, links, YouTube) com o `bg` de cada um, mais os loops e cores da casa.", inputSchema: S({ source: { type: "string", enum: ["pinterest", "youtube", "link"] } }) },
  { name: "search_backgrounds", description: "Busca vídeos de fundo (ex. \"worship background\", \"light rays\", \"clouds\") no Pexels, com licença livre, em 16:9. Para guardar um, chame import_background com o url que voltar. Precisa da chave PEXELS_API_KEY na Vercel.", inputSchema: S({ q: { type: "string" } }, ["q"]) },
  { name: "list_brands", description: "Lista os brand kits (identidade de um ministério, evento ou série, ex. Cafofo): nome, sobre, cores e fontes. Quando a pessoa citar um ministério/evento, procure o kit dele aqui antes de criar.", inputSchema: S({}) },
  { name: "get_brand", description: "Lê um brand kit inteiro (por id ou nome): sobre, público, tom de voz, paleta com o uso de cada cor, fontes, logos, referências, imagens, regras (fazer/evitar) e o visual padrão dos slides (bg, font, tone). Leia antes de criar deck, música ou programa para aquele ministério.", inputSchema: S({ brand_id: { type: "string" }, name: { type: "string" } }) },
  { name: "save_brand", description: "Cria (sem brand_id) ou atualiza um brand kit. Só os campos enviados mudam; listas enviadas substituem as antigas. Nunca invente cores, fontes, logos ou URLs: use o que a pessoa deu ou o que veio de uma fonte (outro app, site da marca).", inputSchema: S({
    brand_id: { type: "string" }, name: { type: "string" }, about: { type: "string", description: "Quem é / o que é" }, audience: { type: "string" }, voice: { type: "string", description: "Tom de voz" }, tagline: { type: "string" },
    palette: { type: "array", items: S({ hex: { type: "string" }, name: { type: "string" }, role: { type: "string", enum: ROLES }, use: { type: "string", description: "Onde usar (ex. fundo dos slides, destaque)" } }, ["hex"]) },
    fonts: S({ heading: { type: "string" }, body: { type: "string" }, accent: { type: "string" }, extra: { type: "array", items: { type: "string" }, description: "Outras fontes do kit (destaque, versículo…)" }, notes: { type: "string" } }),
    logos: { type: "array", items: S({ url: { type: "string" }, note: { type: "string" } }, ["url"]) }, references: { type: "array", items: S({ url: { type: "string" }, note: { type: "string" } }, ["url"]) }, images: { type: "array", items: S({ url: { type: "string" }, note: { type: "string" } }, ["url"]) },
    rules: S({ do: { type: "array", items: { type: "string" } }, dont: { type: "array", items: { type: "string" } } }),
    slides: S({ bg: { type: "string", description: "Fundo padrão: wash:<ember|amber|crimson|dusk|ocean|midnight|teal|mist|gold>, plain:<papel|tinta|grade|coluna|sabado|brasa>, loop:<id YouTube> ou URL de imagem" }, font: { type: "string", description: "Fonte: grotesk, serif, condensed, mono (as 4 da casa) ou o nome de QUALQUER família do catálogo (Google Fonts, Fontshare, Fontsource, ~2100) ou importada pela equipe, ex. \"Lexend\". Use search_fonts para achar." }, tone: { type: "string", enum: ["dark", "light"] }, song_bgs: { type: "array", description: "Fundos das músicas, em rotação (cada música pega o próximo): [{ lyrics: URL do fundo da letra, cover: URL da capa }]", items: S({ lyrics: { type: "string" }, cover: { type: "string" } }) } }),
    board_id: { type: "string", description: "Board com o moodboard/mapa da marca" }, links: { type: "object" }, notes: { type: "string" },
    texts: TEXTS_SCHEMA }) },
  { name: "apply_brand", description: "Aplica um brand kit: em decks/músicas (deck_id, deck_ids ou uma pasta de músicas inteira com folder) grava a identidade (cores, fontes, referências) e, com restyle (padrão), o fundo/fonte/tom do kit em todos os slides; num programa (program_id) liga o kit e põe o fundo/fonte do kit nos itens que não são música nem vídeo.", inputSchema: S({ brand_id: { type: "string" }, name: { type: "string" }, deck_id: { type: "string" }, deck_ids: { type: "array", items: { type: "string" } }, folder: { type: "string" }, program_id: { type: "string" }, restyle: { type: "boolean" } }) },
  { name: "list_decks", description: "Lista os decks e músicas do XLIDE (id, título, línguas, nº de slides, pasta, tom). Filtros: texto no título, tipo (deck ou song) e pasta de músicas (folder, ex. \"Cafofo\"). Devolve também as pastas que existem.", inputSchema: S({ query: { type: "string" }, kind: { type: "string", enum: ["deck", "song"] }, folder: { type: "string" } }) },
  { name: "retime_song", description: "Acerta os tempos da letra de uma música que já existe, para os slides seguirem a música ao dar play (mesmo id, pasta e visual). Usa o vídeo da música ou outro youtube_url (o áudio que vai tocar passa a ser esse). offset (segundos, + atrasa, − adianta) corrige um deslocamento fixo.", inputSchema: S({ deck_id: { type: "string" }, youtube_url: { type: "string" }, offset: { type: "number" } }, ["deck_id"]) },
  { name: "update_song", description: "Ajusta uma música já criada: pasta (folder, Biblioteca → Músicas; \"\" tira da pasta), tom (key, ex. \"C\", \"A\"), notas para a banda (notes, ex. \"Am · G · F\"), título, o look da letra em todos os slides (bg, font, tone) e o ajuste do fundo (brightness, saturation, contrast: 1 = original, ex. 0.6 = mais escuro, saturation 0 = preto e branco; blur em px).", inputSchema: S({ deck_id: { type: "string" }, brightness: { type: "number" }, saturation: { type: "number" }, contrast: { type: "number" }, blur: { type: "number" }, folder: { type: "string" }, key: { type: "string" }, notes: { type: "string" }, title: { type: "string" }, bg: { type: "string" }, font: { type: "string", description: "Fonte: grotesk, serif, condensed, mono (as 4 da casa) ou o nome de QUALQUER família do catálogo (Google Fonts, Fontshare, Fontsource, ~2100) ou importada pela equipe, ex. \"Lexend\". Use search_fonts para achar." }, tone: { type: "string", enum: ["dark", "light"] } }, ["deck_id"]) },
  { name: "get_deck", description: "Lê um deck: cada slide com posição, id, layout e textos na língua pedida.", inputSchema: S({ deck_id: { type: "string" }, lang: { type: "string", enum: LANGS } }, ["deck_id"]) },
  { name: "create_deck", description: "Cria um deck inteiro em uma chamada (título, línguas e todos os slides). Textos na língua `lang`; depois use add_translations para as outras. Pode já levar a identidade (mesmos campos de set_deck_identity).", inputSchema: S({ brand_id: { type: "string", description: "Brand kit (id ou nome, ex. Cafofo): aplica cores, fontes e o visual padrão dos slides. Veja list_brands." }, title: { type: "string" }, lang: { type: "string", enum: LANGS }, languages: { type: "array", items: { type: "string", enum: LANGS } }, slides: { type: "array", items: S(slideProps) }, identity: { type: "object", description: "palette, fonts, references, mood, notes, board_id, texts (textos da marca: name, short, tagline, product, edition, year, place, coords, code, site, handle, author, date, words)" }, entry: { type: ["object", "string"], description: "Animação de entrada dos itens em todos os slides: { style: none|fade|side|top|drop|reveal, seq (um de cada vez, padrão true), speed fast|normal|slow }" } }, ["title", "slides"]) },
  { name: "get_deck_identity", description: "Lê a identidade de um deck (cores, tipografia, referências, tom, regras), o board ligado (mapa mental + moodboard) e os pedidos abertos para a IA. Leia antes de criar ou melhorar slides do deck.", inputSchema: S({ deck_id: { type: "string" } }, ["deck_id"]) },
  { name: "set_deck_identity", description: "Grava a identidade do deck (só os campos enviados): palette [{hex, name, role: primary|background|text|accent|support}], fonts {heading, body} (Google Fonts/Fontshare), references [{url, note}], mood, notes, board_id, apply, texts (textos da marca/produto para os elementos gráficos; valem por cima dos do brand kit). Com apply (padrão), a cor principal vira o destaque e as fontes valem nos slides.", inputSchema: S({ deck_id: { type: "string" }, palette: { type: "array", items: S({ hex: { type: "string" }, name: { type: "string" }, role: { type: "string", enum: ROLES } }, ["hex"]) }, fonts: S({ heading: { type: "string" }, body: { type: "string" } }), references: { type: "array", items: S({ url: { type: "string" }, note: { type: "string" } }, ["url"]) }, mood: { type: "string" }, notes: { type: "string" }, board_id: { type: "string" }, apply: { type: "boolean" }, texts: TEXTS_SCHEMA }, ["deck_id"]) },
  { name: "list_ai_requests", description: "Pedidos abertos para a IA feitos no editor (deck inteiro ou um slide), com o texto do pedido. Sem deck_id, lista de todos os decks.", inputSchema: S({ deck_id: { type: "string" }, include_done: { type: "boolean" } }) },
  { name: "resolve_ai_request", description: "Marca um pedido como feito (deck ou slide) com um resumo curto do que foi feito.", inputSchema: S({ deck_id: { type: "string" }, slide: { type: ["string", "number"], description: "Id ou posição; sem ele, o pedido do deck." }, summary: { type: "string" } }, ["deck_id"]) },
  { name: "add_slides", description: "Acrescenta slides a um deck (no fim ou depois da posição `after`).", inputSchema: S({ deck_id: { type: "string" }, lang: { type: "string", enum: LANGS }, after: { type: "number" }, slides: { type: "array", items: S(slideProps) } }, ["deck_id", "slides"]) },
  { name: "update_slide", description: "Edita um slide (por id ou posição 1..n): layout, imagem e textos na língua `lang`; hidden true/false oculta ou mostra o slide. Campos vazios ('') apagam o texto daquela língua.", inputSchema: S({ deck_id: { type: "string" }, slide: { type: ["string", "number"] }, lang: { type: "string", enum: LANGS }, ...slideProps }, ["deck_id", "slide"]) },
  { name: "move_slide", description: "Muda um slide de posição.", inputSchema: S({ deck_id: { type: "string" }, slide: { type: ["string", "number"] }, to: { type: "number" } }, ["deck_id", "slide", "to"]) },
  { name: "remove_slides", description: "Remove slides (ids ou posições).", inputSchema: S({ deck_id: { type: "string" }, slides: { type: "array", items: { type: ["string", "number"] } } }, ["deck_id", "slides"]) },
  { name: "missing_translations", description: "Lista os textos de um deck que ainda não têm a língua `lang`, com o texto de origem para traduzir.", inputSchema: S({ deck_id: { type: "string" }, lang: { type: "string", enum: LANGS }, from: { type: "string", enum: LANGS } }, ["deck_id", "lang"]) },
  { name: "add_translations", description: "Grava traduções de uma vez (slide + campo + texto) e acrescenta a língua ao deck. Use depois de missing_translations.", inputSchema: S({ deck_id: { type: "string" }, lang: { type: "string", enum: LANGS }, title: { type: "string", description: "Título do deck nessa língua" }, items: { type: "array", items: S({ slide: { type: ["string", "number"] }, field: { type: "string", enum: TEXT_FIELDS }, text: { type: "string" } }, ["slide", "field", "text"]) } }, ["deck_id", "lang", "items"]) },
  { name: "create_song", description: "Cria uma música (deck de letra) como no editor de música: do link do YouTube (letra e tempos das legendas) e/ou da letra colada ([Verso], [Refrão] marcam seções; linha em branco separa slides). Pode traduzir para outra língua. Já pode entrar numa pasta de músicas (folder, ex. \"Cafofo\") com o tom (key) e notas para a banda (notes).", inputSchema: S({ brand_id: { type: "string", description: "Brand kit (id ou nome, ex. Cafofo): aplica cores, fontes e o visual padrão dos slides. Veja list_brands." }, title: { type: "string" }, artist: { type: "string" }, youtube_url: { type: "string" }, lyrics: { type: "string" }, folder: { type: "string", description: "Pasta em Biblioteca → Músicas (nome livre; cria a pasta se não existir)" }, key: { type: "string", description: "Tom, ex. C, A, Am" }, notes: { type: "string", description: "Notas/acordes para a banda, ex. Am · G · F" }, lang: { type: "string", enum: LANGS }, translate_to: { type: "string", enum: LANGS }, lines_per_slide: { type: "number" }, bg: { type: "string" }, font: { type: "string", description: "Fonte: grotesk, serif, condensed, mono (as 4 da casa) ou o nome de QUALQUER família do catálogo (Google Fonts, Fontshare, Fontsource, ~2100) ou importada pela equipe, ex. \"Lexend\". Use search_fonts para achar." } }) },
  { name: "deck_links", description: "Links de um deck: editar, apresentar, tocar (música), controle remoto e a página do público.", inputSchema: S({ deck_id: { type: "string" } }, ["deck_id"]) },
  { name: "get_slide", description: "Lê UM slide inteiro: textos, estilo, animação e, no layout art, o canvas completo (cada elemento com id, kind, x, y, w, h, z, texto na língua pedida, fonte, cor…; linhas marcadas line:true com a espessura). page: desktop (padrão, página 1920×1080), phone (o layout próprio do celular, 1080×1920) ou all (os dois). phone: null = o celular usa o pôster automático. Use antes de edit_canvas.", inputSchema: S({ deck_id: { type: "string" }, slide: { type: ["string", "number"], description: "id ou posição 1..n" }, lang: { type: "string", enum: LANGS }, page: { type: "string", enum: ["desktop", "phone", "all"] } }, ["deck_id", "slide"]) },
  { name: "edit_canvas", description: "Edita elementos do canvas de um slide art sem reenviar tudo (page: desktop ou phone): update [{ id, ...campos }] (só os campos enviados; text vale para a língua `lang`; line_width muda a espessura de uma linha mantendo o centro), add [elementos novos], remove [ids], bg (fundo da página). Os ids vêm de get_slide.", inputSchema: S({ deck_id: { type: "string" }, slide: { type: ["string", "number"] }, lang: { type: "string", enum: LANGS }, page: { type: "string", enum: ["desktop", "phone"], description: "desktop (padrão): a página 1920×1080 de computador e tablet. phone: o layout próprio do celular (1080×1920), só vale no celular; sem ele o celular usa o pôster automático." }, remove_page: { type: "boolean", description: "Com page phone: apaga o layout próprio do celular (volta ao automático)." }, bg: { type: "string" }, update: { type: "array", items: { type: "object" } }, add: { type: "array", items: { type: "object" } }, remove: { type: "array", items: { type: "string" } } }, ["deck_id", "slide"]) },
  { name: "set_animation", description: "Animação de entrada dos itens quando o slide abre (Apresentar, /view, site): style none|fade (aparecer)|side (da lateral)|top (de cima)|drop (cair com quique)|reveal (revelar com cortina); seq true = um de cada vez na ordem de leitura; speed fast|normal|slow. Sem `slides` vale para o deck inteiro; com `slides` (ids ou posições) só para eles — style \"inherit\" faz esses slides voltarem a seguir o deck.", inputSchema: S({ deck_id: { type: "string" }, style: { type: "string", enum: [...ENTRY_STYLES, "inherit"] }, seq: { type: "boolean" }, speed: { type: "string", enum: ENTRY_SPEEDS }, slides: { type: "array", items: { type: ["string", "number"] } } }, ["deck_id", "style"]) },
  { name: "list_files", description: "Meus arquivos: lista por pasta (avisos, pregacao, inicio, oracao, versiculo) e estado (ativo, padrao, arquivado, lixeira).", inputSchema: S({ folder: { type: "string", enum: FOLDERS }, status: { type: "string", enum: FILE_STATUS } }) },
  { name: "save_file", description: "Cria ou atualiza um arquivo em Meus arquivos (ligado a um deck).", inputSchema: S({ id: { type: "string" }, name: { type: "string" }, folder: { type: "string", enum: FOLDERS }, deck_id: { type: "string" }, starred: { type: "boolean" } }, ["name"]) },
  { name: "set_file_status", description: "Arquiva, torna padrão, manda para a lixeira ou restaura um arquivo.", inputSchema: S({ id: { type: "string" }, status: { type: "string", enum: FILE_STATUS } }, ["id", "status"]) },
  { name: "set_program_settings", description: "Ajustes do programa para o ao vivo: transição entre telas (fade padrão, corte, slide, sobrepor) e piloto automático.", inputSchema: S({ program_id: { type: "string" }, transition: { type: "string", enum: TRANSITIONS }, autopilot: { type: "boolean" } }, ["program_id"]) },
  { name: "list_programs", description: "Lista os programas do culto (Programa Estúdio) com estado: rascunho, salvo, feito, arquivado, lixeira.", inputSchema: S({ status: { type: "string", enum: PROG_STATUS } }) },
  { name: "get_program", description: "Lê um programa com todos os itens na ordem (horário de cada um calculado).", inputSchema: S({ program_id: { type: "string" } }, ["program_id"]) },
  { name: "create_program", description: "Cria um programa inteiro (rascunho) com todos os itens em ordem. Itens podem apontar para decks (deck_id), músicas (song_id) ou links de vídeo/áudio (media). Vídeo do YouTube sem o áudio original e com outra trilha: type media + media (link do vídeo) + mute: true + track (link da trilha) + track_volume (0–100; com o vídeo mudo use 60–80).", inputSchema: S({ brand_id: { type: "string", description: "Brand kit (id ou nome, ex. Cafofo): aplica cores, fontes e o visual padrão dos slides. Veja list_brands." }, title: { type: "string" }, date: { type: "string", description: "AAAA-MM-DD" }, starts: { type: "string", description: "HH:MM" }, target_min: { type: "number" }, items: { type: "array", items: S(itemProps, ["type", "title"]) } }, ["title", "items"]) },
  { name: "add_program_items", description: "Acrescenta itens a um programa (no fim ou depois da posição `after`).", inputSchema: S({ program_id: { type: "string" }, after: { type: "number" }, items: { type: "array", items: S(itemProps, ["type", "title"]) } }, ["program_id", "items"]) },
  { name: "update_program_item", description: "Edita um item do programa (id ou posição): título, tipo, minutos, texto, responsável, deck, música, mídia, avanço, público, oculto, mute (tirar/voltar o áudio original do vídeo) e track/track_volume (a trilha que toca nesta tela).", inputSchema: S({ program_id: { type: "string" }, item: { type: ["string", "number"] }, hidden: { type: "boolean" }, ...itemProps }, ["program_id", "item"]) },
  { name: "move_program_item", description: "Muda um item de posição (os horários seguintes se recalculam).", inputSchema: S({ program_id: { type: "string" }, item: { type: ["string", "number"] }, to: { type: "number" } }, ["program_id", "item", "to"]) },
  { name: "remove_program_items", description: "Tira itens do programa: arquivar (padrão) ou mandar para a lixeira do programa.", inputSchema: S({ program_id: { type: "string" }, items: { type: "array", items: { type: ["string", "number"] } }, to: { type: "string", enum: ["arquivo", "lixeira"] } }, ["program_id", "items"]) },
  { name: "set_program_status", description: "Muda o estado (rascunho, salvo, feito, arquivado, lixeira) e/ou põe o programa no ao vivo.", inputSchema: S({ program_id: { type: "string" }, status: { type: "string", enum: PROG_STATUS }, live: { type: "boolean" } }, ["program_id"]) },
  { name: "duplicate_program", description: "Duplica um programa (por exemplo um culto já feito) como novo rascunho, com outra data.", inputSchema: S({ program_id: { type: "string" }, title: { type: "string" }, date: { type: "string" } }, ["program_id"]) },
  { name: "read_skill", description: "A skill XLIDE · especialista: como ser o designer de decks, o criador de programas de culto e o guia das rotas do XLIDE, mais o documento de contexto (rotas, dados, layouts, papéis). Leia no começo da conversa, antes da primeira tarefa no XLIDE.", inputSchema: S({ part: { type: "string", enum: ["skill", "context", "all"], description: "Padrão: all" } }) },
  { name: "get_audit_report", description: "Só admin. Relatório de uso e auditoria: páginas mais abertas, onde as pessoas têm dificuldade (erros, tentativas, buscas vazias), de onde saem, o que não encontram, jornadas (de qual página para qual), ações mais usadas, páginas lentas, cada pessoa e quem mudou o quê (app ou MCP).", inputSchema: S({ days: { type: "number" } }) },
  { name: "get_audit_feed", description: "Só admin. Linha do tempo do que as pessoas fizeram (páginas, ações, buscas, erros e mudanças), mais novo primeiro. Filtre por pessoa com person_id (id de get_audit_report → people).", inputSchema: S({ days: { type: "number" }, person_id: { type: "string" }, limit: { type: "number" } }) },
];
const NAMES = new Set(LIVE_TOOLS.map((t) => t.name));
export const isLiveTool = (n) => NAMES.has(n);

export async function callLiveTool(name, a = {}, origin = "") {
  if (!hasSupabase && name !== "read_skill" && name !== "search_fonts") throw new Error("Supabase não configurado (SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY). As ferramentas de decks, programas e auditoria precisam dele.");
  const lang = LANGS.includes(a.lang) ? a.lang : "pt";
  switch (name) {
    case "import_background": return await importBackgrounds(a.urls || a.url, { name: a.name, tags: a.tags });
    case "list_backgrounds": {
      const L = (await listBackgrounds()).filter((x) => !a.source || x.source === a.source);
      return { imported: L.map(({ id, bg, kind, name, source, from }) => ({ id, bg, kind, name, source, from })), house: { washes: ["ember", "amber", "crimson", "dusk", "ocean", "midnight", "teal", "mist", "gold"].map((w) => "wash:" + w), plain: ["papel", "tinta", "grade", "coluna", "sabado", "brasa"].map((p) => "plain:" + p) } };
    }
    case "search_backgrounds": {
      const r = await searchBackgrounds(a.q, process.env.PEXELS_API_KEY);
      if (r.error === "no_pexels_key") return { error: "no_pexels_key", message: "Falta a chave do Pexels (grátis em pexels.com/api) na Vercel: PEXELS_API_KEY. Enquanto isso, importe por link (Pinterest, YouTube) com import_background.", videos: [] };
      return r;
    }
    case "search_fonts": return await searchFonts(a);
    case "add_font": return await addFont(a);
    case "list_brands": {
      const rows = await rest(`xlide_brands?select=id,title,doc,updated_at&order=updated_at.desc&limit=100`);
      return { brands: rows.map((r) => ({ id: r.id, name: r.title, about: r.doc?.about ? String(r.doc.about).slice(0, 160) : undefined, colors: (r.doc?.palette || []).map((c) => c.hex), fonts: r.doc?.fonts, updated_at: r.updated_at })) };
    }
    case "get_brand": {
      const r = await findBrand(a.brand_id || a.name);
      const used = await rest(`xlide_decks?select=id,title,kind&doc->>brand_id=eq.${enc(r.id)}&limit=100`).catch(() => []);
      return { ...brandOut(r), used_by: used, how_to_use: BRAND_GUIDE };
    }
    case "save_brand": {
      // cria ou atualiza (só os campos enviados); listas enviadas substituem as antigas
      let row = null;
      if (a.brand_id) row = await findBrand(a.brand_id);
      const doc = { ...(row?.doc || {}) };
      for (const k of ["about", "audience", "voice", "tagline", "notes", "board_id", "links"]) if (a[k] !== undefined) doc[k] = a[k];
      if (a.palette) doc.palette = a.palette.map((c) => ({ hex: String(c.hex || "").toUpperCase(), name: c.name || "", role: ROLES.includes(c.role) ? c.role : "support", ...(c.use ? { use: c.use } : {}) })).filter((c) => /^#[0-9A-F]{6}$/.test(c.hex));
      if (a.fonts) doc.fonts = { ...(doc.fonts || {}), ...a.fonts };
      for (const k of ["logos", "references", "images"]) if (a[k]) doc[k] = a[k].filter((x) => x && /^https?:\/\//.test(x.url || ""));
      if (a.rules) doc.rules = { ...(doc.rules || {}), ...a.rules };
      if (a.slides) doc.slides = { ...(doc.slides || {}), ...a.slides };
      if (a.texts) doc.texts = cleanTexts(a.texts, doc.texts);
      const id = row?.id || rid("br_"), name = a.name || row?.title || "Brand kit";
      await upsert("xlide_brands", { id, title: name, doc, ...(row ? {} : { source: "mcp" }) });
      // textos da marca valem já nos decks ligados a este kit (os elementos gráficos se atualizam)
      const synced = [];
      if (a.texts && row) {
        const used = await rest(`xlide_decks?select=doc&doc->>brand_id=eq.${enc(id)}&limit=100`).catch(() => []);
        for (const { doc: d } of used) { if (!d) continue; d.identity = { ...(d.identity || {}), kitTexts: doc.texts }; await saveDeck(d); synced.push(d.id); }
      }
      return { ...brandOut({ id, title: name, doc }), ...(synced.length ? { texts_synced_decks: synced } : {}), link: `${origin || ""}/v2/marcas.html?b=${id}` };
    }
    case "apply_brand": {
      const r = await findBrand(a.brand_id || a.name), b = { id: r.id, name: r.title, ...r.doc };
      const out = { brand: r.title, decks: [], programs: [] };
      for (const id of [a.deck_id, ...(a.deck_ids || [])].filter(Boolean)) {
        const d = brandDeck(await loadDeck(id), b, a.restyle !== false); await saveDeck(d); out.decks.push({ id, title: txt(d.title, d.defaultLanguage) });
      }
      if (a.folder) {
        const rows = await rest(`xlide_decks?select=doc&limit=200`);
        let n = 0;
        for (const row of rows) { const d = row.doc; if (d && String(d.folder || "").toLowerCase() === String(a.folder).toLowerCase()) { brandDeck(d, b, a.restyle !== false, n++); await saveDeck(d); out.decks.push({ id: d.id, title: txt(d.title, d.defaultLanguage) }); } }
      }
      if (a.program_id) {
        const p = await loadProg(a.program_id); p.doc.brand_id = b.id;
        const sl = b.slides || {};
        // kit com visual por tipo de item (slides.items: { wait, prayer, sermon, notice: { layout, bg, ink, font, fx, frame } }): cada item pega o do tipo dele
        if (a.restyle !== false) (p.doc.items || []).forEach((it) => {
          if (["song", "media"].includes(it.type)) return;
          const per = (sl.items || {})[it.type];
          if (per) { for (const k of ["layout", "bg", "ink", "font", "fx", "vloop", "poster"]) if (per[k] != null) it[k] = per[k]; if (per.frame || sl.frame) it.frame = { ...(sl.frame || {}), ...(per.frame || {}) }; return; }
          if (sl.bg) it.bg = sl.bg; if (sl.font) it.font = sl.font;
        });
        await saveProg(p); out.programs.push({ id: p.id, title: p.title });
      }
      return out;
    }
    case "list_decks": {
      const rows = await rest(`xlide_decks?select=doc&order=updated_at.desc&limit=200${a.query ? `&title=ilike.*${enc(a.query)}*` : ""}${a.kind ? `&kind=eq.${a.kind}` : ""}`);
      const f = a.folder && folderName(a.folder).toLowerCase();
      const L = rows.map((r) => r.doc).filter((d) => d && (!f || String(d.folder || "").toLowerCase() === f));
      return { decks: L.map(deckSummary), folders: [...new Set(rows.map((r) => r.doc && r.doc.folder).filter(Boolean))] };
    }
    case "get_deck": { const d = await loadDeck(a.deck_id); return { ...deckSummary(d), ...(d.identity ? { identity: d.identity } : {}), ...(d.entry ? { entry: d.entry } : {}), ...(d.ai ? { ai_request: d.ai } : {}), slides: slideOutline(d, lang) }; }
    case "get_slide": {
      const d = await loadDeck(a.deck_id), i = findSlide(d, a.slide), s = d.slides[i];
      const out = { n: i + 1, of: d.slides.length, ...slideOutline(d, lang)[i], ...Object.fromEntries(STYLE_FIELDS.filter((f) => s[f] != null).map((f) => [f, f === "notes" ? txt(s.notes, lang) : s[f]])), entry: s.entry || null, deck_entry: d.entry || null };
      const brief = (els) => [...els].sort((x, y) => (x.z || 1) - (y.z || 1)).map((e) => ({ ...elBrief(e, lang), ...(isLineEl(e) ? { line: true, line_width: e.kind === "box" ? Math.min(e.w, e.h) : Number(((e.html || "").match(/stroke-width(?:=["']|:\s*)([\d.]+)/) || [])[1] || 1) } : {}) }));
      if (s.canvas && a.page !== "phone") out.canvas = { bg: s.canvas.bg || "#111", page: "1920×1080", els: brief(s.canvas.els) };
      // página própria do celular (1080×1920): mesmos ids do desktop
      if (s.canvas?.phone) out.phone = a.page === "phone" || a.page === "all" ? { bg: s.canvas.phone.bg || s.canvas.bg || "#111", page: "1080×1920", els: brief(s.canvas.phone.els) } : `layout próprio no celular, ${s.canvas.phone.els.length} elementos (get_slide com page: "phone" para ler)`;
      else if (s.canvas) out.phone = null;
      return out;
    }
    case "edit_canvas": {
      const d = await loadDeck(a.deck_id), i = findSlide(d, a.slide), s = d.slides[i];
      if (!s.canvas) { if (s.layout !== "art" && !(a.add || []).length) throw new Error("Este slide não tem canvas (layout art). Mande add com elementos ou use update_slide com canvas."); s.layout = "art"; s.canvas = { bg: "#111111", els: [] }; }
      if (a.page === "phone" && a.remove_page) { delete s.canvas.phone; await saveDeck(d); return { n: i + 1, phone: null, note: "Celular volta ao layout automático." }; }
      if (a.page === "phone" && !s.canvas.phone) { if (!(a.add || []).length) throw new Error("Este slide não tem layout próprio de celular. Mande add com os elementos (página 1080×1920) ou crie no editor com “Só no celular”."); s.canvas.phone = { bg: s.canvas.bg, els: [] }; }
      const pg = a.page === "phone" ? s.canvas.phone : s.canvas;
      const els = pg.els, missing = [];
      if (typeof a.bg === "string" && a.bg) pg.bg = a.bg;
      for (const id of a.remove || []) { const k = els.findIndex((e) => e.id === id); k < 0 ? missing.push(id) : els.splice(k, 1); }
      for (const u of a.update || []) {
        const k = els.findIndex((e) => e.id === u.id);
        if (k < 0) { missing.push(u.id); continue; }
        const { line_width, text, ...rest } = u;
        const merged = { ...els[k], ...rest };
        if (text != null) merged.text = typeof text === "object" ? { ...(typeof els[k].text === "object" ? els[k].text : {}), ...text } : setText(els[k].text, lang, String(text));
        let e = cleanCanvas({ els: [merged] }).els[0];
        if (typeof line_width === "number" && line_width > 0) e = setLineWidth(e, line_width);
        els[k] = e;
        // content edits on the desktop page reach the same element on the phone page (its place and size stay)
        if (a.page !== "phone" && s.canvas.phone) { const pk = s.canvas.phone.els.findIndex((x) => x.id === e.id); if (pk >= 0) for (const f of ["text", "src", "video", "embed", "html", "audio", "loop", "clipIn", "clipOut", "coverAt"]) e[f] === undefined ? delete s.canvas.phone.els[pk][f] : (s.canvas.phone.els[pk][f] = e[f]); }
      }
      if ((a.add || []).length) {
        let z = Math.max(1, ...els.map((e) => e.z || 1));
        for (const n of cleanCanvas({ els: a.add.map((e) => ({ ...e, text: e.text != null && typeof e.text !== "object" ? { [lang]: String(e.text) } : e.text })) }).els) {
          if (!a.add.find((x) => x.id === n.id)) n.id = rid("e_");
          if (els.some((e) => e.id === n.id)) n.id = rid("e_");
          n.z = ++z;
          els.push(n);
        }
      }
      if (els.length > 120) throw new Error("Máximo de 120 elementos por slide.");
      if (!d.languages.includes(lang)) d.languages.push(lang);
      await saveDeck(d);
      return { n: i + 1, page: a.page === "phone" ? "phone (1080×1920)" : "desktop (1920×1080)", elements: els.length, ...(missing.length ? { not_found: missing } : {}), canvas: els.map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, w: e.w, h: e.h, ...(e.text != null ? { text: txt(e.text, lang).slice(0, 60) } : {}) })) };
    }
    case "set_animation": {
      const d = await loadDeck(a.deck_id);
      const en = a.style === "inherit" ? undefined : cleanEntry({ style: a.style, seq: a.seq, speed: a.speed });
      if (Array.isArray(a.slides) && a.slides.length) {
        const idx = [...new Set(a.slides.map((r) => findSlide(d, r)))];
        for (const k of idx) en ? (d.slides[k].entry = en) : delete d.slides[k].entry;
        await saveDeck(d); return { deck_entry: d.entry || null, slides: idx.map((k) => ({ n: k + 1, id: d.slides[k].id, entry: d.slides[k].entry || "segue o deck" })) };
      }
      if (a.style === "inherit") throw new Error("inherit só vale com slides.");
      en.style === "none" ? delete d.entry : (d.entry = en);
      await saveDeck(d); return { deck_entry: d.entry || null, own: d.slides.map((x, k) => (x.entry ? { n: k + 1, entry: x.entry } : null)).filter(Boolean) };
    }
    case "get_deck_identity": {
      const d = await loadDeck(a.deck_id);
      const bt = { ...((d.identity && d.identity.kitTexts) || {}), ...((d.identity && d.identity.texts) || {}) };
      return { ...deckSummary(d), identity: d.identity || null, brand_texts: bt,
        ...(Object.keys(bt).length ? {} : { brand_texts_hint: "Sem textos da marca: preencha texts (set_deck_identity ou save_brand do kit) para os elementos gráficos saírem com nome, ano, versão, local e código do produto." }),
        accent: d.accent || null, template: d.template || "editorial", theme: d.theme || null, board: await boardBrief(d.identity && d.identity.board),
        requests: [...(d.ai ? [{ scope: "deck", ...d.ai }] : []), ...d.slides.map((s, i) => (s.ai ? { scope: "slide", n: i + 1, slide_id: s.id, layout: s.layout, ...s.ai } : null)).filter(Boolean)],
        guide: d.identity ? IDENTITY_GUIDE : "Este deck ainda não tem identidade. Proponha uma (set_deck_identity) a partir do pedido e das referências antes de montar os slides." };
    }
    case "set_deck_identity": {
      const d = await loadDeck(a.deck_id);
      d.identity = cleanIdentity(a, d.identity || { apply: true });
      applyIdentity(d);
      await saveDeck(d); return { ...deckSummary(d), identity: d.identity, accent: d.accent, theme: d.theme };
    }
    case "list_ai_requests": {
      const rows = a.deck_id ? [{ doc: await loadDeck(a.deck_id) }] : await rest("xlide_decks?select=doc&kind=eq.deck&order=updated_at.desc&limit=200");
      const out = [];
      for (const { doc: d } of rows) {
        if (!d) continue;
        const open = (r) => r && (a.include_done || r.status !== "feito");
        if (open(d.ai)) out.push({ deck_id: d.id, deck: txt(d.title, d.defaultLanguage), scope: "deck", ...d.ai, has_identity: !!d.identity });
        (d.slides || []).forEach((s, i) => open(s.ai) && out.push({ deck_id: d.id, deck: txt(d.title, d.defaultLanguage), scope: "slide", n: i + 1, slide_id: s.id, ...s.ai, has_identity: !!d.identity }));
      }
      return { requests: out, next: out.length ? "Para cada pedido: get_deck_identity → crie/edite os slides → resolve_ai_request." : "Nenhum pedido aberto." };
    }
    case "resolve_ai_request": {
      const d = await loadDeck(a.deck_id);
      const target = a.slide != null ? d.slides[findSlide(d, a.slide)] : d;
      if (!target.ai) throw new Error("Não há pedido aberto aí.");
      target.ai = { ...target.ai, status: "feito", done: String(a.summary || "").slice(0, 300) || undefined };
      await saveDeck(d); return { ok: true, request: target.ai };
    }
    case "create_deck": {
      const now = Date.now(), languages = [...new Set([lang, ...(a.languages || []).filter((l) => LANGS.includes(l))])];
      const d = { id: rid("p_"), title: { [lang]: String(a.title) }, languages, defaultLanguage: lang, template: "editorial", slides: (a.slides || []).map((s) => cleanSlide(s, lang)), createdAt: now, updatedAt: now };
      if (!d.slides.length) throw new Error("Mande pelo menos um slide.");
      if (a.identity) { d.identity = cleanIdentity(a.identity, { apply: true }); applyIdentity(d); }
      if (a.brand_id) brandDeck(d, await brandOf(a.brand_id), "fill");
      { const en = cleanEntry(a.entry); if (en && en.style !== "none") d.entry = en; }
      await saveDeck(d); return { ...deckSummary(d), slides: slideOutline(d, lang) };
    }
    case "add_slides": {
      const d = await loadDeck(a.deck_id), at = a.after != null ? Math.max(0, Math.min(d.slides.length, Number(a.after))) : d.slides.length;
      d.slides.splice(at, 0, ...(a.slides || []).map((s) => cleanSlide(s, lang)));
      await saveDeck(d); return { ...deckSummary(d), slides: slideOutline(d, lang) };
    }
    case "update_slide": {
      const d = await loadDeck(a.deck_id), i = findSlide(d, a.slide), s = d.slides[i];
      if (a.layout && LAYOUTS.includes(a.layout)) s.layout = a.layout;
      if (a.image != null) a.image ? (s.image = a.image) : delete s.image;
      for (const f of TEXT_FIELDS) if (a[f] != null) s[f] = setText(s[f], lang, a[f]);
      if (a.canvas && Array.isArray(a.canvas.els)) { const old = s.canvas?.phone; s.canvas = cleanCanvas(a.canvas); if (a.canvas.phone === undefined && old) s.canvas.phone = old; }
      if (typeof a.hidden === "boolean") a.hidden ? (s.hidden = true) : delete s.hidden;
      for (const f of STYLE_FIELDS) if (a[f] != null) s[f] = f === "notes" ? setText(s[f], lang, a[f]) : a[f] === "" ? undefined : a[f];
      { const fx = fxOf(a, s.fx); if (fx) s.fx = fx; }
      if (a.entry !== undefined) { const en = cleanEntry(a.entry); en ? (s.entry = en) : delete s.entry; }
      if (!d.languages.includes(lang)) d.languages.push(lang);
      await saveDeck(d); return { n: i + 1, ...slideOutline(d, lang)[i] };
    }
    case "move_slide": {
      const d = await loadDeck(a.deck_id), i = findSlide(d, a.slide), [s] = d.slides.splice(i, 1);
      d.slides.splice(Math.max(0, Math.min(d.slides.length, Number(a.to) - 1)), 0, s);
      await saveDeck(d); return { slides: slideOutline(d, lang) };
    }
    case "remove_slides": {
      const d = await loadDeck(a.deck_id), idx = new Set((a.slides || []).map((r) => findSlide(d, r)));
      if (idx.size >= d.slides.length) throw new Error("Um deck precisa de pelo menos um slide.");
      d.slides = d.slides.filter((_, i) => !idx.has(i)); await saveDeck(d); return deckSummary(d);
    }
    case "missing_translations": {
      const d = await loadDeck(a.deck_id), from = LANGS.includes(a.from) ? a.from : d.defaultLanguage || "pt", out = [];
      if (typeof d.title !== "object" || !d.title[lang]) out.push({ slide: 0, field: "deck_title", source: txt(d.title, from) });
      d.slides.forEach((s, i) => TEXT_FIELDS.forEach((f) => { if (s[f] == null) return; const has = typeof s[f] === "object" && s[f][lang]?.trim(); if (!has && txt(s[f], from).trim()) out.push({ slide: i + 1, slide_id: s.id, field: f, source: txt(s[f], from) }); }));
      return { deck_id: d.id, lang, from, missing: out.length, items: out };
    }
    case "add_translations": {
      const d = await loadDeck(a.deck_id);
      if (a.title) d.title = setText(d.title, lang, a.title);
      for (const t of a.items || []) { if (!TEXT_FIELDS.includes(t.field)) continue; const s = d.slides[findSlide(d, t.slide)]; s[t.field] = setText(s[t.field], lang, t.text); }
      if (!d.languages.includes(lang)) d.languages.push(lang);
      await saveDeck(d); return { ...deckSummary(d), written: (a.items || []).length };
    }
    case "list_programs": { const rows = await rest(`xlide_programs?select=*&order=service_date.desc.nullslast${a.status ? `&status=eq.${a.status}` : ""}`); return { programs: rows.map((r) => progSummary({ ...r, doc: r.doc || {} })) }; }
    case "get_program": {
      const p = await loadProg(a.program_id); let t = 0; const [h, m] = String(p.starts_at || "10:00").split(":").map(Number);
      const items = (p.doc.items || []).map((it, i) => { const at = h * 60 + m + t / 60; t += it.planned || 0; return { n: i + 1, at: `${String(Math.floor(at / 60) % 24).padStart(2, "0")}:${String(Math.floor(at % 60)).padStart(2, "0")}`, ...it }; });
      return { ...progSummary(p), items, archived: p.doc.archived || [], trash: p.doc.trash || [] };
    }
    case "create_program": {
      const p = { id: rid("pg_"), title: String(a.title), service_date: a.date || null, starts_at: a.starts || "10:00", target_min: a.target_min || null, status: "rascunho", is_live: false, doc: { items: (a.items || []).map(cleanItem), archived: [], trash: [] } };
      if (a.brand_id) {
        const b = await brandOf(a.brand_id), sl = b.slides || {}; p.doc.brand_id = b.id;
        p.doc.items.forEach((it) => {
          if (["song", "media"].includes(it.type)) return;
          const per = (sl.items || {})[it.type] || {};
          for (const k of ["layout", "bg", "ink", "font", "fx", "vloop", "poster"]) if (it[k] == null && per[k] != null) it[k] = per[k];
          if (!it.frame && (per.frame || sl.frame)) it.frame = { ...(sl.frame || {}), ...(per.frame || {}) };
          if (sl.bg && !it.bg) it.bg = sl.bg; if (sl.font && !it.font) it.font = sl.font;
        });
      }
      await saveProg(p); return progSummary(p);
    }
    case "add_program_items": {
      const p = await loadProg(a.program_id), items = p.doc.items || (p.doc.items = []);
      items.splice(a.after != null ? Math.max(0, Math.min(items.length, Number(a.after))) : items.length, 0, ...(a.items || []).map(cleanItem));
      await saveProg(p); return progSummary(p);
    }
    case "update_program_item": {
      const p = await loadProg(a.program_id), i = findItem(p, a.item), it = p.doc.items[i];
      const { program_id, item, minutes, deck_id, song_id, brightness, saturation, contrast, blur, ...patch } = a;
      const fx2 = fxOf(a, it.fx); if (fx2) it.fx = fx2;
      Object.assign(it, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
      if (minutes != null) it.planned = Math.round(minutes * 60);
      if (deck_id != null) it.deck = deck_id; if (song_id != null) it.song = song_id;
      if (a.mute === false) delete it.mute;
      if (it.type === "video" && it.media) it.type = "media";
      if (a.track != null) { it.bgm = trackOf(a.track, a.track_volume ?? (it.mute ? 70 : undefined)); delete it.track; delete it.track_volume; }
      else if (a.track_volume != null && it.bgm) { it.bgm.vol = a.track_volume; delete it.track_volume; }
      await saveProg(p); return { n: i + 1, ...it };
    }
    case "move_program_item": {
      const p = await loadProg(a.program_id), i = findItem(p, a.item), [it] = p.doc.items.splice(i, 1);
      p.doc.items.splice(Math.max(0, Math.min(p.doc.items.length, Number(a.to) - 1)), 0, it);
      await saveProg(p); return progSummary(p);
    }
    case "remove_program_items": {
      const p = await loadProg(a.program_id), idx = (a.items || []).map((r) => findItem(p, r)).sort((x, y) => y - x);
      const bin = a.to === "lixeira" ? (p.doc.trash ||= []) : (p.doc.archived ||= []);
      for (const i of idx) { const [it] = p.doc.items.splice(i, 1); bin.push({ ...it, from: i, when: new Date().toISOString() }); }
      await saveProg(p); return progSummary(p);
    }
    case "set_program_status": {
      const p = await loadProg(a.program_id);
      if (a.status) { if (!PROG_STATUS.includes(a.status)) throw new Error("Estado inválido"); p.status = a.status; }
      if (a.live) await rest("xlide_programs?is_live=eq.true", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ is_live: false }) });
      if (a.live != null) p.is_live = !!a.live;
      await saveProg(p); return progSummary(p);
    }
    case "duplicate_program": {
      const o = await loadProg(a.program_id);
      const p = { id: rid("pg_"), title: a.title || `${o.title} (cópia)`, service_date: a.date || null, starts_at: o.starts_at, target_min: o.target_min, status: "rascunho", is_live: false, doc: { ...o.doc, items: (o.doc.items || []).map((it) => ({ ...it, id: rid("i_") })), archived: [], trash: [] } };
      await saveProg(p); return progSummary(p);
    }
    case "create_song": {
      let lines = [], times = null, title = a.title, artist = a.artist, video = null, timing = null, matched = null;
      if (a.youtube_url) {
        const r = await getLyrics(a.youtube_url, lang);
        video = r.id || null; title ||= r.title; artist ||= r.author;
        if (!a.lyrics && r.lines?.length) { lines = r.lines; times = r.times || null; timing = r.timing || null; matched = r.matched ?? null; }
        if (!a.lyrics && !lines.length) throw new Error(`Não achei a letra desse vídeo (${r.error || "sem legenda"}). Cole a letra em lyrics.`);
      }
      if (a.lyrics) {
        lines = String(a.lyrics).split("\n");
        // letra colada + vídeo: o tempo de cada linha vem do próprio vídeo (legendas) ou da letra sincronizada
        if (video) {
          const t = await getLyrics(a.youtube_url, lang, { lines: lines.map((l) => (/^\s*\[.+\]\s*$/.test(l) ? "" : l)) }).catch(() => null);
          if (t?.times) { times = t.times; timing = t.timing; matched = t.matched; }
        }
      }
      if (!lines.length) throw new Error("Mande youtube_url ou lyrics.");
      // agrupa: seção [Nome] + linha em branco separam; senão N linhas por slide
      const per = Math.max(1, Math.min(6, Number(a.lines_per_slide) || 2)), SEC = { verso: "verse", verse: "verse", refrao: "chorus", "refrão": "chorus", chorus: "chorus", ponte: "bridge", bridge: "bridge", intro: "intro", final: "outro", outro: "outro", "pré-refrão": "prechorus", "pre-refrao": "prechorus", prechorus: "prechorus", tag: "tag" };
      const groups = []; let cur = [], sec, idx0 = 0;
      const push = () => { if (cur.length) { groups.push({ rows: cur, section: sec, i0: idx0 }); cur = []; } };
      lines.forEach((raw, i) => {
        const l = String(raw).trim(), m = l.match(/^\[(.+)\]$/);
        if (m) { push(); sec = SEC[m[1].toLowerCase().replace(/\s*\d+$/, "")] || undefined; return; }
        if (!l) return push();
        if (!cur.length) idx0 = i;
        cur.push(l); if (cur.length >= per) push();
      });
      push();
      let trans = null;
      if (a.translate_to && a.translate_to !== lang) {
        // traduz linha a linha e reagrupa (o tradutor separa por quebra de linha)
        const flat = groups.flatMap((g) => g.rows), out = await translateLines(flat, a.translate_to, lang).catch(() => null);
        if (out && out.length === flat.length) { let k = 0; trans = groups.map((g) => g.rows.map(() => out[k++]).join("\n")); }
      }
      const bg = a.bg || "wash:ember", font = a.font || "grotesk", now = Date.now();
      const langs = [lang, ...(trans ? [a.translate_to] : [])];
      const slides = [{ id: rid("s_"), layout: "lyrics", tone: "dark", title: { [lang]: title || "—" }, eyebrow: artist ? { [lang]: artist } : undefined, bg, font, at: 0 },
        ...groups.map((g, k) => ({ id: rid("s_"), layout: "lyrics", tone: "dark", title: { [lang]: g.rows.join("\n"), ...(trans?.[k] ? { [a.translate_to]: trans[k] } : {}) }, bg, font, section: g.section, at: times ? times[g.i0] : undefined })),
        { id: rid("s_"), layout: "lyrics", tone: "dark", title: "", bg, font }];
      const d = { id: rid("p_"), title: { [lang]: title || "Música" }, languages: langs, defaultLanguage: lang, template: "editorial", slides, music: video ? { video, sections: true } : undefined, createdAt: now, updatedAt: now,
        ...(a.folder ? { folder: folderName(a.folder) } : {}), ...(a.key ? { key: String(a.key).slice(0, 20) } : {}), ...(a.notes ? { notes: String(a.notes).slice(0, 300) } : {}) };
      if (a.brand_id) { const b = await brandOf(a.brand_id); const n = a.folder ? (await rest(`xlide_decks?select=id&doc->>folder=eq.${enc(folderName(a.folder))}`).catch(() => [])).length : 0; brandDeck(d, b, a.bg ? false : true, n); }
      await saveDeck(d);
      const dur = times ? Math.round((times.filter((x) => x != null).pop() || 0) + 20) : null;
      return { ...deckSummary(d), video, timed: !!times, timing, matched, seconds: dur, translated: !!trans, slides: slideOutline(d, lang) };
    }
    case "retime_song": {
      // acerta os tempos da letra de uma música que já existe (mesmo id, pasta e visual):
      // alinha cada slide nas palavras do vídeo (legendas) ou na letra sincronizada (LRCLIB)
      const d = await loadDeck(a.deck_id), L = d.defaultLanguage || lang;
      const vid = a.youtube_url || (d.music && d.music.video ? `https://www.youtube.com/watch?v=${d.music.video}` : null);
      if (!vid) throw new Error("Esta música não tem vídeo. Mande youtube_url.");
      const body = d.slides.map((x, k) => ({ x, k })).filter(({ x, k }) => x.layout === "lyrics" && k > 0 && txt(x.title, L).trim());
      const lines = [], i0 = [];
      body.forEach(({ x }) => { i0.push(lines.length); lines.push(...txt(x.title, L).split("\n"), ""); });
      const r = await getLyrics(vid, L, { lines });
      if (!r.times) throw new Error(`Não achei os tempos desta música (${r.error || "sem legenda e sem letra sincronizada"}). Tente outro youtube_url (vídeo oficial com letra).`);
      const off = Number(a.offset) || 0;
      let set = 0;
      body.forEach(({ x }, j) => { const t = r.times[i0[j]]; if (t != null) { x.at = Math.max(0, Math.round((t + off) * 100) / 100); set++; } else delete x.at; });
      if (r.id) d.music = { ...(d.music || {}), video: r.id, sections: true };
      await saveDeck(d);
      return { ...deckSummary(d), video: r.id, timing: r.timing, matched: r.matched, slides_timed: set, slides: body.length };
    }
    case "update_song": {
      const d = await loadDeck(a.deck_id);
      if (a.folder != null) { const f = folderName(a.folder); if (f) d.folder = f; else delete d.folder; }
      if (a.key != null) { if (a.key) d.key = String(a.key).slice(0, 20); else delete d.key; }
      if (a.notes != null) { if (a.notes) d.notes = String(a.notes).slice(0, 300); else delete d.notes; }
      if (a.title) d.title = { ...(typeof d.title === "object" ? d.title : {}), [d.defaultLanguage || "pt"]: String(a.title) };
      // fundo/fonte/tom do texto em todos os slides da música (o look da letra)
      if (a.bg || a.font || a.tone) d.slides.forEach((x) => { if (a.bg) x.bg = a.bg; if (a.font) x.font = a.font; if (a.tone) x.tone = a.tone; });
      // ajuste do fundo em todos os slides: brilho, saturação, contraste (1 = original) e desfoque (px)
      const fx = Object.fromEntries([["bri", a.brightness], ["sat", a.saturation], ["con", a.contrast], ["blur", a.blur]].filter(([, v]) => v != null).map(([k, v]) => [k, Number(v)]));
      if (Object.keys(fx).length) d.slides.forEach((x) => { x.fx = { ...(x.fx || {}), ...fx }; });
      await saveDeck(d); return deckSummary(d);
    }
    case "deck_links": {
      const d = await loadDeck(a.deck_id), o = origin || "";
      return { edit: `${o}/p/${d.id}`, present: `${o}/present/${d.id}`, ...(d.music ? { play: `${o}/play/${d.id}` } : {}), remote: `${o}/remote/${d.id}`, audience: `${o}/view/${d.id}` };
    }
    case "list_files": { const q = [a.folder && `folder=eq.${a.folder}`, a.status && `status=eq.${a.status}`].filter(Boolean).join("&"); return { files: await rest(`xlide_files?select=id,name,folder,status,starred,deck_id,updated_at&order=updated_at.desc${q ? "&" + q : ""}`) }; }
    case "save_file": {
      const row = { id: a.id || rid("f_"), name: a.name, ...(a.folder ? { folder: a.folder } : {}), ...(a.deck_id ? { deck_id: a.deck_id } : {}), ...(a.starred != null ? { starred: a.starred } : {}) };
      await upsert("xlide_files", row); return row;
    }
    case "set_file_status": {
      await rest(`xlide_files?id=eq.${enc(a.id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: a.status, deleted_at: a.status === "lixeira" ? new Date().toISOString() : null }) });
      return { id: a.id, status: a.status };
    }
    case "set_program_settings": {
      const p = await loadProg(a.program_id);
      if (a.transition) p.doc.transition = a.transition;
      if (a.autopilot != null) p.doc.autopilot = !!a.autopilot;
      await saveProg(p); return { ...progSummary(p), transition: p.doc.transition || "fade", autopilot: !!p.doc.autopilot };
    }
    case "read_skill": {
      const part = a.part || "all";
      const text = part === "skill" ? SKILL_MD : part === "context" ? CONTEXT_MD : `${SKILL_MD}\n\n---\n\n${CONTEXT_MD}`;
      return { __content: [{ type: "text", text }], part };
    }
    case "get_audit_report": adminOnly(); return auditReport(Math.min(365, Math.max(1, Number(a.days) || 30)));
    case "get_audit_feed": {
      adminOnly();
      const person = /^[0-9a-f-]{36}$/.test(String(a.person_id || "")) ? String(a.person_id) : null;
      return auditFeed(Math.min(365, Math.max(1, Number(a.days) || 7)), person, Math.min(1000, Math.max(20, Number(a.limit) || 200)));
    }
  }
  throw new Error(`Ferramenta desconhecida: ${name}`);
}

/** Auditoria só para admin (a chave de serviço XLIDE_MCP_KEY conta como admin). */
function adminOnly() {
  const who = currentActor();
  if (who && who.role && who.role !== "admin") throw new Error("Só o admin vê a auditoria.");
}

export const LIVE_INSTRUCTIONS =
  " Você é o especialista do XLIDE: designer de decks, criador de programas de culto e guia de todas as rotas. Antes da primeira tarefa, chame read_skill uma vez e siga a skill (regras de design, fluxo do programa, rotas). " +
  "Brand kits: quando a pessoa citar um ministério, evento ou série (ex. Cafofo), chame list_brands e get_brand ANTES de criar, e passe brand_id em create_deck / create_song / create_program (ou apply_brand depois) para cores, fontes e fundo dos slides saírem iguais em tudo. Novo kit: save_brand (só com dados reais). Ao criar ou atualizar um kit ou a identidade de um deck, preencha também texts (nome, sigla, slogan, produto, versão, ano, local, código, @, autor, palavras-chave): os elementos gráficos (etiquetas, lockups, códigos, diagramas) usam esses textos sozinhos. " +
  "XLIDE: também cria e edita decks e slides (create_deck com todos os slides de uma vez; update_slide para cada slide; textos por língua pt/en/nl); slides de canvas (layout art): get_slide lê os elementos com id e edit_canvas muda/acrescenta/apaga só os que precisar (linhas: line_width = espessura); animação de entrada dos itens com set_animation (deck inteiro ou slides); antes de criar slides de canvas pergunte para qual aparelho (celular, tablet, desktop ou só desktop); com celular, monte também canvas.phone (página 1080×1920, uma coluna, mesmos ids, texto ≈2× o do desktop) — get_slide com page phone lê, edit_canvas com page phone edita; sem canvas.phone o celular vira um pôster de uma tela só (as fotos encolhem para o texto caber), então mantenha os textos essenciais e curtos, " +
  "com identidade por deck: antes de montar ou melhorar slides, leia get_deck_identity (cores, tipografia, referências, tom e o board ligado) e siga-a; pedidos feitos no editor aparecem em list_ai_requests e se fecham com resolve_ai_request; para definir a identidade use set_deck_identity. " +
  "replica para outras línguas (missing_translations → traduza → add_translations), monta programas do culto (create_program com todos os itens; add_program_items, update_program_item, move_program_item, set_program_status, duplicate_program) " +
  "e, para admin, lê o relatório de uso e auditoria (get_audit_report, get_audit_feed). Escreva no idioma do usuário.";
