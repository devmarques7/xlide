import { ImagePlus, Link2, Type } from "lucide-react";
import { lineSelectKey, resetLineSelect } from "@/lib/line-select";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/lib/images";
import { usePrefs } from "@/lib/prefs";
import { tx, type CanvasEl, type Locale, type LText } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ElBody, sanitize } from "@/slides/canvas";
import { useLook } from "@/slides/look";
import { fillBrandText } from "@/slides/brand-text";
import { PICK_EVENT, rememberUpload, SEL_EVENT } from "./canvas-editor";

/* Conteúdo do slide de canvas na barra lateral: o item clicado no canvas aparece no topo, pronto
   para editar (texto, imagem, elemento); os outros vêm abaixo, por tipo, para trocar rápido.
   Canvas ⇄ barra: o canvas avisa a seleção (SEL_EVENT) e a barra pede para selecionar (PICK_EVENT). */

const setText = (v: LText | undefined, lang: Locale, text: string): LText =>
  v == null || typeof v === "string" ? { pt: v ?? "", en: v ?? "", nl: v ?? "", [lang]: text } : { ...v, [lang]: text };
const plain = (s: string) => s.replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "");
const isImg = (e: CanvasEl) => e.kind === "image";

/** Seleção atual do canvas aberto (ids). */
// última seleção do canvas: o painel que abre depois (troca de aba) já mostra o item escolhido
let lastSel: string[] = [];
if (typeof window !== "undefined") window.addEventListener(SEL_EVENT, (e) => (lastSel = (e as CustomEvent<string[]>).detail ?? []));

export function useCanvasSelection(slideId: string | undefined) {
  const [ids, setIds] = useState<string[]>(() => lastSel);
  useEffect(() => setIds(lastSel), [slideId]);
  useEffect(() => {
    const on = (e: Event) => setIds((e as CustomEvent<string[]>).detail ?? []);
    window.addEventListener(SEL_EVENT, on);
    return () => window.removeEventListener(SEL_EVENT, on);
  }, []);
  return ids;
}
const pick = (ids: string[]) => window.dispatchEvent(new CustomEvent(PICK_EVENT, { detail: ids }));

function recentImages(deckId: string): string[] {
  try {
    return (JSON.parse(localStorage.getItem("xlide.uploads." + deckId) || "[]") as string[]).filter((u) => !/\.(mp4|webm|mov)(\?|$)/i.test(u));
  } catch {
    return [];
  }
}

/** Painel que escuta a seleção sozinho: clicar no canvas redesenha só ele, não o editor inteiro. */
export function CanvasContentLive({ slideId, ...props }: Omit<Parameters<typeof CanvasContent>[0], "selIds"> & { slideId: string }) {
  const selIds = useCanvasSelection(slideId);
  return <CanvasContent {...props} selIds={selIds} />;
}

export function CanvasContent({
  deckId,
  els,
  selIds,
  lang,
  fallback,
  onEls,
}: {
  deckId: string;
  els: CanvasEl[];
  selIds: string[];
  lang: Locale;
  fallback: Locale;
  onEls: (fn: (els: CanvasEl[]) => CanvasEl[]) => void;
}) {
  const { t } = usePrefs();
  const patch = (id: string, p: Partial<CanvasEl>) => onEls((list) => list.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const ordered = useMemo(() => [...els].sort((a, b) => (b.z ?? 1) - (a.z ?? 1)), [els]);
  const chosen = ordered.filter((e) => selIds.includes(e.id));
  const rest = ordered.filter((e) => !selIds.includes(e.id));
  const groups: [string, CanvasEl[]][] = [
    [t("cc.texts"), rest.filter((e) => e.kind === "text")],
    [t("cc.images"), rest.filter(isImg)],
    [t("cc.elements"), rest.filter((e) => e.kind !== "text" && !isImg(e))],
  ];

  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosen.length) top.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selIds.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="label-xs text-muted-foreground">{t("cc.title")}</span>
        <span className="label-xs text-muted-foreground tabular-nums">{els.length}</span>
      </div>

      <div ref={top} className="scroll-mt-4">
        {chosen.length ? (
          <div className="flex flex-col gap-3 border border-foreground p-3">
            <span className="label-xs">{chosen.length > 1 ? t("cc.selectedN", { n: chosen.length }) : t("cc.selected")}</span>
            {chosen.map((e) => (
              <Editor key={e.id} el={e} deckId={deckId} lang={lang} fallback={fallback} onPatch={(p) => patch(e.id, p)} />
            ))}
          </div>
        ) : (
          <p className="border border-dashed border-border p-3 text-xs text-muted-foreground">{t("cc.pickHint")}</p>
        )}
      </div>

      {groups.map(([label, list]) =>
        list.length ? (
          <div key={label} className="flex flex-col gap-1.5">
            <span className="label-xs text-muted-foreground">
              {label} · {list.length}
            </span>
            {list.map((e) => (
              <Row key={e.id} el={e} deckId={deckId} lang={lang} fallback={fallback} onPatch={(p) => patch(e.id, p)} />
            ))}
          </div>
        ) : null,
      )}
    </section>
  );
}

