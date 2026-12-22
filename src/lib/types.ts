export const LOCALES = ["en", "pt", "nl"] as const;
export type Locale = (typeof LOCALES)[number];

/** A text value: plain string (same for every language) or one per language. */
export type LText = string | Partial<Record<Locale, string>>;

export const EDITORIAL_LAYOUTS = ["aura", "cover", "stats", "services", "gallery", "split", "statement", "contact", "image", "chapter", "questions", "reel", "moodboard", "lyrics", "art"] as const;
export const PITCH_LAYOUTS = ["pitch-cover", "pitch-statement", "pitch-numbers", "pitch-feature", "pitch-toc", "pitch-split", "pitch-team"] as const;
export const BRAND_LAYOUTS = ["brand-cover", "brand-welcome", "brand-index", "brand-section", "brand-numbers", "brand-about", "brand-mission", "brand-feature", "brand-image", "brand-palette", "brand-usage", "brand-tones", "brand-typeface", "brand-glyphs", "brand-hierarchy", "brand-text", "brand-icons", "brand-mockup"] as const;
export const LAYOUTS = [...EDITORIAL_LAYOUTS, ...PITCH_LAYOUTS, ...BRAND_LAYOUTS] as const;

export const TEMPLATES = ["editorial", "pitch", "brand"] as const;
export type Template = (typeof TEMPLATES)[number];

/** Layout groups for pickers, the deck's own template first. */
export function layoutGroups(template?: Template): [Template, readonly Layout[]][] {
  const all: [Template, readonly Layout[]][] = [
    ["editorial", EDITORIAL_LAYOUTS],
    ["pitch", PITCH_LAYOUTS],
    ["brand", BRAND_LAYOUTS],
  ];
  return [...all.filter(([t]) => t === template), ...all.filter(([t]) => t !== template)];
}

/** Slide background: paper, ink, or the deck's attention colour. */
export const TONES = ["light", "dark", "accent"] as const;
export type Tone = (typeof TONES)[number];

/** Layout variants (image arrangement). */
export const VARIANTS: Partial<Record<string, readonly string[]>> = {
  cover: ["band", "full", "dim", "color"],
  "pitch-feature": ["side", "collage", "row"],
  "pitch-split": ["left", "right"],
  "brand-cover": ["arc", "image"],
  "brand-section": ["arc", "orb", "image"],
  "brand-image": ["full", "duo", "trio", "grid"],
  "brand-feature": ["left", "right"],
  "brand-mockup": ["card", "letterhead", "envelope", "devices", "social"],
};

export const ACCENT_PRESETS = [
  { name: "Cobalt", value: "#1F4BD8" },
  { name: "Signal", value: "#E5322D" },
  { name: "Orange", value: "#FF5A1F" },
  { name: "Lime", value: "#B7E21E" },
  { name: "Forest", value: "#1E7A4C" },
  { name: "Violet", value: "#6A3DF0" },
  { name: "Ink", value: "#161615" },
] as const;
export const DEFAULT_ACCENT = "#1F4BD8";
export type Layout = (typeof LAYOUTS)[number];

export interface SlideItem {
  id: string;
  label?: LText;
  value?: LText;
  text?: LText;
  meta?: LText;
  icon?: string;
  image?: string;
}

/** One element of a free canvas slide (layout "art"), in px on a 1920×1080 page. */
export type FontRole = "heading" | "body" | "accent";
export const FONT_ROLES: FontRole[] = ["heading", "body", "accent"];

