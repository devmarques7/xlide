import { Copy, Download } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { Input } from "@/components/ui/input";
import { usePrefs } from "@/lib/prefs";
import { GRAPHIC_STYLES, graphicName, type Graphic } from "@/slides/graphics";
import { fillBrandText, type BrandTextCtx } from "@/slides/brand-text";
import { supabase } from "@/lib/supabase";
import type { BrandTexts, DeckIdentity } from "@/lib/types";
import { GraphicArt, InkPicker, paperFor, StyleChips, useGraphicFilter, useGraphicFonts } from "./editor/graphics-panel";

/** Estúdio → Elementos gráficos: the whole library, by style, to browse, copy or download. */
export default function Graphics() {
  const { t } = usePrefs();
  useGraphicFonts();
  const { locale, style, setStyle, q, setQ, list } = useGraphicFilter();
  const [ink, setInkState] = useState(() => localStorage.getItem("xlide.gfx.ink") || "#111111");
  const setInk = (c: string) => (setInkState(c), localStorage.setItem("xlide.gfx.ink", c));
  const paper = paperFor(ink);
  // brand kit escolhido: os textos e as cores dele entram nos elementos (prévia, copiar e baixar)
  const [kits, setKits] = useState<{ id: string; title: string; brand: BrandTextCtx }[]>([]);
  const [kitId, setKitIdState] = useState(() => localStorage.getItem("xlide.gfx.kit") || "");
  const setKitId = (v: string) => (setKitIdState(v), localStorage.setItem("xlide.gfx.kit", v));
  useEffect(() => {
    if (!supabase) return;
    void supabase
      .from("xlide_brands")
      .select("id,title,doc")
      .order("updated_at", { ascending: false })
      .then(({ data }) =>
        setKits(
          (data ?? []).map((r: { id: string; title: string; doc?: { texts?: BrandTexts; tagline?: string; palette?: DeckIdentity["palette"] } }) => ({
            id: r.id,
            title: r.title,
            brand: { texts: { name: r.title, ...(r.doc?.tagline ? { tagline: r.doc.tagline } : {}), ...r.doc?.texts }, palette: r.doc?.palette },
          })),
        ),
      );
  }, []);
  const brand = kits.find((k) => k.id === kitId)?.brand;
  const pick = (v: [string, string, string]) => (locale.startsWith("pt") ? v[0] : locale === "nl" ? v[2] : v[1]);

  /** Standalone file: currentColor → the chosen ink, knock-outs → the paper. */
  const file = (g: Graphic) => fillBrandText(g.svg, brand).replace(/currentColor/g, ink).replace(/var\(--xg-bg,[^)]*\)/g, paper);
  const copy = async (g: Graphic) => {
    await navigator.clipboard.writeText(file(g));
    toast(t("gfx.copied"));
  };
  const download = (g: Graphic) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([file(g)], { type: "image/svg+xml" }));
    a.download = `xlide-${g.style}-${g.id}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const groups = GRAPHIC_STYLES.map((s) => ({ s, items: list.filter((g) => g.style === s.id) })).filter((x) => x.items.length);

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-[90rem] px-4 pb-24 sm:px-6">
        <section className="py-12 sm:py-20">
          <p className="label-xs text-muted-foreground">{t("gfx.count", { n: list.length })} · SVG</p>
          <h1 className="display mt-4 text-5xl sm:text-7xl">{t("nav.graphics")}</h1>
          <p className="mt-4 max-w-2xl text-muted-foreground">{t("gfx.lead")}</p>
          <p className="label-xs mt-3 text-muted-foreground">{t("gfx.useHint")}</p>
        </section>

        <div className="sticky top-0 z-20 -mx-4 space-y-3 border-y border-border bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("gfx.search")} aria-label={t("gfx.search")} className="max-w-xs" />
            <InkPicker ink={ink} setInk={setInk} />
            {kits.length > 0 && (
              <select value={kitId} onChange={(e) => setKitId(e.target.value)} aria-label={t("gfx.kit")} className="h-9 border border-border bg-background px-2 text-sm">
                <option value="">{t("gfx.kitNone")}</option>
                {kits.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.title}
                  </option>
                ))}
              </select>
            )}
          </div>
          <StyleChips style={style} setStyle={setStyle} locale={locale} />
        </div>

        {groups.length === 0 && <p className="py-16 text-muted-foreground">{t("gfx.empty")}</p>}
        {groups.map(({ s, items }) => (
          <section key={s.id} className="border-b border-border py-10">
            <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-2xl font-medium uppercase tracking-tight">{pick(s.name)}</h2>
              <p className="max-w-xl text-sm text-muted-foreground">{pick(s.desc)}</p>
            </div>
            <ul className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {items.map((g) => (
                <li key={g.id} className="group relative bg-background">
                  <GraphicArt g={g} ink={ink} paper={paper} brand={brand} className="h-44 overflow-hidden" />
                  <div className="flex items-center gap-1 px-3 py-2">
                    <span className="label-xs flex-1 truncate">{graphicName(g, locale)}</span>
                    <button type="button" onClick={() => copy(g)} className="grid size-7 place-items-center text-muted-foreground hover:text-foreground" title={t("gfx.copy")} aria-label={t("gfx.copy")}>
                      <Copy className="size-3.5" />
                    </button>
                    <button type="button" onClick={() => download(g)} className="grid size-7 place-items-center text-muted-foreground hover:text-foreground" title={t("gfx.download")} aria-label={t("gfx.download")}>
                      <Download className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}
