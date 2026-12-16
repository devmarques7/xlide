import { ArrowLeft, BarChart3, CalendarClock, Check, Copy, Eye, ImagePlus, KeyRound, Link2, Loader2, Plus, Power, Settings2, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode, useRef } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { syncBoards, useBoards } from "@/lib/boards";
import { relativeTime } from "@/lib/format";
import { usePrefs } from "@/lib/prefs";
import { usePresentations } from "@/lib/store";
import { apiFetch } from "@/lib/supabase";
import { tx } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ShareCover } from "@/components/share-cover";
import { uploadImage } from "@/lib/images";
import type { TKey } from "@/lib/i18n";

/* Links para clientes (/shares): o dono escolhe o que um cliente vê de um projeto — decks, mapa mental,
   moodboard — com permissão, validade, código e e-mails; e acompanha tudo em /shares/<id>. */

type Perm = "view" | "comment" | "edit";
interface Share {
  id: string; title: string; board_id: string | null; deck_ids: string[]; show_deck: boolean; show_map: boolean; show_mood: boolean; permission: Perm;
  code: string | null; client?: string | null; cover_image?: string | null; cover_mode?: string | null; emails: string[]; allow_reshare: boolean; allow_download?: boolean; landscape_only?: boolean; default_lang?: string | null; tour?: boolean; access?: "code" | "google"; expires_at: string | null; revoked_at: string | null; created_at: string;
  state: "active" | "expired" | "revoked"; link: string; people?: number; last_seen?: string | null; comments?: number;
}

