import { LAYOUTS, LOCALES, TEMPLATES, TONES, type BrandTheme, type DeckIdentity, type Layout, type Template, type Tone, type Locale, type LText, type MusicTrack, type Presentation, type Slide, type SlideItem, SONG_SECTIONS, type SongSection } from "./types";
import { uid } from "./utils";

function asLText(v: unknown): LText | undefined {
  if (v == null) return undefined;
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (typeof v === "object") {
    const out: Partial<Record<Locale, string>> = {};
    for (const l of LOCALES) {
      const x = (v as Record<string, unknown>)[l];
      if (x != null) out[l] = String(x);
    }
    return Object.keys(out).length ? out : undefined;
  }
  return undefined;
}

function asItem(raw: unknown): SlideItem {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    id: uid("i_"),
    label: asLText(r.label ?? r.title),
    value: asLText(r.value),
    text: asLText(r.text ?? r.body ?? r.description),
    meta: asLText(r.meta ?? r.tag ?? r.price),
    icon: typeof r.icon === "string" ? r.icon : undefined,
    image: typeof r.image === "string" ? r.image : undefined,
  };
}

export function asSlide(raw: unknown): Slide {
  const r = (raw ?? {}) as Record<string, unknown>;
  const layout = (LAYOUTS as readonly string[]).includes(r.layout as string) ? (r.layout as Layout) : "statement";
  return {
    id: uid("s_"),
    layout,
    inverse: !!r.inverse,
    eyebrow: asLText(r.eyebrow),
    title: asLText(r.title),
    subtitle: asLText(r.subtitle),
    body: asLText(r.body ?? r.text),
    cta: asLText(r.cta),
    image: typeof r.image === "string" ? r.image : undefined,
    images: Array.isArray(r.images) ? r.images.filter((x): x is string => typeof x === "string") : undefined,
    tone: (TONES as readonly string[]).includes(r.tone as string) ? (r.tone as Tone) : undefined,
    variant: typeof r.variant === "string" ? r.variant : undefined,
    items: Array.isArray(r.items) ? r.items.map(asItem) : undefined,
    notes: asLText(r.notes),
    bg: typeof r.bg === "string" ? r.bg : undefined,
    font: typeof r.font === "string" ? r.font : undefined,
    at: typeof r.at === "number" && r.at >= 0 ? r.at : undefined,
    section: (SONG_SECTIONS as readonly string[]).includes(r.section as string) ? (r.section as SongSection) : undefined,
    repeat: typeof r.repeat === "number" && r.repeat > 1 ? Math.round(r.repeat) : undefined,
  };
}

/** Plain text: "# Heading" starts a slide, following lines become the body. */
function parsePlainText(text: string): Slide[] {
  const slides: Slide[] = [];
  let cur: { title: string; body: string[] } | null = null;
  const flush = () => {
    if (!cur) return;
    const body = cur.body.join("\n").trim();
    slides.push({ id: uid("s_"), layout: slides.length === 0 ? "cover" : "statement", title: cur.title, body: body || undefined });
  };
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^#{1,3}\s+(.*)$/);
    if (m) {
      flush();
      cur = { title: m[1].trim(), body: [] };
    } else if (cur) cur.body.push(line);
    else if (line.trim()) cur = { title: line.trim(), body: [] };
  }
  flush();
  return slides;
}

export interface ParsedImport {
  title?: LText;
  author?: string;
  logo?: string;
  theme?: BrandTheme;
  template?: Template;
  accent?: string;
  description?: LText;
  languages?: Locale[];
  defaultLanguage?: Locale;
  music?: MusicTrack;
  identity?: DeckIdentity;
  slides: Slide[];
}

function asMusic(raw: unknown): MusicTrack | undefined {
  const r = raw as Record<string, unknown> | undefined;
  if (!r || typeof r !== "object") return undefined;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  return {
    video: typeof r.video === "string" && /^[\w-]{11}$/.test(r.video) ? r.video : undefined,
    offset: num(r.offset),
    speed: num(r.speed),
    ink: hex(r.ink),
    chorusInk: hex(r.chorusInk),
    transInk: hex(r.transInk),
    sections: r.sections === true ? true : undefined,
  };
}

function asTheme(raw: unknown): BrandTheme | undefined {
  const r = raw as Record<string, unknown> | undefined;
  if (!r || typeof r !== "object") return undefined;
  const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  const font = (v: unknown) => (typeof v === "string" && /^[\w\s-]{1,40}$/.test(v) ? v.trim() : undefined);
  const t: BrandTheme = { light: hex(r.light), dark: hex(r.dark), heading: font(r.heading), body: font(r.body), logoDark: typeof r.logoDark === "string" ? r.logoDark : undefined };
  return Object.values(t).some(Boolean) ? t : undefined;
}

