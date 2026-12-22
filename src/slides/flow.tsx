import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { tx, type CanvasEl, type Locale, type SlideCanvas } from "@/lib/types";
import { fillBrandText } from "./brand-text";
import { useLook } from "./look";
import { CANVAS_H, CANVAS_W, canvasFonts, ElBody, htmlInk, richText, sanitize, textStyle } from "./canvas";

/* ───────── Responsive flow for canvas slides ─────────
   A canvas slide is drawn on a fixed 1920×1080 page. On a phone (or any tall / narrow box)
   scaling that page down makes the copy unreadable, so the same elements are re-laid out
   as a poster that fills exactly one screen (never a scroll: the reader must not lose the slide):
   · a photo or colour field covering the page becomes the section background (its fit = cover/contain);
   · elements sitting inside a photo or block travel with it (a card with its copy on top);
   · elements side by side become columns that wrap to one column when there is no room;
   · text keeps its font, weight and colour, with a size that follows the width and never
     lets the longest word leave the box;
   · locked elements (page frame, grid rules) are left out.
   · photos keep their side (left / right / centre of where they sat), so they end up in the
     corners around the copy, like an editorial poster;
   · it is then fitted to the screen: photos shrink first (--ik), and only when they are already
     small does the copy shrink (--tk); with room to spare the photos grow and the rows spread
     from top to bottom.
   The root is a size container (cqh = screen height, cqw = width), so nothing can leave it. */

type Node = { el: CanvasEl; kids: Node[]; tints?: CanvasEl[] };
/** Horizontal span an element sits in (the page or the photo / block holding it). */
type Frame = { x: number; w: number };
const PAGE_FRAME: Frame = { x: 0, w: 1920 }; // literal: canvas.tsx imports this file
/** Left, centre or right of its frame → margin that keeps a narrow block there. */
function place(el: CanvasEl, f: Frame): CSSProperties {
  const mid = (el.x + el.w / 2 - f.x) / f.w;
  if (Math.abs(mid - 0.5) < 0.08) return { marginLeft: "auto", marginRight: "auto" };
  if (el.x + el.w >= f.x + f.w * 0.9 && el.x > f.x + f.w * 0.5) return { marginLeft: "auto" };
  return {};
}
const area = (e: CanvasEl) => Math.max(1, e.w * e.h);

/** Share of `a` that lies inside `b`. */
function inside(a: CanvasEl, b: CanvasEl) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / area(a);
}
const covers = (e: CanvasEl) => (e.kind === "image" || e.kind === "box") && inside({ ...e, x: 0, y: 0, w: CANVAS_W, h: CANVAS_H } as CanvasEl, e) >= 0.85;

export function flowOf(canvas: SlideCanvas) {
  const els = [...canvas.els].filter((e) => !e.lock && (e.opacity ?? 1) > 0.02).sort((a, b) => (a.z ?? 1) - (b.z ?? 1));
  // backgrounds: the lowest full-page photo / colour fields (and the tints laid over them)
  const bg: CanvasEl[] = [];
  while (els.length && covers(els[0])) bg.push(els.shift()!);
  // containment: each element goes into the smallest photo/block below it that holds it
  const nodes = new Map<string, Node>(els.map((e) => [e.id, { el: e, kids: [] }]));
  const roots: Node[] = [];
  els.forEach((e, i) => {
    // a colour field laid exactly over a photo is its tint, not a block of its own
    if (e.kind === "box") {
      const photo = els.slice(0, i).reverse().find((c) => c.kind === "image" && inside(e, c) >= 0.9 && inside(c, e) >= 0.9);
      if (photo) {
        (nodes.get(photo.id)!.tints ??= []).push(e);
        nodes.delete(e.id);
        return;
      }
    }
    let best: CanvasEl | null = null;
    for (const c of els.slice(0, i)) {
      if ((c.kind !== "image" && c.kind !== "box") || !nodes.has(c.id)) continue;
      if (area(c) < area(e) * 1.2 || inside(e, c) < 0.8) continue;
      if (!best || area(c) < area(best)) best = c;
    }
    (best ? nodes.get(best.id)!.kids : roots).push(nodes.get(e.id)!);
  });
  return { bg, roots };
}

