import {
  AlignCenter, AlignCenterHorizontal, AlignJustify, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, Minus, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ChevronUp, Layers, ClipboardPaste, Copy, CopyPlus, Group, ImagePlus, Film, Link2, Lock, LockOpen, Redo2, Square, Trash2, Type, Undo2, Ungroup,
} from "lucide-react";
import { lineSelectKey, resetLineSelect } from "@/lib/line-select";
import { Fragment, type PointerEvent as RPointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/lib/images";
import { cutoutSubject, readTextLines } from "@/lib/image-layers";
import { importVideoFile, importVideoLink, MAX_VIDEO, VIDEO_TYPES } from "@/lib/video";
import { usePrefs } from "@/lib/prefs";
import { supabase } from "@/lib/supabase";
import { FONT_ROLES, tx, type CanvasEl, type DeckIdentity, type FontRole, type Locale, type LText, type Presentation, type SlideCanvas } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import { boxStyle, embedCover, embedOf, CANVAS_H as CANVAS_H0, CANVAS_W as CANVAS_W0, canvasFonts, ElBodyMemo as ElBody, htmlToRich, imageFilter, richToHtml, textStyle, useCanvasFit, VideoModeCtx } from "@/slides/canvas";
import { detachFonts, loadFont } from "@/slides/fonts";
import { decodeClip, readSystemClip, writeSystemClip } from "@/lib/xclip";
import { VideoTrim } from "./video-trim";
import { DockAction, DockPick, DockRow, DockSelect, DockSep, DockSize, DockSlider, DockToggles } from "./edit-dock";

/* Cantos de qualquer item: quadrado (0), suave (11 px, o do template) ou redondo (pílula/círculo) */
const RADIUS_PRESETS = ["square", "soft", "round"] as const;
type RadiusPreset = (typeof RADIUS_PRESETS)[number];
const maxRadius = (e: CanvasEl) => Math.max(1, Math.round(Math.min(e.w, e.h) / 2));
const radiusPreset = (e: CanvasEl): RadiusPreset | undefined => {
  const r = e.radius ?? 0;
  if (r <= 0) return "square";
  if (r >= maxRadius(e)) return "round";
  return r === 11 ? "soft" : undefined;
};
const withRadius = (e: CanvasEl, p: RadiusPreset): CanvasEl => ({ ...e, radius: p === "square" ? undefined : p === "soft" ? Math.min(11, maxRadius(e)) : maxRadius(e) });

const WEIGHTS = [[300, "Light"], [400, "Regular"], [500, "Medium"], [600, "Semibold"], [700, "Bold"], [800, "Extrabold"], [900, "Black"]] as const;

type Kit = { id: string; title: string; colors: string[]; fonts: string[] };
/** The deck's own kit fonts (identity.fonts) and the deck-wide actions, from the Editor. */
export type DeckKit = {
  fonts: NonNullable<DeckIdentity["fonts"]>;
  applied: boolean;
  uses: Record<FontRole, number>;
  deckFonts: string[];
  set: (fonts: NonNullable<DeckIdentity["fonts"]>) => void;
  linkDeck: () => void;
  fromDeck: () => void;
};
const ROLE_KEY = { heading: "id.heading", body: "id.body", accent: "id.accentFont" } as const;
type Drag = { mode: "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"; id: string; px: number; py: number; start: CanvasEl; starts: CanvasEl[]; lines?: SnapLines };
/* Linhas sugestivas: bordas e centros da página, margens e de cada outro item. Ao arrastar, o item
   encaixa na mais próxima e uma linha mostra com quem ele está alinhado (acima, abaixo, ao lado). */
type SnapLine = { at: number; from: number; to: number };
/* Espaços entre itens vizinhos (como o "smart spacing" do Figma): ao arrastar, o item encaixa no mesmo
   espaço que já existe entre outros itens e uma marca mostra a distância (e quanto falta para igualar). */
type Gap = { gap: number; vert: boolean; at: number; a: number; b: number };
type GapMark = { vert: boolean; at: number; a: number; b: number; label: string; hot: boolean };
type SnapLines = { xs: SnapLine[]; ys: SnapLine[]; gaps: Gap[]; boxes: { x: number; y: number; w: number; h: number }[] };
type Guide = { v?: { at: number; from: number; to: number }; h?: { at: number; from: number; to: number }; marks?: GapMark[] };
function snapLines(els: CanvasEl[], skip: Set<string>, W: number, H: number): SnapLines {
  const xs: SnapLine[] = [0, W / 2, W, 48, W - 48].map((at) => ({ at, from: 0, to: H }));
  const ys: SnapLine[] = [0, H / 2, H, 64, H - 64].map((at) => ({ at, from: 0, to: W }));
  for (const o of els) {
    if (skip.has(o.id) || o.rot) continue;
    for (const at of [o.x, o.x + o.w / 2, o.x + o.w]) xs.push({ at, from: o.y, to: o.y + o.h });
    for (const at of [o.y, o.y + o.h / 2, o.y + o.h]) ys.push({ at, from: o.x, to: o.x + o.w });
  }
  // itens comuns (sem fundos de página inteira nem rodados) e o espaço entre cada um e o vizinho mais próximo
  const boxes = els.filter((o) => !skip.has(o.id) && !o.rot && !(o.w >= W * 0.9 && o.h >= H * 0.9)).map(({ x, y, w, h }) => ({ x, y, w, h }));
  const gaps: Gap[] = [];
  for (const a of boxes) {
    let below: (typeof boxes)[number] | null = null, right: (typeof boxes)[number] | null = null;
    for (const b of boxes) {
      if (b === a) continue;
      if (a.x < b.x + b.w && b.x < a.x + a.w && b.y >= a.y + a.h && (!below || b.y < below.y)) below = b;
      if (a.y < b.y + b.h && b.y < a.y + a.h && b.x >= a.x + a.w && (!right || b.x < right.x)) right = b;
    }
    if (below) gaps.push({ gap: below.y - (a.y + a.h), vert: true, at: (Math.max(a.x, below.x) + Math.min(a.x + a.w, below.x + below.w)) / 2, a: a.y + a.h, b: below.y });
    if (right) gaps.push({ gap: right.x - (a.x + a.w), vert: false, at: (Math.max(a.y, right.y) + Math.min(a.y + a.h, right.y + right.h)) / 2, a: a.x + a.w, b: right.x });
  }
  return { xs, ys, gaps: gaps.filter((g) => g.gap > 0.5 && g.gap < Math.max(W, H) / 3), boxes };
}
/** Vizinhos do item que se move (acima/abaixo, à esquerda/direita), encaixe no mesmo espaço e as marcas. */
function spacing(L: SnapLines, box: { x: number; y: number; w: number; h: number }, tol: number, snapX: number | null, snapY: number | null) {
  let { x, y } = box;
  const { w, h } = box;
  const near = () => {
    let up = null as null | (typeof L.boxes)[number], dn = up, lf = up, rt = up;
    for (const o of L.boxes) {
      if (o.x < x + w && x < o.x + o.w) {
        if (o.y + o.h <= y + h / 2 && o.y + o.h <= y + tol && (!up || o.y + o.h > up.y + up.h)) up = o;
        if (o.y >= y + h / 2 && o.y >= y + h - tol && (!dn || o.y < dn.y)) dn = o;
      }
      if (o.y < y + h && y < o.y + o.h) {
        if (o.x + o.w <= x + w / 2 && o.x + o.w <= x + tol && (!lf || o.x + o.w > lf.x + lf.w)) lf = o;
        if (o.x >= x + w / 2 && o.x >= x + w - tol && (!rt || o.x < rt.x)) rt = o;
      }
    }
    return { up, dn, lf, rt };
  };
  const vg = L.gaps.filter((g) => g.vert), hg = L.gaps.filter((g) => !g.vert);
  let n = near();
  // encaixe: só quando não há linha de alinhamento mais perto (snapX/snapY = distância dessa linha)
  const best = (cands: [number, number][], cur: number, other: number | null) => {
    let r: number | null = null, d = other ?? tol + 1;
    for (const [target] of cands) if (Math.abs(target - cur) <= tol && Math.abs(target - cur) < d) ((d = Math.abs(target - cur)), (r = target));
    return r;
  };
  const ty = best([...(n.up ? vg.map((g) => [n.up!.y + n.up!.h + g.gap, 0] as [number, number]) : []), ...(n.dn ? vg.map((g) => [n.dn!.y - g.gap - h, 0] as [number, number]) : [])], y, snapY);
  if (ty != null) y = ty;
  const tx = best([...(n.lf ? hg.map((g) => [n.lf!.x + n.lf!.w + g.gap, 0] as [number, number]) : []), ...(n.rt ? hg.map((g) => [n.rt!.x - g.gap - w, 0] as [number, number]) : [])], x, snapX);
  if (tx != null) x = tx;
  n = near();
  const marks: GapMark[] = [];
  const add = (vert: boolean, gap: number, at: number, a: number, b: number, refs: Gap[]) => {
    if (gap <= 0.5) return;
    const same = refs.filter((g) => Math.abs(g.gap - gap) < 0.6);
    const goal = refs.map((g) => g.gap).filter((v) => Math.abs(v - gap) <= 48).sort((p, q) => Math.abs(p - gap) - Math.abs(q - gap))[0];
    const r = Math.round(gap);
    marks.push({ vert, at, a, b, hot: same.length > 0, label: same.length || goal == null ? `${r}` : `${r} → ${Math.round(goal)} (${goal > gap ? "+" : "−"}${Math.round(Math.abs(goal - gap))})` });
    for (const g of same.slice(0, 6)) marks.push({ vert, at: g.at, a: g.a, b: g.b, label: `${Math.round(g.gap)}`, hot: true });
  };
  const mid = (a0: number, a1: number, b0: number, b1: number) => (Math.max(a0, b0) + Math.min(a1, b1)) / 2;
  if (n.up) add(true, y - (n.up.y + n.up.h), mid(x, x + w, n.up.x, n.up.x + n.up.w), n.up.y + n.up.h, y, vg);
  if (n.dn) add(true, n.dn.y - (y + h), mid(x, x + w, n.dn.x, n.dn.x + n.dn.w), y + h, n.dn.y, vg);
  if (n.lf) add(false, x - (n.lf.x + n.lf.w), mid(y, y + h, n.lf.y, n.lf.y + n.lf.h), n.lf.x + n.lf.w, x, hg);
  if (n.rt) add(false, n.rt.x - (x + w), mid(y, y + h, n.rt.y, n.rt.y + n.rt.h), x + w, n.rt.x, hg);
  return { x, y, sx: tx != null, sy: ty != null, marks };
}
/** A linha mais próxima de alguma das bordas (edge = posição da borda, off = distância dela até o início do item). */
function nearestLine(edges: readonly (readonly [number, number])[], lines: SnapLine[], tol: number) {
  let best: { line: SnapLine; off: number; d: number } | null = null;
  for (const [edge, off] of edges)
    for (const line of lines) {
      const d = Math.abs(edge - line.at);
      if (d <= tol && (!best || d < best.d)) best = { line, off, d };
    }
  return best;
}
/** Aplica sobre `live` o que mudou de `base` para `next` (por elemento): o que outra alteração já fez fica. */
function rebaseCanvas(base: SlideCanvas, next: SlideCanvas, live: SlideCanvas): SlideCanvas {
  const J = (v: unknown) => JSON.stringify(v ?? null);
  const out = { ...live } as Record<string, unknown>;
  const B = base as unknown as Record<string, unknown>, N = next as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(B), ...Object.keys(N)])) if (k !== "els" && J(N[k]) !== J(B[k])) out[k] = N[k];
  const bm = new Map(base.els.map((e) => [e.id, e]));
  const nm = new Map(next.els.map((e) => [e.id, e]));
  const els = live.els.filter((e) => !(bm.has(e.id) && !nm.has(e.id))).map((e) => (nm.has(e.id) && bm.has(e.id) && J(nm.get(e.id)) !== J(bm.get(e.id)) ? nm.get(e.id)! : e));
  for (const e of next.els) if (!bm.has(e.id) && !els.some((x) => x.id === e.id)) els.push(e);
  out.els = els;
  return out as unknown as SlideCanvas;
}
/** Bounding box of several elements (page px). */
const bbox = (els: CanvasEl[]) => {
  const x = Math.min(...els.map((e) => e.x));
  const y = Math.min(...els.map((e) => e.y));
  return { x, y, w: Math.max(...els.map((e) => e.x + e.w)) - x, h: Math.max(...els.map((e) => e.y + e.h)) - y };
};

const BASE_FONTS = ["Clash Grotesk", "Switzer", "JetBrains Mono", "Instrument Serif", "Inter", "Archivo", "Space Grotesk", "Playfair Display"];
const BASE_COLORS = ["#111111", "#FFFFFF", "#EEEBE4", "#8E8D89", "#CFCFCB", "#FF4D1F"];
/** Where the whole photo sits (page px, relative to its frame) for cover + pos + crop zoom. */
function cropGeo(e: CanvasEl, n: { w: number; h: number }) {
  const z = Math.max(1, e.crop ?? 1);
  const s = Math.max(e.w / n.w, e.h / n.h) * z;
  const dw = n.w * s;
  const dh = n.h * s;
  const [px, py] = (e.pos ?? "50% 50%").split(" ").map((v) => {
    const f = parseFloat(v) / 100;
    return Number.isFinite(f) ? f : 0.5;
  });
  return { dw, dh, left: -(px ?? 0.5) * (dw - e.w), top: -(py ?? 0.5) * (dh - e.h), z };
}

