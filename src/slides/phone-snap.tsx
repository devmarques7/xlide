import { createRoot } from "react-dom/client";
import type { CanvasEl, Locale, Presentation, SlideCanvas } from "@/lib/types";
import { PHONE_H, PHONE_W } from "./canvas";
import { CanvasFlow, flowOf } from "./flow";
import { DeckLook } from "./look";

/* "Só no celular": the slide's own phone page starts as a copy of the automatic poster. The poster
   is laid out off screen at a real phone size, every item is measured, and the measures become a
   1080×1920 page of ordinary canvas elements (moved, resized and restyled in the editor like any
   slide). Text keeps the size it had on the phone; drawings (html) keep their look, scaled whole. */
const VW = 405; // CSS px of the phone the poster is laid out on (9:16)
const VH = 720;

const frames = (n: number) => new Promise<void>((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });

export async function snapPhone(deck: Presentation, canvas: SlideCanvas, lang: Locale, fallback?: Locale): Promise<NonNullable<SlideCanvas["phone"]>> {
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${VW}px;height:${VH}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    root.render(
      <DeckLook deck={deck} lang={lang}>
        <div className="xs" style={{ width: VW, height: VH, position: "relative" }}>
          <CanvasFlow canvas={canvas} lang={lang} fallback={fallback} height={`${VH}px`} />
        </div>
      </DeckLook>,
    );
    await frames(2);
    await document.fonts?.ready;
    await frames(4);
    await new Promise((r) => setTimeout(r, 120));
    const s = PHONE_W / VW;
    const box = host.getBoundingClientRect();
    const byId = new Map(canvas.els.map((e) => [e.id, e]));
    const els: CanvasEl[] = [];
    // full-page backgrounds (photo / colour fields under everything)
    for (const e of flowOf(canvas).bg) {
      if (e.kind === "html") {
        const k = Math.max(PHONE_W / e.w, PHONE_H / e.h);
        els.push({ ...e, x: Math.round((PHONE_W - e.w * k) / 2), y: Math.round((PHONE_H - e.h * k) / 2), w: Math.round(e.w * k), h: Math.round(e.h * k), k });
      } else els.push({ ...e, x: 0, y: 0, w: PHONE_W, h: PHONE_H });
    }
    const seen = new Set(els.map((e) => e.id));
    host.querySelectorAll<HTMLElement>("[data-eid]").forEach((n) => {
      const e = byId.get(n.dataset.eid!);
      if (!e || seen.has(e.id)) return;
      seen.add(e.id);
      const r = n.getBoundingClientRect();
      // offset sizes ignore rotation: the centre comes from the drawn box, the size from the layout box
      const w = n.offsetWidth * s;
      const h = n.offsetHeight * s;
      const cx = (r.left - box.left + r.width / 2) * s;
      const cy = (r.top - box.top + r.height / 2) * s;
      const o: CanvasEl = { ...e, x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
      if (e.kind === "text") {
        const cs = getComputedStyle(n);
        o.size = Math.round(parseFloat(cs.fontSize) * s);
        o.h = Math.max(o.h, Math.round(o.size * 1.1));
      }
      if (e.kind === "html") o.k = w / e.w;
      if (e.kind === "box" && Math.min(e.w, e.h) <= 8) (e.h <= e.w ? (o.h = Math.max(1, Math.round(e.h))) : (o.w = Math.max(1, Math.round(e.w))));
      els.push(o);
      // a tint over a photo stays exactly over it
      for (const t of canvas.els) if (t.kind === "box" && !seen.has(t.id) && Math.abs(t.x - e.x) < 4 && Math.abs(t.y - e.y) < 4 && Math.abs(t.w - e.w) < 8 && Math.abs(t.h - e.h) < 8 && e.kind === "image") (seen.add(t.id), els.push({ ...t, x: o.x, y: o.y, w: o.w, h: o.h }));
    });
    return { bg: canvas.bg, els: els.sort((a, b) => (a.z ?? 1) - (b.z ?? 1)) };
  } finally {
    root.unmount();
    host.remove();
  }
}
