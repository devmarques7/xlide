import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowDownToLine, Maximize2, RotateCw, ChevronLeft, ChevronRight, LayoutGrid, Loader2, LogOut, MessageSquare, MoreHorizontal, Network, Pencil, Presentation as PresentationIcon, Share2, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { layoutBoard, normalizeBoard, type Board } from "../../shared/board.js";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { LangSwitch } from "@/components/lang-switch";
import { ShareCover } from "@/components/share-cover";
import { LogoGlyph } from "@/components/logo";
import { useBoard } from "@/lib/boards";
import { usePrefs } from "@/lib/prefs";
import { shownDeck } from "@/lib/shown";
import { accessToken, setShareCtx, signInWithGoogle, signOut, supabase } from "@/lib/supabase";
import { ShareTracker, clickLabel, type ShareArea } from "@/lib/share-track";
import { tx, type Locale, type Presentation, type Slide } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DeckLook } from "@/slides/look";
import { CanvasPoster, DeskOnlyCtx, VideoModeCtx } from "@/slides/canvas";
import { canFullscreen, isIOS, isStandalone, useImmersive } from "@/lib/app-mode";
import { SlideView } from "@/slides/SlideView";
import { BoardCanvas } from "@/pages/Board";
import type { TKey } from "@/lib/i18n";

/* Link de compartilhamento do projeto (/c/<id>): o cliente entra com o Google (e o código, se houver) e vê
   o que o dono liberou — decks, mapa mental, moodboard — com a permissão do link (ver, comentar, editar).
   Tudo que ele faz vai para os insights do dono (/shares/<id>). */

type Perm = "view" | "comment" | "edit";
interface Meta { id: string; title: string; access?: "code" | "google"; client?: string | null; cover_image?: string | null; cover_mode?: string | null; state: string; needs_code: boolean; code_len?: number; permission: Perm; show_deck: boolean; show_map: boolean; show_mood: boolean; expires_at: string | null; restricted: boolean }
interface Comment { id: string; author_name: string | null; author_email: string | null; area: string | null; ref: string | null; label: string | null; body: string; created_at: string; resolved_at: string | null }
interface Opened {
  share: { id: string; title: string; permission: Perm; show_deck: boolean; show_map: boolean; show_mood: boolean; allow_reshare: boolean; allow_download?: boolean; landscape_only?: boolean; default_lang?: Locale | null; tour?: boolean; access?: "code" | "google"; expires_at: string | null; board_id: string | null; deck_ids: string[] };
  me: { email: string | null; name: string | null; guest_id: string | null; team: boolean; anon?: boolean };
  reshare_link: string | null;
  decks: Presentation[];
  board: Board | null;
  comments: Comment[];
}

const mono: CSSProperties = { fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase" };
const ss = {
  get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* sem storage */ } },
};

/** Id do aparelho para quem entra só com o código (sem conta): o dono vê as visitas como "Visitante". */
export function visitorId() {
  try {
    let v = localStorage.getItem("xlide.share.visitor");
    if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join(""); localStorage.setItem("xlide.share.visitor", v); }
    return v;
  } catch { return ""; }
}

async function call(body: Record<string, unknown>) {
  const token = accessToken();
  const r = await fetch("/api/x/share", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ visitor: visitorId(), ...body }) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data: j };
}