type MenuItem = { label: string; keys?: string; run: () => void; danger?: boolean } | "-";
/** Menu do botão direito sobre o canvas: fica na tela, fecha ao clicar fora, Esc ou rolar. */
function CanvasMenu({ at, items, onClose }: { at: { x: number; y: number }; items: MenuItem[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const n = box.current;
    if (!n) return;
    const r = n.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, innerHeight - r.height - 8)) });
  }, [at.x, at.y]);
  useEffect(() => {
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("pointerdown", down, true);
    addEventListener("keydown", key);
    addEventListener("wheel", onClose, { passive: true });
    addEventListener("resize", onClose);
    return () => {
      removeEventListener("pointerdown", down, true);
      removeEventListener("keydown", key);
      removeEventListener("wheel", onClose);
      removeEventListener("resize", onClose);
    };
  }, [onClose]);
  // sem separadores duplicados, no começo ou no fim
  const list = items.filter((it, i, a) => it !== "-" || (i > 0 && i < a.length - 1 && a[i - 1] !== "-"));
  return (
    <div ref={box} role="menu" className="fixed z-[300] min-w-52 border border-border bg-popover py-1 text-sm text-popover-foreground shadow-lg" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      {list.map((it, i) =>
        it === "-" ? (
          <div key={i} className="my-1 h-px bg-border" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            onClick={() => (onClose(), it.run())}
            className={cn("flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left hover:bg-accent", it.danger && "text-destructive")}
          >
            <span>{it.label}</span>
            {it.keys && <span className="label-xs text-muted-foreground">{it.keys}</span>}
          </button>
        ),
      )}
    </div>
  );
}

/** Campo onde a pessoa está escrevendo (aí as teclas são do campo, não do canvas). */
const typingIn = (tg: HTMLElement | null) =>
  !!tg && (tg.isContentEditable || tg.tagName === "TEXTAREA" || (tg.tagName === "INPUT" && !/^(range|checkbox|radio|button|submit|reset|color|file)$/i.test((tg as HTMLInputElement).type)));

/** Cursor no ponto clicado (Chrome/Safari: caretRangeFromPoint; Firefox: caretPositionFromPoint). */
function caretRangeAt(x: number, y: number, root: HTMLElement): Range | null {
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  // o que estiver por cima do texto (molduras, alças) tira a vez ao ponto: deixa-o transparente ao rato por um instante
  const over = document.elementsFromPoint(x, y).filter((n) => n instanceof HTMLElement && n !== root && !root.contains(n) && !n.contains(root)).slice(0, 8) as HTMLElement[];
  const prev = over.map((n) => n.style.pointerEvents);
  over.forEach((n) => (n.style.pointerEvents = "none"));
  try {
    return hit(x, y, root, d);
  } finally {
    over.forEach((n, i) => (n.style.pointerEvents = prev[i]));
  }
}
function hit(x: number, y: number, root: HTMLElement, d: Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }): Range | null {
  let r: Range | null = null;
  if (d.caretPositionFromPoint) {
    const p = d.caretPositionFromPoint(x, y);
    if (p) ((r = document.createRange()), r.setStart(p.offsetNode, p.offset), r.collapse(true));
  } else if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
  return r && root.contains(r.startContainer) ? r : null;
}

const HANDLES: Drag["mode"][] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/* Clipboard shared by every slide (and kept in this browser), so an element copied on one page pastes on another. */
const CLIP_KEY = "xlide.canvasClip";
export function readClip(): CanvasEl[] {
  try {
    return JSON.parse(localStorage.getItem(CLIP_KEY) || "[]");
  } catch {
    return [];
  }
}
function writeClip(els: CanvasEl[]) {
  try {
    localStorage.setItem(CLIP_KEY, JSON.stringify(els));
  } catch {
    /* storage full: copy still works this session */
  }
  window.dispatchEvent(new Event("xlide:clip"));
}
/** O canvas avisa a seleção (ids) e a barra lateral pede para escolher itens (ids). */
export const SEL_EVENT = "xlide:canvas-sel";
export const PICK_EVENT = "xlide:canvas-pick";
/** Event the Assets panel sends to put an element on the open canvas slide. */
export const INSERT_EVENT = "xlide:canvas-insert";
/** Uploads remembered per deck, so every import shows up in Assets. */
export function rememberUpload(deckId: string, url: string) {
  try {
    const k = "xlide.uploads." + deckId;
    const list: string[] = JSON.parse(localStorage.getItem(k) || "[]");
    localStorage.setItem(k, JSON.stringify([url, ...list.filter((u) => u !== url)].slice(0, 200)));
    window.dispatchEvent(new Event("xlide:uploads"));
  } catch {
    /* ignore */
  }
}

/** A video imported into a deck: the file and its cover, with its proportions. */
export interface ImportedVideo {
  video: string;
  src?: string;
  w: number;
  h: number;
}
/** Videos remembered per deck (file uploads and links), so they show up in Assets → Videos. */
export function rememberVideo(deckId: string, v: ImportedVideo) {
  try {
    const k = "xlide.uploads.videos." + deckId;
    const list: ImportedVideo[] = JSON.parse(localStorage.getItem(k) || "[]");
    localStorage.setItem(k, JSON.stringify([v, ...list.filter((x) => x.video !== v.video)].slice(0, 100)));
    window.dispatchEvent(new Event("xlide:uploads"));
  } catch {
    /* ignore */
  }
}

/** Brand kits saved in XLIDE (Biblioteca → Brand kits): colours and fonts for the pickers. */
function useKits() {
  const [kits, setKits] = useState<Kit[]>([]);
  useEffect(() => {
    if (!supabase) return;
    supabase
      .from("xlide_brands")
      .select("id,title,doc")
      .order("updated_at", { ascending: false })
      .then(({ data }) => {
        setKits(
          (data ?? []).map((r: { id: string; title: string; doc: { palette?: { hex: string }[]; fonts?: { heading?: string; body?: string; accent?: string; extra?: string[] } } }) => ({
            id: r.id,
            title: r.title,
            colors: (r.doc?.palette ?? []).map((c) => c.hex).filter(Boolean),
            fonts: [r.doc?.fonts?.heading, r.doc?.fonts?.body, r.doc?.fonts?.accent, ...(r.doc?.fonts?.extra ?? [])].filter(Boolean) as string[],
          })),
        );
      });
  }, []);
  return kits;
}

