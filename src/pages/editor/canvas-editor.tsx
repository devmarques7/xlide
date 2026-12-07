import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Bold, Layers, CaseUpper, ClipboardPaste, Copy, CopyPlus, ImagePlus, Italic, Lock, LockOpen, Minus, Move, Plus, Redo2, Square, Trash2, Type, Undo2,
} from "lucide-react";
import { type PointerEvent as RPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/lib/images";
import { usePrefs } from "@/lib/prefs";
import { supabase } from "@/lib/supabase";
import { tx, type CanvasEl, type Locale, type LText, type Presentation, type SlideCanvas } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import { boxStyle, CANVAS_H, CANVAS_W, canvasFonts, ElBody, htmlToRich, imageFilter, richToHtml, textStyle, useCanvasFit } from "@/slides/canvas";
import { loadFont } from "@/slides/fonts";

type Kit = { id: string; title: string; colors: string[]; fonts: string[] };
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
  deck, canvas, lang, fallback, onChange, onPrev, onNext, zoom,
}: {
  deck: Presentation;
  canvas: SlideCanvas;
  lang: Locale;
  fallback?: Locale;
  onChange: (c: SlideCanvas) => void;
  onPrev: () => void;
  onNext: () => void;
  zoom: number;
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
  const [layersOpen, setLayersOpen] = useState(true);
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
            {el.kind === "text" && (
              <>
                <select className="h-8 max-w-40 border border-border bg-background px-1 text-xs" value={el.font ?? ""} onChange={(e) => patchEl(el.id, { font: e.target.value || undefined })} aria-label={t("cv.font")}>
                  <option value="">{t("cv.font")}</option>
                  {[...new Set([...(el.font ? [el.font] : []), ...fonts])].map((f) => (
                    <option key={f} value={f} style={{ fontFamily: f }}>
                      {f}
                    </option>
                  ))}
                </select>
                <Button variant="ghost" size="icon-sm" onClick={() => patchEl(el.id, { size: Math.max(8, Math.round((el.size ?? 48) / 1.1)) })} aria-label="−">
                  <Minus />
                </Button>
                <input
                  className="h-8 w-14 border border-border bg-background text-center text-xs tabular-nums"
                  value={el.size ?? 48}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (v > 0) patchEl(el.id, { size: v });
                  }}
                  aria-label={t("cv.size")}
                />
                <Button variant="ghost" size="icon-sm" onClick={() => patchEl(el.id, { size: Math.round((el.size ?? 48) * 1.1) })} aria-label="+">
                  <Plus />
                </Button>
                <Button variant={(el.weight ?? 500) >= 600 ? "secondary" : "ghost"} size="icon-sm" onClick={() => patchEl(el.id, { weight: (el.weight ?? 500) >= 600 ? 400 : 600 })} aria-label={t("cv.bold")}>
                  <Bold />
                </Button>
                <Button variant={el.italic ? "secondary" : "ghost"} size="icon-sm" onClick={() => patchEl(el.id, { italic: !el.italic })} aria-label={t("cv.italic")}>
                  <Italic />
                </Button>
                <Button variant={el.upper ? "secondary" : "ghost"} size="icon-sm" onClick={() => patchEl(el.id, { upper: !el.upper })} aria-label={t("cv.upper")}>
                  <CaseUpper />
                </Button>
                <Button variant="ghost" size="icon-sm" onClick={() => patchEl(el.id, { align: el.align === "center" ? "right" : el.align === "right" ? "left" : "center" })} aria-label={t("cv.align")}>
                  {el.align === "center" ? <AlignCenter /> : el.align === "right" ? <AlignRight /> : <AlignLeft />}
                </Button>
                <Button variant={el.stroke ? "secondary" : "ghost"} size="sm" onClick={() => patchEl(el.id, { stroke: !el.stroke })}>
                  {t("cv.outline")}
                </Button>
              </>
            )}
            {el.kind === "image" && (
              <>
                <Button variant="ghost" size="sm" onClick={() => ((fileTarget.current = el.id), fileIn.current?.click())}>
                  <ImagePlus /> {t("cv.replace")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => patchEl(el.id, { fit: el.fit === "contain" ? "cover" : "contain" })}>
                  {el.fit === "contain" ? t("cv.fill") : t("cv.fitIn")}
                </Button>
                <Button variant={el.gray ? "secondary" : "ghost"} size="sm" onClick={() => patchEl(el.id, { gray: !el.gray })}>
                  {t("cv.gray")}
                </Button>
              </>
            )}
            <span className="mx-1 h-6 w-px bg-border" />
            {/* opacity: slider (live preview, one undo step) + quick steps */}
            <label className="flex items-center gap-1.5 text-xs" title={t("cv.opacity")}>
              <span className="label-xs text-muted-foreground">{t("cv.opacity")}</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round((el.opacity ?? 1) * 100)}
                onChange={(e) => {
                  const v = Number(e.target.value) / 100;
                  setDraft({ ...cur, els: cur.els.map((x) => (x.id === el.id ? { ...x, opacity: v >= 1 ? undefined : v } : x)) });
                }}
                onPointerUp={() => draft && commit(draft)}
                onKeyUp={() => draft && commit(draft)}
                onBlur={() => draft && commit(draft)}
                className="w-24"
                aria-label={t("cv.opacity")}
              />
              <span className="w-9 tabular-nums">{Math.round((el.opacity ?? 1) * 100)}%</span>
            </label>
            {[25, 50, 75, 100].map((v) => (
              <Button key={v} variant={Math.round((el.opacity ?? 1) * 100) === v ? "secondary" : "ghost"} size="sm" className="px-1.5 tabular-nums" onClick={() => patchEl(el.id, { opacity: v === 100 ? undefined : v / 100 })}>
                {v}
              </Button>
            ))}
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

      {/* stage (+ image adjustments beside it when a photo is selected) */}
      <div className="flex flex-col gap-2 xl:flex-row xl:items-start">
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
            <div className="xs-cv" data-l={lang} style={{ background: cur.bg ?? "#111", transform: `translate(${fit.x}px, ${fit.y}px) scale(${k})` }}>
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

        {el?.kind === "image" && (
          <aside className="w-full shrink-0 space-y-3 border border-border bg-background p-3 text-xs xl:w-64">
            <div className="flex items-center justify-between">
              <span className="label-xs">{t("cv.adjust")}</span>
              <Button variant="ghost" size="sm" onClick={() => patchEl(el.id, { gray: undefined, bri: undefined, con: undefined, sat: undefined, blur: undefined })}>
                {t("cv.reset")}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <Button variant={!el.gray ? "secondary" : "ghost"} size="sm" onClick={() => patchEl(el.id, { gray: undefined })}>
                {t("cv.color")}
              </Button>
              <Button variant={el.gray ? "secondary" : "ghost"} size="sm" onClick={() => patchEl(el.id, { gray: true })}>
                {t("cv.gray")}
              </Button>
            </div>
            {([
              ["bri", t("cv.brightness"), 0, 2, 1],
              ["con", t("cv.contrast"), 0, 2, 1],
              ["sat", t("cv.saturation"), 0, 2, 1],
              ["blur", t("cv.blur"), 0, 30, 0],
            ] as const).map(([key, label, min, max, base]) => {
              const v = (el[key] as number | undefined) ?? base;
              const pct = key === "blur" ? `${Math.round(v)} px` : `${Math.round(v * 100)}%`;
              return (
                <label key={key} className="block">
                  <span className="flex justify-between">
                    <span>{label}</span>
                    <span className="tabular-nums text-muted-foreground">{pct}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-1">
                    <Button variant="ghost" size="icon-sm" onClick={() => patchEl(el.id, { [key]: Math.max(min, +(v - (key === "blur" ? 1 : 0.1)).toFixed(2)) })} aria-label={`${label} −`}>
                      <Minus />
                    </Button>
                    <input
                      type="range"
                      min={min}
                      max={max}
                      step={key === "blur" ? 1 : 0.01}
                      value={v}
                      onChange={(e) => live(el.id, { [key]: Number(e.target.value) })}
                      onPointerUp={settle}
                      onKeyUp={settle}
                      onBlur={settle}
                      className="min-w-0 flex-1"
                      aria-label={label}
                    />
                    <Button variant="ghost" size="icon-sm" onClick={() => patchEl(el.id, { [key]: Math.min(max, +(v + (key === "blur" ? 1 : 0.1)).toFixed(2)) })} aria-label={`${label} +`}>
                      <Plus />
                    </Button>
                  </span>
                </label>
              );
            })}
            <div className="space-y-1">
              <Button variant={cropping === el.id ? "default" : "outline"} size="sm" className="w-full" onClick={() => (cropping === el.id ? doneCrop() : startCrop(el.id))} disabled={!el.src}>
                <Move /> {cropping === el.id ? t("cv.cropDone") : t("cv.crop")}
              </Button>
              <label className="flex items-center gap-2">
                <span className="w-12 shrink-0">{t("cv.cropZoom")}</span>
                <input
                  type="range" min={1} max={4} step={0.01} value={el.crop ?? 1}
                  onChange={(ev) => (cropping === el.id ? zoomCrop(+ev.target.value) : setDraft({ ...cur, els: cur.els.map((x) => (x.id === el.id ? { ...x, crop: +ev.target.value, fit: "cover" } : x)) }))}
                  onPointerUp={() => cropping !== el.id && draft && commit(draft)}
                  className="min-w-0 flex-1" aria-label={t("cv.cropZoom")}
                />
                <span className="w-10 text-right tabular-nums">{Math.round((el.crop ?? 1) * 100)}%</span>
              </label>
              {cropping === el.id && <p className="text-muted-foreground">{t("cv.cropHint")}</p>}
            </div>
            <div>
              <span>{t("cv.framing")}</span>
              <div className="mt-1 grid grid-cols-3 gap-1">
                {["0% 0%", "50% 0%", "100% 0%", "0% 50%", "50% 50%", "100% 50%", "0% 100%", "50% 100%", "100% 100%"].map((p) => (
                  <button key={p} type="button" onClick={() => patchEl(el.id, { pos: p, fit: "cover" })} className={cn("h-7 border border-border", (el.pos ?? "50% 50%") === p && "bg-foreground")} aria-label={p} title={p} />
                ))}
              </div>
              <div className="mt-1 grid grid-cols-2 gap-1">
                <Button variant={el.fit !== "contain" ? "secondary" : "ghost"} size="sm" onClick={() => patchEl(el.id, { fit: "cover" })}>
                  {t("cv.fill")}
                </Button>
                <Button variant={el.fit === "contain" ? "secondary" : "ghost"} size="sm" onClick={() => patchEl(el.id, { fit: "contain" })}>
                  {t("cv.fitIn")}
                </Button>
              </div>
            </div>
            <Button variant="outline" size="sm" className="w-full" onClick={() => ((fileTarget.current = el.id), fileIn.current?.click())}>
              <ImagePlus /> {t("cv.replace")}
            </Button>
          </aside>
        )}
      </div>

      {/* colours (brand kit) */}
      <div className="grid gap-2 border border-border bg-background p-2 text-xs sm:grid-cols-[auto_1fr] sm:items-center">
        <select className="h-8 border border-border bg-background px-1" value={kitId} onChange={(e) => setKitId(e.target.value)} aria-label={t("cv.kit")}>
          <option value="">{t("cv.kitDeck")}</option>
          {kits.map((k) => (
            <option key={k.id} value={k.id}>
              {k.title}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap items-center gap-3">
          {!el && (
            <span className="flex items-center gap-2">
              <span className="label-xs text-muted-foreground">{t("cv.pageBg")}</span>
              {swatches((c) => commit({ ...cur, bg: c || "#111111" }), cur.bg)}
            </span>
          )}
          {el && el.kind !== "image" && el.kind !== "html" && (
            <span className="flex items-center gap-2">
              <span className="label-xs text-muted-foreground">{el.kind === "box" ? t("cv.fillColor") : editing === el.id ? t("cv.textColorPart") : t("cv.textColor")}</span>
              {swatches((c) => {
                if (el.kind === "text" && editing === el.id && c && colorRun(c)) return;
                patchEl(el.id, el.kind === "box" ? { bg: c || undefined } : { color: c || undefined });
              }, el.kind === "box" ? el.bg : el.color)}
            </span>
          )}
          {el && el.kind !== "box" && (
            <span className="flex items-center gap-2">
              <span className="label-xs text-muted-foreground">{t("cv.bgColor")}</span>
              {swatches((c) => patchEl(el.id, { bg: c || undefined }), el.bg, true)}
            </span>
          )}
        </div>
      </div>
      {/* layers: every element, top first, to reach anything that is covered or locked */}
      <div className="border border-border bg-background text-xs">
        <button type="button" onClick={() => setLayersOpen((v) => !v)} className="flex w-full items-center gap-2 px-2 py-2 text-left">
          <Layers className="size-4" /> <span className="label-xs">{t("cv.layers")}</span>
          <span className="text-muted-foreground">· {cur.els.length}</span>
          <span className="ml-auto text-muted-foreground">{layersOpen ? "−" : "+"}</span>
        </button>
        {layersOpen && (
          <ul className="max-h-64 overflow-y-auto border-t border-border">
            {[...cur.els]
              .sort((a, b) => (b.z ?? 1) - (a.z ?? 1))
              .map((e, i, arr) => (
                <li key={e.id} className={cn("flex items-center gap-2 border-b border-border px-2 py-1 last:border-b-0", sel === e.id && "bg-accent")}>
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
        )}
      </div>
      <p className="label-xs text-muted-foreground">{t("cv.hint")}</p>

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
