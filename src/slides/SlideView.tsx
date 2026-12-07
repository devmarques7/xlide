import { ArrowUpRight, CornerDownRight } from "lucide-react";
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LogoGlyph } from "@/components/logo";
import { ICONS } from "@/lib/icons";
import { tx, type EntryAnim, type Locale, type LText, type Slide } from "@/lib/types";
import { cn } from "@/lib/utils";
import { onAccent, useLook } from "./look";
import { loadFont } from "./fonts";
import { BrandAbout, BrandCover, BrandFeature, BrandGlyphs, BrandHierarchy, BrandIcons, BrandImage, BrandIndex, BrandMission, BrandMockup, BrandNumbers, BrandPalette, BrandSection, BrandText, BrandTones, BrandTypeface, BrandUsage, BrandWelcome } from "./brand";
import { PitchCover, PitchFeature, PitchNumbers, PitchSplit, PitchStatement, PitchTeam, PitchToc } from "./pitch";
import { FillImage, FillText } from "./fill";
import { Lyrics } from "./lyrics";
import { CanvasStage, VideoModeCtx, type VideoMode } from "./canvas";
import { Rich } from "./rich";
import { SlideImage } from "./slide-image";
import "./slides.css";

export { SlideImage };

interface Props {
  slide: Slide;
  lang: Locale;
  fallback?: Locale;
  /** Live = presenting/viewing: enforces readable minimum sizes and allows scrolling. */
  live?: boolean;
  /** Reader text scale (1 = 100%). */
  scale?: number;
  /** Run background motion (big preview and presenting; thumbnails stay still). */
  animate?: boolean;
  className?: string;
  /** Entry animation to use instead of the slide's / deck's (editor preview). */
  entry?: EntryAnim;
  /** Change it to play the entry animation again. */
  replay?: number;
  /** Videos: "play" (default when live / animate), "muted" (editor previews), "still" (first frame). */
  video?: VideoMode;
}

