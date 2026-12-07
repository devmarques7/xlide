import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { tx, type CanvasEl, type Locale, type SlideCanvas } from "@/lib/types";
import { CANVAS_H, CANVAS_W, canvasFonts, ElBody, htmlInk, imageFilter, richText, sanitize, textStyle } from "./canvas";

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

/** Longest word per design size on the slide: lines set at the same size stay the same size. */
const Longest = createContext<Map<number, number>>(new Map());

function Text({ el, lang, fallback, frame }: { el: CanvasEl; lang: Locale; fallback?: Locale; frame: Frame }) {
  const text = tx(el.text, lang, fallback);
  if (!text.trim()) return null;
  const size = el.size ?? 48;
  const longest = useContext(Longest).get(size) ?? 0;
  const st: CSSProperties = {
    ...textStyle(el),
    fontSize: flowFont(size, text, el.upper, frame.w, longest),
    WebkitTextStroke: el.stroke ? `max(1px, ${(size / 90 / CANVAS_W) * 100 * 2.4}cqw) ${el.color ?? "currentColor"}` : undefined,
    background: el.bg,
    padding: el.bg ? "0.25em 0.4em" : undefined,
    opacity: el.opacity,
    width: "100%",
    maxWidth: "100%",
  };
  return <div style={st}>{richText(text, el.stroke)}</div>;
}

/** Drawn html block (logo, mockup): its own px layout, scaled to the width it gets. */
function HtmlFit({ el, lang, frame }: { el: CanvasEl; lang: Locale; frame: Frame }) {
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
    <div ref={box} style={{ width: "100%", maxWidth: el.w, height: el.h * k, position: "relative", overflow: "hidden", opacity: el.opacity, ...place(el, frame) }}>
      {k > 0 && (
        <div className="xs-cv-html-fit" data-l={lang} style={{ position: "absolute", left: 0, top: 0, width: el.w, height: el.h, transform: `scale(${k})`, transformOrigin: "0 0", background: el.bg }}>
          <div className="xs-cv-html" style={htmlInk(el)} dangerouslySetInnerHTML={{ __html: sanitize(el.html ?? "") }} />
        </div>
      )}
    </div>
  );
}

function Item({ n, lang, fallback, frame }: { n: Node; lang: Locale; fallback?: Locale; frame: Frame }): ReactNode {
  const { el, kids } = n;
  const tints = (n.tints ?? []).map((t) => <div key={t.id} style={{ position: "absolute", inset: 0, background: t.bg, opacity: t.opacity }} />);
  if (el.kind === "text") return <Text el={el} lang={lang} fallback={fallback} frame={frame} />;
  if (el.kind === "html") return <HtmlFit el={el} lang={lang} frame={frame} />;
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
        {tints}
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
          {tints}
        </div>
      )}
      <div style={{ position: "relative" }}>
        <Rows nodes={kids} lang={lang} fallback={fallback} frame={{ x: el.x, w: el.w }} />
      </div>
    </div>
  );
}

const GAP = "clamp(10px, 2.6cqw, 32px)";
function Tree({ b, lang, fallback, frame }: { b: Block; lang: Locale; fallback?: Locale; frame: Frame }): ReactNode {
  if (b.kind === "leaf") return <Item n={b.n} lang={lang} fallback={fallback} frame={frame} />;
  if (b.kind === "stack")
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: GAP, minWidth: 0 }}>
        {b.items.map((x, i) => (
          <Tree key={i} b={x} lang={lang} fallback={fallback} frame={frame} />
        ))}
      </div>
    );
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: GAP, alignItems: "flex-start" }}>
      {b.items.map((c, i) => (
        // each column is its own container: text sizes follow the column, not the page
        <div key={i} style={{ flex: `${Math.round(c.frame.w)} 1 13rem`, minWidth: "min(100%, 13rem)", maxWidth: "100%", containerType: "inline-size" }}>
          <Tree b={c.b} lang={lang} fallback={fallback} frame={c.frame} />
        </div>
      ))}
    </div>
  );
}

