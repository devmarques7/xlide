import { ArrowLeft, BarChart3, Braces, Shapes, Fingerprint, ChevronLeft, ChevronRight, Clock, FileText, ImagePlus, Loader2, MonitorSmartphone, Music2, Palette, Play, Plus, Printer, Settings2, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { matchImages, uploadImage } from "@/lib/images";
import { Link, useNavigate, useParams } from "react-router-dom";
import { LogoMark } from "@/components/logo";
import { FontSizeControl, PrefsMenu } from "@/components/prefs-controls";
import { ShareDialog } from "@/components/share-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { analyzeDeck } from "@/lib/analysis";
import { LOCALE_SHORT } from "@/lib/i18n";
import { blankSlide } from "@/lib/importer";
import { usePrefs } from "@/lib/prefs";
import { isBuiltin, restoreBuiltin, updatePresentation, usePresentation } from "@/lib/store";
import { layoutGroups, tx, type Locale, type Presentation, type Slide } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import { DeckLook } from "@/slides/look";
import { SlideFrame } from "@/slides/SlideView";
import { SlideContentForm } from "./editor/fields";
import { CanvasEditor, rememberUpload } from "./editor/canvas-editor";
import { AssetsPanel } from "./editor/assets-panel";
import { isMusicDeck, MusicDeckPanel, MusicSlideFields, MusicStylePanel, MusicTimePanel } from "./editor/music-panels";
import { AnalysisPanel, DeckPanel, DesignPanel, JsonPanel } from "./editor/panels";
import { IdentityPanel } from "./editor/identity-panel";
import { DEFAULT_VIEW, DevicesPanel, DeviceStage, type DeviceView } from "./editor/devices-panel";
import { SlideList } from "./editor/slide-list";

export default function Editor() {
  const { id } = useParams();
  const deck = usePresentation(id);
  const { t, locale } = usePrefs();

  useEffect(() => {
    if (!deck && id) restoreBuiltin(id);
  }, [deck, id]);
  if (!deck && id && isBuiltin(id)) return null;
  if (!deck) {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          <p className="text-muted-foreground">{t("editor.notFound")}</p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/slides">{t("nav.back")}</Link>
          </Button>
        </div>
      </div>
    );
  }
  return <EditorInner deck={deck} initialLang={deck.languages.includes(locale) ? locale : deck.defaultLanguage} />;
}

