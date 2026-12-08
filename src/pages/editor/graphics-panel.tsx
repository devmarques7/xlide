import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";
import { CANVAS_H, CANVAS_W } from "@/slides/canvas";
import { loadFont } from "@/slides/fonts";
import { GRAPHIC_STYLES, GRAPHICS, graphicName, graphicSize, type Graphic, type GraphicStyle } from "@/slides/graphics";
import { INSERT_EVENT } from "./canvas-editor";
import { fillBrandText, type BrandTextCtx } from "@/slides/brand-text";

export const INKS = ["#FFFFFF", "#111111", "#FF4D1F", "#2B4FD8", "#F2C230", "#E5322D"];
/** Light ink sits on a dark paper, dark ink on an off-white one. */
export function paperFor(ink: string) {
  const m = ink.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
  if (!m) return "#111111";
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111111" : "#F1F0EC";
}
export function useGraphicFonts() {
  useEffect(() => ["Space Mono", "Archivo", "Noto Sans JP"].forEach((f) => loadFont(f)), []);
}

/** Search + style filter over the library. */
export function useGraphicFilter() {
  const { locale } = usePrefs();
  const [style, setStyle] = useState<GraphicStyle | "all">("all");
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return GRAPHICS.filter((g) => (style === "all" || g.style === style) && (!s || (g.name.join(" ") + " " + g.tags + " " + g.id).toLowerCase().includes(s)));
  }, [style, q]);
  return { locale, style, setStyle, q, setQ, list };
}

export function StyleChips({ style, setStyle, locale }: { style: GraphicStyle | "all"; setStyle: (s: GraphicStyle | "all") => void; locale: string }) {
  const { t } = usePrefs();
  const chip = (id: GraphicStyle | "all", label: string, n: number) => (
    <button key={id} type="button" onClick={() => setStyle(id)} aria-pressed={style === id} className={cn("label-xs border px-2 py-1.5", style === id ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground")}>
      {label} · {n}
    </button>
  );
  const pick = (s: { name: [string, string, string] }) => (locale.startsWith("pt") ? s.name[0] : locale === "nl" ? s.name[2] : s.name[1]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {chip("all", t("gfx.all"), GRAPHICS.length)}
      {GRAPHIC_STYLES.map((s) => chip(s.id, pick(s), GRAPHICS.filter((g) => g.style === s.id).length))}
    </div>
  );
}

export function InkPicker({ ink, setInk }: { ink: string; setInk: (c: string) => void }) {
  const { t } = usePrefs();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="label-xs mr-1 text-muted-foreground">{t("gfx.ink")}</span>
      {INKS.map((c) => (
        <button key={c} type="button" onClick={() => setInk(c)} className={cn("size-6 border border-border", ink.toUpperCase() === c && "outline-2 outline-offset-1 outline-foreground")} style={{ background: c }} title={c} aria-label={c} />
      ))}
      <label className="relative grid size-6 cursor-pointer place-items-center border border-dashed border-border text-xs" title={ink}>
        +
        <input type="color" className="absolute inset-0 opacity-0" value={/^#[0-9a-f]{6}$/i.test(ink) ? ink : "#ffffff"} onChange={(e) => setInk(e.target.value.toUpperCase())} />
      </label>
    </div>
  );
}

/** One graphic drawn in `ink` on its paper. */
export function GraphicArt({ g, ink, paper, className, brand }: { g: Graphic; ink: string; paper: string; className?: string; brand?: BrandTextCtx }) {
  return (
    <div className={cn("grid place-items-center", className)} style={{ background: paper, color: ink, ["--xg-bg" as string]: paper } as CSSProperties}>
      <div className="h-[64%] w-[76%]" dangerouslySetInnerHTML={{ __html: fillBrandText(g.svg, brand) }} />
    </div>
  );
}

/** Editor tab: the whole library, click to place on the open canvas slide. */
export function GraphicsPanel({ canvasOpen, brand }: { canvasOpen: boolean; brand?: BrandTextCtx }) {
  const { t } = usePrefs();
  useGraphicFonts();
  const { locale, style, setStyle, q, setQ, list } = useGraphicFilter();
  const [ink, setInkState] = useState(() => localStorage.getItem("xlide.gfx.ink") || "#FFFFFF");
  const setInk = (c: string) => (setInkState(c), localStorage.setItem("xlide.gfx.ink", c));
  const paper = paperFor(ink);

  const insert = (g: Graphic) => {
    if (!canvasOpen) return void toast(t("assets.openCanvas"));
    const { w, h } = graphicSize(g, g.style === "kit" ? 160 : 480);
    window.dispatchEvent(new CustomEvent(INSERT_EVENT, { detail: { id: "tmp", kind: "html", x: Math.round((CANVAS_W - w) / 2), y: Math.round((CANVAS_H - h) / 2), w, h, html: g.svg, color: ink } }));
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{canvasOpen ? t("gfx.hint") : t("assets.openCanvas")}</p>
      <p className="text-xs text-muted-foreground">{brand?.texts && Object.keys(brand.texts).some((k) => brand.texts?.[k as keyof typeof brand.texts]) ? t("gfx.brandOn") : t("gfx.brandOff")}</p>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("gfx.search")} aria-label={t("gfx.search")} />
      <StyleChips style={style} setStyle={setStyle} locale={locale} />
      <InkPicker ink={ink} setInk={setInk} />
      {list.length ? (
        <div className="grid grid-cols-2 gap-2">
          {list.map((g) => (
            <button key={g.id} type="button" onClick={() => insert(g)} title={graphicName(g, locale)} className="group border border-border text-left hover:border-foreground">
              <GraphicArt g={g} ink={ink} paper={paper} brand={brand} className="h-28 overflow-hidden" />
              <span className="label-xs block truncate px-2 py-1.5 text-muted-foreground group-hover:text-foreground">{graphicName(g, locale)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t("gfx.empty")}</p>
      )}
    </div>
  );
}
