import { fillBrandText } from "./brand-text";
import { useLook } from "./look";
import { createContext, memo, type CSSProperties, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { tx, type CanvasEl, type Locale, type SlideCanvas } from "@/lib/types";
import { CanvasFlow } from "./flow";
import { loadFont } from "./fonts";
import { parseInstagramProfile, parseVideo } from "../../shared/board.js";

/** Free canvas slides are drawn on a fixed 1920×1080 page and scaled to fit their box. */
export const CANVAS_W = 1920;
export const CANVAS_H = 1080;
/** The phone page (a slide's own phone layout). */
export const PHONE_W = 1080;
export const PHONE_H = 1920;
/** "Só na horizontal" (link do cliente): mostra sempre a página 1920×1080, nunca o pôster nem a página do celular. */
export const DeskOnlyCtx = createContext(false);
/** Phone-shaped box: what gets the poster (automatic) or the slide's own phone page. */
export const phoneBox = (w: number, h: number) => w / h < 0.9 || w < 640;

/** Scale + offset that fit the 1920×1080 page inside an element. */
export function useCanvasFit<T extends HTMLElement>(W = CANVAS_W, H = CANVAS_H) {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState({ k: 0, x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const k = Math.min(el.clientWidth / W, el.clientHeight / H) || 0;
      setFit({ k, x: (el.clientWidth - W * k) / 2, y: (el.clientHeight - H * k) / 2, w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);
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
    wordSpacing: el.ws ? `${el.ws}em` : undefined,
    lineHeight: el.lh ?? 1.1,
    textAlign: el.align ?? "left",
    // justificar: espalha pela largura toda, inclusive a última linha (ou uma linha só)
    textAlignLast: el.align === "justify" ? "justify" : undefined,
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
    // linhas finas (1–3 px) nunca somem quando o slide é desenhado em escala menor: no mínimo 1 px na tela
    width: el.kind === "box" && el.w <= 3 && el.h > el.w ? `max(${el.w}px, calc(1px / var(--xs-k, 1)))` : el.w,
    height: el.kind === "box" && el.h <= 3 && el.w >= el.h ? `max(${el.h}px, calc(1px / var(--xs-k, 1)))` : el.h,
    zIndex: el.z ?? 1,
    opacity: el.opacity,
    transform: el.rot ? `rotate(${el.rot}deg)` : undefined,
    borderRadius: el.radius,
    ...(el.border ? { border: `${el.border}px solid ${el.borderColor ?? el.color ?? "#1D1D1F"}`, boxSizing: "border-box" as const } : {}),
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

/** Videos in slides: "play" (present, view, site — with its sound if set), "muted" (editor, previews),
 *  "still" (thumbnails, print / PDF: only the first frame, the element's photo). */
export type VideoMode = "play" | "muted" | "still";
export const VideoModeCtx = createContext<VideoMode>("still");

function mediaStyle(el: CanvasEl): CSSProperties {
  return {
    width: "100%",
    height: "100%",
    objectFit: el.fit ?? "cover",
    objectPosition: el.pos ?? "50% 50%",
    filter: imageFilter(el),
    display: "block",
    // zoom keeps the focus point (pos) still: same point of the photo stays at the same point of the frame
    ...(el.crop && el.crop > 1 && el.fit !== "contain" && { transform: `scale(${el.crop})`, transformOrigin: el.pos ?? "50% 50%" }),
  };
}

/** The video over its first frame: starts on its own when it is on screen, pauses when it is not.
 *  With sound, a browser may refuse to start it before a tap: it then plays muted with a "sound" button. */
function CanvasVideo({ el, mode }: { el: CanvasEl; mode: VideoMode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [tap, setTap] = useState(false);
  const [blocked, setBlocked] = useState(false);
  // the first frame (photo) stays in view until the video really plays: no black flash while it loads
  const [on, setOn] = useState(false);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    setOn(false);
    setBlocked(false);
    const sound = mode === "play" && !!el.audio;
    v.muted = !sound;
    setTap(false);
    // o navegador pode recusar até o vídeo mudo (iPhone em Modo de Pouca Energia, economia de dados):
    // aí ele toca no primeiro toque em qualquer lugar da página, e um ▶ aparece por cima enquanto isso
    let seen = false;
    const retry = () => { if (seen) v.play().then(() => setBlocked(false)).catch(() => {}); };
    const arm = () => { setBlocked(true); document.addEventListener("pointerdown", retry, { once: true, capture: true }); document.addEventListener("keydown", retry, { once: true, capture: true }); };
    const play = () =>
      v.play().then(() => setBlocked(false)).catch(() => {
        if (v.muted) return arm();
        v.muted = true;
        setTap(true);
        v.play().catch(arm);
      });
    // the cut: starts at clipIn, and at clipOut goes back to clipIn (loop) or stops there (once)
    const a = el.clipIn ?? 0;
    const b = el.clipOut;
    const toStart = () => {
      if (a > 0 && Math.abs(v.currentTime - a) > 0.05) v.currentTime = a;
    };
    const tick = () => {
      if (b == null || v.currentTime < b) return;
      if (el.loop === false) v.pause();
      else (v.currentTime = a), v.play().catch(() => {});
    };
    const ended = () => el.loop !== false && ((v.currentTime = a), v.play().catch(() => {}));
    // per frame where the browser allows it (timeupdate alone comes ~4× a second: the cut would overshoot)
    type RVFC = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (id: number) => void };
    const rv = v as RVFC;
    let fid = 0;
    const frame = () => (tick(), (fid = rv.requestVideoFrameCallback!(frame)));
    if (b != null && rv.requestVideoFrameCallback) fid = rv.requestVideoFrameCallback(frame);
    if (v.readyState >= 1) toStart();
    v.addEventListener("loadedmetadata", toStart);
    v.addEventListener("timeupdate", tick);
    v.addEventListener("ended", ended);
    const io = new IntersectionObserver(([e]) => ((seen = e.isIntersecting && e.intersectionRatio >= 0.25) ? play() : v.pause()), { threshold: [0, 0.25, 0.6] });
    io.observe(v);
    return () => {
      io.disconnect();
      document.removeEventListener("pointerdown", retry, { capture: true });
      document.removeEventListener("keydown", retry, { capture: true });
      v.pause();
      v.removeEventListener("loadedmetadata", toStart);
      v.removeEventListener("timeupdate", tick);
      v.removeEventListener("ended", ended);
      if (fid) rv.cancelVideoFrameCallback?.(fid);
    };
  }, [el.video, el.audio, el.clipIn, el.clipOut, el.loop, mode]);
  const cut = el.clipIn != null || el.clipOut != null;
  return (
    <>
      <video
        ref={ref}
        className="xs-video"
        src={el.video}
        poster={el.src || undefined}
        loop={el.loop !== false && !cut}
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        disableRemotePlayback
        onPlaying={() => setOn(true)}
        style={{ ...mediaStyle(el), position: "absolute", inset: 0, opacity: on || !el.src ? 1 : 0, transition: "opacity 180ms ease" }}
      />
      {blocked && mode === "play" && (
        <button
          type="button"
          aria-label="Play"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); ref.current?.play().then(() => setBlocked(false)).catch(() => {}); }}
          style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: 96, height: 96, display: "grid", placeItems: "center", background: "rgb(0 0 0 / 0.55)", color: "#fff", border: 0, fontSize: 34, cursor: "pointer" }}
        >
          ▶
        </button>
      )}
      {tap && (
        <button
          type="button"
          className="xs-video-sound"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            const v = ref.current;
            if (v) (v.muted = false), v.play().catch(() => {}), setTap(false);
          }}
        >
          🔊
        </button>
      )}
    </>
  );
}

