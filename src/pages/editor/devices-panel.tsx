import { Monitor, MonitorSmartphone, Projector, RotateCcw, Smartphone, Tablet } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePrefs } from "@/lib/prefs";
import type { Locale, Presentation, Slide } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeckLook } from "@/slides/look";
import { BackdropLayer } from "@/slides/lyrics";
import { SlideView } from "@/slides/SlideView";

/** Screens the audience opens the deck on (CSS pixels, portrait first for handhelds). */
export const DEVICES = {
  phone: { w: 390, h: 844, icon: Smartphone },
  tablet: { w: 820, h: 1180, icon: Tablet },
  desktop: { w: 1440, h: 900, icon: Monitor },
  screen: { w: 1920, h: 1080, icon: Projector },
} as const;
export type DeviceId = keyof typeof DEVICES;
export type DeviceView = { device: DeviceId | "all"; landscape: boolean; scale: number };
export const DEFAULT_VIEW: DeviceView = { device: "phone", landscape: false, scale: 1 };

const SCALES = [1, 1.15, 1.3, 1.6];
const handheld = (d: DeviceId) => d === "phone" || d === "tablet";

export function deviceSize(d: DeviceId, landscape: boolean) {
  const { w, h } = DEVICES[d];
  return handheld(d) && landscape ? { w: h, h: w } : { w, h };
}

/** The slide exactly as the viewer (/view) draws it on that screen, scaled down to fit. */
export function DevicePreview({
  deck, slide, lang, device, landscape, scale, maxW, maxH, onClick, active,
}: {
  deck: Presentation; slide: Slide; lang: Locale; device: DeviceId; landscape: boolean; scale: number;
  maxW: number; maxH: number; onClick?: () => void; active?: boolean;
}) {
  const { w, h } = deviceSize(device, landscape);
  const bezel = device === "phone" ? 10 : device === "tablet" ? 14 : 8;
  const k = Math.max(0.05, Math.min((maxW - bezel * 2) / w, (maxH - bezel * 2) / h));
  const lyrics = slide.layout === "lyrics";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "relative shrink-0 bg-neutral-900 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.45)] transition-shadow",
        onClick && "cursor-pointer hover:ring-2 hover:ring-foreground/30",
        active && "ring-2 ring-foreground",
      )}
      style={{ width: w * k + bezel * 2, height: h * k + bezel * 2, padding: bezel }}
    >
      <div className={"relative overflow-hidden bg-background"} style={{ width: w * k, height: h * k }}>
        <div className="absolute top-0 left-0 origin-top-left" style={{ width: w, height: h, transform: `scale(${k})` }}>
          <DeckLook deck={deck} lang={lang}>
            {lyrics && <BackdropLayer bg={slide.bg} />}
            <div className={cn("absolute inset-0", lyrics && "xs-over")}>
              <SlideView slide={slide} lang={lang} fallback={deck.defaultLanguage} live scale={scale} video="muted" />
            </div>
          </DeckLook>
        </div>
      </div>
    </Tag>
  );
}

/** Stage view: one device as big as fits, or phone + tablet + desktop side by side. */
export function DeviceStage({ deck, slide, lang, view }: { deck: Presentation; slide: Slide; lang: Locale; view: DeviceView }) {
  const { t } = usePrefs();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const maxH = Math.max(240, Math.min(size.h, window.innerHeight - 200));
  const label = (d: DeviceId) => {
    const s = deviceSize(d, view.landscape);
    return (
      <span className="label-xs text-muted-foreground">
        {t(`dev.${d}`)} · <span className="tabular-nums">{s.w}×{s.h}</span>
      </span>
    );
  };
  if (view.device === "all") {
    const list: DeviceId[] = ["phone", "tablet", "desktop"];
    // share the width in proportion to each screen's shape at the same height
    const ratios = list.map((d) => { const s = deviceSize(d, view.landscape); return s.w / s.h; });
    const gap = 24 * (list.length - 1);
    const h = Math.min(maxH - 28, (size.w - gap - 60) / ratios.reduce((a, b) => a + b, 0));
    return (
      <div ref={box} className="flex min-h-[50vh] w-full flex-1 flex-wrap items-end justify-center gap-6">
        {list.map((d, i) => (
          <figure key={d} className="flex flex-col items-center gap-2">
            <DevicePreview deck={deck} slide={slide} lang={lang} device={d} landscape={view.landscape} scale={view.scale} maxW={h * ratios[i] + 20} maxH={h + 20} />
            {label(d)}
          </figure>
        ))}
      </div>
    );
  }
  return (
    <div ref={box} className="flex min-h-[50vh] w-full flex-1 flex-col items-center justify-center gap-2">
      <DevicePreview deck={deck} slide={slide} lang={lang} device={view.device} landscape={view.landscape} scale={view.scale} maxW={size.w} maxH={maxH - 28} />
      {label(view.device)}
    </div>
  );
}