function Rows({ nodes, lang, fallback, frame }: { nodes: Node[]; lang: Locale; fallback?: Locale; frame: Frame }) {
  return nodes.length ? <Tree b={cut(nodes)} lang={lang} fallback={fallback} frame={frame} /> : null;
}

/* ───────── Story: gallery slides on a phone / tablet ─────────
   A slide carried by several loose photos (a grid of references, a mood wall) does not
   survive being cut into columns: the grid shrinks and leaves half the screen empty.
   On a tall screen it becomes an editorial story instead (the XLIDE site look):
   ■ + rule on top, the biggest line large on the left, the next ones "— Title" on the right
   over a rule, then the photos full-bleed, one after the other (auto, tap or the bars),
   filling the rest of the screen, with the counter and the small print underneath. */
type Story = { heads: CanvasEl[]; meta: CanvasEl[]; notes: CanvasEl[]; imgs: CanvasEl[]; blocks: CanvasEl[] };
const reading = (a: CanvasEl, b: CanvasEl) => a.y - b.y || a.x - b.x;

export function storyOf(canvas: SlideCanvas, lang: Locale, fallback?: Locale): Story | null {
  const { bg, roots } = flowOf(canvas);
  if (bg.some((e) => e.kind === "image")) return null; // full-page photo: the normal flow already fills the screen
  // only loose elements: a photo that carries copy is a card, not a gallery
  if (roots.some((n) => n.kids.length)) return null;
  const els = roots.map((n) => n.el);
  const imgs = els.filter((e) => e.kind === "image" && e.src).sort(reading);
  if (imgs.length < 2 || imgs.reduce((a, e) => a + area(e), 0) < CANVAS_W * CANVAS_H * 0.25) return null;
  const texts = els.filter((e) => e.kind === "text" && tx(e.text, lang, fallback).trim()).sort(reading);
  const max = Math.max(0, ...texts.map((e) => e.size ?? 48));
  const heads = texts.filter((e) => (e.size ?? 48) >= max * 0.3 && (e.size ?? 48) >= 40);
  const small = texts.filter((e) => !heads.includes(e));
  return {
    heads,
    meta: small.filter((e) => e.y < CANVAS_H * 0.12),
    notes: small.filter((e) => e.y >= CANVAS_H * 0.12),
    imgs,
    blocks: els.filter((e) => e.kind === "html").sort(reading),
  };
}

/** Size that makes the longest word fill the width (the "Zajno" headline), never above 1.2× the design. */
function fillWidth(text: string, upper: boolean | undefined, size: number, share = 1, tall = "24svh") {
  const longest = Math.max(2, ...text.split(/\s+/).map((w) => w.length));
  const em = /^[\d\s.,:%+–-]+$/.test(text) ? 0.7 : upper ? 0.7 : 0.6; // digits and capitals run wide
  // the width decides, but the line never takes more than a slice of the screen height (photos stay in view)
  return `min(${((92 * share) / (longest * em)).toFixed(2)}cqw, ${tall}, ${Math.round(size * 1.2)}px)`;
}