function EditorInner({ deck, initialLang }: { deck: Presentation; initialLang: Locale }) {
  const { t } = usePrefs();
  const navigate = useNavigate();
  const [selected, setSelected] = useState(deck.slides[0]?.id);
  const [lang, setLang] = useState<Locale>(initialLang);
  // ?tab=identidade abre direto na identidade (nova apresentação "com o Claude")
  const [tab, setTab] = useState(() => (new URLSearchParams(location.search).get("tab") === "identidade" ? "identity" : "content"));
  const [shareOpen, setShareOpen] = useState(false);
  // Aba Aparelhos: o palco mostra o slide no celular / tablet / desktop escolhido
  const [view, setView] = useState<DeviceView>(DEFAULT_VIEW);
  const devices = tab === "devices";
  const bulkInput = useRef<HTMLInputElement>(null);
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);

  /* Import many images at once; each lands on the slide with the same name/number. */
  const importImages = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    const matches = matchImages(deck.slides, images);
    const unmatched = images.filter((f) => !matches.has(f)).map((f) => f.name);
    setBulk({ done: 0, total: matches.size });
    const urls = new Map<number, string>();
    let localOnly = false;
    let done = 0;
    for (const [f, i] of matches) {
      try {
        const r = await uploadImage(f);
        urls.set(i, r.url);
        if (r.shared) rememberUpload(deck.id, r.url);
        localOnly ||= !r.shared;
      } catch {
        unmatched.push(f.name);
      }
      setBulk({ done: ++done, total: matches.size });
    }
    updatePresentation(deck.id, (p) => ({ ...p, slides: p.slides.map((s, i) => (urls.has(i) ? { ...s, image: urls.get(i) } : s)) }));
    setBulk(null);
    if (urls.size) toast.success(t("editor.imagesLinked", { n: urls.size }));
    if (unmatched.length) toast(t("editor.imagesUnmatched", { names: unmatched.join(", ") }));
    if (localOnly) toast(t("editor.imageLocalOnly"));
  };

  const editLang = deck.languages.includes(lang) ? lang : deck.defaultLanguage;
  const index = Math.max(0, deck.slides.findIndex((s) => s.id === selected));
  const slide = deck.slides[index];
  const analysis = useMemo(() => analyzeDeck(deck, editLang), [deck, editLang]);

  useEffect(() => {
    if (!deck.slides.some((s) => s.id === selected)) setSelected(deck.slides[0]?.id);
  }, [deck.slides, selected]);

  const update = (patch: Partial<Presentation>) => updatePresentation(deck.id, (p) => ({ ...p, ...patch }));
  const setSlides = (slides: Slide[]) => update({ slides });
  // Lyrics decks get the music editor: style for the whole song, timing, translation.
  const music = isMusicDeck(deck);
  const patchMusic = (patch: Partial<NonNullable<Presentation["music"]>>) => update({ music: { ...deck.music, ...patch } });
  const allLyrics = (patch: Partial<Slide>) => setSlides(deck.slides.map((s) => (s.layout === "lyrics" ? { ...s, ...patch } : s)));
  const patchSlide = (patch: Partial<Slide>) =>
    setSlides(deck.slides.map((s) => (s.id === slide?.id ? { ...s, ...patch } : s)));

  const insertAfter = (s: Slide) => {
    const next = [...deck.slides];
    next.splice(index + 1, 0, s);
    setSlides(next);
    setSelected(s.id);
  };

  const go = (i: number) => {
    const s = deck.slides[Math.max(0, Math.min(deck.slides.length - 1, i))];
    if (s) setSelected(s.id);
  };
  // Stage size (zoom) and ← → between slides (canvas slides handle their own keys).
  const [zoom, setZoom] = useState(100);
  const canvasSlide = slide?.layout === "art" && !!slide.canvas;
  useEffect(() => {
    if (canvasSlide && !devices) return;
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement;
      if (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) return;
      if (e.key === "ArrowRight") go(index + 1);
      if (e.key === "ArrowLeft") go(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const title = tx(deck.title, editLang, deck.defaultLanguage);

  return (
    <DeckLook deck={deck} lang={editLang}>
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="flex h-14 items-center gap-2 px-3 sm:h-16 sm:px-4">
          <Button variant="ghost" size="icon" asChild aria-label={t("nav.back")}>
            <Link to="/slides">
              <ArrowLeft />
            </Link>
          </Button>
          <LogoMark className="hidden size-6 sm:inline-grid" />
          <div className="min-w-0 flex-1 px-1">
            <p className="label-xs truncate text-muted-foreground">{t("editor.deck")}</p>
            <h1 className="truncate text-sm font-medium uppercase tracking-tight sm:text-base">{title || t("common.untitled")}</h1>
          </div>

          {deck.languages.length > 1 && (
            <div className="hidden items-center gap-1 rounded-lg bg-muted p-1 sm:flex" role="group" aria-label={t("editor.editingIn")}>
              {deck.languages.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLang(l)}
                  className={cn("rounded-md px-2.5 py-1 text-xs font-semibold", editLang === l ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {LOCALE_SHORT[l]}
                </button>
              ))}
            </div>
          )}
          <FontSizeControl compact className="hidden md:inline-flex" />
          <PrefsMenu />
          <Button variant="outline" size="sm" className="h-10" onClick={() => setShareOpen(true)} aria-label={t("editor.share")}>
            <Share2 /> <span className="hidden sm:inline">{t("editor.share")}</span>
          </Button>
          <Button variant="outline" size="sm" className="h-10" onClick={() => navigate(`/print/${deck.id}?lang=${editLang}`)} aria-label={t("print.save")}>
            <Printer /> <span className="hidden sm:inline">PDF</span>
          </Button>
          {deck.slides.some((s) => s.layout === "lyrics") && (
            <Button variant="outline" size="sm" className="h-10" onClick={() => navigate(`/play/${deck.id}`)} aria-label={t("editor.play")} title={t("editor.play")}>
              <Music2 /> <span className="hidden sm:inline">{t("play.start")}</span>
            </Button>
          )}
          <Button size="sm" className="h-10" onClick={() => navigate(`/present/${deck.id}?lang=${editLang}&slide=${index}`)}>
            <Play /> <span className="hidden sm:inline">{t("editor.present")}</span>
          </Button>
        </div>
        {deck.languages.length > 1 && (
          <div className="flex items-center gap-2 border-t border-border px-4 py-2 sm:hidden">
            <span className="label-xs text-muted-foreground">{t("editor.editingIn")}</span>
            <div className="ml-auto flex gap-1 rounded-lg bg-muted p-1">
              {deck.languages.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLang(l)}
                  className={cn("rounded-md px-3 py-1 text-xs font-semibold", editLang === l ? "bg-background shadow-sm" : "text-muted-foreground")}
                >
                  {LOCALE_SHORT[l]}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Slides rail */}
        <aside className="order-2 border-b border-border lg:order-1 lg:w-56 lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0 lg:p-4 xl:w-64">
          <div className="flex items-center justify-between px-4 pt-3 lg:px-0 lg:pt-0 lg:pb-3">
            <span className="label-xs text-muted-foreground">
              {t("editor.slides")} · {deck.slides.length}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => bulkInput.current?.click()}
              disabled={!!bulk}
              aria-label={t("editor.importImages")}
              title={t("editor.importImagesHint")}
            >
              {bulk ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              <span className="lg:hidden xl:inline">{bulk ? t("editor.importingImages", bulk) : t("editor.importImages")}</span>
            </Button>
            <input
              ref={bulkInput}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                importImages([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={t("editor.addSlide")}>
                  <Plus /> <span className="lg:hidden xl:inline">{t("editor.addSlide")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {layoutGroups(deck.template).map(([tpl, group], gi) => (
                  <div key={gi}>
                    <DropdownMenuLabel>{t(`template.${tpl}`)}</DropdownMenuLabel>
                    {group.map((l) => (
                      <DropdownMenuItem key={l} onSelect={() => insertAfter(blankSlide(l))}>
                        {t(`layout.${l}`)}
                      </DropdownMenuItem>
                    ))}
                  </div>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <SlideList
            slides={deck.slides}
            selected={slide?.id}
            lang={editLang}
            fallback={deck.defaultLanguage}
            issueCount={(i) => analysis.slides[i]?.issues.filter((x) => x.severity === "warn").length ?? 0}
            onSelect={setSelected}
            onReorder={setSlides}
            onDuplicate={(sid) => {
              const s = deck.slides.find((x) => x.id === sid);
              if (s) insertAfter({ ...structuredClone(s), id: uid("s_") });
            }}
            onDelete={(sid) => setSlides(deck.slides.filter((x) => x.id !== sid))}
          />
        </aside>

        {/* Stage */}
        <main className="order-1 flex flex-col gap-3 p-4 lg:order-2 lg:min-w-0 lg:flex-1 lg:justify-center lg:overflow-y-auto lg:bg-muted/40 lg:p-8">
          {slide ? (
            <>
              {devices ? (
                <DeviceStage deck={deck} slide={slide} lang={editLang} view={view} />
              ) : canvasSlide && slide.canvas ? (
                <CanvasEditor
                  key={slide.id}
                  deck={deck}
                  canvas={slide.canvas}
                  lang={editLang}
                  fallback={deck.defaultLanguage}
                  zoom={zoom}
                  onChange={(canvas) => patchSlide({ canvas })}
                  onPrev={() => go(index - 1)}
                  onNext={() => go(index + 1)}
                />
              ) : (
                <div className="mx-auto w-full max-w-5xl" style={{ maxWidth: `min(64rem, ${zoom}%)` }}>
                  <SlideFrame slide={slide} lang={editLang} fallback={deck.defaultLanguage} animate className="shadow-[0_20px_60px_-30px_rgba(0,0,0,0.35)]" />
                </div>
              )}
              <div className={cn("mx-auto flex w-full items-center gap-2", !canvasSlide && !devices && "max-w-5xl")}>
                <Button variant="ghost" size="icon-sm" onClick={() => go(index - 1)} disabled={index === 0} aria-label={t("present.prev")}>
                  <ChevronLeft />
                </Button>
                <span className="label-xs tabular-nums text-muted-foreground">
                  {String(index + 1).padStart(2, "0")} / {String(deck.slides.length).padStart(2, "0")}
                </span>
                <Button variant="ghost" size="icon-sm" onClick={() => go(index + 1)} disabled={index === deck.slides.length - 1} aria-label={t("present.next")}>
                  <ChevronRight />
                </Button>
                {devices ? <span className="ml-auto" /> : (
                <label className="label-xs ml-auto flex items-center gap-2 text-muted-foreground">
                  {t("cv.zoom")}
                  <input type="range" min={40} max={100} step={5} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-24" aria-label={t("cv.zoom")} />
                  <span className="w-9 tabular-nums">{zoom}%</span>
                </label>
                )}
                <span className="label-xs text-muted-foreground">{t(`layout.${slide.layout}`)}</span>
              </div>
            </>
          ) : (
            <p className="text-center text-muted-foreground">{t("editor.selectSlide")}</p>
          )}
        </main>

        {/* Inspector */}
        <aside className="order-3 lg:w-[22rem] lg:shrink-0 lg:overflow-y-auto lg:border-l lg:border-border xl:w-[26rem]">
          <Tabs value={tab} onValueChange={setTab} className="flex flex-col">
            <div className="z-30 border-b border-border bg-background/95 p-3 backdrop-blur lg:sticky lg:top-0">
              <TabsList className="w-full">
                <TabsTrigger value="content" aria-label={music ? t("editor.tabLyrics") : t("editor.content")}>
                  <FileText /> <span className="hidden min-[400px]:inline">{music ? t("editor.tabLyrics") : t("editor.content")}</span>
                </TabsTrigger>
                <TabsTrigger value="design" aria-label={music ? t("editor.tabStyle") : t("editor.design")}>
                  <Palette /> <span className="hidden min-[400px]:inline">{music ? t("editor.tabStyle") : t("editor.design")}</span>
                </TabsTrigger>
                <TabsTrigger value="analysis" aria-label={music ? t("editor.tabTime") : t("editor.analysis")} title={music ? t("editor.tabTime") : t("editor.analysis")}>
                  {music ? <Clock /> : <BarChart3 />}
                  {/* com a aba Identidade, "Análise" fica só no ícone para caber */}
                  {music && <span className="hidden min-[400px]:inline">{t("editor.tabTime")}</span>}
                </TabsTrigger>
                {!music && (
                  <TabsTrigger value="identity" aria-label={t("id.tab")} title={t("id.tab")}>
                    <Fingerprint />
                  </TabsTrigger>
                )}
                <TabsTrigger value="devices" aria-label={t("dev.tab")} title={t("dev.tab")}>
                  <MonitorSmartphone />
                </TabsTrigger>
                <TabsTrigger value="assets" aria-label={t("assets.tab")} title={t("assets.tab")}>
                  <Shapes />
                </TabsTrigger>
                <TabsTrigger value="json" aria-label={t("editor.json")}>
                  <Braces />
                </TabsTrigger>
                <TabsTrigger value="deck" aria-label={music ? t("editor.tabMusic") : t("editor.deck")} title={music ? t("editor.tabMusic") : undefined}>
                  {music ? <Music2 /> : <Settings2 />}
                </TabsTrigger>
              </TabsList>
            </div>
            <div className="p-4 pb-24 lg:pb-8">
              <TabsContent value="content">
                {slide && (
                  <SlideContentForm
                    key={slide.id}
                    slide={slide}
                    lang={editLang}
                    languages={deck.languages}
                    fallback={deck.defaultLanguage}
                    onChange={patchSlide}
                    onApplyAll={(patch) => setSlides(deck.slides.map((s) => (s.layout === slide.layout ? { ...s, ...patch } : s)))}
                  />
                )}
                {slide && music && slide.layout === "lyrics" && (
                  <div className="mt-4">
                    <MusicSlideFields slide={slide} onChange={patchSlide} />
                  </div>
                )}
              </TabsContent>
              <TabsContent value="design">
                {music ? (
                  <MusicStylePanel deck={deck} slide={slide} onMusic={patchMusic} onAllLyrics={allLyrics} />
                ) : (
                  slide && <DesignPanel slide={slide} lang={editLang} fallback={deck.defaultLanguage} template={deck.template ?? "editorial"} onChange={patchSlide} />
                )}
              </TabsContent>
              <TabsContent value="analysis">
                {music ? (
                  <MusicTimePanel deck={deck} index={index} lang={editLang} onGo={go} setSlides={setSlides} onMusic={patchMusic} />
                ) : (
                  <AnalysisPanel deck={deck} slideIndex={index} lang={editLang} onGo={go} />
                )}
              </TabsContent>
              <TabsContent value="identity">
                <IdentityPanel deck={deck} slide={slide} onChange={update} onSlide={patchSlide} />
              </TabsContent>
              <TabsContent value="devices">
                <DevicesPanel deck={deck} slide={slide} lang={editLang} view={view} onView={setView} />
              </TabsContent>
              <TabsContent value="assets">
                <AssetsPanel deck={deck} lang={editLang} canvasOpen={canvasSlide} />
              </TabsContent>
              <TabsContent value="json">
                <JsonPanel
                  deck={deck}
                  onReplace={(slides) => {
                    setSlides(slides);
                    setSelected(slides[0]?.id);
                  }}
                  onAppend={(slides) => setSlides([...deck.slides, ...slides])}
                />
              </TabsContent>
              <TabsContent value="deck">
                {music && <MusicDeckPanel deck={deck} lang={editLang} setSlides={setSlides} onMusic={patchMusic} />}
                <div className={music ? "mt-5" : undefined}>
                  <DeckPanel deck={deck} lang={editLang} onChange={update} />
                </div>
              </TabsContent>
            </div>
          </Tabs>
        </aside>
      </div>

      <ShareDialog id={deck.id} title={title} open={shareOpen} onOpenChange={setShareOpen} />
    </div>
    </DeckLook>
  );
}
