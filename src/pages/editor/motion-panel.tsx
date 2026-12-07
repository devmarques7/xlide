import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TKey } from "@/lib/i18n";
import { usePrefs } from "@/lib/prefs";
import type { EntryAnim, EntryStyle, Locale, Presentation, Slide } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeckLook } from "@/slides/look";
import { SlideFrame } from "@/slides/SlideView";

/** Entry animations: how the items of a slide come in (whole deck, or one slide on its own). */
const STYLES: { v: EntryStyle; key: TKey; hint: TKey }[] = [
  { v: "none", key: "mo.none", hint: "mo.noneHint" },
  { v: "fade", key: "mo.fade", hint: "mo.fadeHint" },
  { v: "side", key: "mo.side", hint: "mo.sideHint" },
  { v: "top", key: "mo.top", hint: "mo.topHint" },
  { v: "drop", key: "mo.drop", hint: "mo.dropHint" },
  { v: "reveal", key: "mo.reveal", hint: "mo.revealHint" },
];
const SPEEDS = ["fast", "normal", "slow"] as const;

/** Small looping specimen of a style: a title bar, two lines and a photo block coming in. */
function Specimen({ style, seq, speed, tick }: { style: EntryStyle; seq: boolean; speed: EntryAnim["speed"]; tick: number }) {
  const [dur, step] = speed === "fast" ? [0.45, 0.07] : speed === "slow" ? [1.15, 0.22] : [0.75, 0.13];
  const parts = [
    { l: "8%", t: "14%", w: "52%", h: "16%", dir: -1 },
    { l: "8%", t: "40%", w: "40%", h: "7%", dir: -1 },
    { l: "8%", t: "54%", w: "34%", h: "7%", dir: -1 },
    { l: "62%", t: "14%", w: "30%", h: "70%", dir: 1, photo: true },
  ];
  return (
    <div
      key={tick}
      className="xs relative aspect-video w-full overflow-hidden border border-border bg-background"
      data-entry={style === "none" ? undefined : style}
      data-run=""
      style={{ height: "auto", ["--xs-dur" as string]: `${dur}s`, ["--xs-step" as string]: `${step}s` }}
    >
      {parts.map((p, i) => (
        <span
          key={i}
          data-it=""
          className={cn("absolute", p.photo ? "bg-muted-foreground/35" : "bg-foreground")}
          style={{ left: p.l, top: p.t, width: p.w, height: p.h, ["--i" as string]: seq ? i : 0, ["--dir" as string]: p.dir, ["--mv" as string]: "14px" }}
        />
      ))}
    </div>
  );
}

export function MotionPanel({ deck, slide, lang, onDeck, onSlide }: { deck: Presentation; slide: Slide | undefined; lang: Locale; onDeck: (p: Partial<Presentation>) => void; onSlide: (p: Partial<Slide>) => void }) {
  const { t } = usePrefs();
  const [scope, setScope] = useState<"deck" | "slide">(() => (slide?.entry ? "slide" : "deck"));
  const [replay, setReplay] = useState(0);
  const [tick, setTick] = useState(0);
  // the specimens loop so every style is seen moving
  useEffect(() => {
    const id = setInterval(() => setTick((v) => v + 1), 2600);
    return () => clearInterval(id);
  }, []);
  const own = scope === "slide" ? slide?.entry : deck.entry;
  const cur: EntryAnim = own ?? (scope === "slide" ? (deck.entry ?? { style: "none" }) : { style: "none" });
  const set = (p: Partial<EntryAnim>) => {
    const next: EntryAnim = { seq: true, speed: "normal", ...cur, ...p };
    if (scope === "slide") onSlide({ entry: next });
    else onDeck({ entry: next.style === "none" && !p.style ? undefined : next });
    setReplay((v) => v + 1);
  };
  const seq = cur.seq !== false;

  return (
    <div className="flex flex-col gap-5 text-sm">
      <p className="text-xs text-muted-foreground">{t("mo.intro")}</p>

      {/* where it applies */}
      <div className="flex gap-1 bg-muted p-1" role="radiogroup">
        {(["deck", "slide"] as const).map((v) => (
          <button key={v} type="button" role="radio" aria-checked={scope === v} onClick={() => setScope(v)} className={cn("flex-1 px-2 py-1.5 text-xs font-medium", scope === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {v === "deck" ? t("mo.deck") : t("mo.slide")}
          </button>
        ))}
      </div>
      {scope === "slide" && (
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>{slide?.entry ? t("mo.slideOwn") : t("mo.slideInherits")}</span>
          {slide?.entry && (
            <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => (onSlide({ entry: undefined }), setReplay((v) => v + 1))}>
              {t("mo.useDeck")}
            </button>
          )}
        </div>
      )}

      {/* styles, each one moving */}
      <div className="grid grid-cols-2 gap-2">
        {STYLES.map((s) => (
          <button
            key={s.v}
            type="button"
            onClick={() => set({ style: s.v })}
            aria-pressed={cur.style === s.v}
            className={cn("flex flex-col gap-1.5 border p-2 text-left transition-colors", cur.style === s.v ? "border-foreground" : "border-border hover:border-muted-foreground")}
          >
            <Specimen style={s.v} seq={seq} speed={cur.speed} tick={tick} />
            <span className="text-xs font-medium">{t(s.key)}</span>
            <span className="label-xs text-muted-foreground">{t(s.hint)}</span>
          </button>
        ))}
      </div>

      {cur.style !== "none" && (
        <>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5" checked={seq} onChange={(e) => set({ seq: e.target.checked })} />
            <span>
              <span className="block font-medium">{t("mo.seq")}</span>
              <span className="block text-xs text-muted-foreground">{t("mo.seqHint")}</span>
            </span>
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="label-xs text-muted-foreground">{t("mo.speed")}</span>
            <div className="flex gap-1 bg-muted p-1" role="radiogroup">
              {SPEEDS.map((v) => (
                <button key={v} type="button" role="radio" aria-checked={(cur.speed ?? "normal") === v} onClick={() => set({ speed: v })} className={cn("flex-1 px-2 py-1.5 text-xs font-medium", (cur.speed ?? "normal") === v ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  {t(`mo.${v}` as TKey)}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* the real slide, played with these settings */}
      {slide && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="label-xs text-muted-foreground">{t("mo.preview")}</span>
            <Button variant="ghost" size="sm" onClick={() => setReplay((v) => v + 1)}>
              <Play /> {t("mo.replay")}
            </Button>
          </div>
          <DeckLook deck={deck} lang={lang}>
            <SlideFrame slide={slide} lang={lang} fallback={deck.defaultLanguage} animate entry={cur} replay={replay} video="muted" />
          </DeckLook>
          <p className="text-xs text-muted-foreground">{t("mo.where")}</p>
        </div>
      )}
    </div>
  );
}