/** 0 (black) … 1 (white) for a #rrggbb colour; anything else counts as dark. */
const luma = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};
const SW = /stroke-width(=["']|:\s*)([\d.]+)/g;
const BW = /(border(?:-(?:top|right|bottom|left))?(?:-width)?:\s*)([\d.]+)px/g;
/** A line: a thin block (rule) or a drawing made of strokes/borders (SVG lines, arrows, dividers). */
const isLine = (e: CanvasEl) =>
  (e.kind === "box" && Math.min(e.w, e.h) <= 24) || (e.kind === "html" && /<(line|path|polyline)\b|stroke-width|border(-\w+)?:\s*[\d.]+px/i.test(e.html ?? ""));
/** Current thickness: the thin side of a block, or the first stroke/border width of a drawing. */
const lineW = (e: CanvasEl) => {
  if (e.kind === "box") return Math.round(Math.min(e.w, e.h));
  const h = e.html ?? "";
  const s = [...h.matchAll(SW)][0] ?? [...h.matchAll(BW)][0];
  return s ? Number(s[2]) : 1;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Sets the thickness: a block keeps its centre line; a drawing scales every stroke/border by the same ratio. */
const withLineW = (e: CanvasEl, v: number): Partial<CanvasEl> => {
  if (e.kind === "box") return e.w >= e.h ? { h: v, y: Math.round(e.y + (e.h - v) / 2) } : { w: v, x: Math.round(e.x + (e.w - v) / 2) };
  const h = e.html ?? "";
  if (!/stroke-width/i.test(h) && !/border(?:-\w+)?:\s*[\d.]+px/i.test(h)) return { html: h.replace(/<svg\b/i, `<svg stroke-width="${v}"`) };
  const k = v / (lineW(e) || 1);
  return { html: h.replace(SW, (_, sep, n) => `stroke-width${sep}${r2(Number(n) * k)}`).replace(BW, (_, pre, n) => `${pre}${r2(Number(n) * k)}px`) };
};

const setText = (v: LText | undefined, lang: Locale, text: string): LText => (v == null || typeof v === "string" ? { pt: v ?? "", en: v ?? "", nl: v ?? "", [lang]: text } : { ...v, [lang]: text });

export function CanvasEditor({
  deck, canvas, lang, fallback, onChange, onPrev, onNext, zoom, dock, bar, area, kit: deckKit, page,
}: {
  deck: Presentation;
  canvas: SlideCanvas;
  lang: Locale;
  fallback?: Locale;
  onChange: (c: SlideCanvas) => void;
  onPrev: () => void;
  onNext: () => void;
  zoom: number;
  /** Where the edit dock goes (under the stage); inline when missing. */
  dock?: HTMLElement | null;
  /** Where the toolbar goes (fixed above the stage); inline when missing. */
  bar?: HTMLElement | null;
  /** The scrolling area around the slide: dragging on it also draws a selection box. */
  area?: HTMLElement | null;
  kit?: DeckKit;
  /** Page size: 1920×1080 (default) or the phone page (1080×1920). */
  page?: { w: number; h: number };
}) {
  const { t } = usePrefs();
  const CANVAS_W = page?.w ?? CANVAS_W0;
  const CANVAS_H = page?.h ?? CANVAS_H0;
  const [ref, fit] = useCanvasFit<HTMLDivElement>(CANVAS_W, CANVAS_H);
  const [selIds, setSelIds] = useState<string[]>([]);
  // a barra lateral (Conteúdo) mostra o item escolhido no topo e pode escolher outro
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(SEL_EVENT, { detail: selIds }));
  }, [selIds]);
  useEffect(() => {
    const on = (e: Event) => setSelIds((e as CustomEvent<string[]>).detail ?? []);
    window.addEventListener(PICK_EVENT, on);
    return () => {
      window.removeEventListener(PICK_EVENT, on);
      window.dispatchEvent(new CustomEvent(SEL_EVENT, { detail: [] }));
    };
  }, []);
  // selection box (screen px) while dragging on an empty spot, or with ⌘/Shift over items
  const [band, setBand] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // the page background itself is selected (one click on an empty spot of the slide)
  const [pageSel, setPageSel] = useState(false);
  // text just made with a double-click: left empty or untouched, it goes away on blur
  const fresh = useRef<string | null>(null);
  useEffect(() => {
    if (selIds.length) setPageSel(false);
  }, [selIds]);
  const [draft, setDraft] = useState<SlideCanvas | null>(null);
  const [guides, setGuides] = useState<Guide>({});
  const dblAt = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const pasteKey = useRef(0);
  const downAt = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /* arrastar: no máximo um redesenho por quadro da tela */
  const pendingMove = useRef<{ clientX: number; clientY: number; shiftKey: boolean; altKey?: boolean } | null>(null);
  const moveRef = useRef<(e: { clientX: number; clientY: number; shiftKey: boolean; altKey?: boolean }) => void>(() => {});
  const past = useRef<SlideCanvas[]>([]);
  const future = useRef<SlideCanvas[]>([]);
  const fileIn = useRef<HTMLInputElement>(null);
  const videoIn = useRef<HTMLInputElement>(null);
  const fileTarget = useRef<string | null>(null);
  const editable = useRef<HTMLDivElement | null>(null);
  const [hasClip, setHasClip] = useState(() => readClip().length > 0);
  /** Menu do botão direito (posição na tela). */
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const kits = useKits();
  const [kitId, setKitId] = useState<string>("");
  const cur = draft ?? canvas;
  /* Versão mais recente do slide, mesmo antes do React redesenhar. Duas alterações no mesmo gesto
     (ex.: sair da edição de um texto e, no mesmo duplo clique, criar outro) eram calculadas a partir da
     mesma cópia e a segunda apagava a primeira. commit() junta a segunda por cima da primeira. */
  const seenCur = useRef(cur);
  const liveCur = useRef(cur);
  if (seenCur.current !== cur) ((seenCur.current = cur), (liveCur.current = cur));
  /** The element and every member of its group. */
  const withGroup = (id: string, els = cur.els) => {
    const g = els.find((x) => x.id === id)?.group;
    return g ? els.filter((x) => x.group === g).map((x) => x.id) : [id];
  };
  const setSel = (id: string | null) => setSelIds(id ? withGroup(id) : []);
  const selEls = cur.els.filter((e) => selIds.includes(e.id));
  const sel = selIds.length === 1 ? selIds[0] : null;
  const el = sel ? (cur.els.find((e) => e.id === sel) ?? null) : null;
  const multi = selEls.length > 1;
  const groupedSel = multi && !!selEls[0].group && selEls.every((e) => e.group === selEls[0].group);
  /* seleção de vários itens: os ajustes de texto valem para todos os textos dela, os de linha para todas as linhas */
  const textSel = selEls.filter((e) => e.kind === "text");
  const tEl = el?.kind === "text" ? el : multi ? (textSel[0] ?? null) : null;
  const tIds = el?.kind === "text" ? [el.id] : multi ? textSel.map((e) => e.id) : [];
  const lineSel = selEls.filter(isLine);
  const lEl = el && isLine(el) ? el : multi ? (lineSel[0] ?? null) : null;
  const lIds = el && isLine(el) ? [el.id] : multi ? lineSel.map((e) => e.id) : [];
  // Reposition mode (double-click a photo): the whole photo shows, drag it to the focus point, wheel/slider zooms.
  const [cropping, setCropping] = useState<string | null>(null);
  const cropEl = cropping ? (cur.els.find((e) => e.id === cropping) ?? null) : null;
  const [nat, setNat] = useState<{ src: string; w: number; h: number } | null>(null);
  const cropDrag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const cropBox = useRef<HTMLDivElement | null>(null);
  /** Corner handle drag while repositioning: scales the photo (crop zoom) around the frame's centre. */
  const cropZoomDrag = useRef<{ cx: number; cy: number; d0: number; z0: number } | null>(null);
  useEffect(() => {
    const src = cropEl?.src;
    if (!src || nat?.src === src) return;
    const im = new Image();
    im.onload = () => setNat({ src, w: im.naturalWidth || 1, h: im.naturalHeight || 1 });
    im.src = src;
  }, [cropEl?.src, nat?.src]);

  useEffect(() => canvasFonts(canvas), [canvas]);

  const kit = kits.find((k) => k.id === kitId) ?? null;
  const colors = useMemo(() => {
    const id = (deck.identity?.palette ?? []).map((c) => c.hex);
    return [...new Set([...(kit?.colors ?? []), ...id, ...BASE_COLORS].map((c) => c.toUpperCase()))];
  }, [kit, deck.identity]);
  const fonts = useMemo(() => [...new Set([...(kit?.fonts ?? []), deck.identity?.fonts?.heading, deck.identity?.fonts?.body, ...BASE_FONTS].filter(Boolean) as string[])], [kit, deck.identity]);
  useEffect(() => fonts.forEach((f) => loadFont(f)), [fonts]);
  const kf = deckKit?.fonts ?? {};
  const kitVars = Object.fromEntries(FONT_ROLES.filter((r) => kf[r]).map((r) => [`--idf-${r === "heading" ? "head" : r}`, `"${kf[r]}"`]));
  useEffect(() => FONT_ROLES.forEach((r) => loadFont(kf[r])), [kf.heading, kf.body, kf.accent]);
  /** Font select: the kit roles first (linked), then any family (unlinked). */
  const fontOptions = (e: CanvasEl) => [
    ...(FONT_ROLES.some((r) => kf[r]) ? [{ v: "-kit", label: `— ${t("dock.kitGroup")}`, disabled: true }] : []),
    ...FONT_ROLES.filter((r) => kf[r]).map((r) => ({ v: `role:${r}`, label: `${t(ROLE_KEY[r])} · ${kf[r]}`, font: kf[r] })),
    { v: "-free", label: `— ${t("dock.freeFonts")}`, disabled: true },
    ...[...new Set([...(e.font ? [e.font] : []), ...fonts, ...(deckKit?.deckFonts ?? [])])].map((f) => ({ v: f, label: f, font: f })),
  ];

  const commit = (next: SlideCanvas) => {
    const base = seenCur.current, live = liveCur.current;
    if (live !== base && next !== live) next = rebaseCanvas(base, next, live);
    liveCur.current = next;
    past.current = [...past.current.slice(-60), canvas];
    future.current = [];
    setDraft(null);
    onChange(next);
  };
  const patchEl = (id: string, patch: Partial<CanvasEl>) => commit({ ...cur, els: cur.els.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
  const setCrop = (patch: Partial<CanvasEl>) => {
    if (!cropping) return;
    setDraft({ ...cur, els: cur.els.map((e) => (e.id === cropping ? { ...e, ...patch } : e)) });
  };
  const startCrop = (id: string) => {
    const target = cur.els.find((x) => x.id === id);
    if (!target?.src || target.lock) return;
    setSel(id);
    setCropping(id);
    if (target.fit === "contain") patchEl(id, { fit: "cover" });
  };
  const doneCrop = () => {
    if (draft) commit(draft);
    cropDrag.current = null;
    setCropping(null);
  };
  const zoomCrop = (z: number) => setCrop({ crop: Math.round(Math.min(4, Math.max(1, z)) * 100) / 100 });
  useEffect(() => {
    const box = cropBox.current;
    if (!box || !cropEl) return;
    const onWheel = (ev: WheelEvent) => {
      if (ev.ctrlKey || ev.metaKey) return; // Ctrl/⌘ + scroll zooms the whole stage
      ev.preventDefault();
      ev.stopPropagation();
      zoomCrop((cropEl.crop ?? 1) * (1 - ev.deltaY * 0.0015));
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  });
  const add = (e: Omit<CanvasEl, "id" | "z">) => {
    const z = Math.max(1, ...cur.els.map((x) => x.z ?? 1)) + 1;
    const n = { ...e, id: uid("e_"), z } as CanvasEl;
    commit({ ...cur, els: [...cur.els, n] });
    setSel(n.id);
    return n.id;
  };
  const remove = (ids: string[] = selIds) => {
    if (!ids.length) return;
    commit({ ...cur, els: cur.els.filter((e) => !ids.includes(e.id)) });
    setSelIds([]);
  };
  /** Copies of elements with new ids on top of the stack; groups stay groups (with new group ids). */
  const clones = (els: CanvasEl[], dx = 0) => {
    const gmap = new Map<string, string>();
    let z = Math.max(1, ...cur.els.map((x) => x.z ?? 1));
    return [...els]
      .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
      .map((e) => {
        const group = e.group ? (gmap.get(e.group) ?? gmap.set(e.group, uid("g_")).get(e.group)) : undefined;
        return { ...structuredClone(e), id: uid("e_"), z: ++z, x: e.x + dx, y: e.y + dx, group } as CanvasEl;
      });
  };
  const duplicate = (ids: string[] = selIds) => {
    const added = clones(cur.els.filter((x) => ids.includes(x.id)), 30);
    if (!added.length) return;
    commit({ ...cur, els: [...cur.els, ...added] });
    setSelIds(added.map((x) => x.id));
  };
  const copy = (ids: string[] = selIds, cut = false) => {
    const els = cur.els.filter((x) => ids.includes(x.id));
    if (!els.length) return;
    const data = detachFonts(els.map((e) => structuredClone(e)), kf);
    writeClip(data);
    // também no clipboard do sistema: cola em outra aba, outro navegador ou outro deck
    writeSystemClip({ kind: "els", data });
    setHasClip(true);
    toast(t("cv.copied"));
    if (cut) remove(ids);
  };
  /** Botão "Colar": lê o clipboard do sistema (vale entre navegadores); senão, o deste navegador. */
  const pasteFromButton = async () => {
    const c = await readSystemClip();
    if (c?.kind === "els") return writeClip(c.data as CanvasEl[]), paste(c.data as CanvasEl[]);
    if (c?.kind === "slide") return paste(((c.data as { canvas?: { els?: CanvasEl[] } }).canvas?.els ?? []) as CanvasEl[]);
    if (readClip().length) return paste();
    toast(t("editor.nothingToPaste"));
  };
  const paste = (els = readClip()) => {
    if (!els.length) return;
    const added = clones(els).map((e) => ({ ...e, lock: false }));
    // shift the whole set (keeps their layout) until it does not sit exactly on what is already there
    const taken = () => added.some((e) => cur.els.some((x) => x.x === e.x && x.y === e.y));
    for (let i = 0; i < 40 && taken(); i++) added.forEach((e) => ((e.x += 24), (e.y += 24)));
    commit({ ...cur, els: [...cur.els, ...added] });
    setSelIds(added.map((x) => x.id));
  };
  /** Changes every selected element (one undo step). */
  const patchSel = (fn: (e: CanvasEl) => Partial<CanvasEl>, ids: string[] = selIds) =>
    commit({ ...cur, els: cur.els.map((e) => (ids.includes(e.id) ? { ...e, ...fn(e) } : e)) });
  const toggleLock = (ids: string[] = selIds) => {
    const all = cur.els.filter((e) => ids.includes(e.id)).every((e) => e.lock);
    patchSel(() => ({ lock: !all || undefined }), ids);
  };
  const group = () => {
    if (selIds.length < 2) return;
    const g = uid("g_");
    patchSel(() => ({ group: g }));
    toast(t("cv.grouped"));
  };
  const ungroup = () => {
    if (!selEls.some((e) => e.group)) return;
    patchSel(() => ({ group: undefined }));
    toast(t("cv.ungrouped"));
  };
  /** Aligns the selection to its own box (several) or to the page (one). */
  const align = (side: "l" | "c" | "r" | "t" | "m" | "b") => {
    const free = selEls.filter((e) => !e.lock);
    if (!free.length) return;
    const b = multi ? bbox(selEls) : { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H };
    patchSel((e) =>
      side === "l" ? { x: b.x } : side === "c" ? { x: Math.round(b.x + (b.w - e.w) / 2) } : side === "r" ? { x: b.x + b.w - e.w }
      : side === "t" ? { y: b.y } : side === "m" ? { y: Math.round(b.y + (b.h - e.h) / 2) } : { y: b.y + b.h - e.h },
      free.map((e) => e.id),
    );
  };
  /** Paints every selected element: text and drawings take the ink, frames the fill. */
  const paintSel = (c: string) => patchSel((e) => (e.kind === "text" || e.kind === "html" ? { color: c || undefined } : { bg: c || undefined }));
  useEffect(() => {
    const onClip = () => setHasClip(readClip().length > 0);
    const onInsert = (ev: Event) => {
      const e = (ev as CustomEvent<CanvasEl>).detail;
      if (!e) return;
      const target = sel ? cur.els.find((x) => x.id === sel) : null;
      if (e.kind === "image" && target?.kind === "image") return patchEl(target.id, { src: e.src });
      paste([e]);
    };
    window.addEventListener("xlide:clip", onClip);
    window.addEventListener(INSERT_EVENT, onInsert);
    return () => {
      window.removeEventListener("xlide:clip", onClip);
      window.removeEventListener(INSERT_EVENT, onInsert);
    };
  });
  /** Colours only the selected words while a text is being edited. */
  const colorRun = (c: string) => {
    const box = editable.current;
    const sl = getSelection();
    if (!box || !sl || sl.isCollapsed || !sl.rangeCount || !box.contains(sl.anchorNode)) return false;
    const range = sl.getRangeAt(0);
    const span = document.createElement("span");
    span.style.color = c;
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sl.removeAllRanges();
    const r = document.createRange();
    r.selectNodeContents(span);
    sl.addRange(r);
    return true;
  };
  const restack = (ids: string[], top: boolean) => {
    const zs = cur.els.map((x) => x.z ?? 1);
    const order = cur.els.filter((x) => ids.includes(x.id)).sort((a, b) => (a.z ?? 1) - (b.z ?? 1));
    const zOf = new Map(order.map((x, i) => [x.id, top ? Math.max(...zs) + 1 + i : Math.min(...zs) - order.length + i]));
    commit({ ...cur, els: cur.els.map((x) => (zOf.has(x.id) ? { ...x, z: zOf.get(x.id) } : x)) });
  };
  /** Moves a layer one step up or down the stack (swaps with its neighbour). */
  const step = (id: string, dir: 1 | -1) => {
    const order = [...cur.els].sort((a, b) => (a.z ?? 1) - (b.z ?? 1));
    const i = order.findIndex((x) => x.id === id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const za = order[i].z ?? i + 1;
    const zb = order[j].z ?? j + 1;
    const [a, b] = za === zb ? [zb + dir, za] : [zb, za];
    commit({ ...cur, els: cur.els.map((x) => (x.id === order[i].id ? { ...x, z: a } : x.id === order[j].id ? { ...x, z: b } : x)) });
  };
  const layerName = (e: CanvasEl) =>
    e.name ? e.name : e.kind === "text" ? (tx(e.text, lang, fallback).replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "").slice(0, 40) || t("cv.text")) : e.kind === "image" ? (e.embed ? t("cv.link") : e.video ? t("cv.video") : t("cv.image")) : isLine(e) ? t("cv.line") : e.kind === "box" ? t("cv.box") : t("cv.drawing");
  /** Leaves text editing and saves what was typed first (removing the editor alone would lose it: no blur fires). */
  const stopEditing = () => {
    const n = editable.current;
    if (editing && n && n.isConnected && (document.activeElement === n || n.contains(document.activeElement))) n.blur();
    else if (editing) setEditing(null);
  };
  /** Double-click on the background (or on a block): a new text right there, already being typed. */
  const addTextAt = (ev: { clientX: number; clientY: number }, under?: CanvasEl) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !fit.k) return;
    const px = (ev.clientX - r.left - fit.x) / fit.k;
    const py = (ev.clientY - r.top - fit.y) / fit.k;
    const size = 64;
    const h = Math.round(size * 1.3);
    const x = Math.round(Math.min(Math.max(0, px), CANVAS_W - 200));
    const w = Math.min(900, CANVAS_W - x);
    const y = Math.round(Math.min(Math.max(0, py - h / 2), CANVAS_H - h));
    const ink = luma(under?.bg ?? cur.bg ?? "#111111") > 0.55 ? "#111111" : "#FFFFFF";
    const role: FontRole | undefined = kf.body ? "body" : kf.heading ? "heading" : undefined;
    const id = add({ kind: "text", x, y, w, h, text: { pt: "Texto", en: "Text", nl: "Tekst" }, size, weight: 500, color: ink, ...(role ? { fontRole: role, font: kf[role] } : { font: fonts[0] }) });
    fresh.current = id;
    setPageSel(false);
    setEditing(id);
  };
  const [dockOpen, setDockOpenRaw] = useState(() => localStorage.getItem("xlide.dock.open") !== "0");
  const setDockOpen = (v: boolean) => (setDockOpenRaw(v), localStorage.setItem("xlide.dock.open", v ? "1" : "0"));
  /** Same type settings on every text of this slide (font, weight, size, leading, tracking, colour, case, style). */
  const applyTextAll = () => {
    if (el?.kind !== "text") return;
    const { font, fontRole, weight, size, lh, tracking, color, upper, italic, stroke } = el;
    commit({ ...cur, els: cur.els.map((x) => (x.kind === "text" ? { ...x, font, fontRole, weight, size, lh, tracking, color, upper, italic, stroke } : x)) });
    toast(t("dock.applied"));
  };
  /** Live slider: preview while dragging, one undo step when released. */
  /** Live slider with a patch per element (sizes and thicknesses that differ between the selected items). */
  const liveFn = (ids: string[], fn: (e: CanvasEl) => Partial<CanvasEl>) => setDraft({ ...cur, els: cur.els.map((x) => (ids.includes(x.id) ? { ...x, ...fn(x) } : x)) });
  /** Text size for the selected texts: the first one goes to v, the others keep their proportion to it. */
  const sizeTo = (v: number) => {
    const k = v / (tEl?.size ?? 48);
    return (e: CanvasEl) => ({ size: Math.max(4, Math.round((e.size ?? 48) * k)) });
  };
  const pickFontSel = (v: string) =>
    patchSel((e) => (v.startsWith("role:") ? { fontRole: v.slice(5) as FontRole, font: kf[v.slice(5) as FontRole] ?? e.font } : { font: v || undefined, fontRole: undefined }), tIds);
  const live = (id: string | string[], patch: Partial<CanvasEl>) => setDraft({ ...cur, els: cur.els.map((x) => ((Array.isArray(id) ? id.includes(x.id) : x.id === id) ? { ...x, ...patch } : x)) });
  const settle = () => draft && commit(draft);
  const undo = () => {
    const p = past.current.pop();
    if (!p) return;
    future.current.push(canvas);
    onChange(p);
  };
  const redo = () => {
    const f = future.current.pop();
    if (!f) return;
    past.current.push(canvas);
    onChange(f);
  };

  /* pointer: move and resize, in page px (screen px / scale), with snapping to the page centre and edges */
  const toPage = (e: { clientX: number; clientY: number }) => ({ x: e.clientX / (fit.k || 1), y: e.clientY / (fit.k || 1) });
  /** Elements under a screen point, top first. */
  const stackAt = (clientX: number, clientY: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !fit.k) return [];
    const px = (clientX - r.left - fit.x) / fit.k;
    const py = (clientY - r.top - fit.y) / fit.k;
    return [...cur.els].filter((x) => px >= x.x && px <= x.x + x.w && py >= x.y && py <= x.y + x.h).sort((a, b) => (b.z ?? 1) - (a.z ?? 1));
  };
  /** Selection box: from a screen point, selects everything it touches (added to the selection with ⌘/Shift).
   *  A plain click (no drag) clears the selection, or toggles `toggle` (Shift/⌘-click on an item). */
  const startBand = (e: { clientX: number; clientY: number }, additive: boolean, toggle?: string, onPage = false) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !fit.k) return;
    const base = additive ? selIds : [];
    const els = cur.els;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const l = Math.min(x0, ev.clientX);
      const tp = Math.min(y0, ev.clientY);
      const w = Math.abs(ev.clientX - x0);
      const h = Math.abs(ev.clientY - y0);
      if (!moved && w < 4 && h < 4) return;
      moved = true;
      setBand({ l, t: tp, w, h });
      const px = (l - r.left - fit.x) / fit.k;
      const py = (tp - r.top - fit.y) / fit.k;
      const pw = w / fit.k;
      const ph = h / fit.k;
      const hits = els.filter((x) => x.x < px + pw && x.x + x.w > px && x.y < py + ph && x.y + x.h > py).flatMap((x) => withGroup(x.id, els));
      setSelIds([...new Set([...base, ...hits])]);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      setBand(null);
      if (moved) return;
      if (toggle) {
        const g = withGroup(toggle, els);
        setSelIds((s) => (g.every((id) => s.includes(id)) ? s.filter((id) => !g.includes(id)) : [...new Set([...s, ...g])]));
      } else if (!additive) {
        setSelIds([]);
        setPageSel(onPage);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const begin = (e: RPointerEvent, id: string, mode: Drag["mode"]) => {
    const target = cur.els.find((x) => x.id === id);
    if (!target || editing === id || e.button !== 0) return;
    e.stopPropagation();
    stopEditing();
    // ⌘ or Shift + drag over items: selection box; ⌘/Shift-click toggles the item
    if (mode === "move" && (e.shiftKey || e.metaKey || e.ctrlKey)) return startBand(e, true, id);
    // Alt + click: select the next layer below, even if it is covered
    if (mode === "move" && e.altKey) {
      const stack = stackAt(e.clientX, e.clientY);
      const i = stack.findIndex((x) => x.id === sel);
      setSelIds([(stack[i + 1] ?? stack[0])?.id].filter(Boolean) as string[]);
      return;
    }
    const p = toPage(e);
    if (mode === "move") {
      // clicking an item that is already part of the selection drags the whole selection
      const ids = selIds.includes(id) ? selIds : withGroup(id);
      setSelIds(ids);
      const starts = cur.els.filter((x) => ids.includes(x.id) && !x.lock).map((x) => ({ ...x }));
      if (!starts.length) return;
      drag.current = { mode, id, px: p.x, py: p.y, start: { ...target }, starts };
      downAt.current = { x: e.clientX, y: e.clientY, moved: false };
    } else {
      if (target.lock) return;
      drag.current = { mode, id, px: p.x, py: p.y, start: { ...target }, starts: [{ ...target }] };
      downAt.current = { x: e.clientX, y: e.clientY, moved: true };
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const moveTo = (e: { clientX: number; clientY: number; shiftKey: boolean; altKey?: boolean }) => {
    const d = drag.current;
    if (!d) return;
    // um clique com a mão tremendo não vira arrasto (nem grava o deck): só depois de 3 px
    const da = downAt.current;
    if (da && !da.moved) {
      if (Math.abs(e.clientX - da.x) < 3 && Math.abs(e.clientY - da.y) < 3) return;
      da.moved = true;
    }
    const p = toPage(e);
    const dx = p.x - d.px;
    const dy = p.y - d.py;
    const s = d.start;
    let { x, y, w, h } = s;
    const g: Guide = {};
    // tolerância de ~8 px na tela, seja qual for o zoom; segure Alt para mover livre, sem encaixar
    const tol = Math.max(3, 8 / (fit.k || 1));
    d.lines ??= snapLines(canvas.els, new Set(d.starts.map((x) => x.id)), CANVAS_W, CANVAS_H);
    const L: SnapLines = e.altKey ? { xs: [], ys: [], gaps: [], boxes: [] } : d.lines;
    /** Linha que vai do item até o item com quem ele se alinhou (só o trecho entre eles). */
    const span = (line: SnapLine, a: number, b: number) => ({ at: line.at, from: Math.min(line.from, a), to: Math.max(line.to, b) });
    if (d.mode === "move") {
      // the whole selection moves as one box; it snaps by its outer edges and centre
      const b = bbox(d.starts);
      w = b.w;
      h = b.h;
      x = b.x + dx;
      y = b.y + dy;
      const sx = nearestLine([[x, 0], [x + w / 2, w / 2], [x + w, w]], L.xs, tol);
      const sy = nearestLine([[y, 0], [y + h / 2, h / 2], [y + h, h]], L.ys, tol);
      // espaço igual ao de outros itens: ganha da linha de alinhamento quando está mais perto
      const sp = spacing(L, { x, y, w, h }, tol, sx ? sx.d : null, sy ? sy.d : null);
      x = sp.sx ? sp.x : sx ? sx.line.at - sx.off : x;
      y = sp.sy ? sp.y : sy ? sy.line.at - sy.off : y;
      g.marks = spacing(L, { x, y, w, h }, 0.5, null, null).marks;
      if (sx && !sp.sx) g.v = span(sx.line, y, y + h);
      if (sy && !sp.sy) g.h = span(sy.line, x, x + w);
      const ox = Math.round(x - b.x);
      const oy = Math.round(y - b.y);
      const moved = new Map(d.starts.map((st) => [st.id, st]));
      setGuides(g);
      setDraft({ ...canvas, els: canvas.els.map((el) => (moved.has(el.id) ? { ...el, x: moved.get(el.id)!.x + ox, y: moved.get(el.id)!.y + oy } : el)) });
      return;
    } else {
      const keep = e.shiftKey || s.kind === "image";
      // thin lines keep their thickness (a 2 px rule must not jump to 20 px when resized)
      const mw = Math.max(1, Math.min(20, s.w));
      const mh = Math.max(1, Math.min(20, s.h));
      if (d.mode.includes("e")) w = Math.max(mw, s.w + dx);
      if (d.mode.includes("s")) h = Math.max(mh, s.h + dy);
      if (d.mode.includes("w")) ((w = Math.max(mw, s.w - dx)), (x = s.x + s.w - w));
      if (d.mode.includes("n")) ((h = Math.max(mh, s.h - dy)), (y = s.y + s.h - h));
      // a borda que está sendo puxada encaixa nas linhas dos outros itens
      if (!(keep && d.mode.length === 2)) {
        if (d.mode.includes("e")) {
          const m = nearestLine([[x + w, 0]], L.xs, tol);
          if (m) ((w = Math.max(mw, m.line.at - x)), (g.v = span(m.line, y, y + h)));
        }
        if (d.mode.includes("w")) {
          const m = nearestLine([[x, 0]], L.xs, tol);
          if (m) ((w = Math.max(mw, x + w - m.line.at)), (x = m.line.at), (g.v = span(m.line, y, y + h)));
        }
        if (d.mode.includes("s")) {
          const m = nearestLine([[y + h, 0]], L.ys, tol);
          if (m) ((h = Math.max(mh, m.line.at - y)), (g.h = span(m.line, x, x + w)));
        }
        if (d.mode.includes("n")) {
          const m = nearestLine([[y, 0]], L.ys, tol);
          if (m) ((h = Math.max(mh, y + h - m.line.at)), (y = m.line.at), (g.h = span(m.line, x, x + w)));
        }
      }
      if (keep && d.mode.length === 2) {
        const r = s.w / s.h;
        if (w / h > r) w = h * r;
        else h = w / r;
        if (d.mode.includes("w")) x = s.x + s.w - w;
        if (d.mode.includes("n")) y = s.y + s.h - h;
      }
    }
    // Shift + alça num TEXTO: escala o texto inteiro (caixa e fonte juntas), como escalar no Figma/Canva
    let size: number | undefined;
    if (e.shiftKey && s.kind === "text" && s.w > 0 && s.h > 0) {
      const f = Math.max(0.05, d.mode === "n" || d.mode === "s" ? h / s.h : w / s.w);
      w = s.w * f;
      h = s.h * f;
      x = d.mode.includes("w") ? s.x + s.w - w : d.mode === "n" || d.mode === "s" ? s.x + (s.w - w) / 2 : s.x;
      y = d.mode.includes("n") ? s.y + s.h - h : d.mode === "e" || d.mode === "w" ? s.y + (s.h - h) / 2 : s.y;
      size = Math.max(4, Math.round((s.size ?? 48) * f));
      g.v = undefined;
      g.h = undefined;
    }
    setGuides(g);
    setDraft({ ...canvas, els: canvas.els.map((el) => (el.id === d.id ? { ...el, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), ...(size ? { size } : {}) } : el)) });
  };
  moveRef.current = moveTo;
  const end = () => {
    pendingMove.current = null;
    if (drag.current && draft) commit(draft);
    drag.current = null;
    setGuides({});
  };

  /* keyboard: delete, nudge, undo, duplicate; with nothing selected ← → change slide */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement;
      // só ignora quando se está digitando; depois de mexer num controle deslizante, seletor ou botão do painel,
      // ⌘D, ⌫, ⌘Z e as setas continuam valendo para o canvas
      if (typingIn(tg)) return;
      if (tg.tagName === "SELECT" && e.key.startsWith("Arrow")) return;
      if (cropping) {
        if (e.key === "Escape" || e.key === "Enter") (e.preventDefault(), doneCrop());
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") return e.preventDefault(), e.shiftKey ? redo() : undo();
      const any = selIds.length > 0;
      if (mod && e.key.toLowerCase() === "a") return e.preventDefault(), setSelIds(cur.els.map((x) => x.id));
      if (mod && e.key.toLowerCase() === "g" && any) return e.preventDefault(), e.shiftKey ? ungroup() : group();
      if (mod && e.shiftKey && e.key.toLowerCase() === "l" && any) return e.preventDefault(), toggleLock();
      if (mod && e.key.toLowerCase() === "d" && any) return e.preventDefault(), duplicate();
      if (mod && e.key.toLowerCase() === "c" && any) return e.preventDefault(), copy();
      if (mod && e.key.toLowerCase() === "x" && any) return e.preventDefault(), copy(selIds, true);
      if (mod && e.key.toLowerCase() === "v" && !e.shiftKey) {
        // image files on the system clipboard are handled by the paste event below
        return void (pasteKey.current = Date.now());
      }
      if (e.key === "Escape") return setSelIds([]), setPageSel(false);
      if ((e.key === "Delete" || e.key === "Backspace") && any) return e.preventDefault(), remove();
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        if (!any) return e.key === "ArrowLeft" ? onPrev() : e.key === "ArrowRight" ? onNext() : undefined;
        const st = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0;
        const dy = e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0;
        patchSel((s) => ({ x: s.x + dx, y: s.y + dy }), selEls.filter((s) => !s.lock).map((s) => s.id));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /* dragging on the dotted area around the slide also draws a selection box */
  const areaDown = useRef<(e: PointerEvent) => void>(() => {});
  areaDown.current = (e: PointerEvent) => {
    const tg = e.target as HTMLElement;
    if (e.button !== 0 || ref.current?.contains(tg) || tg.closest("button,input,select,textarea,a,label,[contenteditable]")) return;
    if (cropping) doneCrop();
    stopEditing();
    startBand(e, e.shiftKey || e.metaKey || e.ctrlKey, undefined, false);
  };
  useEffect(() => {
    if (!area) return;
    const on = (e: PointerEvent) => areaDown.current(e);
    area.addEventListener("pointerdown", on);
    return () => area.removeEventListener("pointerdown", on);
  }, [area]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tg = e.target as HTMLElement;
      if (tg?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg?.tagName ?? "")) return;
      // elementos copiados no XLIDE (esta ou outra aba/navegador) vêm como texto marcado
      const clip = decodeClip(e.clipboardData?.getData("text/plain"));
      if (clip?.kind === "els") {
        e.preventDefault();
        writeClip(clip.data as CanvasEl[]);
        return paste(clip.data as CanvasEl[]);
      }
      if (clip?.kind === "slide") return; // slide inteiro: o Editor cola como novo slide
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) return e.preventDefault(), void putImage(f, sel);
      // a link from the browser (Instagram, YouTube, TikTok, Vimeo, an .mp4 or a page with a video) plays here
      const link = (e.clipboardData?.getData("text/plain") ?? "").trim();
      if (/^https?:\/\/\S+$/i.test(link)) return e.preventDefault(), void putLink(link, sel);
      if (Date.now() - pasteKey.current < 1500 || readClip().length) {
        e.preventDefault();
        paste();
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  /* images: upload into the selected frame, or as a new frame */
  const putImage = async (file: File, target: string | null, at?: { x: number; y: number }) => {
    try {
      const r = await uploadImage(file);
      if (!r.shared) toast(t("editor.imageLocalOnly"));
      else rememberUpload(deck.id, r.url);
      const tgt = target ? cur.els.find((x) => x.id === target && x.kind === "image") : null;
      if (tgt) patchEl(tgt.id, { src: r.url });
      else add({ kind: "image", x: Math.round((at?.x ?? CANVAS_W / 2) - 300), y: Math.round((at?.y ?? CANVAS_H / 2) - 200), w: 600, h: 400, src: r.url, fit: "cover" });
    } catch {
      toast.error(t("cv.uploadFailed"));
    }
  };
  /* camadas a partir de uma imagem (no navegador, grátis): o objeto sem fundo por cima da foto, e o texto lido dela */
  const [layering, setLayering] = useState<string | null>(null);
  const splitSubject = async (id: string) => {
    const e0 = liveCur.current.els.find((x) => x.id === id);
    if (!e0?.src || layering) return;
    setLayering(id);
    const tid = toast.loading(t("cv.layersWorking"));
    try {
      const blob = await cutoutSubject(e0.src, (p) => toast.loading(`${t("cv.layersWorking")} ${Math.round(p * 100)}%`, { id: tid }));
      const r = await uploadImage(new File([blob], "recorte.png", { type: "image/png" }), { alpha: true });
      if (r.shared) rememberUpload(deck.id, r.url);
      const e = liveCur.current.els.find((x) => x.id === id) ?? e0;
      // mesma moldura, mesmo enquadramento: o recorte encaixa exatamente sobre o objeto da foto
      const { id: _old, z: _z, video: _v, embed: _em, bg: _bg, ...rest } = e;
      const nid = add({ ...rest, src: r.url, name: t("cv.layerSubject") } as Omit<CanvasEl, "id" | "z">);
      patchEl(id, { name: e.name ?? t("cv.layerBackground") });
      setSelIds([nid]);
      toast.success(t("cv.layersDone"), { id: tid });
    } catch {
      toast.error(t("cv.layersFailed"), { id: tid });
    } finally {
      setLayering(null);
    }
  };
  const textLayers = async (id: string) => {
    const e = liveCur.current.els.find((x) => x.id === id);
    if (!e?.src || layering) return;
    setLayering(id);
    const tid = toast.loading(t("cv.textWorking"));
    try {
      const { lines, w, h } = await readTextLines(e.src);
      if (!lines.length) return void toast.info(t("cv.textNone"), { id: tid });
      // onde cada linha da foto aparece no slide (mesma conta do enquadramento: cover, zoom e posição)
      const contain = e.fit === "contain";
      const s0 = contain ? Math.min(e.w / w, e.h / h) : Math.max(e.w / w, e.h / h) * Math.max(1, e.crop ?? 1);
      const g = contain ? { left: (e.w - w * s0) / 2, top: (e.h - h * s0) / 2 } : cropGeo(e, { w, h });
      const z0 = Math.max(1, ...liveCur.current.els.map((x) => x.z ?? 1));
      const els = lines
        .map((l, i) => {
          const x = e.x + g.left + l.x * s0, y = e.y + g.top + l.y * s0, lw = l.w * s0, lh = l.h * s0;
          return { id: uid("e_"), z: z0 + 1 + i, kind: "text", x: Math.round(x), y: Math.round(y), w: Math.round(lw * 1.08 + 8), h: Math.round(lh * 1.25), size: Math.max(6, Math.round(lh * 0.95)), lh: 1.1, color: l.dark ? "#111111" : "#FFFFFF", text: { [lang]: l.text }, name: l.text.slice(0, 30), ...(fonts[0] ? { font: fonts[0] } : {}) } as CanvasEl;
        })
        // só o que ficou dentro da moldura visível
        .filter((x) => x.x + x.w > e.x && x.x < e.x + e.w && x.y + x.h > e.y && x.y < e.y + e.h);
      if (!els.length) return void toast.info(t("cv.textNone"), { id: tid });
      commit({ ...liveCur.current, els: [...liveCur.current.els, ...els] });
      setSelIds(els.map((x) => x.id));
      toast.success(t("cv.textDone").replace("{n}", String(els.length)), { id: tid });
    } catch {
      toast.error(t("cv.layersFailed"), { id: tid });
    } finally {
      setLayering(null);
    }
  };
  /* videos: the file goes to Storage, its first frame becomes the photo (PDF / print / thumbnails) */
  const putVideo = async (src: File | string, target: string | null, at?: { x: number; y: number }) => {
    if (typeof src !== "string") {
      if (!VIDEO_TYPES.includes(src.type)) return void toast.error(t("cv.videoType"));
      if (src.size > MAX_VIDEO) return void toast.error(t("cv.videoTooBig"));
    }
    const tid = toast.loading(t("cv.videoUploading", { p: 0 }));
    try {
      const v = typeof src === "string" ? await importVideoLink(src) : await importVideoFile(src, (p) => toast.loading(t("cv.videoUploading", { p: Math.round(p * 100) }), { id: tid }));
      toast.success(v.slow ? t("cv.videoSlowStart") : t("cv.videoDone"), { id: tid, duration: v.slow ? 12000 : 3000 });
      if (!v.src) toast(t("cv.videoNoFrame"), { duration: 8000 });
      rememberVideo(deck.id, { video: v.video, src: v.src || undefined, w: v.w, h: v.h });
      const tgt = target ? cur.els.find((x) => x.id === target && x.kind === "image") : null;
      const patch = { video: v.video, src: v.src || undefined, clipIn: undefined, clipOut: undefined, coverAt: undefined };
      if (tgt) return patchEl(tgt.id, patch);
      // a new frame with the video's own proportions, centred where it was dropped
      const w = Math.round(Math.min(CANVAS_W * 0.9, v.w >= v.h ? CANVAS_W / 2 : Math.round((CANVAS_H / 2 * v.w) / v.h)));
      const h = Math.round((w * v.h) / v.w);
      add({ kind: "image", x: Math.round(Math.min(CANVAS_W - w, Math.max(0, (at?.x ?? CANVAS_W / 2) - w / 2))), y: Math.round(Math.min(CANVAS_H - h, Math.max(0, (at?.y ?? CANVAS_H / 2) - h / 2))), w, h, fit: "cover", ...patch });
    } catch (err) {
      const m = String((err as Error)?.message ?? "");
      toast.error(m === "video_too_big" ? t("cv.videoTooBig") : m === "video_type" ? t("cv.videoType") : t("cv.videoFailed"), { id: tid });
    }
  };
  /* links: a known player (Instagram post/reel/profile, YouTube, TikTok, Vimeo) plays in an image frame;
     an .mp4 is a video; any other page is asked for its video (/api/video) */
  const putLink = async (raw: string, target: string | null) => {
    let url = raw.trim();
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url)) return void putVideo(url, target);
    if (!embedOf(url)) {
      const tid = toast.loading(t("cv.linkLooking"));
      try {
        const r = await fetch(`/api/video?url=${encodeURIComponent(url)}`).then((x) => (x.ok ? x.json() : null));
        const found = r?.video as string | null | undefined;
        toast.dismiss(tid);
        if (!found) return void toast.error(t("cv.linkNoVideo"));
        if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(found)) return void putVideo(found, target);
        url = found;
      } catch {
        toast.dismiss(tid);
        return void toast.error(t("cv.linkNoVideo"));
      }
      if (!embedOf(url)) return void toast.error(t("cv.linkNoVideo"));
    }
    const kind = embedOf(url)!;
    const patch = { embed: url, video: undefined, src: embedCover(url) ?? undefined };
    const tgt = target ? cur.els.find((x) => x.id === target && x.kind === "image") : null;
    if (tgt) return patchEl(tgt.id, patch);
    // vertical frame for reels / TikTok / profiles, 16:9 for YouTube / Vimeo
    const tall = kind.tall;
    const h = tall ? 860 : 540, w = tall ? Math.round(kind.profile ? 560 : 484) : 960;
    add({ kind: "image", x: Math.round(CANVAS_W / 2 - w / 2), y: Math.round(CANVAS_H / 2 - h / 2), w, h, fit: "cover", ...patch });
    toast.success(t("cv.linkDone"));
  };
  const askLink = () => {
    const v = window.prompt(t("cv.linkPrompt"));
    if (v?.trim()) void putLink(v.trim(), selIds.length === 1 ? selIds[0] : null);
  };
  const onDrop = (e: React.DragEvent) => {
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/") || x.type.startsWith("video/"));
    if (!f) return;
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const p = { x: (e.clientX - box.left - fit.x) / fit.k, y: (e.clientY - box.top - fit.y) / fit.k };
    const hit = [...cur.els].sort((a, b) => (b.z ?? 1) - (a.z ?? 1)).find((x) => x.kind === "image" && p.x >= x.x && p.x <= x.x + x.w && p.y >= x.y && p.y <= x.y + x.h);
    if (f.type.startsWith("video/")) return void putVideo(f, hit?.id ?? null, p);
    putImage(f, hit?.id ?? null, p);
  };

  const swatches = (pick: (c: string) => void, current?: string, allowNone = false) => (
    <div className="flex flex-wrap items-center gap-1">
      {allowNone && (
        <button type="button" onClick={() => pick("")} className={cn("size-6 border border-border bg-[linear-gradient(45deg,transparent_45%,#e5322d_45%,#e5322d_55%,transparent_55%)]", !current && "outline-2 outline-foreground")} title={t("cv.none")} aria-label={t("cv.none")} />
      )}
      {colors.map((c) => (
        <button key={c} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)} className={cn("size-6 border border-border", current?.toUpperCase() === c && "outline-2 outline-offset-1 outline-foreground")} style={{ background: c }} title={c} aria-label={c} />
      ))}
      <label className="relative grid size-6 cursor-pointer place-items-center border border-dashed border-border text-xs" title={t("cv.custom")}>
        +
        <input type="color" className="absolute inset-0 opacity-0" value={current && /^#[0-9a-f]{6}$/i.test(current) ? current : "#111111"} onChange={(e) => pick(e.target.value.toUpperCase())} />
      </label>
    </div>
  );

  const k = fit.k || 0;
  return (
    <VideoModeCtx.Provider value="muted">
    <div className="flex w-full flex-col gap-2">
      {(() => {
        const tb = (
          <div className="flex flex-wrap items-center gap-1 border border-border bg-background p-1.5 text-sm">
            <Button variant="ghost" size="sm" onClick={() => add({ kind: "text", x: Math.round(CANVAS_W * 0.083), y: Math.round(CANVAS_H * 0.407), w: Math.min(1000, Math.round(CANVAS_W * 0.83)), h: 160, text: { pt: "Texto", en: "Text", nl: "Tekst" }, size: 96, weight: 600, color: "#111111", font: fonts[0] })}>
              <Type /> {t("cv.text")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => ((fileTarget.current = null), fileIn.current?.click())}>
              <ImagePlus /> {t("cv.image")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => ((fileTarget.current = null), videoIn.current?.click())} title={t("cv.videoHint")}>
              <Film /> {t("cv.video")}
            </Button>
            <Button variant="ghost" size="sm" onClick={askLink} title={t("cv.linkHint")}>
              <Link2 /> {t("cv.link")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => add({ kind: "box", x: CANVAS_W / 2 - 200, y: CANVAS_H / 2 - 200, w: 400, h: 400, bg: colors[0] })}>
              <Square /> {t("cv.box")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => add({ kind: "box", x: Math.round(CANVAS_W * 0.1875), y: CANVAS_H / 2 - 1, w: Math.round(CANVAS_W * 0.625), h: 2, bg: luma(cur.bg ?? "#111111") > 0.55 ? "#111111" : "#FFFFFF" })}>
              <Minus /> {t("cv.line")}
            </Button>
            <span className="mx-1 h-6 w-px bg-border" />
            <Button variant="ghost" size="sm" onClick={() => void pasteFromButton()} disabled={!hasClip && !navigator.clipboard?.readText} title={t("cv.pasteHint")}>
              <ClipboardPaste /> {t("cv.paste")}
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={undo} aria-label={t("cv.undo")} title={t("cv.undo")}>
              <Undo2 />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={redo} aria-label={t("cv.redo")} title={t("cv.redo")}>
              <Redo2 />
            </Button>
            {selEls.length > 0 && (
              <>
                <span className="mx-1 h-6 w-px bg-border" />
                {multi && <span className="label-xs px-1 text-muted-foreground tabular-nums">{t("cv.selected", { n: selEls.length })}</span>}
                <span className="ml-auto" />
                {([
                  ["l", AlignStartVertical, "cv.alignL"],
                  ["c", AlignCenterVertical, "cv.alignC"],
                  ["r", AlignEndVertical, "cv.alignR"],
                  ["t", AlignStartHorizontal, "cv.alignT"],
                  ["m", AlignCenterHorizontal, "cv.alignM"],
                  ["b", AlignEndHorizontal, "cv.alignB"],
                ] as const).map(([side, Icon, key]) => (
                  <Button key={side} variant="ghost" size="icon-sm" className="hidden xl:inline-flex" onClick={() => align(side)} aria-label={t(key)} title={t(key)}>
                    <Icon />
                  </Button>
                ))}
                <span className="mx-1 hidden h-6 w-px bg-border xl:block" />
                {multi && !groupedSel && (
                  <Button variant="ghost" size="icon-sm" onClick={group} aria-label={t("cv.group")} title={`${t("cv.group")} · ⌘G`}>
                    <Group />
                  </Button>
                )}
                {selEls.some((e) => e.group) && (
                  <Button variant="ghost" size="icon-sm" onClick={ungroup} aria-label={t("cv.ungroup")} title={`${t("cv.ungroup")} · ⌘⇧G`}>
                    <Ungroup />
                  </Button>
                )}
                <Button variant="ghost" size="icon-sm" onClick={() => restack(selIds, true)} aria-label={t("cv.front")} title={t("cv.front")}>
                  <ArrowUpToLine />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => restack(selIds, false)} aria-label={t("cv.back")} title={t("cv.back")}>
                  <ArrowDownToLine />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => copy()} aria-label={t("cv.copy")} title={t("cv.copy")}>
                  <Copy />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => duplicate()} aria-label={t("cv.duplicate")} title={t("cv.duplicate")}>
                  <CopyPlus />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => toggleLock()} aria-label={t("cv.lock")} title={`${t("cv.lock")} · ⌘⇧L`}>
                  {selEls.every((e) => e.lock) ? <Lock /> : <LockOpen />}
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => remove()} aria-label={t("cv.delete")} title={t("cv.delete")}>
                  <Trash2 />
                </Button>
              </>
            )}
          </div>
        );
        return bar ? createPortal(tb, bar) : tb;
      })()}

      {/* stage */}
      <div className={cn("mx-auto min-w-0", zoom <= 100 ? "w-full flex-1" : "shrink-0")} style={zoom <= 100 ? { maxWidth: `${zoom}%` } : { width: `${zoom}%` }}>
        <div
          ref={ref}
          onContextMenu={(ev) => {
            // no fundo: mantém a seleção (para agir sobre ela) e abre o menu
            if ((ev.target as HTMLElement).isContentEditable) return;
            ev.preventDefault();
            setMenu({ x: ev.clientX, y: ev.clientY });
          }}
          className="relative w-full overflow-hidden border border-border shadow-[0_20px_60px_-30px_rgba(0,0,0,0.35)] select-none"
          style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}`, ...(CANVAS_H > CANVAS_W && { maxWidth: "min(100%, 38vh)", marginInline: "auto" }) }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            if (cropping) doneCrop();
            stopEditing();
            // one click on an empty spot selects the background (colour in the dock below)
            startBand(e, e.shiftKey || e.metaKey || e.ctrlKey, undefined, true);
          }}
          onDoubleClick={(e) => {
            // double-click on the background: write right there
            if (cropping || e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains("xs-cv")) return;
            addTextAt(e);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const first = !pendingMove.current;
            pendingMove.current = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey };
            if (first)
              requestAnimationFrame(() => {
                const ev = pendingMove.current;
                pendingMove.current = null;
                if (ev) moveRef.current(ev);
              });
          }}
          onPointerUp={end}
          onPointerCancel={end}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
        >
          {k > 0 && (
            <div className="xs-cv" data-l={lang} style={{ width: CANVAS_W, height: CANVAS_H, background: cur.bg ?? "#111", ["--xs-k" as string]: k, ["--xg-bg" as string]: cur.bg ?? "#111", ...(deckKit?.applied && kitVars), transform: `translate(${fit.x}px, ${fit.y}px) scale(${k})` }}>
              {[...cur.els]
                .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
                .map((e) => {
                  const onDbl = (ev: React.MouseEvent) => {
                    ev.stopPropagation();
                    // a plain block (e.g. a white card): double-click writes on it, like on the background
                    if (e.kind === "box" && !isLine(e)) return addTextAt(ev, e);
                    // inside a group or a multiple selection, double-click picks just this element
                    setSelIds([e.id]);
                    // texto: entra na edição com o cursor onde foi o duplo clique (já em edição, o duplo clique escolhe a palavra)
                    if (e.kind === "text" && editing !== e.id) ((dblAt.current = { x: ev.clientX, y: ev.clientY }), setEditing(e.id));
                    if (e.kind === "image") e.src ? startCrop(e.id) : ((fileTarget.current = e.id), fileIn.current?.click());
                  };
                  const off = e.lock && !selIds.includes(e.id);
                  // thin lines get an invisible grab area around them (a 2 px rule is hard to hit)
                  const pad = e.kind === "box" && isLine(e) && k ? 10 / k : 0;
                  const horiz = e.w >= e.h;
                  return (
                  <Fragment key={e.id}>
                  {pad > 0 && !off && (
                    <div
                      style={{ position: "absolute", left: e.x - (horiz ? 0 : pad), top: e.y - (horiz ? pad : 0), width: e.w + (horiz ? 0 : 2 * pad), height: e.h + (horiz ? 2 * pad : 0), zIndex: e.z ?? 1, transform: e.rot ? `rotate(${e.rot}deg)` : undefined, cursor: "move" }}
                      onPointerDown={(ev) => begin(ev, e.id, "move")}
                      onDoubleClick={onDbl}
                    />
                  )}
                  <div
                    style={{ ...boxStyle(e), cursor: editing === e.id ? "text" : "move", pointerEvents: off ? "none" : undefined }}
                    onPointerDown={(ev) => begin(ev, e.id, "move")}
                    onDoubleClick={onDbl}
                    onContextMenu={(ev) => {
                      if (editing === e.id) return;
                      ev.preventDefault();
                      ev.stopPropagation();
                      if (!selIds.includes(e.id)) setSelIds(withGroup(e.id));
                      setMenu({ x: ev.clientX, y: ev.clientY });
                    }}
                  >
                    <ElBody
                      el={e}
                      lang={lang}
                      fallback={fallback}
                      editing={
                        editing === e.id ? (
                          <div
                            contentEditable
                            suppressContentEditableWarning
                            ref={(n) => {
                              editable.current = n;
                              if (n && !n.dataset.ready) {
                                n.dataset.ready = "1";
                                n.innerHTML = richToHtml(tx(e.text, lang, fallback));
                              }
                              if (n && document.activeElement !== n && !n.contains(document.activeElement)) {
                                n.focus({ preventScroll: true });
                                const at = dblAt.current;
                                dblAt.current = null;
                                // cursor onde foi o duplo clique; se não der para achar o ponto (algo por cima, zoom),
                                // fica no fim do texto — nunca com tudo selecionado, senão a primeira tecla apagava o texto.
                                // Só um texto novo ("Texto") entra todo selecionado, para ser substituído.
                                let r = at ? caretRangeAt(at.x, at.y, n) : null;
                                if (!r) {
                                  r = document.createRange();
                                  r.selectNodeContents(n);
                                  if (fresh.current !== e.id) r.collapse(false);
                                }
                                getSelection()?.removeAllRanges();
                                getSelection()?.addRange(r);
                              }
                            }}
                            onPointerDown={(ev) => (ev.stopPropagation(), resetLineSelect(ev.currentTarget))}
                            onBlur={(ev) => {
                              resetLineSelect(ev.currentTarget);
                              const v = htmlToRich(ev.currentTarget);
                              setEditing(null);
                              const isFresh = fresh.current === e.id;
                              fresh.current = null;
                              // a text made by double-click and left empty/untouched is not kept
                              if (isFresh && (!v.trim() || v === tx(e.text, lang, fallback))) return remove([e.id]);
                              if (v !== tx(e.text, lang, fallback)) patchEl(e.id, { text: setText(e.text, lang, v) });
                            }}
                            onKeyDown={(ev) => {
                              // ⌘A tudo · ⌘A + ←/→ a linha · depois ↑/↓ soma as linhas de cima/baixo
                              if (lineSelectKey(ev, ev.currentTarget)) return;
                              if (ev.key === "Escape") (ev.currentTarget as HTMLElement).blur();
                            }}
                            data-xedit=""
                            style={{ ...textStyle(e), outline: "none", minHeight: "1em", cursor: "text", userSelect: "text", WebkitUserSelect: "text" }}
                          />
                        ) : undefined
                      }
                    />
                  </div>
                  </Fragment>
                  );
                })}
              {/* the background is selected: an inner frame around the whole page */}
              {pageSel && !selEls.length && !editing && (
                <div className="pointer-events-none absolute inset-0" style={{ zIndex: 100000, boxShadow: `inset 0 0 0 ${3 / k}px #7c3aed` }}>
                  <span className="absolute bg-[#7c3aed] font-mono text-white uppercase" style={{ left: 0, top: 0, fontSize: 12 / k, padding: `${3 / k}px ${8 / k}px`, letterSpacing: "0.08em" }}>
                    {t("cv.pageBg")}
                  </span>
                </div>
              )}
              {/* selection box with handles (sizes counter-scaled so they stay the same on screen) */}
              {cropEl?.src && nat?.src === cropEl.src && (() => {
                const g = cropGeo(cropEl, nat);
                const img = (extra: React.CSSProperties) => (
                  <img src={cropEl.src} alt="" draggable={false} style={{ position: "absolute", width: g.dw, height: g.dh, maxWidth: "none", filter: imageFilter(cropEl), ...extra }} />
                );
                return (
                  <div
                    ref={cropBox}
                    className="absolute"
                    style={{ left: cropEl.x + g.left, top: cropEl.y + g.top, width: g.dw, height: g.dh, zIndex: 100002, cursor: cropDrag.current ? "grabbing" : "grab", touchAction: "none" }}
                    onPointerDown={(ev) => {
                      ev.stopPropagation();
                      const p = toPage(ev);
                      cropDrag.current = { x: p.x, y: p.y, left: g.left, top: g.top };
                      (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
                    }}
                    onPointerMove={(ev) => {
                      const d = cropDrag.current;
                      if (!d) return;
                      ev.stopPropagation();
                      const p = toPage(ev);
                      const ox = g.dw - cropEl.w;
                      const oy = g.dh - cropEl.h;
                      const left = Math.min(0, Math.max(-ox, d.left + p.x - d.x));
                      const top = Math.min(0, Math.max(-oy, d.top + p.y - d.y));
                      const px = ox > 0.5 ? (-left / ox) * 100 : 50;
                      const py = oy > 0.5 ? (-top / oy) * 100 : 50;
                      setCrop({ pos: `${px.toFixed(1)}% ${py.toFixed(1)}%` });
                    }}
                    onPointerUp={(ev) => (ev.stopPropagation(), (cropDrag.current = null))}
                    onPointerCancel={() => (cropDrag.current = null)}
                    onDoubleClick={(ev) => (ev.stopPropagation(), doneCrop())}
                  >
                    {/* the whole photo, dimmed outside the frame */}
                    {img({ left: 0, top: 0, opacity: 0.4 })}
                    <div className="absolute overflow-hidden" style={{ left: -g.left, top: -g.top, width: cropEl.w, height: cropEl.h, outline: `${2 / k}px solid #7c3aed` }}>
                      {img({ left: g.left, top: g.top })}
                    </div>
                    <div className="pointer-events-none absolute inset-0" style={{ outline: `${1 / k}px dashed rgba(255,255,255,0.7)` }} />
                    {/* corner handles: drag out to enlarge the photo, in to shrink it (the focus point stays) */}
                    {(["nw", "ne", "se", "sw"] as const).map((c) => {
                      const s = 16 / k;
                      return (
                        <div
                          key={c}
                          className="absolute rounded-full border bg-white"
                          title={t("cv.cropZoom")}
                          style={{ width: s, height: s, borderWidth: 2 / k, borderColor: "#7c3aed", left: (c[1] === "w" ? 0 : g.dw) - s / 2, top: (c[0] === "n" ? 0 : g.dh) - s / 2, cursor: c === "nw" || c === "se" ? "nwse-resize" : "nesw-resize", touchAction: "none" }}
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            const p = toPage(ev);
                            const cx = cropEl.x + cropEl.w / 2;
                            const cy = cropEl.y + cropEl.h / 2;
                            cropZoomDrag.current = { cx, cy, d0: Math.max(1, Math.hypot(p.x - cx, p.y - cy)), z0: cropEl.crop ?? 1 };
                            (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
                          }}
                          onPointerMove={(ev) => {
                            const d = cropZoomDrag.current;
                            if (!d) return;
                            ev.stopPropagation();
                            const p = toPage(ev);
                            zoomCrop((d.z0 * Math.hypot(p.x - d.cx, p.y - d.cy)) / d.d0);
                          }}
                          onPointerUp={(ev) => (ev.stopPropagation(), (cropZoomDrag.current = null))}
                          onPointerCancel={() => (cropZoomDrag.current = null)}
                        />
                      );
                    })}
                  </div>
                );
              })()}
              {el && editing !== el.id && cropping !== el.id && (
                <div className="pointer-events-none absolute" style={{ left: el.x, top: el.y, width: el.w, height: el.h, zIndex: 100000, outline: `${2 / k}px solid #7c3aed` }}>
                  {!el.lock &&
                    HANDLES.map((h) => {
                      const s = 14 / k;
                      const left = h.includes("w") ? -s / 2 : h.includes("e") ? el.w - s / 2 : el.w / 2 - s / 2;
                      const top = h.includes("n") ? -s / 2 : h.includes("s") ? el.h - s / 2 : el.h / 2 - s / 2;
                      return (
                        <span
                          key={h}
                          onPointerDown={(ev) => begin(ev, el.id, h)}
                          className="pointer-events-auto absolute bg-white"
                          style={{ left, top, width: s, height: s, border: `${2 / k}px solid #7c3aed`, cursor: `${h}-resize` }}
                        />
                      );
                    })}
                </div>
              )}
              {multi && (
                <>
                  {selEls.map((s) => (
                    <div key={s.id} className="pointer-events-none absolute" style={{ left: s.x, top: s.y, width: s.w, height: s.h, zIndex: 100000, outline: `${1.5 / k}px solid #7c3aed`, opacity: s.lock ? 0.5 : 1 }} />
                  ))}
                  {(() => {
                    const b = bbox(selEls);
                    return <div className="pointer-events-none absolute" style={{ left: b.x, top: b.y, width: b.w, height: b.h, zIndex: 100000, outline: `${(groupedSel ? 2 : 1) / k}px ${groupedSel ? "solid" : "dashed"} #7c3aed`, outlineOffset: 6 / k }} />;
                  })()}
                </>
              )}
              {/* linhas sugestivas: do item até quem está alinhado com ele (bordas e centros) */}
              {guides.v && <div className="pointer-events-none absolute" style={{ left: guides.v.at - 0.5 / k, top: guides.v.from, height: Math.max(1, guides.v.to - guides.v.from), width: 1 / k, background: "#ff2d87", zIndex: 100001 }} />}
              {guides.marks?.map((m, i) => {
                const c = m.hot ? "#ff2d87" : "#8b5cf6";
                const len = Math.max(1, m.b - m.a);
                const line = m.vert ? { left: m.at - 0.5 / k, top: m.a, width: 1 / k, height: len } : { top: m.at - 0.5 / k, left: m.a, height: 1 / k, width: len };
                const cap = (p: number) => (m.vert ? { left: m.at - 5 / k, top: p - 0.5 / k, width: 10 / k, height: 1 / k } : { top: m.at - 5 / k, left: p - 0.5 / k, height: 10 / k, width: 1 / k });
                return (
                  <Fragment key={"gm" + i}>
                    <div className="pointer-events-none absolute" style={{ ...line, background: c, zIndex: 100001 }} />
                    <div className="pointer-events-none absolute" style={{ ...cap(m.a), background: c, zIndex: 100001 }} />
                    <div className="pointer-events-none absolute" style={{ ...cap(m.b), background: c, zIndex: 100001 }} />
                    <div
                      className="pointer-events-none absolute whitespace-nowrap font-semibold text-white"
                      style={{ left: m.vert ? m.at + 6 / k : m.a + len / 2, top: m.vert ? m.a + len / 2 : m.at + 6 / k, transform: m.vert ? "translateY(-50%)" : "translateX(-50%)", fontSize: 11 / k, lineHeight: 1, padding: `${3 / k}px ${5 / k}px`, borderRadius: 4 / k, background: c, zIndex: 100002 }}
                    >
                      {m.label}
                    </div>
                  </Fragment>
                );
              })}
              {guides.h && <div className="pointer-events-none absolute" style={{ top: guides.h.at - 0.5 / k, left: guides.h.from, width: Math.max(1, guides.h.to - guides.h.from), height: 1 / k, background: "#ff2d87", zIndex: 100001 }} />}
            </div>
          )}
        </div>
      </div>
      {menu &&
        createPortal(
          <CanvasMenu
            at={menu}
            onClose={() => setMenu(null)}
            items={[
              ...(selEls.length
                ? [
                    { label: t("cv.copy"), keys: "⌘C", run: () => copy() },
                    { label: t("cv.cut"), keys: "⌘X", run: () => copy(selIds, true) },
                  ]
                : []),
              { label: t("cv.paste"), keys: "⌘V", run: () => void pasteFromButton() },
              ...(selEls.length
                ? [
                    { label: t("cv.duplicate"), keys: "⌘D", run: () => duplicate() },
                    "-" as const,
                    ...(multi && !groupedSel ? [{ label: t("cv.group"), keys: "⌘G", run: group }] : []),
                    ...(selEls.some((e) => e.group) ? [{ label: t("cv.ungroup"), keys: "⇧⌘G", run: ungroup }] : []),
                    { label: selEls.every((e) => e.lock) ? t("cv.unlock") : t("cv.lock"), keys: "⇧⌘L", run: () => toggleLock() },
                    "-" as const,
                    { label: t("cv.front"), run: () => restack(selIds, true) },
                    { label: t("cv.back"), run: () => restack(selIds, false) },
                    ...(multi
                      ? [
                          "-" as const,
                          { label: t("cv.alignL"), run: () => align("l") },
                          { label: t("cv.alignC"), run: () => align("c") },
                          { label: t("cv.alignR"), run: () => align("r") },
                          { label: t("cv.alignT"), run: () => align("t") },
                          { label: t("cv.alignM"), run: () => align("m") },
                          { label: t("cv.alignB"), run: () => align("b") },
                        ]
                      : []),
                  ]
                : []),
              "-" as const,
              { label: t("cv.selectAll"), keys: "⌘A", run: () => setSelIds(cur.els.map((x) => x.id)) },
              ...(selEls.length ? ["-" as const, { label: t("cv.delete"), keys: "⌫", run: () => remove(), danger: true }] : []),
            ]}
          />,
          document.body,
        )}
      {band && createPortal(<div className="pointer-events-none fixed z-[200] border border-[#7c3aed] bg-[#7c3aed]/10" style={{ left: band.l, top: band.t, width: band.w, height: band.h }} />, document.body)}
      {(() => {
        const dockBody = (
          <div className="bg-background text-foreground">
            {/* top line: what is selected + the main type controls, like the specimen header */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-foreground pb-3">
              <span className="label-xs max-w-48 truncate">{multi ? t("cv.selected", { n: selEls.length }) : el ? layerName(el) : t("dock.page")}</span>
              {!el && !multi && <span className="text-xs text-muted-foreground">{t("dock.dblText")}</span>}
              {tEl && (
                <>
                  <DockSelect
                    label={t("cv.font")}
                    value={tEl.fontRole ? `role:${tEl.fontRole}` : (tEl.font ?? "")}
                    onChange={pickFontSel}
                    options={tEl.font || tEl.fontRole ? fontOptions(tEl) : [{ v: "", label: t("cv.font") }, ...fontOptions(tEl)]}
                  />
                  <DockSelect
                    label={t("dock.weight")}
                    value={String(tEl.weight ?? 500)}
                    onChange={(v) => patchSel(() => ({ weight: Number(v) }), tIds)}
                    options={WEIGHTS.map(([w, n]) => ({ v: String(w), label: n }))}
                  />
                  <DockSize value={tEl.size ?? 48} onLive={(v) => liveFn(tIds, sizeTo(v))} onCommit={settle} onSet={(v) => patchSel(sizeTo(v), tIds)} />
                  <DockSlider className="max-w-60" label={t("dock.leading")} value={tEl.lh ?? 1.1} min={0.6} max={2.4} format={(v) => v.toFixed(2)} onLive={(v) => live(tIds, { lh: v })} onCommit={settle} />
                  {/* espaço entre as letras e entre as palavras (em): negativo aproxima, positivo afasta */}
                  <DockSlider className="max-w-60" label={t("dock.tracking")} value={tEl.tracking ?? 0} min={-0.1} max={0.5} step={0.005} format={(v) => v.toFixed(3)} onLive={(v) => live(tIds, { tracking: Math.abs(v) < 0.001 ? undefined : v })} onCommit={settle} />
                  <DockSlider className="max-w-60" label={t("dock.wordSpacing")} value={tEl.ws ?? 0} min={-0.3} max={1.5} step={0.01} format={(v) => v.toFixed(2)} onLive={(v) => live(tIds, { ws: Math.abs(v) < 0.005 ? undefined : v })} onCommit={settle} />
                </>
              )}
              <span className="ml-auto flex items-center gap-5 text-xs">
                <button type="button" onClick={() => setDockOpen(!dockOpen)} className="flex items-center gap-1 font-medium">
                  {dockOpen ? t("dock.hide") : t("dock.show")} <ChevronUp className={cn("size-3.5 transition-transform", !dockOpen && "rotate-180")} />
                </button>
                <span className="label-xs text-muted-foreground">
                  {cur.els.length} {t("cv.layers")}
                </span>
              </span>
            </div>
            {dockOpen && (
              <div>
                {tEl && (
                  <DockRow
                    id="text"
                    label={multi ? `${t("cv.text")} · ${tIds.length}` : t("cv.text")}
                    aside={
                      <>
                        {!multi && <DockAction onClick={applyTextAll} title={t("dock.applyAllHint")}>{t("dock.applyAll")}</DockAction>}
                        <DockAction onClick={() => patchSel(() => ({ tracking: undefined, ws: undefined, lh: undefined, italic: undefined, upper: undefined, stroke: undefined, weight: undefined, align: undefined }), tIds)}>{t("dock.resetAll")}</DockAction>
                      </>
                    }
                    more={
                      <>
                        <span className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground">{t("cv.bgColor")}</span>
                          {swatches((c) => patchSel(() => ({ bg: c || undefined }), tIds), tEl.bg, true)}
                        </span>
                      </>
                    }
                  >
                    <DockPick
                      label={t("cv.align")}
                      value={tEl.align ?? "left"}
                      onPick={(v) => patchSel(() => ({ align: v === "left" ? undefined : v }), tIds)}
                      options={[
                        { v: "left", label: <AlignLeft />, title: t("cv.textLeft") },
                        { v: "center", label: <AlignCenter />, title: t("cv.textCenter") },
                        { v: "right", label: <AlignRight />, title: t("cv.textRight") },
                        { v: "justify", label: <AlignJustify />, title: t("cv.textJustify") },
                      ]}
                    />
                    <DockSep />
                    <DockPick label={t("cv.upper")} value={tEl.upper ? "up" : "no"} onPick={(v) => patchSel(() => ({ upper: v === "up" || undefined }), tIds)} options={[{ v: "no", label: t("dock.normal") }, { v: "up", label: t("dock.caps") }]} />
                    <DockSep />
                    <DockToggles
                      items={[
                        { label: t("cv.italic"), on: !!tEl.italic, onClick: () => patchSel(() => ({ italic: !tEl.italic || undefined }), tIds) },
                        { label: t("cv.outline"), on: !!tEl.stroke, onClick: () => patchSel(() => ({ stroke: !tEl.stroke || undefined }), tIds) },
                      ]}
                    />
                  </DockRow>
                )}

                {el?.kind === "image" && el.embed && (
                  <DockRow
                    id="embed"
                    label={t("cv.link")}
                    aside={
                      <>
                        <DockAction onClick={askLink}>{t("cv.videoReplace")}</DockAction>
                        <DockAction onClick={() => patchEl(el.id, { embed: undefined })}>{t("cv.videoRemove")}</DockAction>
                      </>
                    }
                  >
                    <a href={el.embed} target="_blank" rel="noreferrer" className="max-w-[260px] truncate text-xs text-muted-foreground underline">{el.embed}</a>
                  </DockRow>
                )}

                {el?.kind === "image" && el.video && (
                  <DockRow
                    id="video"
                    label={t("cv.video")}
                    aside={
                      <>
                        <DockAction onClick={() => ((fileTarget.current = el.id), videoIn.current?.click())}>{t("cv.videoReplace")}</DockAction>
                        <DockAction onClick={() => patchEl(el.id, { video: undefined, audio: undefined, loop: undefined, clipIn: undefined, clipOut: undefined, coverAt: undefined })}>{t("cv.videoRemove")}</DockAction>
                      </>
                    }
                    more={<span className="text-xs text-muted-foreground">{t("cv.videoHint")}</span>}
                  >
                    <DockPick value={el.audio ? "on" : "off"} onPick={(v) => patchEl(el.id, { audio: v === "on" || undefined })} options={[{ v: "off", label: t("cv.videoMute") }, { v: "on", label: t("cv.videoSound") }]} />
                    <DockSep />
                    <DockPick value={el.loop === false ? "once" : "loop"} onPick={(v) => patchEl(el.id, { loop: v === "once" ? false : undefined })} options={[{ v: "loop", label: t("cv.videoLoop") }, { v: "once", label: t("cv.videoOnce") }]} />
                  </DockRow>
                )}

                {el?.kind === "image" && el.video && (
                  <DockRow id="videotrim" label={t("cv.trim")}>
                    <VideoTrim el={el} onPatch={(p) => patchEl(el.id, p)} />
                  </DockRow>
                )}

                {el?.kind === "image" && (
                  <DockRow
                    id="image"
                    label={t("cv.image")}
                    aside={
                      <>
                        <DockAction onClick={() => ((fileTarget.current = el.id), fileIn.current?.click())}>{el.video ? t("cv.replaceFrame") : t("cv.replace")}</DockAction>
                        {!el.video && <DockAction onClick={() => ((fileTarget.current = el.id), videoIn.current?.click())}>{t("cv.videoAddToImage")}</DockAction>}
                        <DockAction onClick={() => (cropping === el.id ? doneCrop() : startCrop(el.id))} disabled={!el.src}>{cropping === el.id ? t("cv.cropDone") : t("cv.crop")}</DockAction>
                        {!el.video && !el.embed && (
                          <>
                            <DockAction onClick={() => void splitSubject(el.id)} disabled={!el.src || !!layering}>{layering === el.id ? t("cv.layersWorking") : t("cv.layersSplit")}</DockAction>
                            <DockAction onClick={() => void textLayers(el.id)} disabled={!el.src || !!layering}>{t("cv.layersText")}</DockAction>
                          </>
                        )}
                      </>
                    }
                    more={
                      <>
                        <DockSlider
                          className="max-w-72"
                          label={t("cv.cropZoom")}
                          value={el.crop ?? 1}
                          min={1}
                          max={4}
                          format={(v) => `${Math.round(v * 100)}%`}
                          onLive={(v) => (cropping === el.id ? zoomCrop(v) : live(el.id, { crop: v, fit: "cover" }))}
                          onCommit={() => cropping !== el.id && settle()}
                        />
                        <span className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground">{t("cv.framing")}</span>
                          <span className="grid grid-cols-3 gap-px border border-border bg-border">
                            {["0% 0%", "50% 0%", "100% 0%", "0% 50%", "50% 50%", "100% 50%", "0% 100%", "50% 100%", "100% 100%"].map((p) => (
                              <button key={p} type="button" onClick={() => patchEl(el.id, { pos: p, fit: "cover" })} className={cn("size-4 bg-background", (el.pos ?? "50% 50%") === p && "bg-foreground")} aria-label={p} title={p} />
                            ))}
                          </span>
                        </span>
                        {cropping === el.id && <span className="text-xs text-muted-foreground">{t("cv.cropHint")}</span>}
                      </>
                    }
                  >
                    <DockPick value={el.gray ? "gray" : "color"} onPick={(v) => patchEl(el.id, { gray: v === "gray" || undefined })} options={[{ v: "color", label: t("cv.color") }, { v: "gray", label: t("cv.gray") }]} />
                    <DockSep />
                    <DockPick value={el.fit === "contain" ? "contain" : "cover"} onPick={(v) => patchEl(el.id, { fit: v })} options={[{ v: "cover", label: t("cv.fill") }, { v: "contain", label: t("cv.fitIn") }]} />
                  </DockRow>
                )}

                {el?.kind === "image" && (
                  <DockRow
                    id="adjust"
                    label={t("dock.adjust")}
                    aside={<DockAction onClick={() => patchEl(el.id, { gray: undefined, bri: undefined, con: undefined, sat: undefined, blur: undefined })}>{t("dock.resetAll")}</DockAction>}
                    more={<DockSlider className="max-w-72" label={t("cv.blur")} value={el.blur ?? 0} min={0} max={30} step={1} format={(v) => `${v}px`} onLive={(v) => live(el.id, { blur: v || undefined })} onCommit={settle} />}
                  >
                    {([
                      ["bri", t("cv.brightness")],
                      ["con", t("cv.contrast")],
                      ["sat", t("cv.saturation")],
                    ] as const).map(([key, label]) => (
                      <DockSlider key={key} label={label} value={el[key] ?? 1} min={0} max={2} format={(v) => v.toFixed(1)} onLive={(v) => live(el.id, { [key]: v === 1 ? undefined : v })} onCommit={settle} />
                    ))}
                  </DockRow>
                )}

                {lEl && (
                  <DockRow id="line" label={multi ? `${t("cv.line")} · ${lIds.length}` : t("cv.line")}>
                    <DockSlider
                      className="max-w-80"
                      label={t("dock.thickness")}
                      value={lineW(lEl)}
                      min={lEl.kind === "box" ? 1 : 0.25}
                      max={lEl.kind === "box" ? 60 : 24}
                      step={lEl.kind === "box" ? 1 : 0.25}
                      format={(v) => `${v}px`}
                      onLive={(v) => liveFn(lIds, (e) => withLineW(e, v))}
                      onCommit={settle}
                    />
                    <DockSep />
                    <DockPick
                      label={t("dock.thickness")}
                      value={String(lineW(lEl))}
                      onPick={(v) => patchSel((e) => withLineW(e, Number(v)), lIds)}
                      options={(lEl.kind === "box" ? [1, 2, 4, 8, 16] : [0.5, 1, 2, 4, 8]).map((n) => ({ v: String(n), label: String(n) }))}
                    />
                  </DockRow>
                )}

                {el && (
                  <DockRow
                    id="measures"
                    label={t("dock.measures")}
                    more={
                      <>
                        {(["x", "y", "w", "h"] as const).map((key) => (
                          <label key={key} className="flex items-center gap-2 text-xs">
                            <span className="uppercase text-muted-foreground">{key}</span>
                            <input
                              type="number"
                              value={Math.round(el[key])}
                              onChange={(ev) => Number.isFinite(+ev.target.value) && patchEl(el.id, { [key]: key === "w" || key === "h" ? Math.max(1, +ev.target.value) : +ev.target.value })}
                              className="h-7 w-20 border border-border bg-background px-1 text-center tabular-nums"
                              aria-label={key}
                              disabled={el.lock}
                            />
                          </label>
                        ))}
                      </>
                    }
                  >
                    <DockSlider label={t("cv.opacity")} value={el.opacity ?? 1} min={0} max={1} format={(v) => `${Math.round(v * 100)}%`} onLive={(v) => live(el.id, { opacity: v >= 1 ? undefined : v })} onCommit={settle} />
                    <DockSlider label={t("dock.rotation")} value={el.rot ?? 0} min={-180} max={180} step={1} format={(v) => `${v}°`} onLive={(v) => live(el.id, { rot: v || undefined })} onCommit={settle} />
                    <DockSep />
                    <DockSlider label={t("dock.radius")} value={Math.min(el.radius ?? 0, maxRadius(el))} min={0} max={maxRadius(el)} step={1} format={(v) => `${v}px`} onLive={(v) => live(el.id, { radius: v || undefined })} onCommit={settle} />
                    <DockPick
                      label={t("dock.radius")}
                      value={radiusPreset(el)}
                      onPick={(v) => patchSel((e) => withRadius(e, v), [el.id])}
                      options={RADIUS_PRESETS.map((v) => ({ v, label: t(`dock.radius.${v}`) }))}
                    />
                  </DockRow>
                )}

                {multi && (
                  <DockRow id="measures" label={t("dock.measures")}>
                    <DockSlider
                      label={t("cv.opacity")}
                      value={selEls[0].opacity ?? 1}
                      min={0}
                      max={1}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onLive={(v) => live(selIds, { opacity: v >= 1 ? undefined : v })}
                      onCommit={settle}
                    />
                    <DockSep />
                    <DockSlider
                      label={t("dock.radius")}
                      value={Math.min(selEls[0].radius ?? 0, Math.max(...selEls.map(maxRadius)))}
                      min={0}
                      max={Math.max(...selEls.map(maxRadius))}
                      step={1}
                      format={(v) => `${v}px`}
                      onLive={(v) => liveFn(selIds, (e) => ({ ...e, radius: Math.min(v, maxRadius(e)) || undefined }))}
                      onCommit={settle}
                    />
                    <DockPick
                      label={t("dock.radius")}
                      value={selEls.every((e) => radiusPreset(e) === radiusPreset(selEls[0])) ? radiusPreset(selEls[0]) : undefined}
                      onPick={(v) => patchSel((e) => withRadius(e, v), selIds)}
                      options={RADIUS_PRESETS.map((v) => ({ v, label: t(`dock.radius.${v}`) }))}
                    />
                  </DockRow>
                )}

                {(el || multi) && (
                  <DockRow id="border" label={t("dock.border")}>
                    <DockSlider
                      label={t("dock.thickness")}
                      value={(el ?? selEls[0]).border ?? 0}
                      min={0}
                      max={40}
                      step={1}
                      format={(v) => `${v}px`}
                      onLive={(v) => live(el ? el.id : selIds, { border: v || undefined })}
                      onCommit={settle}
                    />
                    <DockPick
                      label={t("dock.thickness")}
                      value={(el ?? selEls[0]).border ?? 0}
                      onPick={(v) => patchSel(() => ({ border: v || undefined }), el ? [el.id] : selIds)}
                      options={[0, 1, 2, 4, 8, 16].map((n) => ({ v: n, label: n === 0 ? t("cv.none") : String(n) }))}
                    />
                    <DockSep />
                    <span className="flex items-center gap-3 text-xs">
                      <span className="text-muted-foreground">{t("dock.borderColor")}</span>
                      {swatches((c) => patchSel(() => ({ borderColor: c || undefined, border: (el ?? selEls[0]).border || 2 }), el ? [el.id] : selIds), (el ?? selEls[0]).borderColor)}
                    </span>
                  </DockRow>
                )}

                <DockRow
                  id="color"
                  label={t("cv.color")}
                  aside={
                    <DockSelect
                      label={t("cv.kit")}
                      value={kitId}
                      onChange={setKitId}
                      options={[{ v: "", label: t("cv.kitDeck") }, ...kits.map((k) => ({ v: k.id, label: k.title }))]}
                    />
                  }
                  more={
                    el && el.kind !== "box" && el.kind !== "text" ? (
                      <span className="flex items-center gap-2 text-xs">
                        <span className="text-muted-foreground">{t("cv.bgColor")}</span>
                        {swatches((c) => patchEl(el.id, { bg: c || undefined }), el.bg, true)}
                      </span>
                    ) : undefined
                  }
                >
                  {multi ? (
                    <span className="flex items-center gap-3 text-xs">
                      <span className="text-muted-foreground">{t("cv.selected", { n: selEls.length })}</span>
                      {swatches(paintSel, undefined, true)}
                    </span>
                  ) : !el ? (
                    <span className="flex items-center gap-3 text-xs">
                      <span className="text-muted-foreground">{t("cv.pageBg")}</span>
                      {swatches((c) => commit({ ...cur, bg: c || "#111111" }), cur.bg)}
                    </span>
                  ) : el.kind === "image" ? (
                    <span className="flex items-center gap-3 text-xs">
                      <span className="text-muted-foreground">{t("cv.bgColor")}</span>
                      {swatches((c) => patchEl(el.id, { bg: c || undefined }), el.bg, true)}
                    </span>
                  ) : (
                    <span className="flex items-center gap-3 text-xs">
                      <span className="text-muted-foreground">{el.kind === "html" ? t("cv.drawColor") : el.kind === "box" ? t("cv.fillColor") : editing === el.id ? t("cv.textColorPart") : t("cv.textColor")}</span>
                      {swatches((c) => {
                        if (el.kind === "text" && editing === el.id && c && colorRun(c)) return;
                        patchEl(el.id, el.kind === "box" ? { bg: c || undefined } : { color: c || undefined });
                      }, el.kind === "box" ? el.bg : el.color)}
                    </span>
                  )}
                </DockRow>

                {/* layers: every element, top first, to reach anything that is covered or locked */}
                <DockRow
                  id="layers"
                  label={t("cv.layers")}
                  more={
                    <div className="w-full">
                      <ul className="max-h-56 overflow-y-auto border-y border-border">
                        {[...cur.els]
                          .sort((a, b) => (b.z ?? 1) - (a.z ?? 1))
                          .map((e, i, arr) => (
                            <li key={e.id} className={cn("flex items-center gap-2 border-b border-border px-2 py-1 text-xs last:border-b-0", selIds.includes(e.id) && "bg-accent")}>
                              <button
                                type="button"
                                onClick={(ev) => {
                                  stopEditing();
                                  if (ev.shiftKey || ev.metaKey || ev.ctrlKey) setSelIds((s) => (s.includes(e.id) ? s.filter((x) => x !== e.id) : [...s, e.id]));
                                  else setSelIds([e.id]);
                                }} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left">
                                <span className="grid size-7 shrink-0 place-items-center overflow-hidden border border-border" style={{ background: e.kind === "box" ? e.bg : e.kind === "text" ? (e.bg ?? cur.bg) : undefined }}>
                                  {e.kind === "image" && e.src ? <img src={e.src} alt="" className="size-full object-cover" /> : e.kind === "text" ? <span style={{ color: e.color, fontFamily: e.font }}>Aa</span> : e.kind === "html" ? <span className="text-muted-foreground">◇</span> : null}
                                </span>
                                <span className={cn("truncate", e.lock && "text-muted-foreground")}>{layerName(e)}</span>
                                {e.group && <Group className="size-3 shrink-0 text-muted-foreground" aria-label={t("cv.group")} />}
                                {e.opacity != null && <span className="text-muted-foreground tabular-nums">{Math.round(e.opacity * 100)}%</span>}
                              </button>
                              <Button variant="ghost" size="icon-sm" onClick={() => step(e.id, 1)} disabled={i === 0} aria-label={t("cv.up")} title={t("cv.up")}>
                                <ArrowUp />
                              </Button>
                              <Button variant="ghost" size="icon-sm" onClick={() => step(e.id, -1)} disabled={i === arr.length - 1} aria-label={t("cv.down")} title={t("cv.down")}>
                                <ArrowDown />
                              </Button>
                              <Button variant="ghost" size="icon-sm" onClick={() => patchEl(e.id, { lock: !e.lock })} aria-label={t("cv.lock")} title={t("cv.lock")}>
                                {e.lock ? <Lock /> : <LockOpen />}
                              </Button>
                            </li>
                          ))}
                      </ul>
                      <p className="label-xs mt-2 text-muted-foreground">{t("cv.hint")}</p>
                    </div>
                  }
                >
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Layers className="size-4" /> {cur.els.length} · {multi ? t("cv.selected", { n: selEls.length }) : el ? layerName(el) : t("dock.nothingSelected")}
                  </span>
                </DockRow>
              </div>
            )}
          </div>
        );
        return dock ? createPortal(dockBody, dock) : <div className="border-t border-foreground pt-3">{dockBody}</div>;
      })()}

      <input
        ref={videoIn}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) putVideo(f, fileTarget.current);
          e.target.value = "";
        }}
      />
      <input
        ref={fileIn}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) putImage(f, fileTarget.current);
          e.target.value = "";
        }}
      />
    </div>
    </VideoModeCtx.Provider>
  );
}