export interface CanvasEl {
  id: string;
  /** text = editable copy · image = photo frame · box = colour block · html = drawn block (logo, grid, mockup). */
  kind: "text" | "image" | "box" | "html";
  x: number;
  y: number;
  w: number;
  h: number;
  /** Stacking order (higher on top). */
  z?: number;
  rot?: number;
  opacity?: number;
  lock?: boolean;
  /** Group id: elements with the same id are selected and moved together. */
  group?: string;
  /** Text (per language). */
  text?: LText;
  font?: string;
  /** Linked to the deck kit: the font follows identity.fonts[role] (font keeps the last family as fallback). */
  fontRole?: FontRole;
  size?: number;
  weight?: number;
  italic?: boolean;
  upper?: boolean;
  /** Letter spacing in em. */
  tracking?: number;
  /** Espaço extra entre as palavras, em em (0 = o da fonte). */
  ws?: number;
  /** Line height (multiplier). */
  lh?: number;
  /** justify = a frase se espalha pela largura toda da caixa (também a última linha). */
  align?: "left" | "center" | "right" | "justify";
  /** Outlined text. */
  stroke?: boolean;
  color?: string;
  /** Fill (box) or background (text, image frame). */
  bg?: string;
  radius?: number;
  /** Borda (contorno) em px e a sua cor; segue o raio dos cantos. */
  border?: number;
  borderColor?: string;
  /** Image frame. */
  src?: string;
  fit?: "cover" | "contain";
  /** object-position, e.g. "50% 40%". */
  pos?: string;
  /** Zoom of the photo inside its frame (1 = just covers it); scales around `pos`. */
  crop?: number;
  /** Nome da camada (painel de camadas), ex. "Objeto (sem fundo)". */
  name?: string;
  gray?: boolean;
  /** Image adjustments: brightness, contrast, saturation (1 = original) and blur in px. */
  bri?: number;
  con?: number;
  sat?: number;
  blur?: number;
  /** Image frame with a video: plays in the browser (src = its first frame, for PDF / print / thumbnails). */
  video?: string;
  /** Image frame with a page link that plays in place: Instagram post / reel / profile, YouTube, TikTok or Vimeo
   *  (src = its cover, when the host gives one). Only known hosts become a player; any other link is ignored. */
  embed?: string;
  /** Video with its sound (else muted). */
  audio?: boolean;
  /** false = plays once and stops on the last frame (default: loops). */
  loop?: boolean;
  /** Video cut, in seconds of the file: plays (and loops) only from clipIn to clipOut. */
  clipIn?: number;
  clipOut?: number;
  /** Second of the file that became the cover (src): PDF, print and thumbnails show that frame. */
  coverAt?: number;
  /** html block: markup scaled into the box; copy per language as <span lang="pt">…</span>. */
  html?: string;
  /** Html block drawn at another scale (its design size × k = the box): the phone page shrinks a drawing whole. */
  k?: number;
}

/** Free canvas (layout "art"): background colour + elements. */
export interface SlideCanvas {
  bg?: string;
  els: CanvasEl[];
  /** Own phone layout (a 1080×1920 page), edited apart: when set, phones show it instead of the
   *  automatic poster; desktop and tablet keep the 1920×1080 page. */
  phone?: { bg?: string; els: CanvasEl[] };
}

/** How the items of a slide come in when it opens (present, view, site). */
export type EntryStyle = "none" | "fade" | "side" | "top" | "drop" | "reveal";
export interface EntryAnim {
  style: EntryStyle;
  /** One after the other, in reading order (top → bottom, left → right). */
  seq?: boolean;
  speed?: "fast" | "normal" | "slow";
}

export interface Slide {
  id: string;
  /** Hidden ("archived"): kept in the editor, never presented, printed or shown on the site. */
  hidden?: boolean;
  /** Layout "art": free canvas edited like Canva. */
  canvas?: SlideCanvas;
  layout: Layout;
  /** Pedido aberto para a IA (MCP) sobre este slide. */
  ai?: AiRequest;
  inverse?: boolean;
  eyebrow?: LText;
  title?: LText;
  subtitle?: LText;
  body?: LText;
  cta?: LText;
  image?: string;
  /** Extra images for collage/row layouts. */
  images?: string[];
  tone?: Tone;
  variant?: string;
  items?: SlideItem[];
  notes?: LText;
  /** Entry animation of this slide only (else the deck's). */
  entry?: EntryAnim;
  /** Lyrics slides: "wash:<id>" or a video/image URL behind the words. */
  bg?: string;
  /** Lyrics slides: grotesk | serif | condensed | mono. */
  font?: string;
  /** Background adjustment: brightness, saturation, contrast (1 = original) and blur in px. */
  fx?: { bri?: number; sat?: number; con?: number; blur?: number };
  /** Music decks: second of the song at which this slide appears. */
  at?: number;
  /** Music decks: part of the song (verse, chorus…), shown and coloured on screen. */
  section?: SongSection;
  /** Music decks: how many times these lines are sung in a row (shown as ×2). */
  repeat?: number;
}

export const SONG_SECTIONS = ["intro", "verse", "prechorus", "chorus", "bridge", "tag", "instrumental", "outro"] as const;
export type SongSection = (typeof SONG_SECTIONS)[number];

/** The song a lyrics deck plays along with, and how its words look on the screen. */
export interface MusicTrack {
  /** YouTube video id. */
  video?: string;
  /** Seconds added to the clock when matching slide times (+ shows lyrics earlier). */
  offset?: number;
  /** Playback speed in Play mode (1 = normal). */
  speed?: number;
  /** Colour of the lyrics. */
  ink?: string;
  /** Colour of chorus lines, so everyone sees where the chorus is. */
  chorusInk?: string;
  /** Colour of the translation line. */
  transInk?: string;
  /** Show the section name (Verse, Chorus…) above the words. */
  sections?: boolean;
}

/** Deck-level colours and fonts for the brand template. Fonts are Google Fonts
 *  or Fontshare family names. */
export interface BrandTheme {
  /** Background of light slides. */
  light?: string;
  /** Background of dark slides and text colour on light ones. */
  dark?: string;
  heading?: string;
  body?: string;
  /** Logo version used on dark slides (the deck logo is used on the others). */
  logoDark?: string;
}