/** A page link that plays in an image frame: the player address (built from the parsed id, never the raw link),
 *  whether it is vertical (reel, TikTok, profile) and whether it is a profile feed. null = not a known player. */
export function embedOf(url?: string): { src: string; tall: boolean; profile: boolean; provider: string } | null {
  if (!url) return null;
  const user = parseInstagramProfile(url);
  if (user) return { src: `https://www.instagram.com/${user}/embed/`, tall: true, profile: true, provider: "instagram" };
  const v = parseVideo(url) as { provider: string; inline: string; url: string } | null;
  if (!v || v.provider === "file") return null;
  const tall = v.provider === "tiktok" || (v.provider === "instagram" && /\/(reels?|tv)\//i.test(v.url)) || /\/shorts\//i.test(url);
  return { src: v.inline, tall, profile: false, provider: v.provider };
}
/** The cover the host gives for a link (YouTube only), for thumbnails, print and PDF. */
export const embedCover = (url?: string): string | null => ((url && (parseVideo(url) as { poster?: string | null } | null)?.poster) || null);

/** The player of a link inside its frame. In the editor ("muted") it does not take clicks, so the frame can be moved;
 *  presenting ("play") it can be tapped (Instagram plays on a tap). */
function CanvasEmbed({ el, mode }: { el: CanvasEl; mode: VideoMode }) {
  const e = embedOf(el.embed);
  if (!e) return null;
  return (
    <iframe
      src={e.src}
      title={e.provider}
      loading="lazy"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, background: "#111", pointerEvents: mode === "play" ? "auto" : "none" }}
    />
  );
}