async function api(body?: Record<string, unknown>, query = "") {
  const r = await apiFetch(`/api/x/shares${query}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || j.message || String(r.status));
  return j;
}
const copy = async (text: string, msg: string) => { await navigator.clipboard.writeText(text).catch(() => {}); toast.success(msg); };
const shareText = (s: Share) => (s.code ? `${s.link}\n${s.code}` : s.link);
const fmtMin = (ms: number) => { const m = Math.round(ms / 60000); return m < 1 ? `${Math.round(ms / 1000)} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const fmtSec = (ms: number) => (ms < 60000 ? `${Math.round(ms / 1000)} s` : fmtMin(ms));

export default function Shares() {
  const { t, locale } = usePrefs();
  const [params] = useSearchParams();
  const [list, setList] = useState<Share[] | null>(null);
  const [editing, setEditing] = useState<Share | "new" | null>(params.get("board") || params.get("novo") ? "new" : null);
  const load = useCallback(() => api(undefined).then(setList).catch(() => setList([])), []);
  useEffect(() => { void load(); syncBoards(); }, [load]);

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-[90rem] px-4 sm:px-6">
        <section className="grid gap-6 py-12 sm:py-16 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="label-xs text-muted-foreground">{t("share.part.deck")} · {t("share.part.map")} · {t("share.part.mood")}</p>
            <h1 className="display mt-4 text-5xl sm:text-7xl">{t("shares.title")}</h1>
            <p className="mt-4 max-w-2xl text-muted-foreground">{t("shares.intro")}</p>
          </div>
          <Button className="h-11" onClick={() => setEditing("new")}>
            <Plus /> {t("shares.new")}
          </Button>
        </section>

        {editing && (
          <ShareForm
            initial={editing === "new" ? null : editing}
            boardHint={params.get("board")}
            onDone={(s) => { setEditing(null); void load(); if (s) { void copy(shareText(s), t("shares.created")); } }}
            onCancel={() => setEditing(null)}
          />
        )}

        <section className="border-t border-border pt-2 pb-20">
          {list === null ? (
            <Loader2 className="mx-auto my-16 size-5 animate-spin text-muted-foreground" />
          ) : list.length === 0 ? (
            <p className="py-16 text-center text-muted-foreground">{t("shares.empty")}</p>
          ) : (
            <ul>
              {list.map((s) => (
                <li key={s.id} className="grid gap-3 border-b border-border py-4 md:grid-cols-[1fr_auto] md:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StateDot state={s.state} />
                      <Link to={`/shares/${s.id}`} className="truncate text-lg font-medium hover:underline">{s.title}</Link>
                      <span className="label-xs text-muted-foreground">{t(`shares.state.${s.state}` as TKey)}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[s.show_deck && s.deck_ids.length ? `${s.deck_ids.length} deck` : null, s.show_map ? t("share.part.map") : null, s.show_mood ? t("share.part.mood") : null].filter(Boolean).join(" · ")}
                      {" · "}{t(`share.perm.${s.permission}` as TKey)}
                      {s.code ? ` · ${t("shares.codeLabel", { code: s.code })}` : ""}
                      {s.expires_at ? ` · ${t("share.until", { date: new Date(s.expires_at).toLocaleDateString() })}` : ` · ${t("shares.never")}`}
                    </p>
                    <p className="mt-1 text-xs">
                      {t("shares.people", { n: s.people ?? 0 })}
                      {s.last_seen ? ` · ${t("shares.lastSeen", { when: relativeTime(new Date(s.last_seen).getTime(), locale) })}` : ""}
                      {s.comments ? ` · ${s.comments} ${t("ins.comments").toLowerCase()}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => void copy(shareText(s), t("share.copied"))}><Copy /> {s.code ? t("shares.copyCode") : t("shares.copy")}</Button>
                    <Button variant="outline" size="sm" asChild>
                      <a href={`/c/${s.id}${s.code ? `?code=${encodeURIComponent(s.code)}` : ""}`} target="_blank" rel="noreferrer"><Eye /> {t("shares.asClient")}</a>
                    </Button>
                    <Button variant="outline" size="sm" asChild><Link to={`/shares/${s.id}`}><BarChart3 /> {t("shares.insights")}</Link></Button>
                    <Button variant="ghost" size="sm" onClick={() => setEditing(s)}><Settings2 /></Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

function StateDot({ state }: { state: Share["state"] }) {
  return <span aria-hidden className={cn("size-2 shrink-0", state === "active" ? "bg-foreground" : "border border-muted-foreground")} />;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="border-t border-border pt-3">
      <p className="label-xs text-muted-foreground">{label}</p>
      <div className="mt-2">{children}</div>
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
function Toggle({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 py-1 text-sm">
      <Switch checked={on} onCheckedChange={set} /> {children}
    </label>
  );
}

const DAYS = [1, 3, 7, 14, 30, 90, 0];

function ShareForm({ initial, boardHint, onDone, onCancel }: { initial: Share | null; boardHint: string | null; onDone: (s?: Share) => void; onCancel: () => void }) {
  const { t, locale } = usePrefs();
  const boards = [...useBoards()].sort((a, b) => b.updatedAt - a.updatedAt);
  const decks = usePresentations().filter((d) => !d.music);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [client, setClient] = useState(initial?.client ?? "");
  // foto da capa do link: num canto ou no fundo todo (escolhida entre as fotos dos decks ou enviada)
  const [coverImage, setCoverImage] = useState<string>(initial?.cover_image ?? "");
  const [coverMode, setCoverMode] = useState<"corner" | "side" | "full">(initial?.cover_mode === "full" || initial?.cover_mode === "side" ? initial.cover_mode : "corner");
  const [uploading, setUploading] = useState(false);
  const coverFile = useRef<HTMLInputElement>(null);
  const [boardId, setBoardId] = useState<string>(initial?.board_id ?? boardHint ?? "");
  const [deckIds, setDeckIds] = useState<string[]>(initial?.deck_ids ?? []);
  const [showDeck, setShowDeck] = useState(initial?.show_deck ?? true);
  const [showMap, setShowMap] = useState(initial?.show_map ?? true);
  const [showMood, setShowMood] = useState(initial?.show_mood ?? true);
  const [perm, setPerm] = useState<Perm>(initial?.permission ?? "comment");
  const [days, setDays] = useState<number | null>(initial ? null : 7);
  const [useCode, setUseCode] = useState(!!initial?.code);
  const [code, setCode] = useState(initial?.code ?? "");
  const [emails, setEmails] = useState((initial?.emails ?? []).join(", "));
  const [reshare, setReshare] = useState(initial?.allow_reshare ?? false);
  const [download, setDownload] = useState(initial?.allow_download ?? false);
  const [landscape, setLandscape] = useState(initial?.landscape_only ?? false);
  const [defLang, setDefLang] = useState<string>(initial?.default_lang ?? "");
  const [tour, setTour] = useState(initial?.tour ?? true);
  // como o cliente entra: só o código (novo padrão) ou login com Google
  const [access, setAccess] = useState<"code" | "google">(initial?.access ?? "code");
  const [busy, setBusy] = useState(false);
  // decks ligados ao board (identity.board) primeiro
  const sorted = useMemo(() => [...decks].sort((a, b) => Number(b.identity?.board === boardId) - Number(a.identity?.board === boardId) || b.updatedAt - a.updatedAt), [decks, boardId]);
  useEffect(() => {
    if (initial || !boardId) return;
    setDeckIds((cur) => (cur.length ? cur : decks.filter((d) => d.identity?.board === boardId).map((d) => d.id).slice(0, 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);
  const board = boards.find((b) => b.id === boardId);
  /** Fotos dos decks escolhidos (capa de slide e imagens do canvas), para usar na capa do link. */
  const deckImages = useMemo(() => {
    const out: string[] = [];
    for (const d of decks.filter((x) => deckIds.includes(x.id))) {
      for (const sl of d.slides) {
        if (sl.image && /^(https:|\/)/.test(sl.image)) out.push(sl.image);
        for (const el of sl.canvas?.els ?? []) if (el.kind === "image" && el.src && /^(https:|\/)/.test(el.src)) out.push(el.src);
      }
    }
    return [...new Set(out)].slice(0, 24);
  }, [decks, deckIds]);

  const submit = async () => {
    const parts = (showDeck && deckIds.length) || (boardId && (showMap || showMood));
    if (!parts) return toast.error(t("shares.needPart"));
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        title: title.trim() || board?.title || "", client: client.trim(), cover_image: coverImage, cover_mode: coverMode, board_id: boardId || null, deck_ids: deckIds, show_deck: showDeck, show_map: !!boardId && showMap, show_mood: !!boardId && showMood,
        permission: perm, code: useCode ? code.trim() || true : "", emails, allow_reshare: reshare, allow_download: download, landscape_only: landscape, default_lang: defLang || null, tour, access,
      };
      if (days !== null) body.days = days;
      const s = (await api(initial ? { op: "update", id: initial.id, ...body } : { op: "create", ...body })) as Share;
      onDone(initial ? undefined : s);
      if (initial) toast.success(t("shares.save"));
    } catch (e) {
      toast.error(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-8 border border-border bg-card p-4 sm:p-6">
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Field label={t("shares.project")}>
            <select value={boardId} onChange={(e) => setBoardId(e.target.value)} className="h-10 w-full border border-border bg-background px-2 text-sm">
              <option value="">{t("shares.none")}</option>
              {boards.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
          </Field>
          <Field label={t("shares.name")}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={board?.title} />
          </Field>
          <Field label={t("shares.client")}>
            <Input value={client} onChange={(e) => setClient(e.target.value)} placeholder={t("shares.clientPh")} />
          </Field>
          <Field label={t("shares.show")}>
            <Toggle on={showDeck} set={setShowDeck}>{t("share.part.deck")}</Toggle>
            {boardId && <Toggle on={showMap} set={setShowMap}>{t("share.part.map")}</Toggle>}
            {boardId && <Toggle on={showMood} set={setShowMood}>{t("share.part.mood")}</Toggle>}
          </Field>
          {showDeck && (
            <Field label={t("shares.decks")} hint={boardId ? t("shares.decksHint") : undefined}>
              <div className="max-h-56 overflow-y-auto border border-border">
                {sorted.map((d) => (
                  <label key={d.id} className="flex cursor-pointer items-center gap-2 border-b border-border px-2 py-1.5 text-sm last:border-b-0">
                    <input type="checkbox" checked={deckIds.includes(d.id)} onChange={(e) => setDeckIds((x) => (e.target.checked ? [...x, d.id] : x.filter((y) => y !== d.id)))} />
                    <span className="truncate">{tx(d.title, locale, d.defaultLanguage)}</span>
                    {d.identity?.board === boardId && boardId && <span className="label-xs ml-auto shrink-0 text-muted-foreground">board</span>}
                  </label>
                ))}
              </div>
            </Field>
          )}
        </div>
        <div className="space-y-4">
          <Field label={t("shares.permission")}>
            <div className="grid grid-cols-3 border border-border p-0.5">
              {(["view", "comment", "edit"] as const).map((p) => (
                <button key={p} type="button" onClick={() => setPerm(p)} className={cn("h-9 px-2 text-xs", perm === p ? "bg-foreground text-background" : "text-muted-foreground")}>
                  {t(`share.perm.${p}` as TKey)}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t("shares.days")} hint={initial?.expires_at && days === null ? t("share.until", { date: new Date(initial.expires_at).toLocaleDateString() }) : undefined}>
            <div className="flex flex-wrap gap-1">
              {DAYS.map((d) => (
                <button key={d} type="button" onClick={() => setDays(d)} className={cn("h-9 border px-3 text-xs", days === d ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground")}>
                  {d ? t("shares.daysN", { n: d }) : t("shares.never")}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t("shares.access")} hint={t(access === "code" ? "shares.accessCodeHint" : "shares.accessGoogleHint")}>
            <div className="grid grid-cols-2 border border-border p-0.5">
              {(["code", "google"] as const).map((a) => (
                <button key={a} type="button" onClick={() => { setAccess(a); if (a === "code") setUseCode(true); }} className={cn("h-9 px-2 text-xs", access === a ? "bg-foreground text-background" : "text-muted-foreground")}>
                  {t(a === "code" ? "shares.accessCode" : "shares.accessGoogle")}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t("share.code")}>
            <Toggle on={useCode} set={setUseCode}>{t("shares.codeOn")}</Toggle>
            {useCode && <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="1234" maxLength={12} className="mt-2 w-40 font-mono tracking-[0.25em]" />}
          </Field>
          <Field label={t("shares.emails")}>
            <Textarea rows={2} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder={t("shares.emailsPh")} />
          </Field>
          <Field label={t("shares.reshare")} hint={t("shares.reshareHint")}>
            <Toggle on={reshare} set={setReshare}>{t("shares.reshare")}</Toggle>
          </Field>
          <Field label={t("shares.download")} hint={t("shares.downloadHint")}>
            <Toggle on={download} set={setDownload}>{t("shares.download")}</Toggle>
          </Field>
          {/* como o cliente vê: só na horizontal (como foi feito), língua em que abre e tutorial na primeira vez */}
          <Field label={t("shares.landscape")} hint={t("shares.landscapeHint")}>
            <Toggle on={landscape} set={setLandscape}>{t("shares.landscape")}</Toggle>
          </Field>
          <Field label={t("shares.lang")} hint={t("shares.langHint")}>
            <div className="flex flex-wrap gap-1">
              {(["", "pt", "en", "nl"] as const).map((l) => (
                <button key={l || "auto"} type="button" onClick={() => setDefLang(l)} className={cn("label-xs h-9 border px-3", defLang === l ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground")}>
                  {l ? l.toUpperCase() : t("shares.lang.auto")}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t("shares.tour")} hint={t("shares.tourHint")}>
            <Toggle on={tour} set={setTour}>{t("shares.tour")}</Toggle>
          </Field>
        </div>
      </div>
      {/* antes de criar: a capa que o cliente vai ver e, em frases simples, tudo o que ele vai poder fazer */}
      <div className="mt-6 grid gap-6 border-t border-border pt-4 lg:grid-cols-[1.35fr_1fr]">
        <div>
          <p className="label-xs text-muted-foreground">{t("shares.preview")}</p>
          <ShareCover
            className="mt-2 border border-border"
            title={title.trim() || board?.title || "XLIDE"}
            client={client.trim() || null}
            parts={{ deck: showDeck && deckIds.length > 0, map: !!boardId && showMap, mood: !!boardId && showMood }}
            expires={days === null ? initial?.expires_at ?? null : days ? new Date(Date.now() + days * 86400_000).toISOString() : null}
            lang={locale}
            image={coverImage || null}
            mode={coverMode}
          />
          <p className="mt-1.5 text-xs text-muted-foreground">{t("shares.previewHint")}</p>
          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="label-xs text-muted-foreground">{t("shares.coverImage")}</p>
              {coverImage && (
                <div className="ml-auto flex border border-border p-0.5">
                  {(["side", "corner", "full"] as const).map((m) => (
                    <button key={m} type="button" onClick={() => setCoverMode(m)} className={cn("h-8 px-2.5 text-xs", coverMode === m ? "bg-foreground text-background" : "text-muted-foreground")}>
                      {t(m === "corner" ? "shares.coverCorner" : m === "side" ? "shares.coverSide" : "shares.coverFull")}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
              <button type="button" onClick={() => setCoverImage("")} className={cn("grid h-14 w-20 shrink-0 place-items-center border text-[11px]", !coverImage ? "border-foreground" : "border-border text-muted-foreground")}>
                {t("shares.coverNone")}
              </button>
              <button type="button" disabled={uploading} onClick={() => coverFile.current?.click()} className="grid h-14 w-20 shrink-0 place-items-center border border-dashed border-border text-muted-foreground">
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
              </button>
              <input
                ref={coverFile}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setUploading(true);
                  const r = await uploadImage(f).catch(() => null);
                  setUploading(false);
                  if (r?.shared) setCoverImage(r.url);
                  else toast.error(t("share.error"));
                }}
              />
              {deckImages.map((src) => (
                <button key={src} type="button" onClick={() => setCoverImage(src)} className={cn("h-14 w-20 shrink-0 overflow-hidden border", coverImage === src ? "border-2 border-foreground" : "border-border")}>
                  <img src={src} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t("shares.coverHint")}</p>
          </div>
        </div>
        <div>
          <p className="label-xs text-muted-foreground">{t("shares.can")}</p>
          <ul className="mt-2 divide-y divide-border border-y border-border text-sm">
            {(() => {
              const see = [showDeck && deckIds.length ? `${t("share.part.deck")}${deckIds.length > 1 ? ` (${deckIds.length})` : ""}` : null, boardId && showMap ? t("share.part.map") : null, boardId && showMood ? t("share.part.mood") : null].filter(Boolean).join(" · ");
              const until = days === null ? (initial?.expires_at ? new Date(initial.expires_at) : null) : days ? new Date(Date.now() + days * 86400_000) : null;
              const list = emails.split(/[\s,;]+/).filter((x) => x.includes("@"));
              const rows: [boolean, string][] = [
                [!!see, t("shares.can.see", { parts: see || "—" })],
                [perm !== "view", t("shares.can.comment")],
                [perm === "edit", t("shares.can.edit")],
                [download, t("shares.can.download")],
                [landscape, t("shares.can.landscape")],
                [reshare, t("shares.can.reshare")],
              ];
              return (
                <>
                  {rows.map(([on, label]) => (
                    <li key={label} className={cn("flex items-start gap-2.5 py-2", !on && "text-muted-foreground")}>
                      {on ? <Check className="mt-0.5 size-4 shrink-0" /> : <X className="mt-0.5 size-4 shrink-0" />}
                      <span className={cn(!on && "line-through decoration-muted-foreground/50")}>{label}</span>
                    </li>
                  ))}
                  <li className="flex items-start gap-2.5 py-2">
                    <KeyRound className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {t("shares.can.access")} {useCode ? t("shares.can.code", { code: code.trim() || `(${t("shares.codeAuto")})` }) : `· ${t("shares.can.noCode")}`} · {list.length ? t("shares.can.only", { n: list.length }) : t("shares.can.anyone")}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 py-2">
                    <CalendarClock className="mt-0.5 size-4 shrink-0" />
                    <span>{until ? t("shares.can.until", { date: until.toLocaleDateString(locale === "pt" ? "pt-BR" : locale, { day: "2-digit", month: "short", year: "numeric" }) }) : t("shares.can.never")}</span>
                  </li>
                </>
              );
            })()}
          </ul>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-4">
        <Button disabled={busy} onClick={() => void submit()}>
          {busy ? <Loader2 className="animate-spin" /> : <Link2 />} {initial ? t("shares.save") : t("shares.create")}
        </Button>
        <Button variant="ghost" onClick={onCancel}>×</Button>
        {initial && (
          <>
            <Button variant="outline" className="ml-auto" onClick={async () => { await api({ op: "update", id: initial.id, revoked: initial.state !== "revoked" }); onDone(); }}>
              <Power /> {initial.state === "revoked" ? t("shares.reactivate") : t("shares.revoke")}
            </Button>
            <Button variant="outline" onClick={async () => { if (!confirm(t("shares.deleteAsk"))) return; await api({ op: "delete", id: initial.id }); onDone(); }}>
              <Trash2 /> {t("shares.delete")}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}

/* ───────────── insights (/shares/:id) ───────────── */
interface Insights {
  share: Share;
  totals: { people: number; sessions: number; total_ms: number; comments: number; reshared: number };
  areas: { area: "deck" | "map" | "mood"; ms: number; opens: number }[];
  people: { id: string; email: string; name: string | null; avatar_url: string | null; first_seen: string; last_seen: string; visits: number; sessions: number; invited_by: string | null; total_ms: number; deck_ms: number; map_ms: number; mood_ms: number; slides_seen: number; first_pages: string[]; opened: string[]; clicks: number; comments: number; shared_link: boolean }[];
  slides: { ref: string; label: string; ms: number; views: number; viewers: number; avg_ms: number; slow: boolean }[];
  slowest: { label: string; avg_ms: number }[];
  opened: { label: string; n: number }[];
  clicks: { label: string; n: number }[];
  comments: { id: string; author_name: string | null; author_email: string | null; label: string | null; body: string; created_at: string; resolved_at: string | null }[];
  timeline: { at: string; who: string; kind: string; area: string | null; label: string | null; ms: number | null }[];
}

export function ShareInsights() {
  const { id = "" } = useParams();
  const { t, locale } = usePrefs();
  const [data, setData] = useState<Insights | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState(false);
  const load = useCallback(() => api(undefined, `?id=${encodeURIComponent(id)}&insights=1`).then(setData).catch((e) => setErr(String(e.message))), [id]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => clearInterval(timer);
  }, [load]);
  if (err) return <div className="min-h-dvh"><AppHeader /><p className="p-10 text-muted-foreground">{err}</p></div>;
  if (!data) return <Loader2 className="mx-auto mt-[40vh] size-6 animate-spin text-muted-foreground" />;
  const s = data.share;
  const maxSlide = Math.max(1, ...data.slides.map((x) => x.avg_ms));
  const areaName = (a: string) => t(a === "deck" ? "share.part.deck" : a === "map" ? "share.part.map" : a === "mood" ? "share.part.mood" : "share.general");
  const evName = (k: string) => (["session", "tab", "view", "open", "click", "comment", "reshare", "leave", "time", "edit"].includes(k) ? t(`ins.ev.${k}` as TKey) : k);

  return (
    <div className="min-h-dvh">
      <AppHeader />
      <main className="mx-auto max-w-[90rem] px-4 pb-24 sm:px-6">
        <div className="pt-8">
          <Link to="/shares" className="label-xs inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> {t("shares.title")}</Link>
        </div>
        <section className="grid gap-4 py-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="label-xs flex items-center gap-2 text-muted-foreground"><StateDot state={s.state} /> {t(`shares.state.${s.state}` as TKey)} · {t(`share.perm.${s.permission}` as TKey)}{s.expires_at ? ` · ${t("share.until", { date: new Date(s.expires_at).toLocaleDateString() })}` : ""}</p>
            <h1 className="display mt-3 text-5xl sm:text-6xl">{s.title}</h1>
            <p className="mt-2 font-mono text-xs text-muted-foreground">{s.link}{s.code ? ` · ${t("shares.codeLabel", { code: s.code })}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" onClick={() => void copy(shareText(s), t("share.copied"))}><Copy /> {s.code ? t("shares.copyCode") : t("shares.copy")}</Button>
            <Button variant="outline" onClick={async () => { await api({ op: "update", id: s.id, days: Math.max(1, Math.ceil(((s.expires_at ? new Date(s.expires_at).getTime() : Date.now()) - Date.now()) / 86400000)) + 7, revoked: false }); void load(); }}>{t("shares.extend")}</Button>
            <Button variant="outline" onClick={() => setEdit((e) => !e)}><Settings2 /> {t("ins.settings")}</Button>
          </div>
        </section>
        {edit && <ShareForm initial={s} boardHint={null} onDone={() => { setEdit(false); void load(); }} onCancel={() => setEdit(false)} />}

        <section className="grid grid-cols-2 border-t border-l border-border md:grid-cols-5">
          {[
            [t("ins.people"), String(data.totals.people)],
            [t("ins.sessions"), String(data.totals.sessions)],
            [t("ins.time"), fmtMin(data.totals.total_ms)],
            [t("ins.comments"), String(data.totals.comments)],
            [t("ins.reshared"), String(data.totals.reshared)],
          ].map(([k, v]) => (
            <div key={k} className="border-r border-b border-border p-4">
              <p className="label-xs text-muted-foreground">{k}</p>
              <p className="display mt-2 text-4xl">{v}</p>
            </div>
          ))}
        </section>

        {data.people.length === 0 ? (
          <p className="py-16 text-center text-muted-foreground">{t("ins.empty")}</p>
        ) : (
          <>
            <Block title={t("ins.areas")}>
              <div className="grid gap-2 sm:grid-cols-3">
                {data.areas.map((a) => (
                  <div key={a.area} className="border border-border p-3">
                    <p className="label-xs text-muted-foreground">{areaName(a.area)}</p>
                    <p className="mt-1 text-2xl">{fmtMin(a.ms)}</p>
                    <div className="mt-2 h-1.5 bg-muted"><div className="h-full bg-foreground" style={{ width: `${data.totals.total_ms ? (a.ms / data.totals.total_ms) * 100 : 0}%` }} /></div>
                  </div>
                ))}
              </div>
            </Block>

            <Block title={t("ins.who")}>
              <div className="divide-y divide-border border-y border-border">
                {data.people.map((p) => (
                  <div key={p.id} className="grid gap-3 py-4 lg:grid-cols-[18rem_1fr_1fr]">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{p.name || p.email}</p>
                      <p className="truncate text-xs text-muted-foreground">{p.email}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("ins.visits", { n: p.visits })} · {relativeTime(new Date(p.last_seen).getTime(), locale)}
                        {p.invited_by && <> · {t("ins.invitedBy", { email: p.invited_by })}</>}
                        {p.shared_link && <> · {t("ins.sharedOn")}</>}
                      </p>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-sm">
                      {[[t("ins.time"), p.total_ms], [areaName("deck"), p.deck_ms], [areaName("map"), p.map_ms], [areaName("mood"), p.mood_ms]].map(([k, v]) => (
                        <div key={String(k)}><p className="label-xs text-muted-foreground">{k}</p><p>{fmtMin(Number(v))}</p></div>
                      ))}
                    </div>
                    <div className="min-w-0 text-xs">
                      {p.first_pages.length > 0 && <p><span className="label-xs text-muted-foreground">{t("ins.firstPages")}</span> {p.first_pages.join(" → ")}</p>}
                      {p.opened.length > 0 && <p className="mt-1"><span className="label-xs text-muted-foreground">{t("ins.opened")}</span> {p.opened.slice(0, 6).join(" · ")}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </Block>

            {data.slides.length > 0 && (
              <Block title={t("ins.slides")} aside={data.slowest.length ? `${t("ins.slowest")}: ${data.slowest.slice(0, 3).map((x) => x.label).join(" · ")}` : undefined}>
                <div className="space-y-1">
                  {data.slides.map((x) => (
                    <div key={x.ref} className="grid grid-cols-[minmax(0,16rem)_1fr_7rem] items-center gap-3 text-sm">
                      <span className="truncate">{x.label}</span>
                      <div className="h-5 bg-muted"><div className={cn("h-full", x.slow ? "bg-foreground" : "bg-muted-foreground/50")} style={{ width: `${(x.avg_ms / maxSlide) * 100}%` }} /></div>
                      <span className="text-right font-mono text-xs">{fmtSec(x.avg_ms)}{x.slow && <> · {t("ins.slow")}</>}</span>
                    </div>
                  ))}
                  <p className="pt-2 text-xs text-muted-foreground">{t("ins.avg")}</p>
                </div>
              </Block>
            )}

            <div className="grid gap-x-8 lg:grid-cols-2">
              <Block title={t("ins.opened")}><Counts rows={data.opened} /></Block>
              <Block title={t("ins.clicks")}><Counts rows={data.clicks} /></Block>
            </div>

            {data.comments.length > 0 && (
              <Block title={t("ins.comments")}>
                <div className="divide-y divide-border border-y border-border">
                  {data.comments.map((c) => (
                    <div key={c.id} className={cn("flex gap-4 py-3", c.resolved_at && "opacity-50")}>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-muted-foreground">{c.author_name || c.author_email} · {relativeTime(new Date(c.created_at).getTime(), locale)}{c.label ? ` · ${c.label}` : ""}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{c.body}</p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={async () => { await api({ op: "resolve_comment", comment_id: c.id, undo: !!c.resolved_at }); void load(); }}>
                        {c.resolved_at ? t("ins.reopen") : t("ins.resolve")}
                      </Button>
                    </div>
                  ))}
                </div>
              </Block>
            )}

            <Block title={t("ins.timeline")}>
              <ol className="max-h-[28rem] overflow-y-auto border-y border-border font-mono text-xs">
                {data.timeline.filter((e) => e.kind !== "time").map((e, i) => (
                  <li key={i} className="grid grid-cols-[9rem_14rem_1fr] gap-3 border-b border-border py-1.5 last:border-b-0">
                    <span className="text-muted-foreground">{new Date(e.at).toLocaleString(undefined, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                    <span className="truncate">{e.who}</span>
                    <span className="truncate">{evName(e.kind)} {e.area && e.area !== "page" ? areaName(e.area) : ""} {e.label ? `· ${e.label}` : ""} {e.ms ? `· ${fmtSec(e.ms)}` : ""}</span>
                  </li>
                ))}
              </ol>
            </Block>
          </>
        )}
      </main>
    </div>
  );
}

function Block({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-3 flex flex-wrap items-baseline gap-3">
        <h2 className="text-xl font-medium">{title}</h2>
        {aside && <p className="text-xs text-muted-foreground">{aside}</p>}
      </div>
      {children}
    </section>
  );
}
function Counts({ rows }: { rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <div className="space-y-1">
      {rows.slice(0, 15).map((r) => (
        <div key={r.label} className="grid grid-cols-[1fr_6rem_2rem] items-center gap-2 text-sm">
          <span className="truncate">{r.label}</span>
          <div className="h-1.5 bg-muted"><div className="h-full bg-foreground" style={{ width: `${(r.n / max) * 100}%` }} /></div>
          <span className="text-right font-mono text-xs">{r.n}</span>
        </div>
      ))}
    </div>
  );
}
