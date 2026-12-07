import { ArrowDownToLine, ArrowUpRight, Loader2, X } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { LangSwitch } from "@/components/lang-switch";
import { usePrefs } from "@/lib/prefs";
import { tx, type Locale, type Presentation, type Slide } from "@/lib/types";
import { useRemoteDeck } from "@/lib/use-remote-deck";
import { DeckLook } from "@/slides/look";
import { CanvasFlow } from "@/slides/flow";
import { SlideView } from "@/slides/SlideView";

/* Public site of a deck (/s/:id): the same slides as a page you scroll, in the browser,
   on any screen. Editorial frame: thin rules, a small square, "— Title" set right,
   a full-screen menu with every section, and the PDF one tap away.
   · phone / tall screen: canvas slides re-flow (columns wrap, text follows the width);
     other layouts use their own portrait rules at full screen height;
   · wide screen: each slide as it is designed, 16:9, always inside the viewport. */

function useNarrow() {
  const q = "(max-width: 760px), (max-aspect-ratio: 9/10)";
  const [narrow, setNarrow] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return narrow;
}

const ink = "var(--site-ink)";
const rule = "1px solid var(--site-ink)";
const pad = "clamp(16px, 4vw, 40px)";
const mono: CSSProperties = { fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase" };

function Square({ size = 10 }: { size?: number }) {
  return <span aria-hidden style={{ display: "inline-block", width: size, height: size, background: ink, flex: "none" }} />;
}
function Burger({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="grid h-10 w-10 place-items-center" style={{ color: ink }}>
      <span aria-hidden style={{ display: "grid", gap: 4, width: 22 }}>
        <i style={{ height: 1.5, background: "currentColor" }} />
        <i style={{ height: 1.5, background: "currentColor" }} />
      </span>
    </button>
  );
}

function slideTitle(s: Slide, i: number, lang: Locale, fb: Locale) {
  return tx(s.title, lang, fb) || tx(s.eyebrow, lang, fb) || String(i + 1).padStart(2, "0");
}

function Section({ deck, slide, i, lang, narrow }: { deck: Presentation; slide: Slide; i: number; lang: Locale; narrow: boolean }) {
  const fb = deck.defaultLanguage;
  const n = deck.slides.length;
  const flow = narrow && slide.layout === "art" && slide.canvas;
  return (
    <section id={`s${i + 1}`} className="scroll-mt-14" style={{ borderTop: rule, paddingTop: 14 }}>
      {/* section head: number left, "— Title" right, rule under */}
      <div className="flex items-end gap-4" style={{ padding: `0 ${pad} 10px`, borderBottom: rule }}>
        <span className="shrink-0 whitespace-nowrap" style={{ ...mono, paddingBottom: 6 }}>{String(i + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}</span>
        <h2 className="ml-auto text-right" style={{ fontSize: "clamp(26px, 6vw, 44px)", fontWeight: 300, lineHeight: 1, letterSpacing: "-0.02em" }}>
          — {slideTitle(slide, i, lang, fb)}
        </h2>
      </div>
      <div style={{ padding: narrow ? 0 : `clamp(16px, 3vw, 40px) ${pad}` }}>
        {flow ? (
          <CanvasFlow canvas={slide.canvas!} lang={lang} fallback={fb} />
        ) : (
          <div
            className="relative mx-auto overflow-hidden"
            style={
              narrow
                ? { width: "100%", height: "calc(100svh - 120px)", minHeight: 420 }
                : { width: "min(100%, calc((100svh - 150px) * 16 / 9))", aspectRatio: "16 / 9" }
            }
          >
            <DeckLook deck={deck} lang={lang}>
              <SlideView slide={slide} lang={lang} fallback={fb} live animate />
            </DeckLook>
          </div>
        )}
      </div>
    </section>
  );
}

export default function Site() {
  const { id } = useParams();
  const { t, locale } = usePrefs();
  const { deck, loading } = useRemoteDeck(id);
  const narrow = useNarrow();
  const [menu, setMenu] = useState(false);
  const [myLang, setMyLang] = useState<Locale | null>(null);
  const lang: Locale = myLang ?? (deck?.languages.includes(locale) ? locale : deck?.defaultLanguage) ?? "pt";
  const title = deck ? tx(deck.title, lang, deck.defaultLanguage) : "";
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
  useEffect(() => {
    document.body.style.overflow = menu ? "hidden" : "";
    return () => void (document.body.style.overflow = "");
  }, [menu]);

  if (loading) return <Loader2 className="mx-auto mt-[40vh] size-6 animate-spin text-muted-foreground" />;
  if (!deck) return <p className="grid min-h-dvh place-items-center p-6 text-center text-muted-foreground">{t("view.notFound")}</p>;

  const accent = deck.identity?.palette?.find((c) => c.role === "accent")?.hex ?? deck.accent ?? "#FF4D1F";
  const desc = tx(deck.description, lang, deck.defaultLanguage);
  const pdf = `/s/${deck.id}/pdf?lang=${lang}`;
  return (
    <div className="site min-h-dvh overflow-x-hidden bg-background text-foreground" style={{ "--site-ink": "var(--foreground)" } as CSSProperties}>
      {/* bar: square + deck name · language · menu */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-3 bg-background/92 backdrop-blur" style={{ padding: `0 ${pad}`, borderBottom: rule }}>
        <Square />
        <span className="min-w-0 truncate text-sm font-medium">{title}</span>
        <LangSwitch languages={deck.languages} value={lang} onChange={setMyLang} label={t("present.language")} className="ml-auto hidden sm:flex" />
        <a href={pdf} className="hidden items-center gap-1.5 sm:flex" style={mono}>
          <ArrowDownToLine className="size-3.5" /> PDF
        </a>
        <Burger onClick={() => setMenu(true)} label={t("site.menu")} />
      </header>

      {/* cover */}
      <div style={{ padding: `clamp(28px, 8vw, 96px) ${pad} clamp(24px, 5vw, 56px)` }}>
        <p style={{ ...mono, marginBottom: 18 }}>{t("site.kicker")}</p>
        <h1 style={{ fontSize: "clamp(40px, 11vw, 120px)", fontWeight: 300, lineHeight: 0.95, letterSpacing: "-0.035em", overflowWrap: "anywhere" }}>{title}</h1>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3" style={{ borderTop: rule, paddingTop: 12 }}>
          {desc && <p className="max-w-xl text-sm leading-relaxed opacity-80">{desc}</p>}
          <span className="ml-auto" style={mono}>
            {deck.slides.length} {t("site.sections")}
          </span>
        </div>
      </div>

      <main>
        {deck.slides.map((s, i) => (
          <Section key={s.id} deck={deck} slide={s} i={i} lang={lang} narrow={narrow} />
        ))}
      </main>

      <footer className="flex flex-wrap items-center gap-4" style={{ padding: `28px ${pad} 48px`, borderTop: rule }}>
        <Square />
        <span className="text-sm">{title}</span>
        <a href={pdf} className="ml-auto inline-flex items-center gap-2 border px-4 py-2 text-sm" style={{ borderColor: "currentColor" }}>
          <ArrowDownToLine className="size-4" /> {t("site.pdf")}
        </a>
      </footer>

      {/* menu: the accent page with every section, set right, ruled */}
      {menu && (
        <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto" style={{ background: accent, color: "#111111", "--site-ink": "#111111" } as CSSProperties} role="dialog" aria-modal>
          <div className="flex h-14 shrink-0 items-center" style={{ padding: `0 ${pad}` }}>
            <Square />
            <button type="button" className="ml-auto grid h-10 w-10 place-items-center" onClick={() => setMenu(false)} aria-label={t("site.close")}>
              <X className="size-6" strokeWidth={1.25} />
            </button>
          </div>
          <nav className="mt-auto" style={{ padding: `24px ${pad}` }}>
            {deck.slides.map((s, i) => (
              <a
                key={s.id}
                href={`#s${i + 1}`}
                onClick={() => setMenu(false)}
                className="flex items-baseline justify-end gap-3 text-right"
                style={{ borderBottom: "1.5px solid #111111", padding: "6px 0 4px", fontSize: "clamp(22px, 6.5vw, 40px)", lineHeight: 1.05, letterSpacing: "-0.01em" }}
              >
                <span style={{ ...mono, fontSize: 10 }}>{String(i + 1).padStart(2, "0")}</span>
                <span className="min-w-0 truncate">{slideTitle(s, i, lang, deck.defaultLanguage)}</span>
              </a>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-4" style={{ padding: `8px ${pad} 32px` }}>
            <LangSwitch languages={deck.languages} value={lang} onChange={setMyLang} label={t("present.language")} />
            <a href={pdf} className="ml-auto inline-flex items-center gap-2 text-sm" style={{ borderBottom: "1.5px solid #111111" }}>
              {t("site.pdf")} <ArrowUpRight className="size-4" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