export default function ShareView() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const { t, locale } = usePrefs();
  const navigate = useNavigate();
  const codeKey = `xlide.share.code.${id}`;
  const refKey = `xlide.share.ref.${id}`;
  const [meta, setMeta] = useState<Meta | null | "missing">(null);
  const [session, setSession] = useState<boolean | null>(null);
  const [code, setCode] = useState(() => ss.get(codeKey) ?? params.get("code") ?? "");
  const [codeErr, setCodeErr] = useState(false);
  // entrada em duas etapas: 1) o código (caixas), 2) o e-mail (Google)
  const [codeOk, setCodeOk] = useState(() => !!ss.get(codeKey));
  const [checking, setChecking] = useState(false);
  const checkCode = async (c: string) => {
    setChecking(true); setCodeErr(false);
    const r = await call({ op: "check", id, code: c });
    setChecking(false);
    if (r.ok) { setCode(c); ss.set(codeKey, c); setCodeOk(true); tried.current = false; }
    else if (r.data.error === "code") { setCodeErr(true); setCode(""); }
    else setErr(t("share.error"));
  };
  const [denied, setDenied] = useState<string | null>(null);
  const [data, setData] = useState<Opened | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const de = params.get("de");
  useEffect(() => { if (de) ss.set(refKey, de); }, [de, refKey]);

  useEffect(() => {
    fetch(`/api/x/share?op=meta&id=${encodeURIComponent(id)}`).then(async (r) => setMeta(r.ok || r.status === 410 ? await r.json() : "missing")).catch(() => setMeta("missing"));
    if (!supabase) return setSession(false);
    supabase.auth.getSession().then(({ data: d }) => setSession(!!d.session));
  }, [id]);
  useEffect(() => { if (meta && meta !== "missing") document.title = meta.title; }, [meta]);

  const open = useCallback(async () => {
    setBusy(true); setErr(""); setCodeErr(false);
    const r = await call({ op: "open", id, code, ref: ss.get(refKey) });
    setBusy(false);
    if (r.ok) {
      ss.set(codeKey, code || null);
      const o = r.data as Opened;
      setShareCtx({ id, code: code || undefined, permission: o.share.permission, deckIds: o.share.deck_ids, boardId: o.share.board_id });
      setData(o);
    } else if (r.data.error === "code") { setCodeErr(!!code); ss.set(codeKey, null); }
    else if (r.data.error === "email") setDenied(r.data.email || "");
    else if (r.data.error === "login") setSession(false);
    else if (r.data.error === "expired" || r.data.error === "revoked") setMeta((m) => (m && m !== "missing" ? { ...m, state: r.data.error } : m));
    else setErr(t("share.error"));
  }, [id, code, codeKey, refKey, t]);

  // com sessão (e o código, se pedir), abre sozinho
  const tried = useRef(false);
  useEffect(() => {
    if (!meta || meta === "missing" || meta.state !== "active" || tried.current) return;
    if (!session && !(meta.access === "code" && !meta.restricted)) return;
    if (meta.needs_code && (!code || !codeOk)) return;
    tried.current = true;
    void open();
  }, [session, meta, code, codeOk, open]);

  const google = async () => {
    if (meta && meta !== "missing" && meta.needs_code && !code.trim()) return setCodeErr(true);
    setBusy(true); setErr("");
    ss.set(codeKey, code.trim() || null);
    const r = await call({ op: "intent", id, code: code.trim() });
    if (!r.ok) { setBusy(false); return r.data.error === "code" ? setCodeErr(true) : setErr(t("share.error")); }
    signInWithGoogle(`/c/${id}`).catch(() => { setBusy(false); setErr(t("share.error")); });
  };

  if (data) return <Shared data={data} code={code} onLeave={() => navigate(0)} />;

  /* ── portão: link, código, Google ── */
  const m = meta && meta !== "missing" ? meta : null;
  const until = m?.expires_at ? new Date(m.expires_at).toLocaleDateString(locale === "pt" ? "pt-BR" : locale, { day: "2-digit", month: "short", year: "numeric" }) : null;
  return (
    <div className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
      {/* com o link ativo: a capa (a mesma da prévia no WhatsApp) ao lado da entrada; no celular, em cima */}
      <div className={cn("w-full", m?.state === "active" && denied === null ? "grid max-w-5xl items-center gap-8 lg:grid-cols-[1.35fr_1fr] lg:gap-12" : "max-w-md")}>
        {m?.state === "active" && denied === null && (
          <ShareCover title={m.title} client={m.client} parts={{ deck: m.show_deck, map: m.show_map, mood: m.show_mood }} expires={m.expires_at} lang={locale} image={m.cover_image} mode={m.cover_mode} className="border border-border" />
        )}
        <div className="w-full">
        <div className="mb-10 flex items-center gap-2.5 lg:mb-8">
          <LogoGlyph className="size-5" />
          <span style={mono}>XLIDE</span>
        </div>
        {meta === null || session === null ? (
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        ) : !m ? (
          <p className="text-muted-foreground">{t("share.notFound")}</p>
        ) : m.state !== "active" ? (
          <>
            <h1 className="display text-4xl">{m.title}</h1>
            <p className="mt-4 text-muted-foreground">{t(m.state === "revoked" ? "share.revoked" : "share.expired")}</p>
          </>
        ) : denied !== null ? (
          <>
            <h1 className="display text-4xl">{m.title}</h1>
            <p className="mt-4 text-sm">{t("share.denied", { email: denied })}</p>
            <Button variant="outline" className="mt-6" onClick={async () => { await signOut(); setDenied(null); setSession(false); tried.current = false; }}>
              {t("share.switch")}
            </Button>
          </>
        ) : (
          <>
            <p style={mono} className="text-muted-foreground">{m.client ? t("share.forClient", { client: m.client }) : t("share.kicker")}</p>
            <h1 className="display mt-3 text-[clamp(2rem,6vw,3rem)] leading-[0.95] [overflow-wrap:anywhere]">{m.title}</h1>
            <div className="mt-8 border-t border-border pt-4">
              <p style={mono} className="text-muted-foreground">{t("share.includes")}</p>
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {m.show_deck && <li>{t("share.part.deck")}</li>}
                {m.show_map && <li>{t("share.part.map")}</li>}
                {m.show_mood && <li>{t("share.part.mood")}</li>}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                {t(`share.perm.${m.permission}` as TKey)}
                {until && <> · {t("share.until", { date: until })}</>}
              </p>
            </div>
            {m.needs_code && m.access !== "code" && (
              <p style={mono} className="mt-8 flex items-center gap-3 text-muted-foreground">
                <span className={cn(!codeOk && "text-foreground")}>01 · {t("share.stepCode")}</span>
                <span aria-hidden className="h-px w-6 bg-border" />
                <span className={cn(codeOk && "text-foreground")}>02 · {t("share.stepEmail")}</span>
              </p>
            )}
            {m.needs_code && !codeOk ? (
              <div className="mt-4">
                <p className="text-sm">{t("share.codeAsk")}</p>
                <CodeBoxes
                  n={m.code_len || 4}
                  busy={checking}
                  error={codeErr}
                  onChange={() => setCodeErr(false)}
                  onDone={(c) => void checkCode(c)}
                />
                <p className={cn("mt-2 h-4 text-xs", codeErr ? "text-destructive" : "text-muted-foreground")}>
                  {codeErr ? t("share.codeWrong") : checking ? <Loader2 className="size-3.5 animate-spin" /> : t("share.codeHint")}
                </p>
              </div>
            ) : session || (m.access === "code" && !m.restricted) ? (
              <Button className="mt-6 h-11 w-full" disabled={busy} onClick={() => void open()}>
                {busy ? <Loader2 className="animate-spin" /> : null} {t("share.kicker")} →
              </Button>
            ) : (
              <div className="mt-4">
                {m.needs_code && <p className="text-sm">{t(m.restricted ? "share.emailAskInvited" : "share.emailAsk")}</p>}
                <Button className="mt-4 h-11 w-full" disabled={busy} onClick={() => void google()}>
                  {busy ? <Loader2 className="animate-spin" /> : <GoogleMark />} {t("share.google")}
                </Button>
                <p className="mt-3 text-xs text-muted-foreground">{t("share.loginWhy")}</p>
                {m.needs_code && (
                  <button type="button" className="mt-4 text-xs text-muted-foreground underline underline-offset-4" onClick={() => { setCodeOk(false); setCode(""); ss.set(codeKey, null); }}>
                    ← {t("share.codeBack")}
                  </button>
                )}
              </div>
            )}
            {err && <p className="mt-3 text-xs text-destructive">{err}</p>}
          </>
        )}
        </div>
      </div>
    </div>
  );
}

/** O código em caixas: uma por dígito, avança sozinho, apaga para trás e aceita colar o código inteiro. */
function CodeBoxes({ n, busy, error, onChange, onDone }: { n: number; busy: boolean; error: boolean; onChange: () => void; onDone: (code: string) => void }) {
  const [v, setV] = useState<string[]>(() => Array(n).fill(""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => { refs.current[0]?.focus(); }, []);
  // código errado: limpa e volta para a primeira caixa
  useEffect(() => { if (error) { setV(Array(n).fill("")); refs.current[0]?.focus(); } }, [error, n]);
  const put = (i: number, digits: string) => {
    const next = [...v];
    let k = i;
    for (const d of digits.replace(/\D/g, "")) { if (k >= n) break; next[k++] = d; }
    setV(next); onChange();
    if (next.every(Boolean)) { refs.current[Math.min(k, n) - 1]?.blur(); onDone(next.join("")); }
    else refs.current[Math.min(k, n - 1)]?.focus();
  };
  return (
    <div className={cn("mt-3 flex gap-2", error && "animate-[xlide-shake_0.3s]")} onPaste={(e) => { e.preventDefault(); put(0, e.clipboardData.getData("text")); }}>
      <style>{`@keyframes xlide-shake{25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}`}</style>
      {v.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          value={d}
          disabled={busy}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`${i + 1}`}
          maxLength={n}
          onChange={(e) => { const x = e.target.value.replace(/\D/g, ""); if (x) put(i, d && x.length === 2 ? x.slice(-1) : x); else { const nx = [...v]; nx[i] = ""; setV(nx); } }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !v[i] && i > 0) { const nx = [...v]; nx[i - 1] = ""; setV(nx); refs.current[i - 1]?.focus(); e.preventDefault(); }
            if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
            if (e.key === "ArrowRight" && i < n - 1) refs.current[i + 1]?.focus();
          }}
          onFocus={(e) => e.target.select()}
          className={cn("h-16 w-14 border bg-transparent text-center font-mono text-3xl outline-none transition-colors focus:border-foreground", error ? "border-destructive" : d ? "border-foreground" : "border-border")}
        />
      ))}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3ZM12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Zm-5.6-8a6 6 0 0 1 0-3.9V7.5H3.1a10 10 0 0 0 0 9l3.3-2.5ZM12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6 12 6Z" />
    </svg>
  );
}