const REDUCED = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const ENTRY_SPEED = { fast: [0.45, 0.07], normal: [0.75, 0.13], slow: [1.15, 0.22] } as const;
/** The items that come in: canvas elements, flow blocks, or the blocks of a layout. */
function entryItems(root: HTMLElement): HTMLElement[] {
  const cv = root.querySelector<HTMLElement>(".xs-cv");
  if (cv) return [...cv.children] as HTMLElement[];
  const flow = root.querySelector(".xs-flow");
  if (flow) return ([...flow.querySelectorAll<HTMLElement>("[data-it]")]).filter((n) => !n.parentElement?.closest("[data-it]"));
  let box = root.firstElementChild as HTMLElement | null;
  while (box && box.children.length === 1) box = box.firstElementChild as HTMLElement | null;
  return box ? ([...box.children] as HTMLElement[]) : [];
}
/** Plays the entry animation: orders the items as they are read, sets their side and distance. */
export function useEntry(ref: React.RefObject<HTMLElement | null>, entry: EntryAnim | undefined, on: boolean, deps: unknown[]) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.removeAttribute("data-run");
    if (!on || !entry || entry.style === "none" || REDUCED()) return;
    let raf = 0;
    let tries = 0;
    const play = () => {
    const box = root.getBoundingClientRect();
    const found = box.width ? entryItems(root) : [];
    // the canvas draws its page one frame later (it measures its box first): wait for it
    if (!found.length) return void (tries++ < 20 && (raf = requestAnimationFrame(play)));
    const items = found
      .map((n) => ({ n, r: n.getBoundingClientRect() }))
      .filter((x) => x.r.width > 0 && x.r.height > 0)
      // reading order: rows (a small tolerance), then left to right
      .sort((a, b) => (Math.abs(a.r.top - b.r.top) > box.height * 0.04 ? a.r.top - b.r.top : a.r.left - b.r.left));
    const [dur, step] = ENTRY_SPEED[entry.speed ?? "normal"];
    items.forEach(({ n, r }, i) => {
      const k = n.offsetWidth ? r.width / n.offsetWidth : 1; // the canvas page is scaled: distances in its own px
      n.setAttribute("data-it", "");
      n.style.setProperty("--i", String(entry.seq === false ? 0 : Math.min(i, 24)));
      n.style.setProperty("--dir", r.left + r.width / 2 < box.left + box.width / 2 ? "-1" : "1");
      n.style.setProperty("--mv", `${Math.round((box.width * 0.07) / (k || 1))}px`);
    });
    root.style.setProperty("--xs-dur", `${dur}s`);
    root.style.setProperty("--xs-step", `${step}s`);
    void root.offsetWidth; // restart the animation
    root.setAttribute("data-run", "");
    };
    play();
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function SlideView({ slide, lang, fallback, live, scale = 1, animate, className, entry: entryProp, replay, video }: Props) {
  const look = useLook();
  const root = useRef<HTMLDivElement>(null);
  const entry = entryProp ?? slide.entry ?? look.entry;
  const [poster, setPoster] = useState(false);
  // the canvas switches between page and poster with the size: play again when it does
  useEffect(() => {
    const n = root.current;
    if (!n || !(live || animate) || !entry || entry.style === "none") return;
    const ro = new ResizeObserver(() => setPoster(n.clientWidth / Math.max(1, n.clientHeight) < 0.9 || n.clientWidth < 640));
    ro.observe(n);
    return () => ro.disconnect();
  }, [live, animate, entry]);
  useEntry(root, entry, !!(live || animate), [slide.id, entry?.style, entry?.seq, entry?.speed, replay, lang, poster, !!(live || animate)]);
  const T = (v: LText | undefined) => tx(v, lang, fallback);
  const Layout = LAYOUT_COMPONENTS[slide.layout] ?? Statement;
  const pitch = slide.layout.startsWith("pitch-");
  const brand = slide.layout.startsWith("brand-");
  const tone = slide.tone ?? (slide.layout === "pitch-cover" ? "dark" : BRAND_DEFAULT_TONE[slide.layout]);
  const theme = brand ? look.theme : undefined;
  const idf = look.fonts;
  useEffect(() => {
    loadFont(theme?.heading);
    loadFont(theme?.body);
    loadFont(idf?.heading);
    loadFont(idf?.body);
    loadFont(idf?.accent);
  }, [theme?.heading, theme?.body, idf?.heading, idf?.body, idf?.accent]);
  const onAcc = onAccent(look.accent);
  return (
    <div
      className={cn("xs", slide.inverse && "inverse", pitch && "tpl-pitch", brand && "tpl-brand", (idf?.heading || idf?.body) && "has-idf", className)}
      data-layout={slide.layout}
      data-tone={tone}
      data-live={live ? "" : undefined}
      data-animate={animate || live ? "" : undefined}
      data-entry={(live || animate) && entry && entry.style !== "none" && !REDUCED() ? entry.style : undefined}
      ref={root}
      style={
        {
          "--k": scale,
          "--accent": look.accent,
          // brand decks: dark text on a light accent uses the deck's own dark colour
          "--on-accent": theme?.dark && onAcc !== "#ffffff" ? theme.dark : onAcc,
          ...(idf?.heading && { "--idf-head": `"${idf.heading}"` }),
          ...(idf?.body && { "--idf-body": `"${idf.body}"` }),
          ...(idf?.accent && { "--idf-accent": `"${idf.accent}"` }),
          ...(theme && {
            "--br-light": theme.light,
            "--br-dark": theme.dark,
            "--br-head-font": theme.heading ? `"${theme.heading}"` : undefined,
            "--br-body-font": theme.body ? `"${theme.body}"` : undefined,
          }),
        } as CSSProperties
      }
      lang={lang}
    >
      <VideoModeCtx.Provider value={video ?? (live || animate ? "play" : "still")}>
        <Layout s={slide} T={T} lang={lang} live={live} />
      </VideoModeCtx.Provider>
    </div>
  );
}

type LayoutProps = { s: Slide; T: (v: LText | undefined) => string; lang?: Locale; live?: boolean };

function Lines({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((l, i) => (
        <span key={i}>{l || " "}</span>
      ))}
    </>
  );
}

function Display({ text, className, as: Tag = "h2" }: { text: string; className?: string; as?: "h1" | "h2" }) {
  if (!text) return null;
  return (
    <Tag className={cn("xs-display", className)}>
      <Lines text={text} />
    </Tag>
  );
}

const pad2 = (n: number) => String(n + 1).padStart(2, "0");

