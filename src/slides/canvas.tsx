import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { tx, type CanvasEl, type Locale, type SlideCanvas } from "@/lib/types";
import { loadFont } from "./fonts";

/** Free canvas slides are drawn on a fixed 1920×1080 page and scaled to fit their box. */
export const CANVAS_W = 1920;
export const CANVAS_H = 1080;

/** Scale + offset that fit the 1920×1080 page inside an element. */
export function useCanvasFit<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState({ k: 0, x: 0, y: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const k = Math.min(el.clientWidth / CANVAS_W, el.clientHeight / CANVAS_H) || 0;
      setFit({ k, x: (el.clientWidth - CANVAS_W * k) / 2, y: (el.clientHeight - CANVAS_H * k) / 2 });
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
    fontFamily: el.font ? `"${el.font}", Arial, sans-serif` : undefined,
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

/** One element's content (without the positioning box). */
export function ElBody({ el, lang, fallback, editing }: { el: CanvasEl; lang: Locale; fallback?: Locale; editing?: ReactNode }) {
  if (el.kind === "text") return editing ? <>{editing}</> : <div style={textStyle(el)}>{tx(el.text, lang, fallback)}</div>;
  if (el.kind === "image")
    return el.src ? (
      <img
        src={el.src}
        alt=""
        draggable={false}
        style={{ width: "100%", height: "100%", objectFit: el.fit ?? "cover", objectPosition: el.pos ?? "50% 50%", filter: el.gray ? "grayscale(1)" : undefined, display: "block" }}
      />
    ) : (
      <div className="xs-cv-empty">
        <span>＋</span>
      </div>
    );
  if (el.kind === "html") return <div className="xs-cv-html" dangerouslySetInnerHTML={{ __html: sanitize(el.html ?? "") }} />;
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
export function CanvasStage({ canvas, lang, fallback }: { canvas: SlideCanvas; lang: Locale; fallback?: Locale }) {
  const [ref, fit] = useCanvasFit<HTMLDivElement>();
  useEffect(() => canvasFonts(canvas), [canvas]);
  return (
    <div ref={ref} className="xs-art">
      {fit.k > 0 && (
        <div className="xs-cv" data-l={lang} style={{ background: canvas.bg ?? "#111", transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.k})` }}>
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
