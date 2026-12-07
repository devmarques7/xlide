import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, ChevronUp, Layers, ClipboardPaste, Copy, CopyPlus, ImagePlus, Lock, LockOpen, Redo2, Square, Trash2, Type, Undo2,
} from "lucide-react";
import { type PointerEvent as RPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/lib/images";
import { usePrefs } from "@/lib/prefs";
import { supabase } from "@/lib/supabase";
import { FONT_ROLES, tx, type CanvasEl, type DeckIdentity, type FontRole, type Locale, type LText, type Presentation, type SlideCanvas } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import { boxStyle, CANVAS_H, CANVAS_W, canvasFonts, ElBody, htmlToRich, imageFilter, richToHtml, textStyle, useCanvasFit } from "@/slides/canvas";
import { loadFont } from "@/slides/fonts";
import { DockAction, DockPick, DockRow, DockSelect, DockSep, DockSize, DockSlider, DockToggles } from "./edit-dock";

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
type Drag = { mode: "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"; id: string; px: number; py: number; start: CanvasEl };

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

const HANDLES: Drag["mode"][] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const SNAP = 10;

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

const setText = (v: LText | undefined, lang: Locale, text: string): LText => (v == null || typeof v === "string" ? { pt: v ?? "", en: v ?? "", nl: v ?? "", [lang]: text } : { ...v, [lang]: text });

export function CanvasEditor({
  deck, canvas, lang, fallback, onChange, onPrev, onNext, zoom, dock, kit: deckKit,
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
  kit?: DeckKit;
}) {
  const { t } = usePrefs();
  const [ref, fit] = useCanvasFit<HTMLDivElement>();
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<SlideCanvas | null>(null);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const drag = useRef<Drag | null>(null);
  const pasteKey = useRef(0);
  const past = useRef<SlideCanvas[]>([]);
  const future = useRef<SlideCanvas[]>([]);
  const fileIn = useRef<HTMLInputElement>(null);
  const fileTarget = useRef<string | null>(null);
  const editable = useRef<HTMLDivElement | null>(null);
  const [hasClip, setHasClip] = useState(() => readClip().length > 0);
  const kits = useKits();
  const [kitId, setKitId] = useState<string>("");
  const cur = draft ?? canvas;
  const el = cur.els.find((e) => e.id === sel) ?? null;
  // Reposition mode (double-click a photo): the whole photo shows, drag it to the focus point, wheel/slider zooms.
  const [cropping, setCropping] = useState<string | null>(null);
  const cropEl = cropping ? (cur.els.find((e) => e.id === cropping) ?? null) : null;
  const [nat, setNat] = useState<{ src: string; w: number; h: number } | null>(null);
  const cropDrag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const cropBox = useRef<HTMLDivElement | null>(null);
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
  const pickFont = (e: CanvasEl, v: string) =>
    v.startsWith("role:") ? patchEl(e.id, { fontRole: v.slice(5) as FontRole, font: kf[v.slice(5) as FontRole] ?? e.font }) : patchEl(e.id, { font: v || undefined, fontRole: undefined });

  const commit = (next: SlideCanvas) => {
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
  const remove = (id: string) => {
    commit({ ...cur, els: cur.els.filter((e) => e.id !== id) });
    setSel(null);
  };
  const duplicate = (id: string) => {
    const e = cur.els.find((x) => x.id === id);
    if (e) add({ ...structuredClone(e), x: e.x + 30, y: e.y + 30 });
  };
  const copy = (id: string, cut = false) => {
    const e = cur.els.find((x) => x.id === id);
    if (!e) return;
    writeClip([structuredClone(e)]);
    setHasClip(true);
    toast(t("cv.copied"));
    if (cut) remove(id);
  };
  const paste = (els = readClip()) => {
    if (!els.length) return;
    let z = Math.max(1, ...cur.els.map((x) => x.z ?? 1));
    const taken = (e: CanvasEl) => cur.els.some((x) => x.x === e.x && x.y === e.y);
    const added = els.map((e) => {
      const n = { ...structuredClone(e), id: uid("e_"), z: ++z, lock: false };
      while (taken(n)) ((n.x += 24), (n.y += 24));
      return n;
    });
    commit({ ...cur, els: [...cur.els, ...added] });
    setSel(added[added.length - 1].id);
  };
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
  const restack = (id: string, top: boolean) => {
    const zs = cur.els.map((x) => x.z ?? 1);
    patchEl(id, { z: top ? Math.max(...zs) + 1 : Math.min(...zs) - 1 });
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
    e.kind === "text" ? (tx(e.text, lang, fallback).replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "").slice(0, 40) || t("cv.text")) : e.kind === "image" ? t("cv.image") : e.kind === "box" ? t("cv.box") : t("cv.drawing");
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
  const live = (id: string, patch: Partial<CanvasEl>) => setDraft({ ...cur, els: cur.els.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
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
  const begin = (e: RPointerEvent, id: string, mode: Drag["mode"]) => {
    const target = cur.els.find((x) => x.id === id);
    if (!target || editing === id) return;
    e.stopPropagation();
    // ⌘/Alt + click: select the next layer below, even if it is covered
    if (mode === "move" && (e.altKey || e.metaKey)) {
      const stack = stackAt(e.clientX, e.clientY);
      const i = stack.findIndex((x) => x.id === sel);
      setSel((stack[i + 1] ?? stack[0])?.id ?? null);
      return;
    }
    setSel(id);
    if (target.lock) return;
    const p = toPage(e);
    drag.current = { mode, id, px: p.x, py: p.y, start: { ...target } };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const moveTo = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toPage(e);
    const dx = p.x - d.px;
    const dy = p.y - d.py;
    const s = d.start;
    let { x, y, w, h } = s;
    const g: { x?: number; y?: number } = {};
    if (d.mode === "move") {
      x = s.x + dx;
      y = s.y + dy;
      const xs = [[x, 0], [x + w / 2, w / 2], [x + w, w]] as const;
      for (const [edge, off] of xs) for (const target of [0, CANVAS_W / 2, CANVAS_W, 48, CANVAS_W - 48]) if (Math.abs(edge - target) < SNAP) ((x = target - off), (g.x = target));
      const ys = [[y, 0], [y + h / 2, h / 2], [y + h, h]] as const;
      for (const [edge, off] of ys) for (const target of [0, CANVAS_H / 2, CANVAS_H, 64]) if (Math.abs(edge - target) < SNAP) ((y = target - off), (g.y = target));
    } else {
      const keep = e.shiftKey || s.kind === "image";
      if (d.mode.includes("e")) w = Math.max(20, s.w + dx);
      if (d.mode.includes("s")) h = Math.max(20, s.h + dy);
      if (d.mode.includes("w")) ((w = Math.max(20, s.w - dx)), (x = s.x + s.w - w));
      if (d.mode.includes("n")) ((h = Math.max(20, s.h - dy)), (y = s.y + s.h - h));
      if (keep && d.mode.length === 2) {
        const r = s.w / s.h;
        if (w / h > r) w = h * r;
        else h = w / r;
        if (d.mode.includes("w")) x = s.x + s.w - w;
        if (d.mode.includes("n")) y = s.y + s.h - h;
      }
    }
    setGuides(g);
    setDraft({ ...canvas, els: canvas.els.map((el) => (el.id === d.id ? { ...el, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : el)) });
  };
  const end = () => {
    if (drag.current && draft) commit(draft);
    drag.current = null;
    setGuides({});
  };

  /* keyboard: delete, nudge, undo, duplicate; with nothing selected ← → change slide */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement;
      if (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) return;
      if (cropping) {
        if (e.key === "Escape" || e.key === "Enter") (e.preventDefault(), doneCrop());
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") return e.preventDefault(), e.shiftKey ? redo() : undo();
      if (mod && e.key.toLowerCase() === "d" && sel) return e.preventDefault(), duplicate(sel);
      if (mod && e.key.toLowerCase() === "c" && sel) return e.preventDefault(), copy(sel);
      if (mod && e.key.toLowerCase() === "x" && sel) return e.preventDefault(), copy(sel, true);
      if (mod && e.key.toLowerCase() === "v" && readClip().length && !e.shiftKey) {
        // image files on the system clipboard are handled by the paste event below
        return void (pasteKey.current = Date.now());
      }
      if (e.key === "Escape") return setSel(null);
      if ((e.key === "Delete" || e.key === "Backspace") && sel) return e.preventDefault(), remove(sel);
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        if (!sel) return e.key === "ArrowLeft" ? onPrev() : e.key === "ArrowRight" ? onNext() : undefined;
        const st = e.shiftKey ? 10 : 1;
        const s = cur.els.find((x) => x.id === sel);
        if (!s || s.lock) return;
        patchEl(sel, { x: s.x + (e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0), y: s.y + (e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0) });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tg = e.target as HTMLElement;
      if (tg?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg?.tagName ?? "")) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) return e.preventDefault(), void putImage(f, sel);
      if (Date.now() - pasteKey.current < 1500 || readClip().length) {
        e.preventDefault();
        paste();
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  /* images: upload into the selected frame, or as a new frame */
  const putImage = async (file: File, target: string | null, at?: { x: number; y: number }) => {
    try {
      const r = await uploadImage(file);
      if (!r.shared) toast(t("editor.imageLocalOnly"));
      else rememberUpload(deck.id, r.url);
      const tgt = target ? cur.els.find((x) => x.id === target && x.kind === "image") : null;
      if (tgt) patchEl(tgt.id, { src: r.url });
      else add({ kind: "image", x: Math.round((at?.x ?? 960) - 300), y: Math.round((at?.y ?? 540) - 200), w: 600, h: 400, src: r.url, fit: "cover" });
    } catch {
      toast.error(t("cv.uploadFailed"));
    }
  };
  const onDrop = (e: React.DragEvent) => {
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
    if (!f) return;
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const p = { x: (e.clientX - box.left - fit.x) / fit.k, y: (e.clientY - box.top - fit.y) / fit.k };
    const hit = [...cur.els].sort((a, b) => (b.z ?? 1) - (a.z ?? 1)).find((x) => x.kind === "image" && p.x >= x.x && p.x <= x.x + x.w && p.y >= x.y && p.y <= x.y + x.h);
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
    <div className="flex w-full flex-col gap-2">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-1 border border-border bg-background p-1.5 text-sm">
        <Button variant="ghost" size="sm" onClick={() => add({ kind: "text", x: 160, y: 440, w: 1000, h: 160, text: { pt: "Texto", en: "Text", nl: "Tekst" }, size: 96, weight: 600, color: "#111111", font: fonts[0] })}>
          <Type /> {t("cv.text")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => ((fileTarget.current = null), fileIn.current?.click())}>
          <ImagePlus /> {t("cv.image")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => add({ kind: "box", x: 760, y: 340, w: 400, h: 400, bg: colors[0] })}>
          <Square /> {t("cv.box")}
        </Button>
        <span className="mx-1 h-6 w-px bg-border" />
        <Button variant="ghost" size="sm" onClick={() => paste()} disabled={!hasClip} title={t("cv.pasteHint")}>
          <ClipboardPaste /> {t("cv.paste")}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={undo} aria-label={t("cv.undo")} title={t("cv.undo")}>
          <Undo2 />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={redo} aria-label={t("cv.redo")} title={t("cv.redo")}>
          <Redo2 />
        </Button>
        {el && (
          <>
            <span className="mx-1 h-6 w-px bg-border" />
            <span className="ml-auto" />
            <Button variant="ghost" size="icon-sm" onClick={() => restack(el.id, true)} aria-label={t("cv.front")} title={t("cv.front")}>
              <ArrowUpToLine />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => restack(el.id, false)} aria-label={t("cv.back")} title={t("cv.back")}>
              <ArrowDownToLine />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => copy(el.id)} aria-label={t("cv.copy")} title={t("cv.copy")}>
              <Copy />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => duplicate(el.id)} aria-label={t("cv.duplicate")} title={t("cv.duplicate")}>
              <CopyPlus />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => patchEl(el.id, { lock: !el.lock })} aria-label={t("cv.lock")} title={t("cv.lock")}>
              {el.lock ? <Lock /> : <LockOpen />}
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => remove(el.id)} aria-label={t("cv.delete")} title={t("cv.delete")}>
              <Trash2 />
            </Button>
          </>
        )}
      </div>

      {/* stage */}
      <div className={cn("mx-auto min-w-0", zoom <= 100 ? "w-full flex-1" : "shrink-0")} style={zoom <= 100 ? { maxWidth: `${zoom}%` } : { width: `${zoom}%` }}>
        <div
          ref={ref}
          className="relative w-full overflow-hidden border border-border shadow-[0_20px_60px_-30px_rgba(0,0,0,0.35)] select-none"
          style={{ aspectRatio: "16 / 9" }}
          onPointerDown={() => (cropping && doneCrop(), setSel(null), setEditing(null))}
          onPointerMove={moveTo}
          onPointerUp={end}
          onPointerCancel={end}
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
        >
          {k > 0 && (
            <div className="xs-cv" data-l={lang} style={{ background: cur.bg ?? "#111", ["--xg-bg" as string]: cur.bg ?? "#111", ...(deckKit?.applied && kitVars), transform: `translate(${fit.x}px, ${fit.y}px) scale(${k})` }}>
              {[...cur.els]
                .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
                .map((e) => (
                  <div
                    key={e.id}
                    style={{ ...boxStyle(e), cursor: editing === e.id ? "text" : "move", pointerEvents: e.lock && sel !== e.id ? "none" : undefined }}
                    onPointerDown={(ev) => begin(ev, e.id, "move")}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      if (e.kind === "text") setEditing(e.id);
                      if (e.kind === "image") e.src ? startCrop(e.id) : ((fileTarget.current = e.id), fileIn.current?.click());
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
                                n.focus();
                                const r = document.createRange();
                                r.selectNodeContents(n);
                                getSelection()?.removeAllRanges();
                                getSelection()?.addRange(r);
                              }
                            }}
                            onPointerDown={(ev) => ev.stopPropagation()}
                            onBlur={(ev) => {
                              const v = htmlToRich(ev.currentTarget);
                              setEditing(null);
                              if (v !== tx(e.text, lang, fallback)) patchEl(e.id, { text: setText(e.text, lang, v) });
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === "Escape") (ev.currentTarget as HTMLElement).blur();
                            }}
                            style={{ ...textStyle(e), outline: "none", minHeight: "1em", cursor: "text" }}
                          />
                        ) : undefined
                      }
                    />
                  </div>
                ))}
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
              {guides.x != null && <div className="pointer-events-none absolute top-0 bottom-0" style={{ left: guides.x, width: 2 / k, background: "#e5322d", zIndex: 100001 }} />}
              {guides.y != null && <div className="pointer-events-none absolute right-0 left-0" style={{ top: guides.y, height: 2 / k, background: "#e5322d", zIndex: 100001 }} />}
            </div>
          )}
        </div>
      </div>
      {(() => {
        const dockBody = (
          <div className="bg-background text-foreground">
            {/* top line: what is selected + the main type controls, like the specimen header */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-foreground pb-3">
              <span className="label-xs max-w-48 truncate">{el ? layerName(el) : t("dock.page")}</span>
              {el?.kind === "text" && (
                <>
                  <DockSelect
                    label={t("cv.font")}
                    value={el.fontRole ? `role:${el.fontRole}` : (el.font ?? "")}
                    onChange={(v) => pickFont(el, v)}
                    options={el.font || el.fontRole ? fontOptions(el) : [{ v: "", label: t("cv.font") }, ...fontOptions(el)]}
                  />
                  <DockSelect
                    label={t("dock.weight")}
                    value={String(el.weight ?? 500)}
                    onChange={(v) => patchEl(el.id, { weight: Number(v) })}
                    options={WEIGHTS.map(([w, n]) => ({ v: String(w), label: n }))}
                  />
                  <DockSize value={el.size ?? 48} onLive={(v) => live(el.id, { size: v })} onCommit={settle} onSet={(v) => patchEl(el.id, { size: v })} />
                  <DockSlider className="max-w-60" label={t("dock.leading")} value={el.lh ?? 1.1} min={0.6} max={2.4} format={(v) => v.toFixed(2)} onLive={(v) => live(el.id, { lh: v })} onCommit={settle} />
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
                {el?.kind === "text" && (
                  <DockRow
                    id="text"
                    label={t("cv.text")}
                    aside={
                      <>
                        <DockAction onClick={applyTextAll} title={t("dock.applyAllHint")}>{t("dock.applyAll")}</DockAction>
                        <DockAction onClick={() => patchEl(el.id, { tracking: undefined, lh: undefined, italic: undefined, upper: undefined, stroke: undefined, weight: undefined, align: undefined })}>{t("dock.resetAll")}</DockAction>
                      </>
                    }
                    more={
                      <>
                        <DockSlider className="max-w-80" label={t("dock.tracking")} value={el.tracking ?? 0} min={-0.1} max={0.5} step={0.005} format={(v) => v.toFixed(3)} onLive={(v) => live(el.id, { tracking: v || undefined })} onCommit={settle} />
                        <span className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground">{t("cv.bgColor")}</span>
                          {swatches((c) => patchEl(el.id, { bg: c || undefined }), el.bg, true)}
                        </span>
                      </>
                    }
                  >
                    <DockPick
                      label={t("cv.align")}
                      value={el.align ?? "left"}
                      onPick={(v) => patchEl(el.id, { align: v === "left" ? undefined : v })}
                      options={[
                        { v: "left", label: <AlignLeft />, title: "←" },
                        { v: "center", label: <AlignCenter />, title: "↔" },
                        { v: "right", label: <AlignRight />, title: "→" },
                      ]}
                    />
                    <DockSep />
                    <DockPick label={t("cv.upper")} value={el.upper ? "up" : "no"} onPick={(v) => patchEl(el.id, { upper: v === "up" || undefined })} options={[{ v: "no", label: t("dock.normal") }, { v: "up", label: t("dock.caps") }]} />
                    <DockSep />
                    <DockToggles
                      items={[
                        { label: t("cv.italic"), on: !!el.italic, onClick: () => patchEl(el.id, { italic: !el.italic || undefined }) },
                        { label: t("cv.outline"), on: !!el.stroke, onClick: () => patchEl(el.id, { stroke: !el.stroke || undefined }) },
                      ]}
                    />
                  </DockRow>
                )}

                {deckKit && (
                  <DockRow
                    id="kitfonts"
                    label={t("dock.kitFonts")}
                    aside={
                      <>
                        <DockAction onClick={deckKit.linkDeck} disabled={!FONT_ROLES.some((r) => kf[r])} title={t("dock.linkAllHint")}>{t("dock.linkAll")}</DockAction>
                        <DockAction onClick={deckKit.fromDeck} disabled={!deckKit.deckFonts.length} title={t("dock.kitFromDeckHint")}>{t("dock.kitFromDeck")}</DockAction>
                      </>
                    }
                    more={
                      <span className="max-w-xl text-xs text-muted-foreground">
                        {t("dock.linkAllHint")}. {t("dock.kitFromDeckHint")}.
                      </span>
                    }
                  >
                    {FONT_ROLES.map((r) => (
                      <span key={r} className="flex items-baseline gap-2">
                        <span className="text-xs text-muted-foreground">{t(ROLE_KEY[r])}</span>
                        <DockSelect
                          label={t(ROLE_KEY[r])}
                          value={kf[r] ?? ""}
                          onChange={(v) => deckKit.set({ ...kf, [r]: v || undefined })}
                          options={[{ v: "", label: "—" }, ...[...new Set([...(kf[r] ? [kf[r]!] : []), ...deckKit.deckFonts, ...fonts])].map((f) => ({ v: f, label: f, font: f }))]}
                        />
                        <span className="label-xs tabular-nums text-muted-foreground">{t("dock.uses", { n: deckKit.uses[r] })}</span>
                      </span>
                    ))}
                  </DockRow>
                )}

                {el?.kind === "image" && (
                  <DockRow
                    id="image"
                    label={t("cv.image")}
                    aside={
                      <>
                        <DockAction onClick={() => ((fileTarget.current = el.id), fileIn.current?.click())}>{t("cv.replace")}</DockAction>
                        <DockAction onClick={() => (cropping === el.id ? doneCrop() : startCrop(el.id))} disabled={!el.src}>{cropping === el.id ? t("cv.cropDone") : t("cv.crop")}</DockAction>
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
                              onChange={(ev) => Number.isFinite(+ev.target.value) && patchEl(el.id, { [key]: key === "w" || key === "h" ? Math.max(20, +ev.target.value) : +ev.target.value })}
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
                  {!el ? (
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
                            <li key={e.id} className={cn("flex items-center gap-2 border-b border-border px-2 py-1 text-xs last:border-b-0", sel === e.id && "bg-accent")}>
                              <button type="button" onClick={() => (setSel(e.id), setEditing(null))} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left">
                                <span className="grid size-7 shrink-0 place-items-center overflow-hidden border border-border" style={{ background: e.kind === "box" ? e.bg : e.kind === "text" ? (e.bg ?? cur.bg) : undefined }}>
                                  {e.kind === "image" && e.src ? <img src={e.src} alt="" className="size-full object-cover" /> : e.kind === "text" ? <span style={{ color: e.color, fontFamily: e.font }}>Aa</span> : e.kind === "html" ? <span className="text-muted-foreground">◇</span> : null}
                                </span>
                                <span className={cn("truncate", e.lock && "text-muted-foreground")}>{layerName(e)}</span>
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
                    <Layers className="size-4" /> {cur.els.length} · {el ? layerName(el) : t("dock.nothingSelected")}
                  </span>
                </DockRow>
              </div>
            )}
          </div>
        );
        return dock ? createPortal(dockBody, dock) : <div className="border-t border-foreground pt-3">{dockBody}</div>;
      })()}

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
  );
}
