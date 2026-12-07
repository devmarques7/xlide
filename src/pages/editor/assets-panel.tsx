import { ImagePlus, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { uploadImage } from "@/lib/images";
import { toast } from "sonner";
import { usePrefs } from "@/lib/prefs";
import { tx, type CanvasEl, type Locale, type Presentation } from "@/lib/types";
import { ElBody } from "@/slides/canvas";
import { INSERT_EVENT, readClip, rememberUpload } from "./canvas-editor";

/** Every image, logo and drawn block used anywhere in the deck, plus this deck's imports:
 *  click one to place a copy on the open canvas slide (or into the selected image frame). */
export function AssetsPanel({ deck, lang, canvasOpen }: { deck: Presentation; lang: Locale; canvasOpen: boolean }) {
  const { t } = usePrefs();
  const [uploads, setUploads] = useState<string[]>([]);
  const [clip, setClip] = useState<CanvasEl[]>([]);
  useEffect(() => {
    const load = () => {
      try {
        setUploads(JSON.parse(localStorage.getItem("xlide.uploads." + deck.id) || "[]"));
      } catch {
        setUploads([]);
      }
      setClip(readClip());
    };
    load();
    window.addEventListener("xlide:uploads", load);
    window.addEventListener("xlide:clip", load);
    return () => {
      window.removeEventListener("xlide:uploads", load);
      window.removeEventListener("xlide:clip", load);
    };
  }, [deck.id]);

  const { images, blocks, texts } = useMemo(() => {
    const imgs = new Map<string, CanvasEl | null>();
    const blk = new Map<string, CanvasEl>();
    const txt = new Map<string, CanvasEl & { slideNo: number }>();
    const addImg = (src?: string, el?: CanvasEl) => {
      if (src && /^(https?:|\/api\/|data:image\/)/.test(src) && !imgs.has(src)) imgs.set(src, el ?? null);
    };
    for (const s of deck.slides) {
      addImg(s.image);
      (s.images ?? []).forEach((u) => addImg(u));
      (s.items ?? []).forEach((it) => addImg(it.image));
      for (const e of s.canvas?.els ?? []) {
        if (e.kind === "image") addImg(e.src, e);
        if (e.kind === "html" && !e.lock && e.html && !blk.has(e.html)) blk.set(e.html, e);
        if (e.kind === "text") {
          const k = tx(e.text, lang, deck.defaultLanguage).trim();
          if (k && !txt.has(k)) txt.set(k, { ...e, slideNo: deck.slides.indexOf(s) + 1 });
        }
      }
    }
    return { images: [...imgs], blocks: [...blk.values()], texts: [...txt.values()] };
  }, [deck.slides, deck.defaultLanguage, lang]);
  const [q, setQ] = useState("");
  const shownTexts = texts.filter((e) => !q.trim() || tx(e.text, lang, deck.defaultLanguage).toLowerCase().includes(q.trim().toLowerCase()));

  /* Upload photos straight from here: they join "Imported" and the first one lands on the slide. */
  const fileIn = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setBusy(true);
    let first: string | null = null;
    for (const f of imgs) {
      try {
        const r = await uploadImage(f);
        if (r.shared) rememberUpload(deck.id, r.url);
        else toast(t("editor.imageLocalOnly"));
        first ??= r.url;
      } catch {
        toast.error(t("cv.uploadFailed"));
      }
    }
    setBusy(false);
    if (first && canvasOpen) insertImage(first);
  };

  const imported = uploads.filter((u) => !images.some(([src]) => src === u));
  const insert = (el: Omit<CanvasEl, "id">) => {
    if (!canvasOpen) return void toast(t("assets.openCanvas"));
    window.dispatchEvent(new CustomEvent(INSERT_EVENT, { detail: { ...el, id: "tmp" } }));
  };
  const insertImage = (src: string, from?: CanvasEl | null) =>
    insert(from ? { ...from, src } : { kind: "image", x: 660, y: 290, w: 600, h: 500, src, fit: "cover" });

  const Thumb = ({ el, onClick, label }: { el: CanvasEl; onClick: () => void; label?: string }) => {
    const k = Math.min(140 / el.w, 96 / el.h);
    return (
      <button type="button" onClick={onClick} title={label ?? t("assets.insert")} className="grid h-28 place-items-center overflow-hidden border border-border bg-muted/50 hover:border-foreground">
        <div className="relative" style={{ width: el.w * k, height: el.h * k }}>
          <div className="xs-cv-mini absolute top-0 left-0 origin-top-left" data-l={lang} style={{ width: el.w, height: el.h, transform: `scale(${k})`, background: el.bg }}>
            <ElBody el={el} lang={lang} fallback={deck.defaultLanguage} />
          </div>
        </div>
      </button>
    );
  };

  const Section = ({ title, count, children }: { title: string; count: number; children: React.ReactNode }) => (
    <section className="space-y-2">
      <p className="label-xs text-muted-foreground">
        {title} · {count}
      </p>
      {count ? <div className="grid grid-cols-2 gap-2">{children}</div> : <p className="text-xs text-muted-foreground">{t("assets.empty")}</p>}
    </section>
  );

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">{canvasOpen ? t("assets.hint") : t("assets.openCanvas")}</p>
      <div
        className="grid place-items-center gap-1 border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => (e.preventDefault(), upload([...e.dataTransfer.files]))}
      >
        <button type="button" onClick={() => fileIn.current?.click()} disabled={busy} className="flex items-center gap-2 text-sm font-medium text-foreground">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} {t("assets.upload")}
        </button>
        <span>{t("assets.uploadHint")}</span>
        <input
          ref={fileIn}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => (upload([...(e.target.files ?? [])]), (e.target.value = ""))}
        />
      </div>
      {clip.length > 0 && (
        <Section title={t("assets.clipboard")} count={clip.length}>
          {clip.map((e, i) => (
            <Thumb key={i} el={e} onClick={() => insert(e)} />
          ))}
        </Section>
      )}
      <Section title={t("assets.imports")} count={imported.length}>
        {imported.map((u) => (
          <button key={u} type="button" onClick={() => insertImage(u)} title={t("assets.insert")} className="h-28 overflow-hidden border border-border hover:border-foreground">
            <img src={u} alt="" className="size-full object-cover" loading="lazy" />
          </button>
        ))}
      </Section>
      <Section title={t("assets.blocks")} count={blocks.length}>
        {blocks.map((e) => (
          <Thumb key={e.id + e.html?.length} el={e} onClick={() => insert(e)} />
        ))}
      </Section>
      <section className="space-y-2">
        <p className="label-xs text-muted-foreground">
          {t("assets.texts")} · {texts.length}
        </p>
        {texts.length > 6 && (
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("assets.searchTexts")} className="h-8 w-full border border-border bg-background px-2 text-xs" />
        )}
        {shownTexts.length ? (
          <ul className="max-h-72 overflow-y-auto border-t border-border">
            {shownTexts.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => insert(e)} title={t("assets.insert")} className="flex w-full items-baseline gap-3 border-b border-border py-2 text-left hover:bg-muted/60">
                  <span className="label-xs w-6 shrink-0 tabular-nums text-muted-foreground">{String(e.slideNo).padStart(2, "0")}</span>
                  <span className="min-w-0 flex-1 truncate text-sm" style={{ fontFamily: e.font ? `"${e.font}"` : undefined, fontStyle: e.italic ? "italic" : undefined }}>
                    {tx(e.text, lang, deck.defaultLanguage).replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "")}
                  </span>
                  <span className="label-xs shrink-0 tabular-nums text-muted-foreground">{e.size ?? 48}px</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">{t("assets.empty")}</p>
        )}
      </section>
      <Section title={t("assets.images")} count={images.length}>
        {images.map(([src, from]) => (
          <button key={src} type="button" onClick={() => insertImage(src, from)} title={t("assets.insert")} className="h-28 overflow-hidden border border-border hover:border-foreground">
            <img src={src} alt="" className="size-full object-cover" loading="lazy" />
          </button>
        ))}
      </Section>
    </div>
  );
}
