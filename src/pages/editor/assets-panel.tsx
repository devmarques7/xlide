import { ImagePlus, Loader2, Play, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { uploadImage } from "@/lib/images";
import { toast } from "sonner";
import { usePrefs } from "@/lib/prefs";
import { tx, type CanvasEl, type Locale, type Presentation } from "@/lib/types";
import { ElBody } from "@/slides/canvas";
import { type ImportedVideo, INSERT_EVENT, readClip, rememberUpload } from "./canvas-editor";
import { cn } from "@/lib/utils";

/** What the filter bar shows. */
type Kind = "all" | "videos" | "photos" | "logos" | "blocks" | "texts" | "copied";
type Origin = "all" | "imported" | "deck";

/** A logo: a drawn block or an image that says so (name, svg, a transparent PNG kept whole). */
const isLogoHtml = (h = "") => /logo|lockup|wordmark|monogram|marca/i.test(h) || (/^\s*<svg[\s>]/i.test(h) && !/<text|<p|<h\d|<span/i.test(h));
const isLogoImg = (src: string, el?: CanvasEl | null) => /logo|lockup|wordmark|brand|marca|\.svg(\?|$)|^data:image\/svg/i.test(src) || (!!el && el.fit === "contain" && /\.png(\?|$)|^data:image\/png/i.test(src));
/** Words to search an asset by: its file name and, for blocks, the text inside. */
const words = (s = "") => decodeURIComponent(s.replace(/<[^>]+>/g, " ").replace(/^data:[^,]+,.*/, "")).toLowerCase();

/** Every image, logo and drawn block used anywhere in the deck, plus this deck's imports:
 *  click one to place a copy on the open canvas slide (or into the selected image frame). */
export function AssetsPanel({ deck, lang, canvasOpen }: { deck: Presentation; lang: Locale; canvasOpen: boolean }) {
  const { t } = usePrefs();
  const [uploads, setUploads] = useState<string[]>([]);
  const [clip, setClip] = useState<CanvasEl[]>([]);
  const [vids, setVids] = useState<ImportedVideo[]>([]);
  useEffect(() => {
    const load = () => {
      try {
        setUploads(JSON.parse(localStorage.getItem("xlide.uploads." + deck.id) || "[]"));
      } catch {
        setUploads([]);
      }
      try {
        setVids(JSON.parse(localStorage.getItem("xlide.uploads.videos." + deck.id) || "[]"));
      } catch {
        setVids([]);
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

  const { images, blocks, texts, videos } = useMemo(() => {
    const vid = new Map<string, CanvasEl>();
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
        if (e.kind === "image" && e.video) {
          if (!vid.has(e.video)) vid.set(e.video, e);
          continue; // its cover is the video's, not a photo of the deck
        }
        if (e.kind === "image") addImg(e.src, e);
        if (e.kind === "html" && !e.lock && e.html && !blk.has(e.html)) blk.set(e.html, e);
        if (e.kind === "text") {
          const k = tx(e.text, lang, deck.defaultLanguage).trim();
          if (k && !txt.has(k)) txt.set(k, { ...e, slideNo: deck.slides.indexOf(s) + 1 });
        }
      }
    }
    return { images: [...imgs], blocks: [...blk.values()], texts: [...txt.values()], videos: [...vid.values()] };
  }, [deck.slides, deck.defaultLanguage, lang]);

  /* filter bar: a search, the kind of asset and where it came from */
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem("xlide.assets.kind") as Kind) || "all");
  const [origin, setOrigin] = useState<Origin>(() => (localStorage.getItem("xlide.assets.origin") as Origin) || "all");
  const pickKind = (k: Kind) => (setKind(k), localStorage.setItem("xlide.assets.kind", k));
  const pickOrigin = (o: Origin) => (setOrigin(o), localStorage.setItem("xlide.assets.origin", o));
  const needle = q.trim().toLowerCase();
  const hit = (...xs: (string | undefined)[]) => !needle || xs.some((x) => x && words(x).includes(needle));
  const textOf = (e: CanvasEl) => tx(e.text, lang, deck.defaultLanguage);
  const shownTexts = texts.filter((e) => !needle || textOf(e).toLowerCase().includes(needle));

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
  const importedVideos = vids.filter((v) => !videos.some((e) => e.video === v.video));

  const L = {
    impVideos: importedVideos.filter((v) => hit(v.video)),
    deckVideos: videos.filter((e) => hit(e.video, e.src)),
    impPhotos: imported.filter((u) => !isLogoImg(u) && hit(u)),
    deckPhotos: images.filter(([src, el]) => !isLogoImg(src, el) && hit(src)),
    impLogos: imported.filter((u) => isLogoImg(u) && hit(u)),
    deckLogos: [...images.filter(([src, el]) => isLogoImg(src, el) && hit(src)).map(([src, el]) => ({ src, el })), ...blocks.filter((e) => isLogoHtml(e.html) && hit(e.html)).map((el) => ({ src: "", el }))],
    blocks: blocks.filter((e) => !isLogoHtml(e.html) && hit(e.html)),
    texts: shownTexts,
    copied: clip.filter((e) => hit(e.kind === "text" ? textOf(e) : e.html, e.src, e.video)),
  };
  const imp = origin !== "deck";
  const own = origin !== "imported";
  const count: Record<Kind, number> = {
    videos: (imp ? L.impVideos.length : 0) + (own ? L.deckVideos.length : 0),
    photos: (imp ? L.impPhotos.length : 0) + (own ? L.deckPhotos.length : 0),
    logos: (imp ? L.impLogos.length : 0) + (own ? L.deckLogos.length : 0),
    blocks: own ? L.blocks.length : 0,
    texts: own ? L.texts.length : 0,
    copied: imp ? L.copied.length : 0,
    all: 0,
  };
  count.all = count.videos + count.photos + count.logos + count.blocks + count.texts + count.copied;
  const show = (k: Exclude<Kind, "all">) => (kind === "all" || kind === k) && (kind === k || count[k] > 0 || !needle);
  const insertVideo = (v: { video: string; src?: string; w?: number; h?: number }, from?: CanvasEl) => {
    if (from) return insert({ ...from });
    const w = v.w && v.h && v.h > v.w ? Math.round((540 * v.w) / v.h) : 800;
    const h = v.w && v.h ? Math.round((w * v.h) / v.w) : 450;
    insert({ kind: "image", x: Math.round((1920 - w) / 2), y: Math.round((1080 - h) / 2), w, h, src: v.src, video: v.video, fit: "cover" });
  };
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
          <div className="xs-cv-mini absolute top-0 left-0 origin-top-left" data-l={lang} style={{ width: el.w, height: el.h, ["--xs-k" as string]: k, transform: `scale(${k})`, background: el.bg }}>
            <ElBody el={el} lang={lang} fallback={deck.defaultLanguage} />
          </div>
        </div>
      </button>
    );
  };

  const VideoThumb = ({ src, onClick, label }: { src?: string; onClick: () => void; label?: string }) => (
    <button type="button" onClick={onClick} title={label ?? t("assets.insert")} className="relative h-28 overflow-hidden border border-border bg-neutral-900 hover:border-foreground">
      {src && <img src={src} alt="" className="size-full object-cover" loading="lazy" />}
      <span className="absolute bottom-1.5 left-1.5 grid size-6 place-items-center bg-black/70 text-white [&_svg]:size-3">
        <Play />
      </span>
    </button>
  );
  const Photo = ({ src, onClick }: { src: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} title={t("assets.insert")} className="h-28 overflow-hidden border border-border hover:border-foreground">
      <img src={src} alt="" className="size-full object-cover" loading="lazy" />
    </button>
  );
  const LogoImg = ({ src, onClick }: { src: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} title={t("assets.insert")} className="grid h-28 place-items-center overflow-hidden border border-border bg-muted/50 p-3 hover:border-foreground">
      <img src={src} alt="" className="max-h-full max-w-full object-contain" loading="lazy" />
    </button>
  );

  const Section = ({ title, count, children }: { title: string; count: number; children: React.ReactNode }) => (
    <section className="space-y-2">
      <p className="label-xs text-muted-foreground">
        {title} · {count}
      </p>
      {count ? <div className="grid grid-cols-2 gap-2">{children}</div> : <p className="text-xs text-muted-foreground">{t("assets.empty")}</p>}
    </section>
  );

  const chip = (k: Kind, label: string) => (
    <button
      key={k}
      type="button"
      onClick={() => pickKind(k)}
      aria-pressed={kind === k}
      className={cn("label-xs flex items-center gap-1.5 border px-2 py-1.5", kind === k ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground", k !== "all" && !count[k] && kind !== k && "opacity-45")}
    >
      {label} <span className="tabular-nums opacity-70">{count[k]}</span>
    </button>
  );
  const sub = (title: string, n: number, children: React.ReactNode) => <Section title={title} count={n}>{children}</Section>;
  const nothing = count.all === 0 && (kind === "all" || !count[kind]);

  return (
    <div className="space-y-6">
      {/* filter bar: stays on top while the list scrolls */}
      <div className="z-20 lg:sticky lg:top-[3.3rem] -mx-4 -mt-4 space-y-2.5 border-b border-border bg-background/95 px-4 pt-4 pb-3 backdrop-blur">
        <label className="flex h-9 items-center gap-2 border border-border bg-background px-2.5 focus-within:border-foreground">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("assets.search")} className="min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label={t("assets.search")} />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label={t("assets.clear")} className="text-muted-foreground hover:text-foreground [&_svg]:size-3.5">
              <X />
            </button>
          )}
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("assets.kind")}>
          {chip("all", t("assets.fAll"))}
          {chip("videos", t("assets.fVideos"))}
          {chip("photos", t("assets.fPhotos"))}
          {chip("logos", t("assets.fLogos"))}
          {chip("blocks", t("assets.fBlocks"))}
          {chip("texts", t("assets.fTexts"))}
          {chip("copied", t("assets.fCopied"))}
        </div>
        <div className="flex items-center gap-3 text-xs" role="group" aria-label={t("assets.origin")}>
          <span className="label-xs text-muted-foreground">{t("assets.origin")}</span>
          {(["all", "imported", "deck"] as const).map((o) => (
            <button key={o} type="button" onClick={() => pickOrigin(o)} aria-pressed={origin === o} className={cn("transition-colors", origin === o ? "text-foreground underline underline-offset-4" : "text-muted-foreground/70 hover:text-foreground")}>
              {t(o === "all" ? "assets.oAll" : o === "imported" ? "assets.oImported" : "assets.oDeck")}
            </button>
          ))}
        </div>
      </div>

      <p className="text-sm text-muted-foreground">{canvasOpen ? t("assets.hint") : t("assets.openCanvas")}</p>
      {origin !== "deck" && (kind === "all" || kind === "photos" || kind === "logos") && !needle && (
        <div
          className="grid place-items-center gap-1 border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => (e.preventDefault(), upload([...e.dataTransfer.files]))}
        >
          <button type="button" onClick={() => fileIn.current?.click()} disabled={busy} className="flex items-center gap-2 text-sm font-medium text-foreground">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} {t("assets.upload")}
          </button>
          <span>{t("assets.uploadHint")}</span>
          <input ref={fileIn} type="file" accept="image/*" multiple className="hidden" onChange={(e) => (upload([...(e.target.files ?? [])]), (e.target.value = ""))} />
        </div>
      )}

      {nothing && needle && <p className="text-sm text-muted-foreground">{t("assets.noMatch", { q: q.trim() })}</p>}

      {show("copied") && imp && (kind === "copied" || L.copied.length > 0) &&
        sub(t("assets.clipboard"), L.copied.length, L.copied.map((e, i) => <Thumb key={i} el={e} onClick={() => insert(e)} />))}

      {show("videos") && imp && sub(t("assets.impVideos"), L.impVideos.length, L.impVideos.map((v) => <VideoThumb key={v.video} src={v.src} onClick={() => insertVideo(v)} />))}
      {show("videos") && own && sub(t("assets.deckVideos"), L.deckVideos.length, L.deckVideos.map((e) => <VideoThumb key={e.video} src={e.src} onClick={() => insertVideo({ video: e.video! }, e)} />))}

      {show("photos") && imp && sub(t("assets.imports"), L.impPhotos.length, L.impPhotos.map((u) => <Photo key={u} src={u} onClick={() => insertImage(u)} />))}

      {show("logos") && imp && (kind === "logos" || L.impLogos.length > 0) && sub(t("assets.impLogos"), L.impLogos.length, L.impLogos.map((u) => <LogoImg key={u} src={u} onClick={() => insertImage(u)} />))}
      {show("logos") && own &&
        sub(
          t("assets.logos"),
          L.deckLogos.length,
          L.deckLogos.map(({ src, el }, i) => (src ? <LogoImg key={src} src={src} onClick={() => insertImage(src, el)} /> : <Thumb key={"l" + i + el!.id} el={el!} onClick={() => insert(el!)} />)),
        )}

      {show("blocks") && own && sub(t("assets.blocksOnly"), L.blocks.length, L.blocks.map((e) => <Thumb key={e.id + e.html?.length} el={e} onClick={() => insert(e)} />))}

      {show("texts") && own && (
        <section className="space-y-2">
          <p className="label-xs text-muted-foreground">
            {t("assets.texts")} · {L.texts.length}
          </p>
          {L.texts.length ? (
            <ul className={cn("overflow-y-auto border-t border-border", kind !== "texts" && "max-h-72")}>
              {L.texts.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => insert(e)} title={t("assets.insert")} className="flex w-full items-baseline gap-3 border-b border-border py-2 text-left hover:bg-muted/60">
                    <span className="label-xs w-6 shrink-0 tabular-nums text-muted-foreground">{String(e.slideNo).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1 truncate text-sm" style={{ fontFamily: e.font ? `"${e.font}"` : undefined, fontStyle: e.italic ? "italic" : undefined }}>
                      {textOf(e).replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "")}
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
      )}

      {show("photos") && own && sub(t("assets.images"), L.deckPhotos.length, L.deckPhotos.map(([src, from]) => <Photo key={src} src={src} onClick={() => insertImage(src, from)} />))}
    </div>
  );
}