/** Item escolhido: o editor completo dele. */
function Editor({ el, deckId, lang, fallback, onPatch }: { el: CanvasEl; deckId: string; lang: Locale; fallback: Locale; onPatch: (p: Partial<CanvasEl>) => void }) {
  const { t } = usePrefs();
  if (el.kind === "text") return <TextBox el={el} lang={lang} fallback={fallback} onPatch={onPatch} big />;
  if (el.kind === "image") return <ImageBox el={el} deckId={deckId} onPatch={onPatch} big />;
  return (
    <div className="flex flex-col gap-2">
      <Thumb el={el} lang={lang} fallback={fallback} className="h-28" />
      {el.kind === "html" && /\{\{[a-z]/.test(el.html ?? "") && <p className="text-xs text-muted-foreground">{t("cc.brandLinked")}</p>}
    </div>
  );
}

/** Linha dos outros itens: texto já editável, imagem com troca rápida, elemento com prévia. Clicar escolhe no canvas. */
function Row({ el, deckId, lang, fallback, onPatch }: { el: CanvasEl; deckId: string; lang: Locale; fallback: Locale; onPatch: (p: Partial<CanvasEl>) => void }) {
  const { t } = usePrefs();
  if (el.kind === "text") return <TextBox el={el} lang={lang} fallback={fallback} onPatch={onPatch} />;
  if (el.kind === "image") return <ImageBox el={el} deckId={deckId} onPatch={onPatch} />;
  return (
    <button type="button" onClick={() => pick([el.id])} className="flex items-center gap-2 border border-border p-1.5 text-left hover:border-foreground">
      <Thumb el={el} lang={lang} fallback={fallback} className="h-10 w-16 shrink-0" />
      <span className="label-xs truncate text-muted-foreground">{el.kind === "box" ? (Math.min(el.w, el.h) <= 24 ? t("cv.line") : t("cv.box")) : t("cv.drawing")}</span>
    </button>
  );
}

function TextBox({ el, lang, fallback, onPatch, big }: { el: CanvasEl; lang: Locale; fallback: Locale; onPatch: (p: Partial<CanvasEl>) => void; big?: boolean }) {
  const { t } = usePrefs();
  const value = tx(el.text, lang, fallback);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => draft !== value && onPatch({ text: setText(el.text, lang, draft) });
  return (
    <label className={cn("flex flex-col gap-1", !big && "border-l-2 border-transparent pl-2 focus-within:border-foreground")}>
      {big && (
        <span className="label-xs flex items-center gap-1 text-muted-foreground">
          <Type className="size-3" /> {t("cv.text")} · {lang.toUpperCase()}
        </span>
      )}
      <textarea
        value={draft}
        rows={big ? Math.min(10, Math.max(3, draft.split("\n").length + 1)) : Math.min(4, Math.max(1, draft.split("\n").length))}
        onFocus={() => !big && pick([el.id])}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onPointerDown={(e) => resetLineSelect(e.currentTarget)}
        onKeyDown={(e) => {
          // ⌘A tudo · ⌘A + ←/→ a linha · depois ↑/↓ soma as linhas de cima/baixo
          if (lineSelectKey(e, e.currentTarget)) return;
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.preventDefault(), save());
          if (e.key === "Escape") (setDraft(value), (e.target as HTMLTextAreaElement).blur());
        }}
        placeholder={plain(value) || t("cv.text")}
        className={cn("w-full resize-y border border-border bg-background p-2 outline-none focus:border-foreground", big ? "text-sm" : "text-xs")}
        style={{ fontFamily: el.font ? `"${el.font}", inherit` : undefined }}
      />
    </label>
  );
}

function ImageBox({ el, deckId, onPatch, big }: { el: CanvasEl; deckId: string; onPatch: (p: Partial<CanvasEl>) => void; big?: boolean }) {
  const { t } = usePrefs();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const recent = big ? recentImages(deckId).filter((u) => u !== el.src).slice(0, 12) : [];
  const put = async (f: File) => {
    setBusy(true);
    try {
      const r = await uploadImage(f);
      if (r.shared) rememberUpload(deckId, r.url);
      onPatch({ src: r.url });
    } catch {
      toast.error(t("cv.uploadFailed"));
    } finally {
      setBusy(false);
    }
  };
  const fromLink = () => {
    const u = prompt(t("cc.imageUrl"))?.trim();
    if (u && /^(https?:|data:image\/)/.test(u)) onPatch({ src: u });
  };
  return (
    <div className={cn("flex gap-2", big ? "flex-col" : "items-center")}>
      <button
        type="button"
        onClick={() => (big ? file.current?.click() : pick([el.id]))}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
          if (f) void put(f);
        }}
        title={big ? t("cv.replace") : undefined}
        className={cn("relative shrink-0 overflow-hidden border border-border bg-muted hover:border-foreground", big ? "aspect-video w-full" : "h-12 w-20")}
      >
        {el.src ? <img src={el.src} alt="" className="size-full object-cover" style={{ objectPosition: el.pos }} /> : <ImagePlus className="m-auto size-5 text-muted-foreground" />}
        {busy && <span className="absolute inset-0 grid place-items-center bg-background/70 text-xs">…</span>}
      </button>
      {big ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => file.current?.click()} disabled={busy}>
              <ImagePlus /> {t("cv.replace")}
            </Button>
            <Button size="sm" variant="ghost" onClick={fromLink}>
              <Link2 /> {t("cc.fromLink")}
            </Button>
          </div>
          {recent.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="label-xs text-muted-foreground">{t("cc.recent")}</span>
              <div className="grid grid-cols-4 gap-1.5">
                {recent.map((u) => (
                  <button key={u} type="button" onClick={() => onPatch({ src: u })} className="aspect-square overflow-hidden border border-border hover:border-foreground" title={t("cv.replace")}>
                    <img src={u} alt="" loading="lazy" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="label-xs truncate text-muted-foreground">{el.video ? t("cv.video") : el.embed ? t("cv.link") : t("cv.image")}</span>
          <Button size="sm" variant="ghost" onClick={() => file.current?.click()} disabled={busy}>
            {t("cv.replace")}
          </Button>
        </div>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void put(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Prévia pequena de um elemento desenhado (bloco, linha, gráfico). */
function Thumb({ el, lang, fallback, className }: { el: CanvasEl; lang: Locale; fallback: Locale; className?: string }) {
  const { brand } = useLook();
  const k = Math.min(1, 200 / Math.max(el.w, 1), 90 / Math.max(el.h, 1));
  return (
    <div className={cn("relative grid place-items-center overflow-hidden border border-border bg-muted", className)}>
      {el.kind === "html" ? (
        <div className="h-[80%] w-[85%] [&_svg]:size-full" style={{ color: el.color ?? "currentColor" }} dangerouslySetInnerHTML={{ __html: sanitize(fillBrandText(el.html ?? "", brand)) }} />
      ) : el.kind === "box" ? (
        <div style={{ width: Math.max(2, el.w * k), height: Math.max(2, el.h * k), background: el.bg ?? "currentColor", opacity: el.opacity }} />
      ) : (
        <div style={{ width: el.w * k, height: Math.max(2, el.h * k), position: "relative" }}>
          <ElBody el={{ ...el, x: 0, y: 0 }} lang={lang} fallback={fallback} />
        </div>
      )}
    </div>
  );
}
