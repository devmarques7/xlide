import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { usePrefs } from "@/lib/prefs";
import type { CanvasEl, Locale, Presentation } from "@/lib/types";
import { ElBody } from "@/slides/canvas";
import { INSERT_EVENT, readClip } from "./canvas-editor";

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

  const { images, blocks } = useMemo(() => {
    const imgs = new Map<string, CanvasEl | null>();
    const blk = new Map<string, CanvasEl>();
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
      }
    }
    return { images: [...imgs], blocks: [...blk.values()] };
  }, [deck.slides]);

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