/** Layout tree from an XY cut: split the elements along the widest empty gutter
 *  (a horizontal gap → blocks stacked top to bottom; a vertical gap → columns side by side),
 *  then cut each part again. Columns wrap to one column on a narrow screen, so a number
 *  stays with its caption and a text half stays apart from the photo half. */
type Block = { kind: "leaf"; n: Node } | { kind: "stack"; items: Block[] } | { kind: "cols"; items: { b: Block; frame: Frame }[] };

function sweep(nodes: Node[], axis: "x" | "y") {
  const size = axis === "x" ? "w" : "h";
  const sorted = [...nodes].sort((a, b) => a.el[axis] - b.el[axis]);
  const groups: Node[][] = [];
  let end = -Infinity;
  let minGap = Infinity;
  for (const n of sorted) {
    const start = n.el[axis];
    if (groups.length && start < end - 2) groups[groups.length - 1].push(n);
    else {
      if (groups.length) minGap = Math.min(minGap, start - end);
      groups.push([n]);
    }
    end = Math.max(end, start + n.el[size]);
  }
  return { groups, gap: groups.length > 1 ? minGap : -1 };
}
const spanOf = (nodes: Node[]): Frame => {
  const x = Math.min(...nodes.map((n) => n.el.x));
  return { x, w: Math.max(...nodes.map((n) => n.el.x + n.el.w)) - x };
};

function cut(nodes: Node[]): Block {
  if (nodes.length === 1) return { kind: "leaf", n: nodes[0] };
  const ys = sweep(nodes, "y");
  const xs = sweep(nodes, "x");
  if (xs.groups.length > 1 && (ys.groups.length === 1 || xs.gap > ys.gap * 1.5))
    return { kind: "cols", items: xs.groups.map((g) => ({ b: cut(g), frame: spanOf(g) })) };
  if (ys.groups.length > 1) return { kind: "stack", items: ys.groups.map(cut) };
  // overlapping cluster that cannot be cut: reading order
  return { kind: "stack", items: [...nodes].sort((a, b) => a.el.y - b.el.y || a.el.x - b.el.x).map((n) => ({ kind: "leaf", n }) as Block) };
}

/** Font size that follows the width: 0.125cqw per page px (≈ 2.4× the scaled page), a readable floor,
 *  the design size as ceiling, and never wider than the box for the longest word. */
export function flowFont(size: number, text: string, upper?: boolean, frameW = 1920, minLongest = 0) {
  const longest = Math.max(4, minLongest, ...text.split(/\s+/).map((w) => w.length));
  const em = upper ? 0.68 : 0.58; // average glyph width
  const floor = size <= 18 ? 12 : size <= 30 ? 15 : size <= 60 ? 18 : 24;
  const fit = (96 / (longest * em)).toFixed(2);
  return `clamp(${Math.min(floor, size)}px, min(${((size * 240) / frameW).toFixed(2)}cqw, ${fit}cqw), ${size}px)`;
}

/** cqw at which the longest word just fills the width. */
function wordFit(text: string, upper?: boolean, minLongest = 0) {
  const longest = Math.max(4, minLongest, ...text.split(/\s+/).map((w) => w.length));
  return (96 / (longest * (upper ? 0.68 : 0.58))).toFixed(2);
}

/** Longest word per design size on the slide: lines set at the same size stay the same size. */
const Longest = createContext<Map<number, number>>(new Map());