function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center justify-center gap-1.5 border px-2.5 text-xs transition-colors",
        on ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

/** Right-sidebar tab: pick the screen; the stage shows the slide on it. */
export function DevicesPanel({
  deck, slide, lang, view, onView,
}: { deck: Presentation; slide?: Slide; lang: Locale; view: DeviceView; onView: (v: DeviceView) => void }) {
  const { t } = usePrefs();
  const set = (p: Partial<DeviceView>) => onView({ ...view, ...p });
  const canRotate = view.device === "all" || handheld(view.device);
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="label-xs text-muted-foreground">{t("dev.screenLabel")}</h3>
        <div className="grid grid-cols-3 gap-1.5">
          {(Object.keys(DEVICES) as DeviceId[]).map((d) => {
            const Icon = DEVICES[d].icon;
            return (
              <Chip key={d} on={view.device === d} onClick={() => set({ device: d })}>
                <Icon className="size-4" /> {t(`dev.${d}`)}
              </Chip>
            );
          })}
          <Chip on={view.device === "all"} onClick={() => set({ device: "all" })} title={t("dev.allHint")}>
            <MonitorSmartphone className="size-4" /> {t("dev.all")}
          </Chip>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="label-xs text-muted-foreground">{t("dev.orientation")}</h3>
        <div className="grid grid-cols-2 gap-1.5">
          <Chip on={!view.landscape} onClick={() => set({ landscape: false })}>{t("dev.portrait")}</Chip>
          <Chip on={view.landscape} onClick={() => set({ landscape: true })}>
            <RotateCcw className="size-3.5" /> {t("dev.landscape")}
          </Chip>
        </div>
        {!canRotate && <p className="text-xs text-muted-foreground">{t("dev.noRotate")}</p>}
      </section>

      <section className="space-y-2">
        <h3 className="label-xs text-muted-foreground">{t("dev.textSize")}</h3>
        <div className="grid grid-cols-4 gap-1.5">
          {SCALES.map((s) => (
            <Chip key={s} on={Math.abs(view.scale - s) < 0.01} onClick={() => set({ scale: s })}>
              <span className="tabular-nums">{Math.round(s * 100)}%</span>
            </Chip>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("dev.textHint")}</p>
      </section>

      {slide && (
        <section className="space-y-2">
          <h3 className="label-xs text-muted-foreground">{t("dev.overview")}</h3>
          <div className="flex flex-wrap items-end gap-3">
            {(Object.keys(DEVICES) as DeviceId[]).map((d) => (
              <figure key={d} className="flex flex-col items-center gap-1">
                <DevicePreview
                  deck={deck} slide={slide} lang={lang} device={d} landscape={view.landscape} scale={view.scale}
                  maxW={d === "phone" || d === "tablet" ? 150 : 300} maxH={150}
                  active={view.device === d}
                  onClick={() => set({ device: d })}
                />
                <figcaption className="label-xs text-muted-foreground">{t(`dev.${d}`)}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <p className="text-xs text-muted-foreground">{t("dev.note")}</p>
    </div>
  );
}