/** Identidade do deck, definida antes de montar os slides: cores, tipografia, referências e tom.
 *  Com `apply` (padrão), a cor principal vira o destaque e as fontes valem em todos os slides.
 *  O MCP lê tudo (get_deck_identity) para construir slides coerentes. */
/** Textos da marca/produto que preenchem os elementos gráficos (nome, ano, versão, local…). */
export interface BrandTexts {
  /** Nome da marca ou do produto (ex. UZURII). */
  name?: string;
  /** Sigla ou monograma (ex. UZR); sem ela, sai das iniciais do nome. */
  short?: string;
  /** Slogan ou descritor curto (ex. Brand kit, The luxury of after). */
  tagline?: string;
  /** Produto, coleção ou peça (ex. Recovery slide). */
  product?: string;
  /** Versão, edição ou série (ex. V3.0, SET_01). */
  edition?: string;
  year?: string;
  /** Cidade/país (ex. Rotterdam, NL). */
  place?: string;
  /** Coordenadas (ex. 51.9244° N / 4.4777° E). */
  coords?: string;
  /** Código, SKU, lote ou número (ex. UZ-0027). */
  code?: string;
  site?: string;
  /** @ das redes. */
  handle?: string;
  /** Quem assina (estúdio, designer). */
  author?: string;
  date?: string;
  /** Palavras-chave em ordem (ex. MOVER, RECUPERAR, REPETIR): viram as etapas/itens dos diagramas. */
  words?: string[];
}

export interface DeckIdentity {
  palette?: { hex: string; name?: string; role?: "primary" | "background" | "text" | "accent" | "support" }[];
  /** heading = títulos, body = texto, accent = destaque (ex.: serifada itálica). Textos do canvas ligados a um papel (fontRole) trocam junto. */
  fonts?: { heading?: string; body?: string; accent?: string };
  references?: { url: string; note?: string }[];
  /** Tom e estilo em poucas palavras (ex.: "editorial, sóbrio, muito respiro"). */
  mood?: string;
  /** Regras e o que evitar. */
  notes?: string;
  /** Board (mapa mental + moodboard) que organiza a identidade. */
  board?: string;
  /** Textos da marca usados nos elementos gráficos (do deck; valem por cima dos do kit). */
  texts?: BrandTexts;
  /** Textos do brand kit ligado (copiados pelo MCP ao aplicar/atualizar o kit). */
  kitTexts?: BrandTexts;
  apply?: boolean;
}

/** Pedido para a IA pelo MCP: o deck inteiro ou um slide. */
export interface AiRequest {
  text: string;
  at: number;
  status: "pedido" | "feito";
  /** Resposta curta da IA quando termina. */
  done?: string;
}

export interface Presentation {
  id: string;
  title: LText;
  description?: LText;
  author?: string;
  tags?: string[];
  languages: Locale[];
  defaultLanguage: Locale;
  /** Visual template; editorial is the default monochrome XLIDE look. */
  template?: Template;
  /** Attention colour (hex) used for highlights and accent-toned slides. */
  accent?: string;
  /** Logo (image URL) shown in the header area of templates that reserve one. */
  logo?: string;
  /** Brand template: deck colours and typefaces (white label). */
  theme?: BrandTheme;
  identity?: DeckIdentity;
  /** Pedido aberto para a IA (MCP) sobre o deck inteiro. */
  ai?: AiRequest;
  slides: Slide[];
  /** Entry animation of every slide (a slide can set its own). */
  entry?: EntryAnim;
  /** Lyrics decks: the YouTube song played in Play mode. */
  music?: MusicTrack;
  createdAt: number;
  updatedAt: number;
  /** When this browser added the deck (shipped decks); used only to sort Recent. */
  addedAt?: number;
}

/** Fixed edit date for decks that ship with the app: any real edit is newer. */
export const SHIPPED_AT = Date.UTC(2026, 9, 17);

export function tx(v: LText | undefined, lang: Locale, fallback?: Locale): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  const out: unknown = v[lang] ?? (fallback ? v[fallback] : undefined) ?? Object.values(v).find(Boolean) ?? "";
  // dado estragado ({ pt: { pt, en, nl } }): desce um nível em vez de quebrar a página
  if (typeof out === "string") return out;
  return out && typeof out === "object" ? tx(out as LText, lang, fallback) : String(out ?? "");
}

/** True when the value has its own text for `lang` (not a fallback). */
export function hasLang(v: LText | undefined, lang: Locale): boolean {
  if (v == null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  return !!v[lang]?.trim();
}

export function setLang(v: LText | undefined, lang: Locale, text: string): LText {
  if (v == null || typeof v === "string") return { [lang]: text };
  return { ...v, [lang]: text };
}

export function allText(v: LText | undefined): string {
  if (v == null) return "";
  return typeof v === "string" ? v : Object.values(v).join(" ");
}
