import { useEffect, useState } from "react";
import { LogoGlyph } from "@/components/logo";
import { EdgeLight, StageField } from "@/components/stage-field";
import { cn } from "@/lib/utils";

/* Entrada do XLIDE na primeira vez (uma vez por aparelho), no ritmo da entrada do Concierge:
     edge  → a luz corre pela borda da tela escura (o carregamento é a luz)
     logo  → a marca aparece no centro, sem desfoque, e o campo de pontos acende atrás
     out   → tudo sobe e some, revelando a página
   Um toque pula. Com "reduzir movimento" não toca. Não toca nas telas ao vivo (plateia, controle, apresentação). */
const KEY = "xlide.intro.v1";
const SKIP = /^\/(view|remote|present|play|print|fill|s\/[^/]+\/pdf)\b/;
type Phase = "edge" | "logo" | "out" | "done";

export function FirstIntro() {
  const [phase, setPhase] = useState<Phase>(() => {
    try {
      if (localStorage.getItem(KEY) || SKIP.test(location.pathname) || matchMedia("(prefers-reduced-motion: reduce)").matches) return "done";
    } catch {
      return "done";
    }
    return "edge";
  });
  useEffect(() => {
    if (phase === "done") return;
    try { localStorage.setItem(KEY, "1"); } catch { /* sem storage */ }
    const ts = [setTimeout(() => setPhase("logo"), 1700), setTimeout(() => setPhase("out"), 3900), setTimeout(() => setPhase("done"), 4700)];
    return () => ts.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === "done") return null;
  const lit = phase !== "edge";
  return (
    <div
      role="presentation"
      onClick={() => setPhase("out")}
      className={cn("fixed inset-0 z-[1000] bg-[#08090b] text-[#f2efe8] transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]", phase === "out" && "pointer-events-none -translate-y-4 opacity-0")}
    >
      <StageField className={cn("transition-opacity duration-[2200ms]", lit ? "opacity-100" : "opacity-0")} />
      <EdgeLight fast={!lit} className={cn("transition-opacity duration-700", lit ? "opacity-40" : "opacity-100")} />
      <div className={cn("absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-5 transition-[opacity,filter,transform] duration-[1400ms] ease-[cubic-bezier(0.22,1,0.36,1)]", lit ? "opacity-100 blur-0" : "scale-90 opacity-0 blur-[6px]")}>
        <LogoGlyph className="size-20" />
        <span className="text-sm font-semibold tracking-[0.42em]">XLIDE</span>
      </div>
    </div>
  );
}
