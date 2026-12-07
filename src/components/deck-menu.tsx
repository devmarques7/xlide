import { ArrowDownLeft, ArrowUpRight, X } from "lucide-react";
import { useEffect, type CSSProperties, type ReactNode } from "react";
import { usePrefs } from "@/lib/prefs";
import { tx, type Locale, type Presentation, type Slide } from "@/lib/types";

/* Deck menu for phones and shared links (/view, /s): a full page in the deck's own paper and ink.
   Deck name stacked small on the left, two-line burger / ✕ on the right, "IN THIS DECK ↙",
   then every slide as a big word with its small line above and a rule under — the current one marked. */

const plain = (s: string) => s.replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "").replace(/\s+/g, " ").trim();

/** Title + small line for a slide; canvas slides use their own copy (biggest words, then the next line). */
export function slideLabel(s: Slide, i: number, lang: Locale, fb: Locale) {
  const num = String(i + 1).padStart(2, "0");
  let title = plain(tx(s.title, lang, fb));
  let caption = plain(tx(s.eyebrow, lang, fb) || tx(s.subtitle, lang, fb));
  if (s.canvas && (!title || !caption)) {
    const texts = s.canvas.els
      .filter((e) => e.kind === "text")
      .map((e) => ({ t: plain(tx(e.text, lang, fb)), size: e.size ?? 48, y: e.y }))
      .filter((x) => x.t);
    // words first: a big "02" is a number, the title is the biggest line with letters
    const words = texts.filter((x) => /\p{L}{2,}/u.test(x.t)).sort((a, b) => b.size - a.size || a.y - b.y);
    if (!title) title = words[0]?.t ?? "";
    if (!caption) caption = words.find((x) => x.t !== title)?.t ?? "";
  }
  return { num, title: title || num, caption: caption.length > 90 ? caption.slice(0, 88) + "…" : caption };
}

/** Paper and ink of a deck: the first canvas page colour (or the identity background) and a readable ink on it. */
export function deckPaper(deck: Presentation, slide?: Slide) {
  const paper = slide?.canvas?.bg ?? deck.slides.find((s) => s.canvas?.bg)?.canvas?.bg ?? deck.identity?.palette?.find((c) => c.role === "background")?.hex;
  if (!paper || !/^#[0-9a-f]{6}$/i.test(paper)) return {};
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(paper.slice(i, i + 2), 16));
  return { paper, ink: 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111111" : "#F1F0EC" };
}

export function Burger({ onClick, label, className, style }: { onClick: () => void; label: string; className?: string; style?: CSSProperties }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={className ?? "grid size-10 place-items-center"} style={style}>
      <span aria-hidden style={{ display: "grid", gap: 5, width: 26 }}>
        <i style={{ height: 1.5, background: "currentColor" }} />
        <i style={{ height: 1.5, background: "currentColor" }} />
      </span>
    </button>
  );
}

export function DeckMenu({ deck, lang, current, open, onClose, onPick, footer, paper, ink }: {
  deck: Presentation;
  lang: Locale;
  current?: number;
  open: boolean;
  onClose: () => void;
  onPick: (i: number) => void;
  footer?: ReactNode;
  paper?: string;
  ink?: string;
}) {
  const { t } = usePrefs();
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => ((document.body.style.overflow = prev), window.removeEventListener("keydown", esc));
  }, [open, onClose]);
  if (!open) return null;
  const fb = deck.defaultLanguage;
  const title = tx(deck.title, lang, fb);
  const pad = "clamp(18px, 5vw, 48px)";
  const mono: CSSProperties = { fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: "0.04em" };
  return (
    <div
      role="dialog"
      aria-modal
      aria-label={t("site.menu")}
      className="fixed inset-0 z-[70] flex flex-col overflow-y-auto"
      style={{
        background: paper ?? "var(--background)",
        color: ink ?? "var(--foreground)",
        animation: "xs-menu-in 220ms ease-out",
        // app controls inside (language switch) take the deck's paper and ink too
        ...(paper && ink && ({
          "--background": paper,
          "--foreground": ink,
          "--muted": `color-mix(in srgb, ${ink} 8%, ${paper})`,
          "--muted-foreground": `color-mix(in srgb, ${ink} 55%, ${paper})`,
          "--border": `color-mix(in srgb, ${ink} 25%, ${paper})`,
        } as CSSProperties)),
      }}
    >
      <div className="flex shrink-0 items-start" style={{ padding: `18px ${pad} 0` }}>
        <span className="relative max-w-[14rem] pr-3 text-[13px] leading-[1.05] font-medium uppercase">
          {title}
          <span aria-hidden className="absolute top-0 right-0 size-1.5 rounded-full bg-current" />
        </span>
        <button type="button" onClick={onClose} className="ml-auto grid size-10 place-items-center" aria-label={t("site.close")} title={t("site.close")}>
          <X className="size-7" strokeWidth={1.1} />
        </button>
      </div>
      <div className="flex items-end justify-between gap-4" style={{ padding: `clamp(40px, 12vw, 96px) ${pad} clamp(28px, 8vw, 64px)` }}>
        <h2 className="text-[clamp(22px,6.4vw,40px)] leading-[1.02] font-light uppercase">{t("menu.inDeck")}</h2>
        <ArrowDownLeft className="size-[clamp(22px,6vw,36px)] shrink-0" strokeWidth={1.1} />
      </div>
      <nav style={{ padding: `0 ${pad}` }}>
        {deck.slides.map((s, i) => {
          const l = slideLabel(s, i, lang, fb);
          const on = i === current;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => (onPick(i), onClose())}
              aria-current={on ? "true" : undefined}
              className="block w-full text-left"
              style={{ borderTop: "1.5px solid currentColor", padding: "8px 0 clamp(10px, 2.6vw, 18px)" }}
            >
              <span className="flex items-baseline gap-3" style={{ fontSize: 12, lineHeight: 1.3 }}>
                <span style={{ ...mono, opacity: on ? 1 : 0.6 }}>{l.num}</span>
                <span className="min-w-0 truncate opacity-80">{l.caption}</span>
                {on && <span className="ml-auto size-2 shrink-0 rounded-full bg-current" aria-hidden />}
              </span>
              <span
                className="mt-1 line-clamp-2 block"
                style={{ fontSize: "clamp(40px, 13.5vw, 104px)", lineHeight: 0.98, letterSpacing: "-0.035em", fontWeight: on ? 400 : 300, overflowWrap: "anywhere" }}
              >
                {l.title}
              </span>
            </button>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-wrap items-center gap-4" style={{ borderTop: "1.5px solid currentColor", margin: `24px ${pad} 0`, padding: "14px 0 28px" }}>
        {footer}
        <a href={`/s/${deck.id}?lang=${lang}`} className="ml-auto inline-flex items-center gap-1.5 text-sm" style={{ borderBottom: "1px solid currentColor" }}>
          {t("menu.site")} <ArrowUpRight className="size-4" />
        </a>
      </div>
    </div>
  );
}