export function parseImport(input: string): ParsedImport {
  const trimmed = input.trim();
  if (!trimmed) throw new Error("empty");
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const data = JSON.parse(trimmed);
    const obj = Array.isArray(data) ? { slides: data } : data;
    if (!Array.isArray(obj.slides)) throw new Error("missing “slides” array");
    const languages = Array.isArray(obj.languages)
      ? (obj.languages.filter((l: string) => (LOCALES as readonly string[]).includes(l)) as Locale[])
      : undefined;
    return {
      title: asLText(obj.title),
      author: typeof obj.author === "string" ? obj.author : undefined,
      logo: typeof obj.logo === "string" ? obj.logo : undefined,
      theme: asTheme(obj.theme),
      template: (TEMPLATES as readonly string[]).includes(obj.template) ? obj.template : undefined,
      accent: typeof obj.accent === "string" && /^#[0-9a-f]{6}$/i.test(obj.accent) ? obj.accent : undefined,
      description: asLText(obj.description),
      languages: languages?.length ? languages : undefined,
      defaultLanguage: (LOCALES as readonly string[]).includes(obj.defaultLanguage) ? obj.defaultLanguage : undefined,
      music: asMusic(obj.music),
      identity: obj.identity && typeof obj.identity === "object" && !Array.isArray(obj.identity) ? (obj.identity as DeckIdentity) : undefined,
      slides: obj.slides.map(asSlide),
    };
  }
  const slides = parsePlainText(trimmed);
  if (!slides.length) throw new Error("no slides found");
  return { slides };
}

export function presentationFromImport(p: ParsedImport, fallbackLang: Locale): Presentation {
  const languages = p.languages ?? [fallbackLang];
  return {
    id: uid("p_"),
    title: p.title ?? "Imported",
    description: p.description,
    author: p.author,
    logo: p.logo,
    theme: p.theme,
    template: p.template,
    accent: p.accent,
    languages,
    defaultLanguage: p.defaultLanguage ?? languages[0],
    slides: p.slides,
    music: p.music,
    identity: p.identity,
    tags: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** Clean JSON for export (drops internal ids). */
export function exportPresentation(p: Presentation) {
  const strip = <T extends { id?: string }>(o: T) => {
    const { id: _id, ...rest } = o;
    return rest;
  };
  return {
    title: p.title,
    description: p.description,
    author: p.author,
    logo: p.logo,
    theme: p.theme,
    template: p.template,
    accent: p.accent,
    tags: p.tags,
    languages: p.languages,
    defaultLanguage: p.defaultLanguage,
    music: p.music,
    identity: p.identity,
    slides: p.slides.map((s) => ({ ...strip(s), items: s.items?.map(strip) })),
  };
}

export function blankSlide(layout: Layout): Slide {
  const base: Slide = { id: uid("s_"), layout, title: "" };
  if (["stats"].includes(layout)) base.items = [0, 1, 2, 3].map(() => ({ id: uid("i_"), value: "", label: "" }));
  if (layout.startsWith("pitch-") && layout !== "pitch-cover") base.items = [0, 1, 2].map(() => ({ id: uid("i_"), label: "", text: "" }));
  if (layout === "pitch-cover") base.tone = "dark";
  if (layout === "brand-index") base.items = [0, 1, 2, 3, 4, 5].map(() => ({ id: uid("i_"), label: "", text: "" }));
  if (["brand-numbers", "brand-about", "brand-mission"].includes(layout)) base.items = [0, 1, 2].map(() => ({ id: uid("i_"), label: "", value: "", text: "" }));
  if (["brand-palette", "brand-usage", "brand-tones"].includes(layout)) base.items = ["#232320", "#f3f3ef", "#e4f53b"].map((value) => ({ id: uid("i_"), label: "", value }));
  if (layout === "brand-typeface") base.items = [["Light", "300"], ["Regular", "400"], ["Medium", "500"], ["Bold", "700"]].map(([label, value]) => ({ id: uid("i_"), label, value }));
  if (layout === "brand-hierarchy") base.items = [["Heading 01", "64 / 500"], ["Heading 02", "40 / 500"], ["Subtitle", "24 / 500"], ["Body text", "16 / 400"]].map(([label, value]) => ({ id: uid("i_"), label, value }));
  if (layout === "chapter") base.items = [0, 1, 2].map((i) => ({ id: uid("i_"), value: `1.${i + 1}`, label: "" }));
  if (layout === "questions") {
    base.items = [0, 1, 2, 3].map(() => ({ id: uid("i_"), label: "", text: "" }));
    base.images = ["", "", "", ""];
  }
  if (layout === "reel") base.images = ["", "", ""];
  if (layout === "art") base.canvas = { bg: "#EEEBE4", els: [{ id: uid("e_"), kind: "text", x: 120, y: 420, w: 1400, h: 200, text: "", size: 140, weight: 600, upper: true, color: "#111111" }] };
  if (layout === "moodboard") base.images = Array(9).fill("");
  if (layout === "lyrics") Object.assign(base, { tone: "dark", bg: "wash:ember", font: "grotesk" });
  if (["services", "gallery", "split", "contact"].includes(layout))
    base.items = [0, 1].map(() => ({ id: uid("i_"), label: "", text: "" }));
  return base;
}