/** Aura: centred title over a slow, blurred colour field with film grain. */
function Aura({ s, T }: LayoutProps) {
  return (
    <div className="xs-aura">
      <div className="xs-aura-bg" aria-hidden>
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="xs-aura-grain" aria-hidden />
      <div className="xs-pad xs-aura-content">
        <LogoGlyph className="xs-aura-mark" />
        <h1 className="xs-aura-title">
          {T(s.title)
            .split("\n")
            .map((line, i, all) => (
              <span key={i}>
                {line}
                {i === all.length - 1 && <sup>©</sup>}
              </span>
            ))}
        </h1>
        {T(s.eyebrow) && <p className="xs-label xs-aura-kicker">{T(s.eyebrow)}</p>}
        {T(s.subtitle) && <p className="xs-aura-hook"><Rich text={T(s.subtitle)} /></p>}
        {T(s.cta) && <p className="xs-label xs-aura-speaker">{T(s.cta)}</p>}
        {T(s.body) && <p className="xs-aura-foot">{T(s.body)}</p>}
      </div>
    </div>
  );
}

function Cover({ s, T }: LayoutProps) {
  // An empty string in the JSON keeps a placeholder for a photo to add later.
  const slot = s.image !== undefined;
  return (
    <div className={cn("xs-pad xs-cover", slot && "has-img", slot && (s.variant === "full" || s.variant === "dim" || s.variant === "color") && "is-full", s.variant === "dim" && "is-dim", s.variant === "color" && "is-color")}>
      <div className="xs-meta3 xs-label">
        <span>{T(s.eyebrow)}</span>
        <span>{T(s.subtitle)}</span>
        <span>{T(s.cta)}</span>
      </div>
      <div className="xs-cover-head">
        <Display as="h1" text={T(s.title)} />
        {T(s.body) && <p className="xs-note">{T(s.body)}</p>}
      </div>
      {slot ? <SlideImage src={s.image || undefined} className="xs-cover-img" /> : (
        <div className="xs-cover-foot xs-label xs-mute">
          <span>01/</span>
          <span>XLIDE</span>
        </div>
      )}
    </div>
  );
}

