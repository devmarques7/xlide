import { useEffect } from "react";
import { usePrefs } from "@/lib/prefs";
import { FONT_ROLES } from "@/lib/types";
import { loadFont } from "@/slides/fonts";
import type { DeckKit } from "./canvas-editor";
import { DockAction, DockSelect } from "./edit-dock";

const ROLE_KEY = { heading: "id.heading", body: "id.body", accent: "id.accentFont" } as const;
const BASE = ["Clash Grotesk", "Switzer", "JetBrains Mono", "Instrument Serif", "Inter", "Archivo", "Space Grotesk", "Playfair Display"];

/** Kit fonts (Headings · Text · Accent) for the right drawer: change one and every linked text in the deck follows. */
export function KitFontsPanel({ kit }: { kit: DeckKit }) {
  const { t } = usePrefs();
  const kf = kit.fonts;
  useEffect(() => FONT_ROLES.forEach((r) => loadFont(kf[r])), [kf.heading, kf.body, kf.accent]);
  const list = (cur?: string) => [...new Set([...(cur ? [cur] : []), ...kit.deckFonts, ...BASE])];
  return (
    <section className="border-b border-foreground/80">
      <div className="flex items-baseline justify-between pb-3">
        <h3 className="text-[0.95rem] font-semibold tracking-tight">{t("dock.kitFonts")}</h3>
        {!kit.applied && <span className="label-xs text-muted-foreground">{t("id.apply")}: off</span>}
      </div>
      <ul className="border-t border-border">
        {FONT_ROLES.map((r) => (
          <li key={r} className="flex items-center gap-3 border-b border-border py-2.5">
            <span className="w-20 shrink-0 text-xs text-muted-foreground">{t(ROLE_KEY[r])}</span>
            <div className="min-w-0 flex-1">
              <DockSelect
                label={t(ROLE_KEY[r])}
                value={kf[r] ?? ""}
                onChange={(v) => kit.set({ ...kf, [r]: v || undefined })}
                options={[{ v: "", label: "—" }, ...list(kf[r]).map((f) => ({ v: f, label: f, font: f }))]}
              />
              {kf[r] && (
                <p className="mt-0.5 truncate text-2xl leading-tight" style={{ fontFamily: `"${kf[r]}"` }}>
                  Aa Gg 123
                </p>
              )}
            </div>
            <span className="label-xs shrink-0 tabular-nums text-muted-foreground">{t("dock.uses", { n: kit.uses[r] })}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-col items-start gap-2 py-3 text-xs font-medium">
        <DockAction onClick={kit.fromDeck} disabled={!kit.deckFonts.length} title={t("dock.kitFromDeckHint")}>
          {t("dock.kitFromDeck")}
        </DockAction>
        <DockAction onClick={kit.linkDeck} disabled={!FONT_ROLES.some((r) => kf[r])} title={t("dock.linkAllHint")}>
          {t("dock.linkAll")}
        </DockAction>
        <p className="font-normal text-muted-foreground">{t("dock.linkAllHint")}.</p>
      </div>
    </section>
  );
}