/** One element's content (without the positioning box). */
export function ElBody({ el, lang, fallback, editing }: { el: CanvasEl; lang: Locale; fallback?: Locale; editing?: ReactNode }) {
  const mode = useContext(VideoModeCtx);
  const { brand } = useLook();
  if (el.kind === "text") return editing ? <>{editing}</> : <div style={textStyle(el)}>{richText(tx(el.text, lang, fallback), el.stroke)}</div>;
  if (el.kind === "image")
    return el.src || el.video || el.embed ? (
      <div style={{ width: "100%", height: "100%", overflow: "hidden", position: "relative", background: !el.src ? "#111" : undefined }}>
        {el.src && <img src={el.src} alt="" draggable={false} style={mediaStyle(el)} />}
        {el.embed && mode !== "still" && <CanvasEmbed el={el} mode={mode} />}
        {el.embed && mode === "still" && !el.src && <span className="xs-video-mark">▶ {embedOf(el.embed)?.provider ?? ""}</span>}
        {el.video && mode !== "still" && <CanvasVideo el={el} mode={mode} />}
        {el.video && !el.src && mode === "still" && <span className="xs-video-mark">▶</span>}
      </div>
    ) : (
      <div className="xs-cv-empty">
        <span>＋</span>
      </div>
    );
  if (el.kind === "html" && el.k && Math.abs(el.k - 1) > 0.001)
    return (
      <div style={{ position: "absolute", left: 0, top: 0, width: el.w / el.k, height: el.h / el.k, transform: `scale(${el.k})`, transformOrigin: "0 0" }}>
        <div className="xs-cv-html" style={htmlInk(el)} dangerouslySetInnerHTML={{ __html: sanitize(fillBrandText(el.html ?? "", brand)) }} />
      </div>
    );
  if (el.kind === "html") return <div className="xs-cv-html" style={htmlInk(el)} dangerouslySetInnerHTML={{ __html: sanitize(fillBrandText(el.html ?? "", brand)) }} />;
  return null;
}

/** ElBody que só redesenha quando o próprio elemento muda (selecionar outro item não redesenha os demais). */
export const ElBodyMemo = memo(ElBody, (a, b) => a.el === b.el && a.lang === b.lang && a.fallback === b.fallback && !a.editing && !b.editing);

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
  // Live on a tall or narrow screen (phone, tablet upright): re-lay the page out as a poster that fills the screen.
  const deskOnly = useContext(DeskOnlyCtx);
  const flow = responsive && !deskOnly && fit.w > 0 && phoneBox(fit.w, fit.h);
  return (
    <div ref={ref} className={flow ? "xs-art xs-art-flow" : "xs-art"}>
      {flow && canvas.phone && <PhonePage phone={canvas.phone} lang={lang} fallback={fallback} w={fit.w} h={fit.h} />}
      {flow && !canvas.phone && <CanvasFlow canvas={canvas} lang={lang} fallback={fallback} padBottom={padBottom} />}
      {!flow && fit.k > 0 && (
        <div className="xs-cv" data-l={lang} style={{ background: canvas.bg ?? "#111", ["--xg-bg" as string]: canvas.bg ?? "#111", ["--xs-k" as string]: fit.k, transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.k})` }}>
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

/** A slide's own phone page (1080×1920), fitted into a w×h box; the band around it takes its colour. */
export function PhonePage({ phone, lang, fallback, w, h }: { phone: NonNullable<SlideCanvas["phone"]>; lang: Locale; fallback?: Locale; w: number; h: number }) {
  useEffect(() => canvasFonts(phone as SlideCanvas), [phone]);
  const k = Math.min(w / PHONE_W, h / PHONE_H) || 0;
  const bg = phone.bg ?? "#111";
  return (
    <div style={{ position: "absolute", inset: 0, background: bg, overflow: "hidden" }}>
      {k > 0 && (
        <div className="xs-cv" data-l={lang} style={{ width: PHONE_W, height: PHONE_H, background: bg, ["--xg-bg" as string]: bg, ["--xs-k" as string]: k, transform: `translate(${(w - PHONE_W * k) / 2}px, ${(h - PHONE_H * k) / 2}px) scale(${k})` }}>
          {[...phone.els]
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

/** Narrow screens outside the stage (site): the slide's phone page if it has one, else the automatic poster. */
export function CanvasPoster({ canvas, lang, fallback, height }: { canvas: SlideCanvas; lang: Locale; fallback?: Locale; height: string }) {
  const [ref, fit] = useCanvasFit<HTMLDivElement>(PHONE_W, PHONE_H);
  return (
    <div ref={ref} style={{ position: "relative", height, overflow: "hidden" }}>
      {canvas.phone ? <PhonePage phone={canvas.phone} lang={lang} fallback={fallback} w={fit.w} h={fit.h} /> : <CanvasFlow canvas={canvas} lang={lang} fallback={fallback} height="100%" />}
    </div>
  );
}
