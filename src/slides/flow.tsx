import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { tx, type CanvasEl, type Locale, type SlideCanvas } from "@/lib/types";
import { CANVAS_H, CANVAS_W, canvasFonts, ElBody, richText, sanitize, textStyle } from "./canvas";

/* ───────── Responsive flow for canvas slides ─────────
   A canvas slide is drawn on a fixed 1920×1080 page. On a phone (or any tall / narrow box)
   scaling that page down makes the copy unreadable, so the same elements are re-laid out
   as a page that scrolls:
   · a photo or colour field covering the page becomes the section background (its fit = cover/contain);
   · elements sitting inside a photo or block travel with it (a card with its copy on top);
   · elements side by side become columns that wrap to one column when there is no room;
   · text keeps its font, weight and colour, with a size that follows the width and never
     lets the longest word leave the box;
   · locked elements (page frame, grid rules) are left out.
   Everything lives in one container (container-type: inline-size), so nothing can be wider
   than the screen. */

type Node = { el: CanvasEl; kids: Node[] };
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
    let best: CanvasEl | null = null;
    for (const c of els.slice(0, i)) {
      if (c.kind !== "image" && c.kind !== "box") continue;
      if (area(c) < area(e) * 1.2 || inside(e, c) < 0.8) continue;
      if (!best || area(c) < area(best)) best = c;
    }
    (best ? nodes.get(best.id)!.kids : roots).push(nodes.get(e.id)!);
  });
  return { bg, roots };
}

/** Rows top to bottom; elements whose heights overlap share a row (ordered left to right). */
function rowsOf(nodes: Node[]) {
  const sorted = [...nodes].sort((a, b) => a.el.y - b.el.y || a.el.x - b.el.x);
  const rows: { top: number; bottom: number; items: Node[] }[] = [];
  for (const n of sorted) {
    const r = rows[rows.length - 1];
    const overlap = r ? Math.min(r.bottom, n.el.y + n.el.h) - Math.max(r.top, n.el.y) : 0;
    if (r && overlap >= Math.min(n.el.h, r.bottom - r.top) * 0.4) {
      r.items.push(n);
      r.bottom = Math.max(r.bottom, n.el.y + n.el.h);
    } else rows.push({ top: n.el.y, bottom: n.el.y + n.el.h, items: [n] });
  }
  rows.forEach((r) => r.items.sort((a, b) => a.el.x - b.el.x));
  return rows;
}

/** Font size that follows the width: 0.125cqw per page px (≈ 2.4× the scaled page), a readable floor,
 *  the design size as ceiling, and never wider than the box for the longest word. */
export function flowFont(size: number, text: string, upper?: boolean) {
  const longest = Math.max(4, ...text.split(/\s+/).map((w) => w.length));
  const em = upper ? 0.68 : 0.58; // average glyph width
  const floor = size <= 18 ? 12 : size <= 30 ? 15 : size <= 60 ? 18 : 24;
  const fit = (96 / (longest * em)).toFixed(2);
  return `clamp(${Math.min(floor, size)}px, min(${(size * 0.125).toFixed(2)}cqw, ${fit}cqw), ${size}px)`;
}

function Text({ el, lang, fallback }: { el: CanvasEl; lang: Locale; fallback?: Locale }) {
  const text = tx(el.text, lang, fallback);
  if (!text.trim()) return null;
  const size = el.size ?? 48;
  const st: CSSProperties = {
    ...textStyle(el),
    fontSize: flowFont(size, text, el.upper),
    WebkitTextStroke: el.stroke ? `max(1px, ${(size / 90 / CANVAS_W) * 100 * 2.4}cqw) ${el.color ?? "currentColor"}` : undefined,
    background: el.bg,
    padding: el.bg ? "0.25em 0.4em" : undefined,
    opacity: el.opacity,
    width: "100%",
    maxWidth: "100%",
    hyphens: "auto",
  };
  return <div style={st}>{richText(text, el.stroke)}</div>;
}

/** Drawn html block (logo, mockup): its own px layout, scaled to the width it gets. */
function HtmlFit({ el, lang }: { el: CanvasEl; lang: Locale }) {
  const box = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0);
  useEffect(() => {
    const n = box.current;
    if (!n) return;
    const ro = new ResizeObserver(() => setK(Math.min(1, n.clientWidth / el.w)));
    ro.observe(n);
    return () => ro.disconnect();
  }, [el.w]);
  return (
    <div ref={box} style={{ width: "100%", maxWidth: el.w, height: el.h * k, position: "relative", overflow: "hidden", opacity: el.opacity }}>
      {k > 0 && (
        <div className="xs-cv-html-fit" data-l={lang} style={{ position: "absolute", left: 0, top: 0, width: el.w, height: el.h, transform: `scale(${k})`, transformOrigin: "0 0", background: el.bg }}>
          <div className="xs-cv-html" dangerouslySetInnerHTML={{ __html: sanitize(el.html ?? "") }} />
        </div>
      )}
    </div>
  );
}

