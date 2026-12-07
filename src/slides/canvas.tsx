import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { tx, type CanvasEl, type Locale, type SlideCanvas } from "@/lib/types";
import { CanvasFlow } from "./flow";
import { loadFont } from "./fonts";

/** Free canvas slides are drawn on a fixed 1920×1080 page and scaled to fit their box. */
export const CANVAS_W = 1920;
export const CANVAS_H = 1080;

/** Scale + offset that fit the 1920×1080 page inside an element. */
export function useCanvasFit<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState({ k: 0, x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const k = Math.min(el.clientWidth / CANVAS_W, el.clientHeight / CANVAS_H) || 0;
      setFit({ k, x: (el.clientWidth - CANVAS_W * k) / 2, y: (el.clientHeight - CANVAS_H * k) / 2, w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, fit] as const;
}

/** Strips scripts, frames and inline event handlers from html blocks (they render for every viewer). */
const cache = new Map<string, string>();
export function sanitize(html: string): string {
  const hit = cache.get(html);
  if (hit != null) return hit;
  let out = html;
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
    doc.querySelectorAll("script,iframe,object,embed,frame,frameset,meta,base,form").forEach((n) => n.remove());
    doc.querySelectorAll("*").forEach((n) => {
      for (const a of [...n.attributes]) {
        const v = a.value.trim().toLowerCase();
        if (a.name.startsWith("on") || ((a.name === "href" || a.name === "src" || a.name === "xlink:href") && v.startsWith("javascript:"))) n.removeAttribute(a.name);
      }
    });
    out = doc.body.innerHTML;
  }
  if (cache.size > 400) cache.clear();
  cache.set(html, out);
  return out;
}

export function textStyle(el: CanvasEl): CSSProperties {
  return {
    // linked to the deck kit: the role's font when the deck has one, else the last family picked
    fontFamily: el.fontRole
      ? `var(--idf-${el.fontRole === "heading" ? "head" : el.fontRole}, ${el.font ? `"${el.font}"` : "inherit"}), Arial, sans-serif`
      : el.font ? `"${el.font}", Arial, sans-serif` : undefined,
    fontSize: el.size ?? 48,
    fontWeight: el.weight ?? 500,
    fontStyle: el.italic ? "italic" : undefined,
    textTransform: el.upper ? "uppercase" : undefined,
    letterSpacing: el.tracking != null ? `${el.tracking}em` : undefined,
    lineHeight: el.lh ?? 1.1,
    textAlign: el.align ?? "left",
    color: el.stroke ? "transparent" : (el.color ?? "inherit"),
    WebkitTextStroke: el.stroke ? `${Math.max(1.5, (el.size ?? 48) / 90)}px ${el.color ?? "currentColor"}` : undefined,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  };
}

export function boxStyle(el: CanvasEl): CSSProperties {
  return {
    position: "absolute",
    left: el.x,
    top: el.y,
    width: el.w,
    height: el.h,
    zIndex: el.z ?? 1,
    opacity: el.opacity,
    transform: el.rot ? `rotate(${el.rot}deg)` : undefined,
    borderRadius: el.radius,
    background: el.kind !== "image" ? el.bg : el.bg,
    overflow: el.kind === "text" ? "visible" : "hidden",
  };
}

/* Partial colours inside a text: {#FF4D1F}these words{/} */
const RUN = /\{(#[0-9a-fA-F]{3,8})\}([\s\S]*?)\{\/\}/g;
export function richText(text: string, stroke?: boolean): ReactNode {
  if (!text.includes("{#")) return text;
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(RUN)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(
      <span key={m.index} style={stroke ? { WebkitTextStrokeColor: m[1] } : { color: m[1] }}>
        {m[2]}
      </span>,
    );
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}
const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Markup → HTML for the inline text editor. */
export function richToHtml(text: string): string {
  let html = "";
  let last = 0;
  for (const m of text.matchAll(RUN)) {
    html += escHtml(text.slice(last, m.index)) + `<span style="color:${m[1]}">${escHtml(m[2])}</span>`;
    last = m.index! + m[0].length;
  }
  return (html + escHtml(text.slice(last))).replace(/\n/g, "<br>");
}
const rgbHex = (c: string) => {
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? "#" + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("").toUpperCase() : c;
};
/** Inline text editor DOM → markup (keeps coloured runs, line breaks). */
export function htmlToRich(root: HTMLElement): string {
  let out = "";
  const walk = (n: Node, color?: string) => {
    if (n.nodeType === 3) {
      const t = n.textContent ?? "";
      out += color ? `{${color}}${t}{/}` : t;
      return;
    }
    if (!(n instanceof HTMLElement)) return;
    if (n.tagName === "BR") return void (out += "\n");
    const block = n !== root && (n.tagName === "DIV" || n.tagName === "P");
    if (block && out && !out.endsWith("\n")) out += "\n";
    // the editor box itself carries the element colour: only inner runs are partial colours
    const c = n === root ? "" : n.style?.color || n.getAttribute("color") || "";
    const next = c ? rgbHex(c) : color;
    n.childNodes.forEach((ch) => walk(ch, next));
  };
  walk(root);
  return out.replace(/\{(#[0-9A-Fa-f]+)\}([^{]*)\{\/\}\{\1\}/g, "{$1}$2").replace(/\n$/, "");
}

/** CSS filter for an image frame (B/W, brightness, contrast, saturation, blur). */
export function imageFilter(el: CanvasEl): string | undefined {
  const f = [
    el.gray ? "grayscale(1)" : "",
    el.bri != null && el.bri !== 1 ? `brightness(${el.bri})` : "",
    el.con != null && el.con !== 1 ? `contrast(${el.con})` : "",
    el.sat != null && el.sat !== 1 ? `saturate(${el.sat})` : "",
    el.blur ? `blur(${el.blur}px)` : "",
  ].filter(Boolean);
  return f.length ? f.join(" ") : undefined;
}

/** Drawn blocks (graphic elements) paint with currentColor = el.color; --xg-bg is the colour behind
 *  them (frame fill, else the page background set on .xs-cv) for knock-out details. */
export function htmlInk(el: CanvasEl): CSSProperties | undefined {
  if (!el.color && !el.bg) return undefined;
  return { color: el.color, ...(el.bg && { ["--xg-bg" as string]: el.bg }) } as CSSProperties;
}

/** One element's content (without the positioning box). */
export function ElBody({ el, lang, fallback, editing }: { el: CanvasEl; lang: Locale; fallback?: Locale; editing?: ReactNode }) {
  if (el.kind === "text") return editing ? <>{editing}</> : <div style={textStyle(el)}>{richText(tx(el.text, lang, fallback), el.stroke)}</div>;
  if (el.kind === "image")
    return el.src ? (
      <div style={{ width: "100%", height: "100%", overflow: "hidden" }}>
        <img
          src={el.src}
          alt=""
          draggable={false}
          style={{
            width: "100%",
            height: "100%",
            objectFit: el.fit ?? "cover",
            objectPosition: el.pos ?? "50% 50%",
            filter: imageFilter(el),
            display: "block",
            // zoom keeps the focus point (pos) still: same point of the photo stays at the same point of the frame
            ...(el.crop && el.crop > 1 && el.fit !== "contain" && { transform: `scale(${el.crop})`, transformOrigin: el.pos ?? "50% 50%" }),
          }}
        />
      </div>
    ) : (
      <div className="xs-cv-empty">
        <span>＋</span>
      </div>
    );
  if (el.kind === "html") return <div className="xs-cv-html" style={htmlInk(el)} dangerouslySetInnerHTML={{ __html: sanitize(el.html ?? "") }} />;
  return null;
}

/** Loads every family a canvas uses: element fonts and font-family names inside html blocks. */
export function canvasFonts(canvas?: SlideCanvas) {
  for (const el of canvas?.els ?? []) {
    if (el.font) loadFont(el.font);
    if (el.html) for (const m of el.html.matchAll(/font-family:\s*(?:&quot;|["'])?([A-Za-z0-9 ]+?)(?:&quot;|["'])?\s*[,;"]/g)) loadFont(m[1].trim());
  }
}

/** Read-only canvas page, scaled into its parent (slides, present, view, thumbnails). */
export function CanvasStage({ canvas, lang, fallback, responsive, padBottom }: { canvas: SlideCanvas; lang: Locale; fallback?: Locale; responsive?: boolean; padBottom?: string }) {
  const [ref, fit] = useCanvasFit<HTMLDivElement>();
  useEffect(() => canvasFonts(canvas), [canvas]);
  // Live on a tall or narrow screen (phone, tablet upright): re-lay the page out as a scrolling flow.
  const flow = responsive && fit.w > 0 && (fit.w / fit.h < 0.9 || fit.w < 640);
  return (
    <div ref={ref} className={flow ? "xs-art xs-art-flow" : "xs-art"}>
      {flow && <CanvasFlow canvas={canvas} lang={lang} fallback={fallback} minHeight="100%" padBottom={padBottom} />}
      {!flow && fit.k > 0 && (
        <div className="xs-cv" data-l={lang} style={{ background: canvas.bg ?? "#111", ["--xg-bg" as string]: canvas.bg ?? "#111", transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.k})` }}>
          {[...canvas.els]
            .sort((a, b) => (a.z ?? 1) - (b.z ?? 1))
            .map((el) => (
              <div key={el.id} style={boxStyle(el)}>
                <ElBody el={el} lang={lang} fallback={fallback} />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