function Text({ el, lang, fallback, frame }: { el: CanvasEl; lang: Locale; fallback?: Locale; frame: Frame }) {
  const text = tx(el.text, lang, fallback);
  if (!text.trim()) return null;
  const size = el.size ?? 48;
  const longest = useContext(Longest).get(size) ?? 0;
  const st: CSSProperties = {
    ...textStyle(el),
    // grows or shrinks with the fit, but the longest word always stays whole inside the column
    fontSize: `min(calc(${flowFont(size, text, el.upper, frame.w, longest)} * var(--tk, 1)), ${wordFit(text, el.upper, longest)}cqw)`,
    WebkitTextStroke: el.stroke ? `max(1px, ${(size / 90 / CANVAS_W) * 100 * 2.4}cqw) ${el.color ?? "currentColor"}` : undefined,
    background: el.bg,
    padding: el.bg ? "0.25em 0.4em" : undefined,
    opacity: el.opacity,
    width: "100%",
    maxWidth: "100%",
  };
  return <div data-it="" data-eid={el.id} style={st}>{richText(text, el.stroke)}</div>;
}

/** Drawn html block (logo, mockup): its own px layout, scaled to the width it gets. */
function HtmlFit({ el, lang, frame }: { el: CanvasEl; lang: Locale; frame: Frame }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  const { brand } = useLook();
  useEffect(() => {
    const n = box.current;
    if (!n) return;
    const ro = new ResizeObserver(() => setK(n.clientWidth / el.w));
    ro.observe(n);
    return () => ro.disconnect();
  }, [el.w]);
  // the size comes from CSS alone (aspect ratio), so the fit loop can measure it at once
  return (
    <div ref={box} data-it="" data-eid={el.id} style={{ width: `min(100%, ${el.w}px, calc(${photoH(el)} * ${(el.w / el.h).toFixed(4)}))`, aspectRatio: `${el.w} / ${el.h}`, position: "relative", overflow: "hidden", opacity: el.opacity, ...place(el, frame) }}>
      {k > 0 && (
        <div className="xs-cv-html-fit" data-l={lang} style={{ position: "absolute", left: 0, top: 0, width: el.w, height: el.h, transform: `scale(${k})`, transformOrigin: "0 0", background: el.bg }}>
          <div className="xs-cv-html" style={htmlInk(el)} dangerouslySetInnerHTML={{ __html: sanitize(fillBrandText(el.html ?? "", brand)) }} />
        </div>
      )}
    </div>
  );
}

/** Height a photo / drawing gets on the poster: its share of the design page, times the fit factor. */
const photoH = (el: CanvasEl) => `calc(${((el.h / CANVAS_H) * 100 * 0.6).toFixed(2)}cqh * var(--ik, 1))`;

