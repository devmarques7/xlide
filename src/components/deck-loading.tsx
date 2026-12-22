import { useEffect, useState } from "react";
import { usePrefs } from "@/lib/prefs";

/** Ecrã de espera enquanto um deck vem do servidor: logótipo, barra a andar e aviso se demorar. */
export function DeckLoading() {
  const { t } = usePrefs();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" aria-live="polite" className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="flex w-64 flex-col items-center gap-4">
        <span className="text-sm font-semibold tracking-[0.3em] text-foreground">XLIDE</span>
        <div className="xl-loadbar h-[3px] w-full overflow-hidden rounded-full bg-muted" />
        <p className="text-sm text-muted-foreground">{t("deck.loading")}</p>
        {slow && <p className="text-xs text-muted-foreground/80">{t("deck.loadingSlow")}</p>}
      </div>
    </div>
  );
}