function Stats({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 6);
  return (
    <div className="xs-pad xs-stats">
      <div className="xs-left">
        {T(s.eyebrow) && (
          <div className="xs-brand">
            <span className="xs-brand-mark">
              <LogoGlyph />
            </span>
            <span className="xs-label">{T(s.eyebrow)}</span>
          </div>
        )}
        <Display text={T(s.title)} />
        {T(s.body) && <p className="xs-body"><Rich text={T(s.body)} /></p>}
        {T(s.cta) && <span className="xs-btn">{T(s.cta)}</span>}
      </div>
      {items.length > 0 && (
        <div className="xs-cells">
          {items.map((it) => {
            const Icon = it.icon ? ICONS[it.icon] : undefined;
            return (
              <div className="xs-cell" key={it.id}>
                <div>{Icon && <Icon />}</div>
                <div>
                  {T(it.value) && <div className="xs-value">{T(it.value)}</div>}
                  <div className="xs-label" style={{ marginTop: "1.2cqmin" }}>{T(it.label)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Services({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 5);
  return (
    <div className="xs-pad xs-services" style={{ "--rows": Math.max(items.length, 1) } as CSSProperties}>
      <div className="xs-svc-head">
        <span className="xs-label xs-mute">{T(s.eyebrow)}</span>
        {T(s.title) && <RichTitle text={T(s.title)} className="xs-svc-title" />}
      </div>
      <div className="xs-rows">
        {items.map((it, i) => (
          <div className="xs-row" key={it.id}>
            <div className="xs-row-title">
              <span className="xs-label xs-mute">{pad2(i)}</span>
              <Display text={T(it.label)} />
            </div>
            <div className="xs-row-desc">
              <p className="xs-body">{T(it.text)}</p>
              <span className="xs-label">{T(it.meta)}</span>
            </div>
            <div className="xs-row-act">
              <span className="xs-label xs-mute">{T(it.value)}</span>
              {T(s.cta) && (
                <span className="xs-label" style={{ display: "inline-flex", alignItems: "center", gap: "0.6cqmin" }}>
                  <CornerDownRight style={{ width: "1em", height: "1em" }} />
                  {T(s.cta)}
                </span>
              )}
            </div>
            {it.image !== undefined && <SlideImage src={it.image} className="xs-row-img" />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Gallery({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 6);
  const cols = Math.min(Math.max(items.length, 1), 3);
  return (
    <div className="xs-pad xs-gallery" style={{ "--cols": cols } as CSSProperties}>
      <div className="xs-gal-head">
        <Display text={T(s.title)} />
        {T(s.body) && <p className="xs-body"><Rich text={T(s.body)} /></p>}
      </div>
      <div className="xs-rule" />
      <div className="xs-label xs-mute">
        {T(s.eyebrow) || "Items"}: <b style={{ color: "var(--ink)" }}>{items.length}</b>
      </div>
      <div className="xs-cards">
        {items.map((it) => (
          <div className="xs-card" key={it.id}>
            <SlideImage src={it.image}>{T(it.meta) && <span className="xs-pill xs-label">{T(it.meta)}</span>}</SlideImage>
            <span className="xs-label xs-mute" style={{ textTransform: "none" }}>{T(it.value)}</span>
            <span className="xs-card-title">{T(it.label)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Split({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 3);
  return (
    <div className="xs-pad xs-split" style={{ "--cols": Math.max(items.length, 1) } as CSSProperties}>
      <div className="xs-split-top xs-label">
        <span>{T(s.eyebrow)}</span>
        <span>{T(s.subtitle)}</span>
      </div>
      <Display text={T(s.title)} />
      <div className="xs-cols">
        {items.map((it) => (
          <div key={it.id}>
            <h3 className="xs-h3">{T(it.label)}</h3>
            <p className="xs-body xs-mute">{T(it.text)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Statement({ s, T }: LayoutProps) {
  const pad = (
    <div className={cn("xs-pad xs-statement", s.image && "has-bg")}>
      <div className="xs-st-top xs-label">
        <span>{T(s.eyebrow)}</span>
        <span className="xs-mute">{T(s.subtitle)}</span>
      </div>
      <Display text={T(s.title)} />
      {T(s.body) && (
        <div className="xs-st-foot">
          <p className="xs-body">{T(s.body)}</p>
        </div>
      )}
    </div>
  );
  if (!s.image) return pad;
  // Photo behind the text, darkened enough to read on top of it.
  return (
    <>
      <SlideImage src={s.image} className="xs-statement-bg" />
      {pad}
    </>
  );
}

function Contact({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 5);
  return (
    <div className="xs-pad xs-contact">
      <div className="xs-ct-top">
        <span className="xs-logo">
          {T(s.eyebrow)}
          <sup>®</sup>
        </span>
        <span className="xs-ct-menu xs-label">
          Menu <span className="xs-plus" />
        </span>
      </div>
      <dl className="xs-info">
        {items.map((it) => (
          <div key={it.id}>
            <dt>{T(it.label)}</dt>
            {T(it.text) && <dd>{T(it.text)}</dd>}
          </div>
        ))}
      </dl>
      <div className="xs-ct-bottom">
        <span className="xs-label" style={{ textTransform: "none" }}>{T(s.subtitle)}</span>
        <Display text={T(s.title)} />
        <div className="xs-ct-line">
          <div className="xs-rule" />
          {T(s.cta) && <span className="xs-label">{T(s.cta)}</span>}
          <ArrowUpRight />
        </div>
      </div>
    </div>
  );
}

function ImageLayout({ s, T }: LayoutProps) {
  // Página de PDF importado: a página inteira, sem sombra nem texto por cima.
  if (s.variant === "page") return <div className="xs-pdf-page">{s.image && <img src={s.image} alt="" draggable={false} />}</div>;
  return (
    <div className="xs-image">
      <SlideImage src={s.image} className="xs-image-bg" />
      <div className="xs-image-shade" />
      <div className="xs-pad">
        <div className="xs-im-top xs-label">
          <span>{T(s.eyebrow)}</span>
          <span>{T(s.subtitle)}</span>
        </div>
        <Display text={T(s.title)} />
        {T(s.body) && <p className="xs-body"><Rich text={T(s.body)} /></p>}
      </div>
    </div>
  );
}

/** Title with *highlighted* words, one span per line. */
function RichTitle({ text, className }: { text: string; className: string }) {
  if (!text) return null;
  return (
    <h2 className={className}>
      {text.split("\n").map((l, i) => (
        <span key={i}>
          <Rich text={l} />
        </span>
      ))}
    </h2>
  );
}

/** Image slots with a caption line above each; empty slots stay as placeholders. */
function Slots({ images, className, style }: { images: string[]; className: string; style?: CSSProperties }) {
  return (
    <div className={className} style={style}>
      {images.map((src, i) => (
        <figure className="xs-slot" key={i}>
          <figcaption className="xs-label xs-mute">↓ {pad2(i)}</figcaption>
          <SlideImage src={src || undefined}>{!src && <FillImage name={`img${i}`} />}</SlideImage>
        </figure>
      ))}
    </div>
  );
}

const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

/** Chapter: opens a session. Rule on top, title and intro left, sub-topics below, a huge number right. */
function Chapter({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 6);
  return (
    <div className="xs-pad xs-chapter">
      <div className="xs-ch-rule" />
      <div className="xs-ch-text">
        <Display text={T(s.title)} />
        {T(s.body) && <p className="xs-body"><Rich text={T(s.body)} /></p>}
      </div>
      {items.length > 0 && (
        <dl className="xs-ch-index">
          {items.map((it) => (
            <div key={it.id}>
              <dt>{T(it.value)}</dt>
              <dd>{T(it.label)}</dd>
            </div>
          ))}
        </dl>
      )}
      <span className="xs-ch-num" aria-hidden>{T(s.eyebrow)}</span>
    </div>
  );
}

/** Questions: numbered table (number, question, answer) with an optional image grid on the right. */
function Questions({ s, T }: LayoutProps) {
  const items = (s.items ?? []).slice(0, 8);
  const images = s.images ?? [];
  const heads = T(s.subtitle).split("/").map((x) => x.trim()).filter(Boolean);
  return (
    <div className={cn("xs-pad xs-questions", images.length > 0 && "has-imgs")} style={{ "--rows": Math.max(items.length, 1) } as CSSProperties}>
      <div className="xs-q-main">
        <div className="xs-q-head">
          <span className="xs-q-num">{T(s.eyebrow)}</span>
          <RichTitle text={T(s.title)} className="xs-q-title" />
        </div>
        <div className="xs-q-table">
          {heads.length > 0 && (
            <div className="xs-q-row xs-q-cols xs-label xs-mute">
              {heads.map((h, i) => (
                <span key={i}>↓ {h}</span>
              ))}
            </div>
          )}
          {items.map((it, i) => {
            const meta = T(it.meta);
            return (
              <div className="xs-q-row" key={it.id}>
                <span className="xs-q-n">{T(it.value) || i + 1}</span>
                <span className="xs-q-label">
                  {isHex(meta) && <i className="xs-swatch" style={{ background: meta }} />}
                  {T(it.label) || <span className="xs-q-blank"><FillText name={`l${i}`} /></span>}
                </span>
                {/* No answer yet: ruled lines to write on (worksheets). */}
                {T(it.text) ? <p className="xs-q-text"><Rich text={T(it.text)} /></p> : <span className="xs-q-blank"><FillText name={`q${i}`} /></span>}
              </div>
            );
          })}
        </div>
        {T(s.cta) && <p className="xs-q-foot"><Rich text={T(s.cta)} /></p>}
      </div>
      {images.length > 0 && (
        <Slots images={images.slice(0, 9)} className="xs-q-grid" style={{ "--cols": images.length > 4 ? 3 : 2 } as CSSProperties} />
      )}
    </div>
  );
}

/** Reel: number, big statement and a call line on top, a row of photos below (first one wide). */
function Reel({ s, T }: LayoutProps) {
  const images = (s.images ?? []).slice(0, 4);
  return (
    <div className="xs-pad xs-reel">
      <div className="xs-rule" />
      <div className="xs-reel-head">
        <span className="xs-reel-num">{T(s.eyebrow)}</span>
        <div className="xs-reel-words">
          <RichTitle text={T(s.title)} className="xs-reel-title" />
          {T(s.subtitle) && <p className="xs-reel-call">{T(s.subtitle)}</p>}
          {T(s.body) && <p className="xs-body"><Rich text={T(s.body)} /></p>}
        </div>
      </div>
      {images.length > 0 && (
        <Slots
          images={images}
          className="xs-reel-imgs"
          style={{ gridTemplateColumns: images.length > 1 ? `2fr repeat(${images.length - 1}, 1fr)` : "1fr" }}
        />
      )}
    </div>
  );
}

/** Moodboard: dense mosaic of up to 9 photos (fixed tiles), labels and a short brief on top. */
function Moodboard({ s, T }: LayoutProps) {
  const images = (s.images ?? []).slice(0, 9);
  return (
    <div className="xs-pad xs-moodboard">
      <div className="xs-mb-head">
        <div className="xs-mb-col">
          <span className="xs-label xs-mute">↓ {T(s.eyebrow)}</span>
          <RichTitle text={T(s.title)} className="xs-mb-title" />
        </div>
        <div className="xs-mb-col">
          <span className="xs-label xs-mute">↓ {T(s.subtitle)}</span>
          {T(s.body) && <p className="xs-body"><Rich text={T(s.body)} /></p>}
        </div>
      </div>
      <div className="xs-rule" />
      <Slots images={images} className="xs-mb-grid" />
    </div>
  );
}

/** Art canvas: the slide's HTML/CSS drawn on a 1920×1080 page, scaled to fit. No scripts run
 *  (sandboxed). Copy in several languages lives in the same HTML as <span lang="pt">…</span>;
 *  only the current language shows. */
const ART_W = 1920;
const ART_H = 1080;
function artDoc(html: string, lang: string) {
  const hide = ["pt", "en", "nl"].map((l) => `[data-l="${l}"] [lang]:not([lang="${l}"]):not(html)`).join(",");
  return `<!doctype html><html data-l="${lang}" lang="${lang}"><head><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0;padding:0}html,body{width:${ART_W}px;height:${ART_H}px;overflow:hidden}${hide}{display:none!important}</style></head><body>${html}</body></html>`;
}
function Art(props: LayoutProps) {
  const { s, lang } = props;
  if (s.canvas) return <CanvasStage canvas={s.canvas} lang={lang ?? "pt"} responsive={props.live} padBottom={props.live ? "calc(clamp(24px, 7cqw, 72px) + 4.5rem)" : undefined} />;
  return <ArtHtml {...props} />;
}
function ArtHtml({ s, T, lang }: LayoutProps) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ k: 0, x: 0, y: 0 });
  const html = T(s.body);
  const doc = useMemo(() => artDoc(html, lang ?? "pt"), [html, lang]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const k = Math.min(el.clientWidth / ART_W, el.clientHeight / ART_H) || 0;
      setFit({ k, x: (el.clientWidth - ART_W * k) / 2, y: (el.clientHeight - ART_H * k) / 2 });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="xs-art">
      {fit.k > 0 && (
        <iframe
          title={T(s.title) || "art"}
          srcDoc={doc}
          sandbox=""
          tabIndex={-1}
          style={{ width: ART_W, height: ART_H, transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.k})` }}
        />
      )}
    </div>
  );
}

const LAYOUT_COMPONENTS: Record<Slide["layout"], (p: LayoutProps) => React.ReactElement> = {
  aura: Aura,
  cover: Cover,
  stats: Stats,
  services: Services,
  gallery: Gallery,
  split: Split,
  statement: Statement,
  contact: Contact,
  image: ImageLayout,
  chapter: Chapter,
  questions: Questions,
  reel: Reel,
  moodboard: Moodboard,
  lyrics: Lyrics,
  art: Art,
  "pitch-cover": PitchCover,
  "pitch-statement": PitchStatement,
  "pitch-numbers": PitchNumbers,
  "pitch-feature": PitchFeature,
  "pitch-toc": PitchToc,
  "pitch-split": PitchSplit,
  "pitch-team": PitchTeam,
  "brand-cover": BrandCover,
  "brand-welcome": BrandWelcome,
  "brand-index": BrandIndex,
  "brand-section": BrandSection,
  "brand-numbers": BrandNumbers,
  "brand-about": BrandAbout,
  "brand-mission": BrandMission,
  "brand-feature": BrandFeature,
  "brand-image": BrandImage,
  "brand-palette": BrandPalette,
  "brand-usage": BrandUsage,
  "brand-tones": BrandTones,
  "brand-typeface": BrandTypeface,
  "brand-glyphs": BrandGlyphs,
  "brand-hierarchy": BrandHierarchy,
  "brand-text": BrandText,
  "brand-icons": BrandIcons,
  "brand-mockup": BrandMockup,
};

/** Brand template: slides that are dark or in the accent colour unless the user picks a tone. */
const BRAND_DEFAULT_TONE: Partial<Record<Slide["layout"], Slide["tone"]>> = {
  "brand-cover": "dark",
  "brand-section": "accent",
  "brand-mission": "dark",
  "brand-icons": "dark",
};

/** Fixed-ratio frame for previews and thumbnails. */
export function SlideFrame({ className, ratio = "16 / 9", ...props }: Props & { ratio?: string }) {
  return (
    <div className={cn("relative w-full overflow-hidden rounded-lg border border-border", className)} style={{ aspectRatio: ratio }}>
      <div className="absolute inset-0">
        <SlideView {...props} />
      </div>
    </div>
  );
}