function Item({ n, lang, fallback, frame }: { n: Node; lang: Locale; fallback?: Locale; frame: Frame }): ReactNode {
  const { el, kids } = n;
  const tints = (n.tints ?? []).map((t) => <div key={t.id} style={{ position: "absolute", inset: 0, background: t.bg, opacity: t.opacity }} />);
  if (el.kind === "text") return <Text el={el} lang={lang} fallback={fallback} frame={frame} />;
  if (el.kind === "html") return <HtmlFit el={el} lang={lang} frame={frame} />;
  const ratio = `${el.w} / ${el.h}`;
  if (!kids.length) {
    if (el.kind === "box") {
      // thin rules stay rules; fields keep their shape but never take the whole screen
      if (el.h <= 8) return <div data-it="" data-eid={el.id} style={{ height: Math.max(1, Math.round(el.h / 2)), background: el.bg, opacity: el.opacity, width: "100%" }} />;
      if (el.w <= 8) return null;
      return <div data-it="" data-eid={el.id} style={{ aspectRatio: ratio, maxHeight: `min(30cqh, ${photoH(el)})`, width: "100%", background: el.bg, opacity: el.opacity, borderRadius: el.radius }} />;
    }
    // a loose photo: smaller than the design when the copy needs room, on its own side of the screen
    return (
      <div data-it="" data-eid={el.id} style={{ position: "relative", aspectRatio: ratio, height: `min(${photoH(el)}, calc(100cqw * ${(el.h / el.w).toFixed(4)}))`, maxWidth: "100%", overflow: "hidden", borderRadius: el.radius, ...(el.border ? { border: `${el.border}px solid ${el.borderColor ?? el.color ?? "#1D1D1F"}`, boxSizing: "border-box" } : {}), opacity: el.opacity, background: el.bg, ...place(el, frame) }}>
        <ElBody el={el} lang={lang} fallback={fallback} />
        {tints}
      </div>
    );
  }
  // a photo or block carrying copy: the copy flows on top, placed where it sat (top / middle / bottom)
  const mid = kids.reduce((s, k) => s + (k.el.y + k.el.h / 2 - el.y) / el.h, 0) / kids.length;
  const justify = mid < 0.36 ? "flex-start" : mid > 0.64 ? "flex-end" : "center";
  return (
    <div
      data-it="" data-eid={el.id}
      style={{
        position: "relative",
        width: "100%",
        minHeight: `min(${el.h}px, ${((el.h / el.w) * 100).toFixed(1)}cqw, ${photoH(el)})`,
        overflow: "hidden",
        borderRadius: el.radius,
        background: el.kind === "box" ? el.bg : undefined,
        display: "flex",
        flexDirection: "column",
        justifyContent: justify,
        padding: "calc(clamp(16px, 4cqw, 40px) * var(--tk, 1))",
      }}
    >
      {el.kind === "image" && (
        <div style={{ position: "absolute", inset: 0, opacity: el.opacity, background: el.bg }}>
          <ElBody el={el} lang={lang} fallback={fallback} />
          {tints}
        </div>
      )}
      <div style={{ position: "relative" }}>
        <Rows nodes={kids} lang={lang} fallback={fallback} frame={{ x: el.x, w: el.w }} />
      </div>
    </div>
  );
}

const GAP = "calc(clamp(10px, 2.6cqw, 32px) * var(--tk, 1))";
/** Narrowest a column may get before it wraps: small design columns (a number, a page ref) stay small,
 *  so a row like "01 · Title · 03" stays one row on a phone instead of three lines. */
