import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/* Fundo de palco do XLIDE: um campo de pontos com ondas de luz que passam devagar (canvas, leve).
   Com `image`, vira a foto desfocada (como uma capa) com o campo por cima, bem sutil.
   Pausa quando a aba some; com "reduzir movimento", desenha um quadro só. */
export function StageField({ className, image, tint = [168, 186, 214], dim = false }: { className?: string; image?: string | null; tint?: [number, number, number]; dim?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    let w = 0, h = 0, raf = 0, alive = true;
    const STEP = 15;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      w = r.width;
      h = r.height;
      cv.width = Math.max(1, Math.round(w * dpr));
      cv.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const [tr, tg, tb] = tint;
    const draw = (ms: number) => {
      const t = ms / 1000;
      ctx.clearRect(0, 0, w, h);
      // a luz que passa: um foco que anda devagar + ondas diagonais
      const fx = w * (0.5 + 0.32 * Math.sin(t * 0.13)), fy = h * (0.45 + 0.28 * Math.cos(t * 0.17));
      const R = Math.max(w, h) * 0.55;
      for (let y = STEP / 2; y < h; y += STEP) {
        for (let x = STEP / 2; x < w; x += STEP) {
          const wave = Math.sin(x * 0.011 + t * 0.55) * Math.cos(y * 0.014 - t * 0.38) * 0.5 + Math.sin((x + y) * 0.0055 - t * 0.27) * 0.5;
          const d = Math.hypot(x - fx, y - fy) / R;
          const glow = Math.max(0, 1 - d) ** 1.6;
          const a = Math.min(1, 0.05 + glow * 0.7 + Math.max(0, wave) * 0.32 * (0.35 + glow));
          if (a < 0.04) continue;
          const s = 1 + glow * 1.1 + Math.max(0, wave) * 0.6;
          ctx.fillStyle = `rgba(${tr},${tg},${tb},${(dim ? a * 0.55 : a).toFixed(3)})`;
          ctx.fillRect(x - s / 2, y - s / 2, s, s);
        }
      }
    };
    const loop = (ms: number) => {
      if (!alive) return;
      draw(ms);
      raf = requestAnimationFrame(loop);
    };
    resize();
    const ro = new ResizeObserver(() => { resize(); if (reduced) draw(4000); });
    ro.observe(cv);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) draw(4000);
    else raf = requestAnimationFrame(loop);
    const vis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduced) raf = requestAnimationFrame(loop);
    };
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, [tint, dim]);
  return (
    <div aria-hidden className={cn("absolute inset-0 overflow-hidden bg-[#08090b]", className)}>
      {image && <img src={image} alt="" className="absolute inset-0 size-full scale-110 object-cover opacity-80 blur-[28px]" />}
      <canvas ref={ref} className={cn("absolute inset-0 size-full", image && "opacity-40 mix-blend-screen")} />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(8,9,11,0.25)_55%,rgba(8,9,11,0.85)_100%)]" />
    </div>
  );
}

/** Luz que corre pela borda da tela (o carregamento é a luz), como na entrada do Concierge. */
export function EdgeLight({ className, fast }: { className?: string; fast?: boolean }) {
  return (
    <div aria-hidden className={cn("xl-edge pointer-events-none absolute inset-0", fast && "xl-edge-fast", className)}>
      <span className="xl-edge-bloom">
        <span className="xl-edge-ring" />
      </span>
      <span className="xl-edge-ring xl-edge-line" />
    </div>
  );
}