function Sequence({ imgs, ink }: { imgs: CanvasEl[]; ink: string }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || imgs.length < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => setI((v) => (v + 1) % imgs.length), 3600);
    return () => clearTimeout(t);
  }, [i, paused, imgs.length]);
  const pad = "clamp(16px, 5cqw, 64px)";
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-label={`${i + 1} / ${imgs.length}`}
        onClick={() => setI((v) => (v + 1) % imgs.length)}
        onKeyDown={(e) => (e.key === "ArrowRight" || e.key === " ") && (e.stopPropagation(), setI((v) => (v + 1) % imgs.length))}
        onPointerEnter={(e) => e.pointerType === "mouse" && setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        style={{ position: "relative", flex: "1 1 auto", minHeight: "min(90cqw, 34svh)", margin: `0 ${pad}`, overflow: "hidden", cursor: "pointer", outline: "none" }}
      >
        {imgs.map((e, k) => (
          <img
            key={e.id}
            src={e.src}
            alt=""
            draggable={false}
            loading={k < 2 ? "eager" : "lazy"}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: e.pos ?? "50% 50%",
              filter: imageFilter(e),
              opacity: k === i ? 1 : 0,
              transform: k === i ? "scale(1)" : "scale(1.03)",
              transition: "opacity 700ms ease, transform 3600ms ease-out",
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, padding: `14px ${pad} 0` }}>
        <span style={{ fontFamily: "var(--font-mono, ui-monospace), monospace", fontSize: 12, letterSpacing: "0.04em", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
          {String(i + 1).padStart(2, "0")} / {String(imgs.length).padStart(2, "0")}
        </span>
        <span style={{ display: "flex", gap: 4, flex: 1 }}>
          {imgs.map((e, k) => (
            <button
              key={e.id}
              type="button"
              aria-label={`${k + 1}`}
              onClick={() => setI(k)}
              style={{ flex: 1, height: 14, padding: 0, border: 0, background: "transparent", cursor: "pointer", display: "flex", alignItems: "center" }}
            >
              <span style={{ display: "block", width: "100%", height: k === i ? 3 : 1, background: ink, opacity: k === i ? 1 : 0.35, transition: "height 200ms, opacity 200ms" }} />
            </button>
          ))}
        </span>
        {(["‹", "›"] as const).map((a, d) => (
          <button
            key={a}
            type="button"
            aria-label={a}
            onClick={() => setI((v) => (v + (d ? 1 : imgs.length - 1)) % imgs.length)}
            style={{ border: 0, background: "transparent", color: ink, padding: "0 2px", fontSize: 18, lineHeight: 1, cursor: "pointer", flexShrink: 0 }}
          >
            {a}
          </button>
        ))}
      </div>
    </>
  );
}

function StoryFlow({ canvas, story, lang, fallback, minHeight, padBottom }: { canvas: SlideCanvas; story: Story; lang: Locale; fallback?: Locale; minHeight?: string; padBottom?: string }) {
  const { heads, meta, notes, imgs, blocks } = story;
  const ink = heads[0]?.color ?? notes[0]?.color ?? meta[0]?.color ?? "#111111";
  const pad = "clamp(16px, 5cqw, 64px)";
  const rule = `1px solid ${ink}`;
  const mono: CSSProperties = { fontFamily: "var(--font-mono, ui-monospace), monospace", fontSize: 12, letterSpacing: "0.04em", textTransform: "uppercase" };
  const plain = (e: CanvasEl) => tx(e.text, lang, fallback).replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "");
  return (
    <div
      className="xs-flow"
      data-l={lang}
      style={{ background: canvas.bg ?? "#111", ["--xg-bg" as string]: canvas.bg ?? "#111", color: ink, minHeight: minHeight ?? "100svh", containerType: "inline-size", display: "flex", flexDirection: "column" }}
    >
      {/* ■ ……… meta ……… (rule) */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: `clamp(14px, 4cqw, 28px) ${pad} 0` }}>
        <span style={{ width: 11, height: 11, background: ink, flexShrink: 0 }} />
        <span style={{ ...mono, marginLeft: "auto", textAlign: "right", opacity: 0.8 }}>{meta.map(plain).join(" · ")}</span>
      </div>
      {/* first line big on the left, the others "— Title" on the right over a rule */}
      <div style={{ padding: `clamp(14px, 4cqw, 32px) ${pad} 0` }}>
        {heads.map((e, k) => {
          const text = plain(e);
          const size = e.size ?? 48;
          return k === 0 ? (
            <div key={e.id} style={{ ...textStyle(e), fontSize: fillWidth(text, e.upper, size), lineHeight: 0.88, letterSpacing: "-0.03em", whiteSpace: text.includes(" ") ? "pre-wrap" : "nowrap", color: e.color ?? ink, textAlign: "left", width: "100%" }}>
              {richText(tx(e.text, lang, fallback), e.stroke)}
            </div>
          ) : (
            <div key={e.id} style={{ ...textStyle(e), fontSize: fillWidth("— " + text, e.upper, Math.max(size, 72), 0.8, "9svh"), lineHeight: 1, whiteSpace: text.includes(" ") ? "pre-wrap" : "nowrap", color: e.color ?? ink, textAlign: "right", width: "100%", paddingBottom: "0.22em", borderBottom: rule, marginTop: "0.3em" }}>
              — {richText(tx(e.text, lang, fallback), e.stroke)}
            </div>
          );
        })}
        {blocks.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 14 }}>
            {blocks.map((e) => (
              <div key={e.id} style={{ flex: `0 1 ${Math.min(e.w, 360)}px`, minWidth: 0 }}>
                <HtmlFit el={e} lang={lang} frame={PAGE_FRAME} />
              </div>
            ))}
          </div>
        )}
      </div>
      {/* the photos, full-bleed, one after the other */}
      <div style={{ display: "flex", flexDirection: "column", flex: "1 1 auto", marginTop: "clamp(14px, 4cqw, 32px)" }}>
        <Sequence imgs={imgs} ink={ink} />
      </div>
      {/* small print */}
      <div style={{ padding: `clamp(16px, 4cqw, 32px) ${pad} ${padBottom ?? "clamp(20px, 6cqw, 48px)"}`, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr)", gap: "8px clamp(12px, 4cqw, 40px)", alignItems: "baseline" }}>
        {notes.length > 0 && <span style={{ ...mono, fontSize: 11, opacity: 0.7 }}>{plain(heads[1] ?? heads[0] ?? notes[0]).slice(0, 24)} ↘</span>}
        {notes.map((e, k) => (
          <p key={e.id} style={{ ...textStyle(e), gridColumn: 2, gridRow: k + 1, fontSize: Math.max(13, Math.min(e.size ?? 14, 18)), lineHeight: 1.35, margin: 0, color: e.color ?? ink }}>
            {richText(tx(e.text, lang, fallback), e.stroke)}
          </p>
        ))}
      </div>
    </div>
  );
}