function leaves(b: Block): Node[] {
  return b.kind === "leaf" ? [b.n, ...b.n.kids.flatMap((k) => leaves({ kind: "leaf", n: k }))] : b.kind === "stack" ? b.items.flatMap(leaves) : b.items.flatMap((c) => leaves(c.b));
}
/** A column of a few short labels (numbers, page refs, one-word titles): it may stay narrow. */
function short(b: Block) {
  const ls = leaves(b);
  return ls.length <= 4 && ls.every((n) => n.el.kind === "box" || (n.el.kind === "text" && Object.values(typeof n.el.text === "string" ? { x: n.el.text } : (n.el.text ?? {})).every((t) => String(t).trim().split(/\s+/).length <= 3)));
}
const minCol = (f: Frame, b: Block) => (short(b) ? `${Math.max(2.5, Math.min(9, (f.w / 1920) * 24)).toFixed(2)}rem` : "9rem");
/** A divider line (thin box) starts a new entry of a list. */
const isRule = (b: Block) => b.kind === "leaf" && b.n.el.kind === "box" && !b.n.kids.length && Math.min(b.n.el.w, b.n.el.h) <= 8;
function entries(items: Block[]): Block[][] {
  const out: Block[][] = [];
  const ruled = items.some(isRule);
  for (const b of items) {
    if (!out.length || !ruled || isRule(b)) out.push([b]);
    else out[out.length - 1].push(b);
  }
  return out;
}
const loosePhoto = (b: Block) => b.kind === "leaf" && b.n.el.kind === "image" && !b.n.kids.length;
function Tree({ b, lang, fallback, frame, top }: { b: Block; lang: Locale; fallback?: Locale; frame: Frame; top?: boolean }): ReactNode {
  if (b.kind === "leaf") return <Item n={b.n} lang={lang} fallback={fallback} frame={frame} />;
  // photos stacked one under the other (a contact strip): a grid of three per row, not a tall thin column
  if (b.kind === "stack" && b.items.length >= 3 && b.items.every(loosePhoto))
    return (
      <div style={{ display: "flex", flexWrap: "wrap", gap: GAP }}>
        {b.items.map((x, i) => (
          <div key={i} style={{ flex: `1 1 calc(33% - ${GAP})`, minWidth: 0, containerType: "inline-size" }}>
            <Tree b={x} lang={lang} fallback={fallback} frame={frame} />
          </div>
        ))}
      </div>
    );
  if (b.kind === "stack")
    return (
      // the outer stack spans the whole screen: rows spread from the top edge to the bottom edge
      // a long list (5+ rows, not the page itself) may split into two columns when space is short (dense mode);
      // an entry (from one divider line to the next: number, title, caption) never splits between columns
      <div className={!top && b.items.length >= 5 ? "xs-fl-many" : undefined} style={{ display: "flex", flexDirection: "column", gap: GAP, minWidth: 0, ...(top && { minHeight: "100%", justifyContent: "space-between" }) }}>
        {!top && b.items.length >= 5
          ? entries(b.items).map((g, i) => (
              <div key={i} className="xs-fl-cell" style={{ containerType: "inline-size", display: "flex", flexDirection: "column", gap: GAP }}>
                {g.map((x, k) => (
                  <Tree key={k} b={x} lang={lang} fallback={fallback} frame={frame} />
                ))}
              </div>
            ))
          : b.items.map((x, i) => <Tree key={i} b={x} lang={lang} fallback={fallback} frame={frame} />)}
      </div>
    );
  // a row of photos only (a grid, a contact sheet) stays a row: they shrink together instead of stacking
  const strip = b.items.every((c) => loosePhoto(c.b));
  // four or more in a row would be stamps on a phone: two per row, bigger
  const pairs = strip && b.items.length >= 4;
  return (
    // dense mode: the page's side-by-side columns become full-width bands (top band, then the next…)
    <div className={top && !strip ? "xs-fl-bands" : undefined} style={{ display: "flex", flexWrap: strip && !pairs ? "nowrap" : "wrap", gap: GAP, alignItems: "flex-start", ...(top && { minHeight: "100%" }) }}>
      {b.items.map((c, i) => (
        // each column is its own container: text sizes follow the column, not the page
        // three or more text columns: one that wraps alone keeps half the width (same type size as its neighbours)
        <div key={i} style={{ flex: strip ? (pairs ? `1 1 calc(50% - ${GAP})` : `${Math.round(c.frame.w)} 1 0`) : `${Math.round(c.frame.w)} 1 ${minCol(c.frame, c.b)}`, minWidth: strip ? 0 : `min(100%, ${minCol(c.frame, c.b)})`, maxWidth: !strip && b.items.length >= 3 && c.frame.w < frame.w * 0.5 ? `max(min(100%, 9rem), calc(50% - ${GAP} / 2))` : "100%", containerType: "inline-size" }}>
          <Tree b={c.b} lang={lang} fallback={fallback} frame={c.frame} />
        </div>
      ))}
    </div>
  );
}

function Rows({ nodes, lang, fallback, frame, top }: { nodes: Node[]; lang: Locale; fallback?: Locale; frame: Frame; top?: boolean }) {
  return nodes.length ? <Tree b={cut(nodes)} lang={lang} fallback={fallback} frame={frame} top={top} /> : null;
}

/** Fits the poster into its box: photos grow while there is room, then shrink (down to ~20 %)
 *  until everything fits, and only then the copy shrinks. Runs on resize and when fonts arrive. */
