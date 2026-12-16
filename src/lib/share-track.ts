/* Rastreio do link de compartilhamento (/c/<id>) → /api/x/share?op=track (xlide_share_events).
   O dono vê em /shares/<id>: tempo ativo por área (deck, mapa, moodboard), tempo em cada slide e a ordem
   em que a pessoa chegou neles, o que abriu, onde clicou e se repassou o link.
   Tempo "ativo" = aba visível e alguma interação no último minuto (aba esquecida aberta não conta). */

export type ShareArea = "deck" | "map" | "mood";
type Ev = { kind: string; area?: string; ref?: string; label?: string; ms?: number; meta?: Record<string, unknown>; session?: string };

const IDLE_MS = 60_000;

export class ShareTracker {
  private queue: Ev[] = [];
  private session = Math.random().toString(36).slice(2) + Date.now().toString(36);
  private area: ShareArea | null = null;
  private areaMs = new Map<string, number>();
  private slide: { ref: string; label: string; ms: number } | null = null;
  private lastTick = Date.now();
  private lastActive = Date.now();
  private timers: ReturnType<typeof setInterval>[] = [];
  private off: Array<() => void> = [];
  private started = Date.now();

  constructor(private shareId: string, private auth: () => { token: string | null; code?: string; visitor?: string }) {}

  start() {
    const act = () => (this.lastActive = Date.now());
    const evs = ["pointermove", "pointerdown", "keydown", "wheel", "scroll", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, act, { passive: true, capture: true }));
    const hide = () => {
      if (document.visibilityState === "hidden") this.flush(true);
    };
    const leave = () => this.flush(true, true);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    this.off.push(() => {
      evs.forEach((e) => window.removeEventListener(e, act, { capture: true }));
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
    });
    this.timers.push(setInterval(() => this.tick(), 1000), setInterval(() => this.flush(), 8000));
    this.push({ kind: "session", area: "page", meta: { w: innerWidth, h: innerHeight, ua: /Mobi/i.test(navigator.userAgent) ? "mobile" : "desktop", lang: navigator.language } });
  }

  stop() {
    this.flush(true, true);
    this.timers.forEach(clearInterval);
    this.off.forEach((f) => f());
  }

  private active() {
    return document.visibilityState === "visible" && Date.now() - this.lastActive < IDLE_MS;
  }

  private tick() {
    const now = Date.now();
    const dt = Math.min(now - this.lastTick, 5000);
    this.lastTick = now;
    if (!this.active() || !this.area) return;
    this.areaMs.set(this.area, (this.areaMs.get(this.area) ?? 0) + dt);
    if (this.area === "deck" && this.slide) this.slide.ms += dt;
  }

  private push(e: Ev) {
    this.queue.push({ ...e, session: this.session });
  }

  /** A aba aberta (deck, mapa, moodboard). */
  setArea(a: ShareArea | null) {
    if (a === this.area) return;
    this.tick();
    if (this.area === "deck") this.closeSlide();
    this.area = a;
    if (a) this.push({ kind: "tab", area: a });
  }

  /** O slide que está na tela agora (ref = "<deck>:<índice>"). */
  setSlide(ref: string | null, label = "") {
    if (this.slide?.ref === ref) return;
    this.tick();
    this.closeSlide();
    if (ref) this.slide = { ref, label, ms: 0 };
  }
  private closeSlide() {
    const s = this.slide;
    this.slide = null;
    if (s && s.ms >= 600) this.push({ kind: "view", area: "deck", ref: s.ref, label: s.label, ms: s.ms });
  }
  currentSlide() {
    return this.slide ? { ref: this.slide.ref, label: this.slide.label } : null;
  }

  open(area: string, ref: string, label: string) {
    this.push({ kind: "open", area, ref, label });
  }
  click(area: string, ref: string | undefined, label: string, meta?: Record<string, unknown>) {
    this.push({ kind: "click", area, ref, label, meta });
  }
  mark(kind: string, area?: string, label?: string) {
    this.push({ kind, area, label });
  }

  /** Envia a fila. final: fecha o slide aberto e o tempo da sessão (saindo da página). */
  flush(beacon = false, final = false) {
    this.tick();
    for (const [a, ms] of this.areaMs) if (ms >= 500) this.push({ kind: "time", area: a, ms });
    this.areaMs.clear();
    if (final) {
      if (this.area === "deck") this.closeSlide();
      this.push({ kind: "leave", area: "page", ms: Date.now() - this.started });
    }
    if (!this.queue.length) return;
    const events = this.queue.splice(0, 300);
    const { token, code, visitor } = this.auth();
    if (!token && !visitor) return;
    const body = JSON.stringify({ op: "track", id: this.shareId, code, auth: token || undefined, visitor, events });
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon("/api/x/share", new Blob([body], { type: "application/json" }));
      return;
    }
    fetch("/api/x/share", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {
      this.queue.unshift(...events);
    });
  }
}

/** O texto curto de um clique: botão, link, card ou o próprio texto (até 80 letras). */
export function clickLabel(el: Element | null): string {
  if (!el) return "";
  const t = el.closest("a,button,[role=button],[data-label],h1,h2,h3,img") ?? el;
  const alt = t instanceof HTMLImageElement ? t.alt || "imagem" : "";
  const txt = (t.getAttribute("data-label") || t.getAttribute("aria-label") || alt || t.textContent || "").replace(/\s+/g, " ").trim();
  return txt.slice(0, 80);
}