/** Celular ou tablet em pé: a apresentação vira tela cheia (um slide por tela, no formato do celular). */
const NARROW_Q = "(max-width: 760px), (max-aspect-ratio: 9/10)";
function useNarrow() {
  const [n, setN] = useState(() => typeof matchMedia !== "undefined" && matchMedia(NARROW_Q).matches);
  useEffect(() => {
    const m = matchMedia(NARROW_Q);
    const f = () => setN(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return n;
}

/** Celular (tela estreita): os slides passam na vertical; tablet e desktop passam para o lado. */
const PHONE_Q = "(max-width: 760px)";
function usePhone() {
  const [n, setN] = useState(() => typeof matchMedia !== "undefined" && matchMedia(PHONE_Q).matches);
  useEffect(() => {
    const m = matchMedia(PHONE_Q);
    const f = () => setN(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return n;
}

/** Zoom com dois dedos (até 4×) e duplo toque (2,5× ↔ 1×); com zoom, um dedo arrasta. Sem zoom, rola normal. */
function ZoomBox({ children, className, innerClassName, style, across }: { children: React.ReactNode; className?: string; innerClassName?: string; style?: CSSProperties; across?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    const el = box.current, ct = inner.current;
    if (!el || !ct) return;
    const st = { s: 1, x: 0, y: 0 };
    let g: { kind: "pinch" | "pan"; d0: number; s0: number; mx: number; my: number; x0: number; y0: number; px: number; py: number } | null = null;
    let lastTap = 0;
    let moved = false;
    const apply = (anim = false) => {
      const w = el.clientWidth, h = el.clientHeight;
      st.x = Math.min(0, Math.max(w * (1 - st.s), st.x));
      st.y = Math.min(0, Math.max(h * (1 - st.s), st.y));
      ct.style.transition = anim ? "transform 220ms ease" : "none";
      ct.style.transform = st.s === 1 ? "" : `translate(${st.x}px, ${st.y}px) scale(${st.s})`;
      setZoomed(st.s > 1);
    };
    const rel = (t: Touch) => {
      const b = el.getBoundingClientRect();
      return { x: t.clientX - b.left, y: t.clientY - b.top };
    };
    const zoomAt = (s: number, mx: number, my: number, s0: number, x0: number, y0: number) => {
      const cx = (mx - x0) / s0, cy = (my - y0) / s0;
      st.s = s;
      st.x = mx - cx * s;
      st.y = my - cy * s;
    };
    const start = (e: TouchEvent) => {
      moved = false;
      if (e.touches.length === 2) {
        const a = rel(e.touches[0]), b = rel(e.touches[1]);
        g = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: st.s, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, x0: st.x, y0: st.y, px: 0, py: 0 };
        e.preventDefault();
      } else if (e.touches.length === 1 && st.s > 1) {
        const a = rel(e.touches[0]);
        g = { kind: "pan", d0: 0, s0: st.s, mx: 0, my: 0, x0: st.x, y0: st.y, px: a.x, py: a.y };
      }
    };
    const move = (e: TouchEvent) => {
      if (!g) return;
      moved = true;
      e.preventDefault();
      if (g.kind === "pinch" && e.touches.length === 2) {
        const a = rel(e.touches[0]), b = rel(e.touches[1]);
        const s = Math.min(4, Math.max(1, (g.s0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0));
        zoomAt(s, g.mx, g.my, g.s0, g.x0, g.y0);
        st.x += (a.x + b.x) / 2 - g.mx;
        st.y += (a.y + b.y) / 2 - g.my;
        apply();
      } else if (g.kind === "pan" && e.touches.length === 1) {
        const a = rel(e.touches[0]);
        st.x = g.x0 + a.x - g.px;
        st.y = g.y0 + a.y - g.py;
        apply();
      }
    };
    const end = (e: TouchEvent) => {
      if (e.touches.length) return;
      if (g?.kind === "pinch" && st.s < 1.05) ((st.s = 1), (st.x = 0), (st.y = 0), apply(true));
      g = null;
      // duplo toque: aproxima onde tocou ou volta ao tamanho normal
      if (!moved && e.changedTouches.length === 1) {
        const now = Date.now();
        if (now - lastTap < 300) {
          const p = rel(e.changedTouches[0]);
          if (st.s > 1) ((st.s = 1), (st.x = 0), (st.y = 0));
          else zoomAt(2.5, p.x, p.y, st.s, st.x, st.y);
          apply(true);
          lastTap = 0;
        } else lastTap = now;
      }
    };
    el.addEventListener("touchstart", start, { passive: false });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, []);
  return (
    <div ref={box} className={cn("relative overflow-hidden", className)} style={{ ...style, touchAction: zoomed ? "none" : across ? "pan-x pan-y" : "pan-y" }}>
      <div ref={inner} className={innerClassName} style={{ width: "100%", height: "100%", transformOrigin: "0 0" }}>
        {children}
      </div>
    </div>
  );
}

/* ───────────── o projeto aberto ───────────── */
function Shared({ data, code, onLeave }: { data: Opened; code: string; onLeave: () => void }) {
  const { t, locale } = usePrefs();
  const navigate = useNavigate();
  const s = data.share;
  const perm = s.permission;
  const tabs = useMemo(() => {
    const out: ShareArea[] = [];
    if (s.show_deck && data.decks.length) out.push("deck");
    if (data.board && s.show_map) out.push("map");
    if (data.board && s.show_mood) out.push("mood");
    if (!out.length && perm === "edit" && data.board) out.push("map");
    return out;
  }, [s, data, perm]);
  const [tab, setTab] = useState<ShareArea>(tabs[0] ?? "deck");
  const [seenTabs, setSeenTabs] = useState<ShareArea[]>([]);
  useEffect(() => setSeenTabs((v) => (v.includes(tab) ? v : [...v, tab])), [tab]);
  const [deckIx, setDeckIx] = useState(0);
  const [panel, setPanel] = useState(false);
  const [comments, setComments] = useState<Comment[]>(data.comments);
  // celular/tablet em pé na apresentação: tela cheia; os controles somem sozinhos e voltam com um toque
  const narrow = useNarrow();
  // apresentação em tela cheia em qualquer tela (celular, tablet, desktop)
  void narrow;
  const immersive = tab === "deck" && !panel;
  const [chrome, setChrome] = useState(true);
  const [poke, setPoke] = useState(0);
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!immersive) return setChrome(true);
    if (!chrome) return;
    const id = setTimeout(() => {
      setChrome(false);
      // na primeira vez, avisa que um toque traz os controles de volta
      if (!ss.get("xlide.share.tapHint")) {
        ss.set("xlide.share.tapHint", "1");
        setHint(true);
        setTimeout(() => setHint(false), 2600);
      }
    }, 3200);
    return () => clearTimeout(id);
  }, [immersive, chrome, poke]);
  const hidden = immersive && !chrome;
  // no celular/tablet, um toque no slide esconde também o navegador (tela cheia: só o slide).
  // O Safari do iPhone não deixa a página entrar em tela cheia: ali, uma vez, explica o "Adicionar à Tela de Início".
  const [iosTip, setIosTip] = useState(false);
  const [swipeTip, setSwipeTip] = useState(false);
  // barras recolhidas (deslizou para cima): a dica some
  useEffect(() => {
    if (!swipeTip) return;
    const h = window.innerHeight;
    const f = () => window.innerHeight > h + 4 && setSwipeTip(false);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [swipeTip]);
  const goFull = () => {
    if (!matchMedia("(pointer: coarse)").matches || document.fullscreenElement) return;
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
    const req = typeof el.requestFullscreen === "function" ? () => el.requestFullscreen({ navigationUI: "hide" }) : typeof el.webkitRequestFullscreen === "function" ? () => el.webkitRequestFullscreen!() : null;
    if (req) {
      Promise.resolve(req())
        .then(() => { if (s.landscape_only) return (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"); })
        .catch(() => {});
      return;
    }
    const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia("(display-mode: standalone)").matches;
    if (!/iPhone|iPod/.test(navigator.userAgent) || standalone) return;
    // iPhone deitado: a página tenta rolar sozinha (é o que recolhe as barras); se o Safari não recolher,
    // mostra "deslize para cima" ali na hora, porque só o gesto da pessoa esconde o navegador
    if (matchMedia("(orientation: landscape)").matches) {
      if (window.scrollY >= 100) return; // já rolou: as barras já estão recolhidas (ou a pessoa as trouxe de volta de propósito)
      const h0 = window.innerHeight;
      window.scrollTo({ top: 120, behavior: "smooth" });
      setTimeout(() => { if (window.innerHeight <= h0 + 4) { setSwipeTip(true); setTimeout(() => setSwipeTip(false), 2600); } }, 650);
      return;
    }
    if (!localStorage.getItem("xlide.share.iosFull")) setIosTip(true);
  };
  // com mouse, mexer o mouse também traz os controles (como num player de vídeo)
  useEffect(() => {
    if (!immersive) return;
    let last = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || Date.now() - last < 400) return;
      last = Date.now();
      setChrome(true);
      setPoke((p) => p + 1);
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [immersive]);
  const focus = useRef<{ area: string; ref: string; label: string } | null>(null);

  const tracker = useMemo(() => new ShareTracker(s.id, () => ({ token: accessToken(), code: code || undefined, visitor: data.me.anon ? visitorId() : undefined })), [s.id, code]);
  useEffect(() => {
    tracker.start();
    return () => tracker.stop();
  }, [tracker]);
  useEffect(() => {
    tracker.setArea(tab);
    if (tab !== "deck") tracker.setSlide(null);
  }, [tab, tracker]);

  const deck = shownDeck(data.decks[deckIx]);
  const full = data.decks[deckIx];
  const [myLang, setMyLang] = useState<Locale | null>(null);
  // língua: a que o cliente escolheu → a padrão do link → a do aparelho → a principal do deck
  const lang: Locale = myLang ?? (s.default_lang && deck?.languages.includes(s.default_lang) ? s.default_lang : null) ?? (deck?.languages.includes(locale) ? locale : deck?.defaultLanguage) ?? "pt";
  // só na horizontal: no celular em pé, pede para girar (ou "ver assim mesmo")
  const landscape = !!s.landscape_only;
  const portrait = useMq("(orientation: portrait) and (max-width: 900px)");
  const [rotateOk, setRotateOk] = useState(() => ss.get(`xlide.share.rotate.${s.id}`) === "1");
  const gate = landscape && tab === "deck" && portrait && !rotateOk && !!deck;
  // tutorial na primeira vez (por link e aparelho)
  const tourKey = `xlide.share.tour.${s.id}`;
  const [tour, setTour] = useState<"ask" | number | null>(() => (s.tour !== false && !localStorage.getItem(tourKey) ? "ask" : null));
  const endTour = () => { localStorage.setItem(tourKey, "1"); setTour(null); };

  // board: quem edita usa o board vivo (salva pelo link); os outros, o board filtrado do link
  const live = useBoard(perm === "edit" && data.board ? data.board.id : undefined);
  const board = useMemo(() => {
    if (perm === "edit" && live) return live;
    if (!data.board) return null;
    const b = normalizeBoard(structuredClone(data.board));
    layoutBoard(b);
    return b;
  }, [data.board, live, perm]);

  const onClick = (e: React.MouseEvent) => {
    const el = e.target as Element;
    if (el.closest("[data-share-chrome]")) return;
    const sec = el.closest("[data-ref]");
    tracker.click(tab, sec?.getAttribute("data-ref") ?? focus.current?.ref, clickLabel(el), { x: Math.round((e.clientX / innerWidth) * 100), y: Math.round((e.clientY / innerHeight) * 100) });
  };

  const target = () => {
    if (tab === "deck") { const c = tracker.currentSlide(); return c ? { area: "deck", ref: c.ref, label: c.label } : { area: "deck", ref: "", label: "" }; }
    return focus.current?.area === tab ? focus.current : { area: tab, ref: "", label: "" };
  };

  const copyReshare = async () => {
    if (!data.reshare_link) return;
    await navigator.clipboard.writeText(data.reshare_link).catch(() => {});
    tracker.mark("reshare", tab);
    tracker.flush();
    toast.success(t("share.copied"), { description: t("share.reshareHint") });
  };

  // PDF e compartilhar (quando o dono permite no link)
  const canDownload = !!s.allow_download && tab === "deck" && !!full;
  const pdfUrl = full ? `/s/${full.id}/pdf?lang=${lang}` : "";
  const openPdf = () => {
    tracker.mark("open", "deck", "PDF");
    tracker.flush();
    window.open(pdfUrl, "_blank", "noopener");
  };
  const shareLink = async () => {
    const url = data.reshare_link ?? `${location.origin}/c/${s.id}`;
    if (data.reshare_link) tracker.mark("reshare", tab);
    tracker.flush();
    if (navigator.share) {
      await navigator.share({ title: s.title, url }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(url).catch(() => {});
    toast.success(t("share.copied"));
  };

  const tabLabel = (a: ShareArea) => t(a === "deck" ? "share.part.deck" : a === "map" ? "share.part.map" : "share.part.mood");
  return (
    <div className="fixed inset-0 flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      {immersive && <ImmersiveOn />}
      {/* celular: só o nome, a língua e "mais"; as áreas e os comentários ficam embaixo, ao alcance do polegar.
          Na apresentação em tela cheia, o topo e a barra de baixo flutuam por cima do slide e somem sozinhos. */}
      <header
        data-share-chrome
        className={cn(
          "flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 transition-[transform,opacity] duration-300 sm:h-14 sm:gap-3 sm:px-5",
          immersive && "absolute inset-x-0 top-0 z-30 bg-background/90 backdrop-blur",
          hidden && "pointer-events-none -translate-y-full opacity-0",
        )}
        style={immersive ? { paddingTop: "env(safe-area-inset-top)", height: "calc(3rem + env(safe-area-inset-top))" } : undefined}
      >
        <span aria-hidden className="size-2.5 shrink-0 bg-foreground" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium sm:flex-none">{s.title}</span>
        {tab === "deck" && deck && <LangSwitch languages={deck.languages} value={lang} onChange={setMyLang} label={t("present.language")} className="sm:hidden" />}
        {canDownload && (
          <Button variant="ghost" size="icon" className="size-10 sm:hidden" onClick={openPdf} aria-label={t("share.pdf")}>
            <ArrowDownToLine />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-10 sm:hidden" aria-label={t("share.more")}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56">
            <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{data.me.email ?? t("share.visitor")}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {perm === "edit" && tab === "deck" && full && (
              <DropdownMenuItem className="h-11" onSelect={() => { tracker.mark("edit_open", "deck", tx(full.title, lang, full.defaultLanguage)); tracker.flush(); navigate(`/p/${full.id}`); }}>
                <Pencil /> {t("share.edit")}
              </DropdownMenuItem>
            )}
            {s.allow_download && (
              <DropdownMenuItem className="h-11" onSelect={() => void shareLink()}>
                <Share2 /> {t("share.shareLink")}
              </DropdownMenuItem>
            )}
            {canDownload && (
              <DropdownMenuItem className="h-11" onSelect={openPdf}>
                <ArrowDownToLine /> {t("share.pdf")}
              </DropdownMenuItem>
            )}
            {data.reshare_link && !s.allow_download && (
              <DropdownMenuItem className="h-11" onSelect={() => void copyReshare()}>
                <Share2 /> {t("share.reshare")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="h-11" onSelect={async () => { tracker.stop(); setShareCtx(null); await signOut(); onLeave(); }}>
              <LogOut /> {t("share.signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {tabs.length > 1 && (
          <nav className="ml-2 hidden border border-border p-0.5 sm:flex">
            {tabs.map((a) => (
              <button key={a} type="button" onClick={() => setTab(a)} className={cn("label-xs h-8 px-2.5", tab === a ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                {tabLabel(a)}
              </button>
            ))}
          </nav>
        )}
        <div className="ml-auto hidden items-center gap-1.5 sm:flex">
          {tab === "deck" && deck && <LangSwitch languages={deck.languages} value={lang} onChange={setMyLang} label={t("present.language")} className="hidden sm:flex" />}
          {perm === "edit" && tab === "deck" && full && (
            <Button variant="outline" className="h-9" onClick={() => { tracker.mark("edit_open", "deck", tx(full.title, lang, full.defaultLanguage)); tracker.flush(); navigate(`/p/${full.id}`); }}>
              <Pencil /> <span className="hidden sm:inline">{t("share.edit")}</span>
            </Button>
          )}
          {canDownload && (
            <Button variant="outline" className="h-9" onClick={openPdf}>
              <ArrowDownToLine /> <span className="hidden sm:inline">{t("share.pdf")}</span>
            </Button>
          )}
          {perm !== "view" && (
            <Button variant={panel ? "default" : "outline"} className="h-9" onClick={() => setPanel((p) => !p)}>
              <MessageSquare /> <span className="hidden sm:inline">{t("share.comments")}</span>
              {comments.length > 0 && <span className="font-mono text-xs">{comments.length}</span>}
            </Button>
          )}
          {data.reshare_link && (
            <Button variant="outline" className="h-9" onClick={() => void copyReshare()} title={t("share.reshareHint")}>
              <Share2 /> <span className="hidden sm:inline">{t("share.reshare")}</span>
            </Button>
          )}
          <Button variant="ghost" size="icon" className="size-9" title={`${data.me.email ?? t("share.visitor")} · ${t("share.signOut")}`} onClick={async () => { tracker.stop(); setShareCtx(null); await signOut(); onLeave(); }}>
            <LogOut />
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1" onClickCapture={onClick} onClick={(e) => { if (immersive && !(e.target as Element).closest("[data-share-chrome], a, button")) { setChrome((c) => !c); goFull(); } }}>
          {tab === "deck" && deck && (
            <DeckScroll
              deck={deck}
              full={full}
              decks={data.decks}
              deckIx={deckIx}
              setDeckIx={(i) => { tracker.setSlide(null); setDeckIx(i); }}
              lang={lang}
              landscape={landscape}
              immersive={immersive}
              hidden={hidden}
              canComment={perm !== "view"}
              onSlide={(ref, label) => tracker.setSlide(ref, label)}
              onComment={(ref, label) => { tracker.setSlide(ref, label); setPanel(true); }}
            />
          )}
          {/* mapa e moodboard: montados na primeira visita e mantidos (voltar à aba é instantâneo, sem medir tudo de novo) */}
          {board && (["map", "mood"] as const).filter((a) => seenTabs.includes(a)).map((a) => (
            <div key={a} className={cn("absolute inset-0", tab !== a && "invisible pointer-events-none")} aria-hidden={tab !== a}>
              <BoardCanvas
                original={board}
                role={perm === "edit" ? "owner" : "viewer"}
                embed={{
                  modes: [a],
                  onFocus: (area, ref, label) => { focus.current = { area, ref, label }; tracker.open(area, ref, label); },
                }}
              />
            </div>
          ))}
        </div>
        {panel && perm !== "view" && (
          <CommentsPanel
            shareId={s.id}
            code={code}
            anon={!!data.me.anon}
            comments={comments}
            target={target}
            onAdd={(c) => setComments((x) => [...x, c])}
            onClose={() => setPanel(false)}
          />
        )}
      </div>

      {hint && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 z-40 flex justify-center">
          <span className="bg-foreground/85 px-3 py-2 text-xs text-background">{t("share.tapHint")}</span>
        </div>
      )}
      {/* celular: barra de baixo com as áreas (ícone + nome, a atual em destaque) e os comentários */}
      {(tabs.length > 1 || perm !== "view") && (
        <nav
          data-share-chrome
          className={cn(
            "flex shrink-0 border-t border-border bg-background transition-[transform,opacity] duration-300 sm:hidden",
            immersive && "absolute inset-x-0 bottom-0 z-30 bg-background/90 backdrop-blur",
            hidden && "pointer-events-none translate-y-full opacity-0",
          )}
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          {(tabs.length > 1 ? tabs : []).map((a) => {
            const Icon = a === "deck" ? PresentationIcon : a === "map" ? Network : LayoutGrid;
            const on = tab === a && !panel;
            return (
              <button
                key={a}
                type="button"
                aria-current={on ? "page" : undefined}
                onClick={() => { setTab(a); setPanel(false); }}
                className={cn("relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors", on ? "text-foreground" : "text-muted-foreground")}
              >
                {on && <span aria-hidden className="absolute inset-x-4 top-0 h-0.5 bg-foreground" />}
                <span className={cn("grid size-8 place-items-center transition-colors", on && "bg-foreground text-background")}>
                  <Icon className="size-[18px]" />
                </span>
                {tabLabel(a)}
              </button>
            );
          })}
          {perm !== "view" && (
            <button
              type="button"
              onClick={() => setPanel((p) => !p)}
              className={cn("relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium", panel ? "text-foreground" : "text-muted-foreground")}
            >
              {panel && <span aria-hidden className="absolute inset-x-4 top-0 h-0.5 bg-foreground" />}
              <span className={cn("relative grid size-8 place-items-center", panel && "bg-foreground text-background")}>
                <MessageSquare className="size-[18px]" />
                {comments.length > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-4 bg-[#e5322d] px-1 font-mono text-[10px] leading-4 text-white">{comments.length}</span>
                )}
              </span>
              {t("share.comments")}
            </button>
          )}
        </nav>
      )}
      {swipeTip && (
        <div data-share-chrome aria-live="polite" className="pointer-events-none absolute inset-x-0 bottom-6 z-50 flex justify-center">
          <style>{`@keyframes xlide-up{0%{transform:translateY(10px);opacity:.3}60%{transform:translateY(-8px);opacity:1}100%{transform:translateY(-8px);opacity:0}}`}</style>
          <div className="flex items-center gap-3 bg-background/90 px-4 py-2.5 text-sm text-foreground backdrop-blur">
            <span aria-hidden className="text-lg leading-none" style={{ animation: "xlide-up 1.1s ease-out infinite" }}>↑</span>
            {t("share.swipeUp")}
          </div>
        </div>
      )}
      {iosTip && (
        <div data-share-chrome className="absolute inset-x-3 bottom-3 z-50 mx-auto max-w-md border border-border bg-background p-4 text-foreground shadow-xl" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
          <p className="text-sm font-medium">{t("share.iosFull.title")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("share.iosFull.body")}</p>
          <Button className="mt-3 h-10 w-full" onClick={() => { localStorage.setItem("xlide.share.iosFull", "1"); setIosTip(false); }}>{t("share.iosFull.ok")}</Button>
        </div>
      )}
      {gate && (
        <RotateGate
          onFull={() => { document.documentElement.requestFullscreen?.().then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape")).catch(() => {}); }}
          onAnyway={() => { ss.set(`xlide.share.rotate.${s.id}`, "1"); setRotateOk(true); }}
        />
      )}
      {!gate && tour !== null && (
        <ShareTour
          step={tour}
          steps={[
            ["share.tour.swipeT", "share.tour.swipe"],
            ["share.tour.tapT", "share.tour.tap"],
            ["share.tour.zoomT", "share.tour.zoom"],
            ...(deck && deck.languages.length > 1 ? ([["share.tour.langT", "share.tour.lang"]] as [TKey, TKey][]) : []),
            ...(perm !== "view" ? ([["share.tour.commentT", "share.tour.comment"]] as [TKey, TKey][]) : []),
            ...(tabs.length > 1 ? ([["share.tour.areasT", "share.tour.areas"]] as [TKey, TKey][]) : []),
            ...(s.allow_download ? ([["share.tour.pdfT", "share.tour.pdf"]] as [TKey, TKey][]) : []),
          ]}
          onStep={setTour}
          onEnd={() => { tracker.mark("open", "deck", typeof tour === "number" ? "tour" : "tour-skip"); endTour(); }}
        />
      )}
    </div>
  );
}

/**
 * Apresentação aberta: como o visualizador do XLIDE. Tela acordada, toque entra em tela cheia onde dá e, no
 * Safari do iPhone (sem tela cheia para páginas), a página fica um pouco mais alta que a tela: deslizar para
 * cima recolhe as barras do Safari, também com o celular deitado, onde os slides passam para o lado e nada rolava.
 */
function ImmersiveOn() {
  useImmersive();
  useEffect(() => {
    if (!isIOS() || canFullscreen() || isStandalone()) return;
    const land = matchMedia("(orientation: landscape)");
    const nudge = () => { if (land.matches) setTimeout(() => window.scrollTo({ top: 120 }), 350); };
    nudge();
    land.addEventListener("change", nudge);
    return () => { land.removeEventListener("change", nudge); window.scrollTo({ top: 0 }); };
  }, []);
  return null;
}

function useMq(q: string) {
  const [n, setN] = useState(() => typeof matchMedia !== "undefined" && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setN(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return n;
}

/** "Só na horizontal" no celular em pé: pede para girar; tela cheia tenta travar deitado (Android); "ver assim mesmo" mostra o 16:9 pequeno. */
function RotateGate({ onFull, onAnyway }: { onFull: () => void; onAnyway: () => void }) {
  const { t } = usePrefs();
  return (
    <div data-share-chrome className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-background px-8 text-center">
      <div aria-hidden className="relative h-24 w-14 animate-[xlide-rotate_2.4s_ease-in-out_infinite] border-2 border-foreground">
        <span className="absolute inset-x-4 bottom-1.5 h-0.5 bg-foreground" />
      </div>
      <style>{`@keyframes xlide-rotate{0%,25%{transform:rotate(0)}55%,85%{transform:rotate(-90deg)}100%{transform:rotate(0)}}`}</style>
      <div className="space-y-2">
        <h2 className="text-2xl font-medium">{t("share.rotate.title")}</h2>
        <p className="mx-auto max-w-xs text-sm text-muted-foreground">{t("share.rotate.body")}</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {typeof document.documentElement.requestFullscreen === "function" && (
          <Button className="h-12" onClick={onFull}><Maximize2 /> {t("share.rotate.full")}</Button>
        )}
        <Button variant="ghost" className="h-12" onClick={onAnyway}><RotateCw /> {t("share.rotate.anyway")}</Button>
      </div>
    </div>
  );
}

/** Tutorial da primeira vez: pergunta se quer ver; "Pular" sai a qualquer momento, "Próximo" vai passo a passo. */
function ShareTour({ step, steps, onStep, onEnd }: { step: "ask" | number; steps: [TKey, TKey][]; onStep: (s: number) => void; onEnd: () => void }) {
  const { t } = usePrefs();
  const i = step === "ask" ? -1 : step;
  const last = i === steps.length - 1;
  return (
    <div data-share-chrome className="absolute inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
      <div role="dialog" aria-modal className="w-full max-w-md border border-border bg-background p-5 text-foreground shadow-xl">
        {i < 0 ? (
          <>
            <p className="text-lg font-medium leading-snug">{t("share.tour.ask")}</p>
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="h-12 flex-1" onClick={onEnd}>{t("share.tour.skip")}</Button>
              <Button className="h-12 flex-1" onClick={() => onStep(0)}>{t("share.tour.start")}</Button>
            </div>
          </>
        ) : (
          <>
            <div style={mono} className="text-muted-foreground">{String(i + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}</div>
            <h3 className="mt-2 text-xl font-medium">{t(steps[i][0])}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{t(steps[i][1])}</p>
            <div className="mt-4 flex gap-1" aria-hidden>
              {steps.map((_, k) => <span key={k} className={cn("h-0.5 flex-1", k <= i ? "bg-foreground" : "bg-border")} />)}
            </div>
            <div className="mt-5 flex gap-2">
              {!last && <Button variant="ghost" className="h-12" onClick={onEnd}>{t("share.tour.skip")}</Button>}
              {i > 0 && <Button variant="outline" className="h-12" onClick={() => onStep(i - 1)}><ChevronLeft /></Button>}
              <Button className="h-12 flex-1" onClick={() => (last ? onEnd() : onStep(i + 1))}>{t(last ? "share.tour.done" : "share.tour.next")}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function slideName(s: Slide, i: number, lang: Locale, fb: Locale) {
  return tx(s.title, lang, fb) || tx(s.eyebrow, lang, fb) || `Slide ${i + 1}`;
}

function DeckScroll({ deck, full, decks, deckIx, setDeckIx, lang, landscape, immersive, hidden, canComment, onSlide, onComment }: {
  deck: Presentation; full: Presentation; decks: Presentation[]; deckIx: number; setDeckIx: (i: number) => void; lang: Locale; landscape?: boolean; immersive: boolean; hidden: boolean; canComment: boolean;
  onSlide: (ref: string, label: string) => void; onComment: (ref: string, label: string) => void;
}) {
  const { t } = usePrefs();
  const root = useRef<HTMLDivElement>(null);
  const fb = deck.defaultLanguage;
  const onSlideRef = useRef(onSlide);
  onSlideRef.current = onSlide;
  // só na horizontal: o slide 16:9 como foi feito, passando para o lado, em qualquer aparelho
  const narrow = useNarrow() && !landscape;
  const phone = usePhone() && !landscape;
  // tela cheia: celular passa na vertical; tablet e desktop passam para o lado
  const across = immersive && !phone;
  const go = useCallback((dir: number) => {
    const el = root.current;
    if (!el) return;
    if (across) el.scrollBy({ left: dir * el.clientWidth, behavior: "smooth" });
    else el.scrollBy({ top: dir * el.clientHeight, behavior: "smooth" });
  }, [across]);
  // teclado: ← → (e PageUp/PageDown, espaço) passam os slides; roda do mouse para baixo = próximo
  useEffect(() => {
    if (!immersive) return;
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement;
      if (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) return;
      const next = ["ArrowRight", "PageDown", " "].includes(e.key) || (!across && e.key === "ArrowDown");
      const prev = ["ArrowLeft", "PageUp"].includes(e.key) || (!across && e.key === "ArrowUp");
      if (!next && !prev) return;
      e.preventDefault();
      go(next ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    const el = root.current;
    let lock = 0;
    const onWheel = (e: WheelEvent) => {
      if (!across || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || e.ctrlKey) return;
      e.preventDefault();
      if (Date.now() < lock || Math.abs(e.deltaY) < 4) return;
      lock = Date.now() + 650;
      go(e.deltaY > 0 ? 1 : -1);
    };
    el?.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKey);
      el?.removeEventListener("wheel", onWheel);
    };
  }, [immersive, across, go]);
  // o slide que mais aparece na tela é o "atual"
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ratios = new Map<Element, number>();
    let cur: Element | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => ratios.set(e.target, e.intersectionRatio));
        let best: Element | null = null, max = 0.3;
        ratios.forEach((r, k) => { if (r > max) { max = r; best = k; } });
        if (best && best !== cur) {
          cur = best;
          const b = best as HTMLElement;
          onSlideRef.current(b.dataset.ref!, b.dataset.label!);
        }
      },
      { root: el, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    el.querySelectorAll("[data-ref]").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, [deck, immersive, across]);

  const chips = decks.length > 1 && (
    <div
      data-share-chrome
      className={cn(
        "flex gap-1 overflow-x-auto border-b border-border bg-background/95 px-3 py-2 backdrop-blur transition-opacity duration-300 sm:px-5",
        immersive ? "absolute inset-x-0 z-20" : "sticky top-0 z-10",
        hidden && "pointer-events-none opacity-0",
      )}
      style={immersive ? { top: "calc(3rem + env(safe-area-inset-top))" } : undefined}
    >
      {decks.map((d, i) => (
        <button key={d.id} type="button" onClick={() => setDeckIx(i)} className={cn("label-xs h-10 shrink-0 border px-4 sm:h-8 sm:px-3", i === deckIx ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground")}>
          {tx(d.title, lang, d.defaultLanguage)}
        </button>
      ))}
    </div>
  );

  return (
    <DeskOnlyCtx.Provider value={!!landscape}>
      {immersive && chips}
    {across &&
      // setas nas laterais (somem junto com os controles)
      ([-1, 1] as const).map((d) => (
        <button
          key={d}
          data-share-chrome
          type="button"
          onClick={() => go(d)}
          aria-label={d < 0 ? "‹" : "›"}
          className={cn(
            "absolute top-1/2 z-20 grid size-12 -translate-y-1/2 place-items-center bg-background/80 text-foreground backdrop-blur transition-opacity duration-300 hover:bg-background",
            d < 0 ? "left-3" : "right-3",
            hidden && "pointer-events-none opacity-0",
          )}
        >
          {d < 0 ? <ChevronLeft className="size-6" /> : <ChevronRight className="size-6" />}
        </button>
      ))}
    <div
      ref={root}
      className={cn(
        "absolute inset-0",
        !immersive && "overflow-y-auto",
        immersive && !across && "snap-y snap-mandatory overflow-y-auto overscroll-contain",
        across && "flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
      )}
    >
      {!immersive && chips}
      {deck.slides.map((s, i) => {
        const n = full.slides.findIndex((x) => x.id === s.id);
        const ref = `${full.id}:${n}`;
        const label = slideName(s, n, lang, fb);
        const flow = narrow && s.layout === "art" && s.canvas;
        if (immersive)
          return (
            // tela cheia: o slide ocupa a tela toda (formato do celular), número e comentar flutuam e somem junto
            <section key={s.id} data-ref={ref} data-label={label} className={cn("relative h-full snap-start snap-always", across && "w-full shrink-0")}>
              <ZoomBox across={across} className={cn("h-full w-full", across && !flow && "bg-black")} innerClassName={across && !flow ? "flex items-center justify-center" : undefined}>
                {flow ? (
                  <VideoModeCtx.Provider value="play">
                    <CanvasPoster canvas={s.canvas!} lang={lang} fallback={fb} height="100%" />
                  </VideoModeCtx.Provider>
                ) : (
                  // tablet/desktop deitado: o slide 16:9 no maior tamanho que cabe; celular e tablet em pé: a tela toda
                  <div
                    className="relative overflow-hidden"
                    style={narrow ? { width: "100%", height: "100%" } : { width: "min(100%, calc(100dvh * 16 / 9))", height: "min(100%, calc(100vw * 9 / 16))", flexShrink: 0 }}
                  >
                    <DeckLook deck={deck} lang={lang}>
                      <SlideView slide={s} lang={lang} fallback={fb} live animate />
                    </DeckLook>
                  </div>
                )}
              </ZoomBox>
              <div
                data-share-chrome
                className={cn("absolute inset-x-0 z-10 flex items-center gap-3 px-3 transition-opacity duration-300", hidden && "pointer-events-none opacity-0")}
                style={{ bottom: phone ? "calc(4.5rem + env(safe-area-inset-bottom))" : "1.25rem" }}
              >
                <span style={mono} className="bg-background/85 px-2 py-1 text-foreground backdrop-blur">{String(i + 1).padStart(2, "0")} / {String(deck.slides.length).padStart(2, "0")}</span>
                <span className="min-w-0 truncate bg-background/85 px-2 py-1 text-xs backdrop-blur">{label}</span>
                {canComment && (
                  <button type="button" onClick={() => onComment(ref, label)} aria-label={t("share.commentSlide")} className="ml-auto grid size-10 shrink-0 place-items-center bg-background/85 backdrop-blur">
                    <MessageSquare className="size-4" />
                  </button>
                )}
              </div>
            </section>
          );
        return (
          <section key={s.id} data-ref={ref} data-label={label} className="border-t border-border pt-3 first:border-t-0">
            <div className="flex items-center gap-3 px-3 pb-2 sm:items-end sm:gap-4 sm:px-6">
              <span style={mono} className="shrink-0 text-muted-foreground sm:pb-1">{String(i + 1).padStart(2, "0")} / {String(deck.slides.length).padStart(2, "0")}</span>
              <h2 className="ml-auto min-w-0 truncate text-right text-sm font-light sm:text-lg">— {label}</h2>
              {canComment && (
                <button data-share-chrome type="button" onClick={() => onComment(ref, label)} aria-label={t("share.commentSlide")} className="label-xs flex size-10 shrink-0 items-center justify-center gap-1.5 border border-border text-muted-foreground hover:text-foreground sm:h-8 sm:w-auto sm:px-2">
                  <MessageSquare className="size-4 sm:size-3.5" /> <span className="hidden sm:inline">{t("share.commentSlide")}</span>
                </button>
              )}
            </div>
            <div className={narrow ? "" : "px-3 pb-6 sm:px-6"}>
              {flow ? (
                <VideoModeCtx.Provider value="play">
                  <CanvasPoster canvas={s.canvas!} lang={lang} fallback={fb} height="max(420px, calc(100svh - 140px))" />
                </VideoModeCtx.Provider>
              ) : (
                <div className="relative mx-auto overflow-hidden" style={narrow ? { width: "100%", height: "calc(100svh - 140px)", minHeight: 420 } : { width: "min(100%, calc((100svh - 170px) * 16 / 9))", aspectRatio: "16 / 9" }}>
                  <DeckLook deck={deck} lang={lang}>
                    <SlideView slide={s} lang={lang} fallback={fb} live animate />
                  </DeckLook>
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
    </DeskOnlyCtx.Provider>
  );
}

function CommentsPanel({ shareId, code, anon, comments, target, onAdd, onClose }: {
  shareId: string; code: string; anon: boolean; comments: Comment[]; target: () => { area: string; ref: string; label: string }; onAdd: (c: Comment) => void; onClose: () => void;
}) {
  const { t } = usePrefs();
  const [body, setBody] = useState("");
  const [general, setGeneral] = useState(false);
  const [busy, setBusy] = useState(false);
  const tg = target();
  const about = !general && tg.label ? tg : null;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView(), [comments.length]);
  const send = async () => {
    const text = body.trim();
    if (!text) return;
    setBusy(true);
    const r = await call({ op: "comment", id: shareId, code, body: text, area: about?.area ?? tg.area, ref: about?.ref ?? null, label: about?.label ?? null });
    setBusy(false);
    if (!r.ok) return r.data.error === "login" ? void googleToComment() : toast.error(t("share.error"));
    onAdd(r.data as Comment);
    setBody("");
  };
  // entrou só com o código: para comentar ou perguntar, entra com o Google (volta para o mesmo link, já aberto)
  const googleToComment = async () => {
    setBusy(true);
    try { sessionStorage.setItem(`xlide.share.code.${shareId}`, code || ""); } catch { /* sem storage */ }
    const r = await call({ op: "intent", id: shareId, code });
    if (!r.ok) { setBusy(false); return toast.error(t("share.error")); }
    signInWithGoogle(`/c/${shareId}`).catch(() => { setBusy(false); toast.error(t("share.error")); });
  };
  return (
    <aside data-share-chrome className="absolute inset-0 z-40 flex w-full flex-col border-l border-border bg-background sm:static sm:z-auto sm:w-[360px]">
      <div className="flex h-12 items-center border-b border-border px-4">
        <span className="text-sm font-medium">{t("share.comments")}</span>
        <Button variant="ghost" size="icon" className="ml-auto size-8" onClick={onClose} aria-label="×"><X /></Button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {comments.length === 0 && <p className="text-sm text-muted-foreground">{t("share.noComments")}</p>}
        {comments.map((c) => (
          <div key={c.id} className="border-b border-border pb-3">
            <p className="text-xs text-muted-foreground">{c.author_name || c.author_email} · {new Date(c.created_at).toLocaleString()}</p>
            {c.label && <p style={mono} className="mt-1 text-muted-foreground">{c.label}</p>}
            <p className="mt-1 whitespace-pre-wrap text-sm">{c.body}</p>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="border-t border-border p-4">
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="truncate">{t("share.commentOn", { label: about?.label || t("share.general") })}</span>
          {tg.label && (
            <button type="button" className="ml-auto shrink-0 underline" onClick={() => setGeneral((g) => !g)}>
              {general ? tg.label.slice(0, 24) : t("share.general")}
            </button>
          )}
        </div>
        {anon ? (
          <>
            <p className="text-sm">{t("share.commentLogin")}</p>
            <Button className="mt-3 h-11 w-full" disabled={busy} onClick={() => void googleToComment()}>
              {busy ? <Loader2 className="animate-spin" /> : <GoogleMark />} {t("share.google")}
            </Button>
          </>
        ) : (<>
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("share.commentPh")} rows={3} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(); }} />
        <Button className="mt-2 w-full" disabled={busy || !body.trim()} onClick={() => void send()}>
          {busy && <Loader2 className="animate-spin" />} {t("share.send")}
        </Button>
        </>)}
      </div>
    </aside>
  );
}