function useFitScreen(root: React.RefObject<HTMLDivElement | null>, deps: unknown[]) {
  useLayoutEffect(() => {
    const n = root.current;
    if (!n) return;
    const run = () => {
      if (!n.clientHeight) return;
      // two formations: as designed, and dense (bands + split lists); keep the one with the larger copy
      n.removeAttribute("data-dense");
      const a = fit();
      if (a.tk >= 0.97 || !n.querySelector(".xs-fl-many, .xs-fl-bands")) return;
      n.setAttribute("data-dense", "");
      const b = fit();
      if (b.tk > a.tk * 1.05 || (b.tk >= a.tk && b.ik > a.ik)) return;
      n.removeAttribute("data-dense");
      fit();
    };
    const fit = () => {
      const set = (ik: number, tk: number) => (n.style.setProperty("--ik", ik.toFixed(3)), n.style.setProperty("--tk", tk.toFixed(3)));
      const over = () => n.scrollHeight > n.clientHeight + 1;
      let ik = 1;
      let tk = 1;
      set(ik, tk);
      if (!over()) {
        // room to spare: bigger photos, as long as it still fits
        while (ik < 2.6) {
          set(ik * 1.12, tk);
          if (over()) break;
          ik *= 1.12;
        }
        // still room (photos already as wide as their column): the copy grows a little too
        while (tk < 1.6) {
          set(ik, tk * 1.06);
          if (over()) break;
          tk *= 1.06;
        }
        set(ik, tk);
        return { ik, tk };
      }
      for (let i = 0; i < 16 && over() && ik > 0.2; i++) set((ik *= 0.86), tk);
      for (let i = 0; i < 30 && over() && tk > 0.35; i++) set(ik, (tk *= 0.94));
      return { ik, tk };
    };
    run();
    let raf = 0;
    const again = () => (cancelAnimationFrame(raf), (raf = requestAnimationFrame(run)));
    const ro = new ResizeObserver(again);
    ro.observe(n);
    document.fonts?.ready.then(again);
    document.fonts?.addEventListener?.("loadingdone", again);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** The canvas slide as a poster that fills its box (give it a definite height) without scrolling. */
export function CanvasFlow({ canvas, lang, fallback, height, padBottom }: { canvas: SlideCanvas; lang: Locale; fallback?: Locale; height?: string; padBottom?: string }) {
  useEffect(() => canvasFonts(canvas), [canvas]);
  const root = useRef<HTMLDivElement>(null);
  useFitScreen(root, [canvas, lang, fallback, padBottom]);
  const { bg, roots } = flowOf(canvas);
  const longest = useMemo(() => {
    const m = new Map<number, number>();
    for (const e of canvas.els)
      if (e.kind === "text") {
        const w = Math.max(0, ...tx(e.text, lang, fallback).split(/\s+/).map((x) => x.length));
        m.set(e.size ?? 48, Math.max(m.get(e.size ?? 48) ?? 0, w));
      }
    return m;
  }, [canvas.els, lang, fallback]);
  const photo = bg.find((e) => e.kind === "image" && e.src);
  return (
    <div ref={root} className="xs-flow" data-l={lang} style={{ background: canvas.bg ?? "#111", ["--xg-bg" as string]: canvas.bg ?? "#111", height: height ?? "100%", containerType: "size", display: "flex", flexDirection: "column" }}>
      {bg.map((e) => (
        <div key={e.id} className="xs-flow-bg" style={{ opacity: e.opacity, background: e.kind === "box" ? e.bg : undefined }}>
          {e === photo && <ElBody el={e} lang={lang} fallback={fallback} />}
        </div>
      ))}
      <div style={{ position: "relative", flex: "1 0 auto", display: "flex", flexDirection: "column", padding: `calc(clamp(20px, 6cqw, 64px) * var(--tk, 1)) clamp(16px, 5cqw, 64px) ${padBottom ?? "calc(clamp(24px, 7cqw, 72px) * var(--tk, 1))"}` }}>
        <Longest.Provider value={longest}>
          <Rows nodes={roots} lang={lang} fallback={fallback} frame={PAGE_FRAME} top />
        </Longest.Provider>
      </div>
    </div>
  );
}