/** The canvas slide as a responsive page (height follows the content). */
export function CanvasFlow({ canvas, lang, fallback, minHeight, padBottom }: { canvas: SlideCanvas; lang: Locale; fallback?: Locale; minHeight?: string; padBottom?: string }) {
  useEffect(() => canvasFonts(canvas), [canvas]);
  const story = useMemo(() => storyOf(canvas, lang, fallback), [canvas, lang, fallback]);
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
  if (story) return <StoryFlow canvas={canvas} story={story} lang={lang} fallback={fallback} minHeight={minHeight} padBottom={padBottom} />;
  return (
    <div className="xs-flow" data-l={lang} style={{ background: canvas.bg ?? "#111", ["--xg-bg" as string]: canvas.bg ?? "#111", minHeight, containerType: "inline-size" }}>
      {bg.map((e) => (
        <div key={e.id} className="xs-flow-bg" style={{ opacity: e.opacity, background: e.kind === "box" ? e.bg : undefined }}>
          {e === photo && <ElBody el={e} lang={lang} fallback={fallback} />}
        </div>
      ))}
      <div style={{ position: "relative", padding: `clamp(20px, 6cqw, 64px) clamp(16px, 5cqw, 64px) ${padBottom ?? "clamp(24px, 7cqw, 72px)"}` }}>
        <Longest.Provider value={longest}>
          <Rows nodes={roots} lang={lang} fallback={fallback} frame={PAGE_FRAME} />
        </Longest.Provider>
      </div>
    </div>
  );
}