function Item({ n, lang, fallback }: { n: Node; lang: Locale; fallback?: Locale }): ReactNode {
  const { el, kids } = n;
  if (el.kind === "text") return <Text el={el} lang={lang} fallback={fallback} />;
  if (el.kind === "html") return <HtmlFit el={el} lang={lang} />;
  const ratio = `${el.w} / ${el.h}`;
  if (!kids.length) {
    if (el.kind === "box") {
      // thin rules stay rules; fields keep their shape but never take the whole screen
      if (el.h <= 8) return <div style={{ height: Math.max(1, Math.round(el.h / 2)), background: el.bg, opacity: el.opacity, width: "100%" }} />;
      if (el.w <= 8) return null;
      return <div style={{ aspectRatio: ratio, maxHeight: "30svh", width: "100%", background: el.bg, opacity: el.opacity, borderRadius: el.radius }} />;
    }
    return (
      <div style={{ position: "relative", aspectRatio: ratio, maxHeight: "75svh", width: "100%", overflow: "hidden", borderRadius: el.radius, opacity: el.opacity, background: el.bg }}>
        <ElBody el={el} lang={lang} fallback={fallback} />
      </div>
    );
  }
  // a photo or block carrying copy: the copy flows on top, placed where it sat (top / middle / bottom)
  const mid = kids.reduce((s, k) => s + (k.el.y + k.el.h / 2 - el.y) / el.h, 0) / kids.length;
  const justify = mid < 0.36 ? "flex-start" : mid > 0.64 ? "flex-end" : "center";
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        minHeight: `min(${el.h}px, ${((el.h / el.w) * 100).toFixed(1)}cqw, 85svh)`,
        overflow: "hidden",
        borderRadius: el.radius,
        background: el.kind === "box" ? el.bg : undefined,
        display: "flex",
        flexDirection: "column",
        justifyContent: justify,
        padding: "clamp(16px, 4cqw, 40px)",
      }}
    >
      {el.kind === "image" && (
        <div style={{ position: "absolute", inset: 0, opacity: el.opacity, background: el.bg }}>
          <ElBody el={el} lang={lang} fallback={fallback} />
        </div>
      )}
      <div style={{ position: "relative" }}>
        <Rows nodes={kids} lang={lang} fallback={fallback} />
      </div>
    </div>
  );
}

function Rows({ nodes, lang, fallback }: { nodes: Node[]; lang: Locale; fallback?: Locale }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "clamp(10px, 2.6cqw, 32px)", minWidth: 0 }}>
      {rowsOf(nodes).map((r, i) =>
        r.items.length === 1 ? (
          <div key={i} style={{ minWidth: 0 }}>
            <Item n={r.items[0]} lang={lang} fallback={fallback} />
          </div>
        ) : (
          <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: "clamp(10px, 2.6cqw, 32px)", alignItems: "flex-start" }}>
            {r.items.map((n) => (
              <div key={n.el.id} style={{ flex: `${n.el.w} 1 13rem`, minWidth: "min(100%, 13rem)", maxWidth: "100%" }}>
                <Item n={n} lang={lang} fallback={fallback} />
              </div>
            ))}
          </div>
        ),
      )}
    </div>
  );
}

/** The canvas slide as a responsive page (height follows the content). */
export function CanvasFlow({ canvas, lang, fallback, minHeight, padBottom }: { canvas: SlideCanvas; lang: Locale; fallback?: Locale; minHeight?: string; padBottom?: string }) {
  useEffect(() => canvasFonts(canvas), [canvas]);
  const { bg, roots } = flowOf(canvas);
  const photo = bg.find((e) => e.kind === "image" && e.src);
  return (
    <div className="xs-flow" data-l={lang} style={{ background: canvas.bg ?? "#111", minHeight, containerType: "inline-size" }}>
      {bg.map((e) => (
        <div key={e.id} className="xs-flow-bg" style={{ opacity: e.opacity, background: e.kind === "box" ? e.bg : undefined }}>
          {e === photo && <ElBody el={e} lang={lang} fallback={fallback} />}
        </div>
      ))}
      <div style={{ position: "relative", padding: `clamp(20px, 6cqw, 64px) clamp(16px, 5cqw, 64px) ${padBottom ?? "clamp(24px, 7cqw, 72px)"}` }}>
        <Rows nodes={roots} lang={lang} fallback={fallback} />
      </div>
    </div>
  );
}

