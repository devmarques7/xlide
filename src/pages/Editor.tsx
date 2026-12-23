import { DeckLoading } from "@/components/deck-loading";
import { useDeckOrFetch } from "@/lib/use-remote-deck";
import { ArrowLeft, BarChart3, Minus, PanelRightClose, X, Braces, Shapes, Asterisk, Sparkles, Fingerprint, ChevronLeft, ChevronRight, Clock, FileText, ImagePlus, Loader2, MonitorSmartphone, Music2, Palette, Play, Plus, Printer, Settings2, Share2 } from "lucide-react";
import { readParam, writeParam } from "@/lib/url-state";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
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
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { analyzeDeck } from "@/lib/analysis";
import { LOCALE_SHORT } from "@/lib/i18n";
import { blankSlide } from "@/lib/importer";
import { usePrefs } from "@/lib/prefs";
import { isBuiltin, restoreBuiltin, updatePresentation } from "@/lib/store";
import { FONT_ROLES, layoutGroups, tx, type DeckIdentity, type FontRole, type Locale, type Presentation, type Slide, type SlideCanvas, type CanvasEl } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import { DeckLook, lookOf } from "@/slides/look";
import { SlideFrame } from "@/slides/SlideView";
import { PHONE_H, PHONE_W } from "@/slides/canvas";
import { snapPhone } from "@/slides/phone-snap";
import { SlideContentForm } from "./editor/fields";
import { CanvasEditor, rememberUpload } from "./editor/canvas-editor";
import { AssetsPanel } from "./editor/assets-panel";
import { GraphicsPanel } from "./editor/graphics-panel";
import { CanvasContentLive } from "./editor/canvas-content";
import { isMusicDeck, MusicDeckPanel, MusicSlideFields, MusicStylePanel, MusicTimePanel } from "./editor/music-panels";
import { AnalysisPanel, DeckPanel, DesignPanel, JsonPanel } from "./editor/panels";
import { IdentityPanel } from "./editor/identity-panel";
import { MotionPanel } from "./editor/motion-panel";

// the editing stage stays still (entry animations play in the Motion tab and in Devices)
/** Content edited on the desktop page (text, photo, video, drawing) reaches the same element on the
 *  phone page; its place, size and type size there stay as they were set for the phone. */
function syncPhone(phone: SlideCanvas["phone"], els: CanvasEl[]): SlideCanvas["phone"] {
  if (!phone) return phone;
  const by = new Map(els.map((e) => [e.id, e]));
  let changed = false;
  const next = phone.els.map((p) => {
    const d = by.get(p.id);
    if (!d || (d.text === p.text && d.src === p.src && d.video === p.video && d.html === p.html && d.audio === p.audio && d.loop === p.loop)) return p;
    changed = true;
    return { ...p, text: d.text, src: d.src, video: d.video, html: d.html, audio: d.audio, loop: d.loop, clipIn: d.clipIn, clipOut: d.clipOut, coverAt: d.coverAt };
  });
  return changed ? { ...phone, els: next } : phone;
}
const NO_ENTRY = { style: "none" } as const;
import { KitFontsPanel } from "./editor/kit-fonts";
import { DEFAULT_VIEW, DevicesPanel, DeviceStage, type DeviceView } from "./editor/devices-panel";
import { readSlideClip, SlideList, writeSlideClip } from "./editor/slide-list";
import { decodeClip, readSystemClip } from "@/lib/xclip";
import { detachFonts } from "@/slides/fonts";

export default function Editor() {
  const { id } = useParams();
  const { deck, loading } = useDeckOrFetch(id);
  const { t, locale } = usePrefs();

  useEffect(() => {
    if (!deck && id) restoreBuiltin(id);
  }, [deck, id]);
  if (!deck && ((id && isBuiltin(id)) || loading)) return <DeckLoading />;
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
  // ?s=<slide> guarda o slide aberto: atualizar a página volta para ele
  const [selected, setSelected] = useState(() => {
    const s = readParam("s");
    return s && deck.slides.some((x) => x.id === s) ? s : deck.slides[0]?.id;
  });
  useEffect(() => writeParam("s", selected && selected !== deck.slides[0]?.id ? selected : null), [selected, deck.slides]);
  const [lang, setLang] = useState<Locale>(initialLang);
  // ?tab=identidade abre direto na identidade (nova apresentação "com o Claude")
  const [tab, setTab] = useState(() => {
    const p = readParam("tab");
    return p === "identidade" ? "identity" : p && ["design", "analysis", "devices", "assets", "motion", "graphics", "json", "deck"].includes(p) ? p : "content";
  });
  useEffect(() => writeParam("tab", tab === "content" ? null : tab === "identity" ? "identidade" : tab), [tab]);
  const [shareOpen, setShareOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // Right panel: closed by default; the tab buttons live in the header and open/close it.
  const [panel, setPanelState] = useState(() => tab === "identity" || localStorage.getItem("xlide.editor.panel") === "1");
  const setPanel = (v: boolean) => {
    setPanelState(v);
    localStorage.setItem("xlide.editor.panel", v ? "1" : "0");
  };
  const openTab = (v: string) => (panel && tab === v ? setPanel(false) : (setTab(v), setPanel(true)));
  // Aba Aparelhos: o palco mostra o slide no celular / tablet / desktop escolhido
  const [view, setView] = useState<DeviceView>(DEFAULT_VIEW);
  const devices = panel && tab === "devices";
  const bulkInput = useRef<HTMLInputElement>(null);
  // The canvas editor portals its Edit mode dock here, under the stage.
  const [dockSlot, setDockSlot] = useState<HTMLDivElement | null>(null);
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null);
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);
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
  // análise do deck (avisos das miniaturas) roda depois do clique, sem segurar a tela
  const lazyDeck = useDeferredValue(deck);
  const analysis = useMemo(() => analyzeDeck(lazyDeck, editLang), [lazyDeck, editLang]);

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

  /* Kit fonts (identity.fonts): canvas texts linked to a role follow the kit everywhere in the deck. */
  type KitFonts = NonNullable<DeckIdentity["fonts"]>;
  const kitUses = useMemo(() => {
    const n: Record<FontRole, number> = { heading: 0, body: 0, accent: 0 };
    for (const s of deck.slides) for (const e of s.canvas?.els ?? []) if (e.kind === "text" && e.fontRole) n[e.fontRole]++;
    return n;
  }, [deck.slides]);
  const deckFonts = useMemo(() => [...new Set(deck.slides.flatMap((s) => (s.canvas?.els ?? []).map((e) => e.font).filter(Boolean) as string[]))], [deck.slides]);
  const setKitFonts = (fonts: KitFonts) => update({ identity: { ...deck.identity, fonts } });
  /** Links every unlinked text whose font is a kit font to that role, and saves the kit. */
  const linkDeck = (fonts: KitFonts = deck.identity?.fonts ?? {}) => {
    const byFont = new Map(FONT_ROLES.filter((r) => fonts[r]).map((r) => [fonts[r]!.toLowerCase(), r] as const));
    let n = 0;
    const slides = deck.slides.map((s) =>
      !s.canvas ? s : {
        ...s,
        canvas: {
          ...s.canvas,
          els: s.canvas.els.map((e) => {
            const r = e.kind === "text" && !e.fontRole && e.font ? byFont.get(e.font.toLowerCase()) : undefined;
            return r ? (n++, { ...e, fontRole: r }) : e;
          }),
        },
      },
    );
    update({ slides, identity: { ...deck.identity, fonts } });
    toast(t("dock.linked", { n }));
  };
  /** The deck's 3 main fonts become the kit: largest = headings, most used = text, the next = accent. */
  const kitFromDeck = () => {
    const st = new Map<string, { n: number; max: number }>();
    for (const s of deck.slides)
      for (const e of s.canvas?.els ?? [])
        if (e.kind === "text" && e.font) {
          const v = st.get(e.font) ?? { n: 0, max: 0 };
          st.set(e.font, { n: v.n + 1, max: Math.max(v.max, e.size ?? 48) });
        }
    const all = [...st.entries()];
    if (!all.length) return;
    const heading = [...all].sort((a, b) => b[1].max - a[1].max)[0][0];
    const rest = all.filter(([f]) => f !== heading).sort((a, b) => b[1].n - a[1].n);
    const fonts: KitFonts = { heading, body: rest[0]?.[0], accent: rest[1]?.[0] };
    linkDeck(fonts);
    toast(t("dock.kitCreated", { fonts: Object.values(fonts).filter(Boolean).join(" · ") }));
  };

  const deckKit = { fonts: deck.identity?.fonts ?? {}, applied: deck.identity?.apply !== false, uses: kitUses, deckFonts, set: setKitFonts, linkDeck: () => linkDeck(), fromDeck: kitFromDeck };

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
  const [zoom, setZoomRaw] = useState(100);
  // canvas slides: edit the 1920×1080 page (desktop + tablet) or the slide's own phone page
  const [pageMode, setPageMode] = useState<"desk" | "phone">(() => (readParam("pg") === "phone" ? "phone" : "desk"));
  useEffect(() => writeParam("pg", pageMode === "phone" ? "phone" : null), [pageMode]);
  const [snapping, setSnapping] = useState(false);
  const toPhone = async () => {
    if (!slide?.canvas) return;
    if (!slide.canvas.phone) {
      setSnapping(true);
      try {
        const phone = await snapPhone(deck, slide.canvas, editLang, deck.defaultLanguage);
        patchSlide({ canvas: { ...slide.canvas, phone } });
      } finally {
        setSnapping(false);
      }
    }
    setPageMode("phone");
  };
  const setZoom = (z: number | ((z: number) => number)) =>
    setZoomRaw((cur) => Math.round(Math.min(300, Math.max(25, typeof z === "function" ? z(cur) : z))));
  const stage = useRef<HTMLElement | null>(null);
  const stageRef = useCallback((n: HTMLElement | null) => {
    stage.current = n;
    setStageEl(n);
  }, []);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    // Ctrl/⌘ + scroll (and trackpad pinch) zooms the stage instead of the page
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => z * (1 - Math.max(-0.5, Math.min(0.5, e.deltaY * 0.004))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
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

  /* vários slides marcados na lista (⌘-clique soma, Shift-clique pega o intervalo) */
  const [marked, setMarked] = useState<string[]>([]);
  const pickSlide = (id: string, mods?: { add?: boolean; range?: boolean }) => {
    if (mods?.range && selected) {
      const a = deck.slides.findIndex((x) => x.id === selected);
      const b = deck.slides.findIndex((x) => x.id === id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setMarked(deck.slides.slice(lo, hi + 1).map((x) => x.id));
    } else if (mods?.add) {
      const base = marked.length ? marked : selected ? [selected] : [];
      const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
      setMarked(next);
      if (!next.includes(id) && next.length) return setSelected(next[next.length - 1]);
    } else setMarked([]);
    setSelected(id);
  };
  // abrir outro slide por fora da lista (setas, links) desfaz a marcação
  useEffect(() => {
    if (marked.length && selected && !marked.includes(selected)) setMarked([]);
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Slides que ⌘D / ⌫ / menu atingem: os marcados (na ordem do deck) ou só o aberto. */
  const targetSlides = (sid?: string) => {
    const ids = marked.length > 1 && (!sid || marked.includes(sid)) ? marked : [sid ?? selected].filter(Boolean) as string[];
    return deck.slides.filter((x) => ids.includes(x.id));
  };
  const duplicateSlides = (sid?: string) => {
    const list = targetSlides(sid);
    if (!list.length) return;
    // as cópias entram logo depois do último marcado, na mesma ordem, e ficam marcadas
    const last = deck.slides.findIndex((x) => x.id === list[list.length - 1].id);
    const copies = list.map((x) => ({ ...structuredClone(x), id: uid("s_") }));
    const next = [...deck.slides];
    next.splice(last + 1, 0, ...copies);
    setSlides(next);
    setSelected(copies[0].id);
    setMarked(copies.length > 1 ? copies.map((x) => x.id) : []);
  };

  /* apagar slide pela lista (⌫/Delete com a miniatura escolhida) e desfazer com ⌘Z */
  const listBox = useRef<HTMLDivElement>(null);
  const listFocus = useRef(false);
  const slideUndo = useRef<{ slides: Slide[]; selected?: string; after: Slide[] }[]>([]);
  const slideRedo = useRef<{ slides: Slide[]; selected?: string; after: Slide[] }[]>([]);
  const deleteSlide = (sid: string) => {
    const gone = new Set(targetSlides(sid).map((x) => x.id));
    const i = deck.slides.findIndex((x) => gone.has(x.id));
    // sempre fica pelo menos um slide
    if (i < 0 || deck.slides.length - gone.size < 1) return;
    const next = deck.slides.filter((x) => !gone.has(x.id));
    setMarked([]);
    slideUndo.current = [...slideUndo.current.slice(-30), { slides: deck.slides, selected, after: next }];
    slideRedo.current = [];
    setSlides(next);
    const near = next[Math.min(i, next.length - 1)]?.id;
    if (near) setSelected(near);
    toast(t("editor.slideDeleted"), { action: { label: t("editor.undo"), onClick: () => undoSlide() } });
  };
  const undoSlide = () => {
    const u = slideUndo.current.pop();
    if (!u) return false;
    slideRedo.current.push({ slides: u.slides, selected: u.selected, after: u.after });
    setSlides(u.slides);
    if (u.selected) setSelected(u.selected);
    return true;
  };
  const redoSlide = () => {
    const r = slideRedo.current.pop();
    if (!r) return false;
    slideUndo.current.push(r);
    setSlides(r.after);
    const keep = r.after.find((x) => x.id === r.selected)?.id ?? r.after[0]?.id;
    if (keep) setSelected(keep);
    return true;
  };
  useEffect(() => {
    const down = (e: PointerEvent) => (listFocus.current = !!listBox.current?.contains(e.target as Node));
    const key = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement;
      if (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) return;
      if (document.querySelector("[role=dialog],[role=menu]")) return;
      const mod = e.metaKey || e.ctrlKey;
      // desfazer o slide apagado: com a lista em foco, ou se nada mudou no deck desde que ele foi apagado
      const lastU = slideUndo.current[slideUndo.current.length - 1];
      const lastR = slideRedo.current[slideRedo.current.length - 1];
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey && lastU && (listFocus.current || deck.slides === lastU.after)) {
        e.preventDefault();
        e.stopPropagation();
        return void undoSlide();
      }
      if (mod && e.key.toLowerCase() === "z" && e.shiftKey && lastR && (listFocus.current || deck.slides === lastR.slides)) {
        e.preventDefault();
        e.stopPropagation();
        return void redoSlide();
      }
      // ⌘D com a lista em foco: duplica o slide escolhido (no canvas, ⌘D duplica o item)
      if (listFocus.current && mod && !e.shiftKey && e.key.toLowerCase() === "d" && slide) {
        e.preventDefault();
        e.stopPropagation();
        duplicateSlides();
        return;
      }
      if (listFocus.current && !mod && (e.key === "Backspace" || e.key === "Delete") && slide) {
        e.preventDefault();
        e.stopPropagation();
        deleteSlide(slide.id);
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  });

  /* slide inteiro: ⌘/Ctrl+C sem elemento selecionado (ou com a página selecionada) copia o slide;
     ⌘/Ctrl+V com um slide no clipboard (de qualquer navegador ou deck) cola depois do atual.
     O canvas escuta no document, então já tratou elementos antes de chegar aqui. */
  const copySlide = (s: Slide | undefined) => {
    if (!s) return;
    writeSlideClip(s.canvas ? { ...s, canvas: { ...s.canvas, els: detachFonts(s.canvas.els, deck.identity?.fonts) } } : s);
    toast(t("editor.slideCopied"));
  };
  useEffect(() => {
    const editable = (tg: EventTarget | null) => {
      const el = tg as HTMLElement | null;
      return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "c") return;
      if (editable(e.target) || (window.getSelection()?.toString() ?? "").trim()) return;
      if (document.querySelector("[role=dialog],[role=menu]")) return;
      e.preventDefault();
      copySlide(slide);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || editable(e.target)) return;
      const c = decodeClip(e.clipboardData?.getData("text/plain"));
      if (c?.kind !== "slide") return;
      e.preventDefault();
      insertAfter({ ...(structuredClone(c.data) as unknown as Slide), id: uid("s_") });
      toast(t("editor.slidePasted"));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("paste", onPaste);
    };
  });

  const title = tx(deck.title, editLang, deck.defaultLanguage);
  // renomear: duplo clique no título do cabeçalho (grava na língua em edição)
  const saveTitle = (raw: string) => {
    setRenaming(false);
    const v = raw.trim();
    if (!v || v === title) return;
    const cur = deck.title;
    const next =
      typeof cur === "object" && cur
        ? { ...cur, [editLang]: v }
        : editLang === deck.defaultLanguage
          ? v
          : { [deck.defaultLanguage]: cur ?? "", [editLang]: v };
    update({ title: next });
  };
  const TABS = [
    { v: "content", icon: FileText, label: music ? t("editor.tabLyrics") : t("editor.content") },
    { v: "design", icon: Palette, label: music ? t("editor.tabStyle") : t("editor.design") },
    { v: "analysis", icon: music ? Clock : BarChart3, label: music ? t("editor.tabTime") : t("editor.analysis") },
    ...(music ? [] : [{ v: "identity", icon: Fingerprint, label: t("id.tab") }]),
    { v: "devices", icon: MonitorSmartphone, label: t("dev.tab") },
    ...(music ? [] : [{ v: "motion", icon: Sparkles, label: t("mo.tab") }]),
    { v: "assets", icon: Shapes, label: t("assets.tab") },
    ...(music ? [] : [{ v: "graphics", icon: Asterisk, label: t("gfx.tab") }]),
    { v: "json", icon: Braces, label: t("editor.json") },
    { v: "deck", icon: music ? Music2 : Settings2, label: music ? t("editor.tabMusic") : t("editor.deck") },
  ];
  const tabButtons = (
    <div className="flex items-center gap-0.5" role="toolbar" aria-label={t("editor.panels")}>
      {TABS.map(({ v, icon: Icon, label }) => (
        <Button
          key={v}
          variant={panel && tab === v ? "secondary" : "ghost"}
          size="icon-sm"
          className="size-9 shrink-0"
          onClick={() => openTab(v)}
          aria-pressed={panel && tab === v}
          aria-label={label}
          title={label}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
  const pasteAfter = async (i: number) => {
    const c = await readSystemClip();
    const s = c?.kind === "slide" ? (structuredClone(c.data) as unknown as Slide) : readSlideClip();
    if (!s) return void toast(t("editor.nothingToPaste"));
    const next = [...deck.slides];
    const n = { ...s, id: uid("s_") };
    next.splice(i + 1, 0, n);
    setSlides(next);
    setSelected(n.id);
  };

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
            {renaming ? (
              <input
                autoFocus
                defaultValue={title}
                aria-label={t("editor.renameHint")}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => saveTitle(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(false);
                }}
                className="w-full rounded-sm bg-muted px-1 text-sm font-medium uppercase tracking-tight outline-none ring-1 ring-ring sm:text-base"
              />
            ) : (
              <h1
                className="cursor-text truncate text-sm font-medium uppercase tracking-tight sm:text-base"
                title={t("editor.renameHint")}
                onDoubleClick={() => setRenaming(true)}
              >
                {title || t("common.untitled")}
              </h1>
            )}
          </div>
          <div className="hidden border-r border-border pr-2 lg:block">{tabButtons}</div>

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
          <FontSizeControl compact className="hidden 2xl:inline-flex" />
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
          <Button size="sm" className="h-10" onClick={() => navigate(`/present/${deck.id}?lang=${editLang}&slide=${Math.max(0, deck.slides.slice(0, index + 1).filter((x) => !x.hidden).length - 1)}`)}>
            <Play /> <span className="hidden sm:inline">{t("editor.present")}</span>
          </Button>
        </div>
        <div className="overflow-x-auto border-t border-border px-3 py-1.5 no-scrollbar lg:hidden">{tabButtons}</div>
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
          <div className="space-y-2 px-4 pt-3 lg:px-0 lg:pt-0 lg:pb-4">
            <span className="label-xs block text-muted-foreground">
              {t("editor.slides")} · {deck.slides.length}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-10 w-full justify-start"
              onClick={() => bulkInput.current?.click()}
              disabled={!!bulk}
              title={t("editor.importImagesHint")}
            >
              {bulk ? <Loader2 className="animate-spin" /> : <ImagePlus />}
              <span className="truncate">{bulk ? t("editor.importingImages", bulk) : t("editor.importImages")}</span>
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
          </div>
          <div ref={listBox} className="contents">
          <SlideList
            slides={deck.slides}
            selected={slide?.id}
            lang={editLang}
            fallback={deck.defaultLanguage}
            issueCount={(i) => analysis.slides[i]?.issues.filter((x) => x.severity === "warn").length ?? 0}
            onSelect={pickSlide}
            marked={marked}
            onReorder={setSlides}
            onDuplicate={duplicateSlides}
            onDelete={deleteSlide}
            onHide={(sid, hidden) => setSlides(deck.slides.map((x) => (x.id === sid ? { ...x, hidden: hidden || undefined } : x)))}
            onCopy={(sid) => {
              copySlide(deck.slides.find((x) => x.id === sid));
            }}
            onPaste={(sid) => void pasteAfter(deck.slides.findIndex((x) => x.id === sid))}
            footer={
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="grid aspect-video w-40 shrink-0 place-items-center border border-dashed border-border text-muted-foreground transition-colors hover:border-foreground hover:text-foreground lg:w-full"
                    aria-label={t("editor.addSlide")}
                  >
                    <span className="flex items-center gap-1.5 text-xs">
                      <Plus className="size-4" /> {t("editor.addSlide")}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top">
                  <DropdownMenuItem onSelect={() => void pasteAfter(deck.slides.length - 1)}>{t("editor.pasteSlide")}</DropdownMenuItem>
                  {layoutGroups(deck.template).map(([tpl, group], gi) => (
                    <div key={gi}>
                      <DropdownMenuLabel>{t(`template.${tpl}`)}</DropdownMenuLabel>
                      {group.map((l) => (
                        <DropdownMenuItem
                          key={l}
                          onSelect={() => {
                            const n = blankSlide(l);
                            setSlides([...deck.slides, n]);
                            setSelected(n.id);
                          }}
                        >
                          {t(`layout.${l}`)}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            }
          />
          </div>
        </aside>

        {/* Stage on top, editing underneath (Edit mode dock + the tab panels) */}
        <div className="order-1 flex min-w-0 flex-col lg:order-2 lg:min-h-0 lg:flex-1">
        {/* Canvas toolbar: fixed under the header, never scrolls or resizes with the slide (portal target) */}
        <div ref={setBarSlot} className="shrink-0 border-b border-border bg-background px-4 py-2 empty:hidden lg:px-8" />
        <main
          ref={stageRef}
          className="flex flex-col gap-3 p-4 lg:min-h-0 lg:min-w-0 lg:flex-1 lg:overflow-auto lg:bg-muted/40 lg:p-8"
          style={{
            backgroundImage: "radial-gradient(circle, color-mix(in srgb, var(--foreground) 22%, transparent) 1px, transparent 1.2px)",
            backgroundSize: `${22 * (zoom / 100)}px ${22 * (zoom / 100)}px`,
          }}
        >
          <div className="my-auto flex flex-col gap-3">
          {slide ? (
            <>
              {devices ? (
                <DeviceStage deck={deck} slide={slide} lang={editLang} view={view} />
              ) : canvasSlide && slide.canvas ? (
                <>
                <div className="mx-auto flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex gap-1 bg-muted p-1" role="radiogroup">
                    {(["desk", "phone"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={(v === "phone") === (pageMode === "phone" && !!slide.canvas?.phone)}
                        disabled={snapping}
                        onClick={() => (v === "phone" ? void toPhone() : setPageMode("desk"))}
                        className={cn("flex items-center gap-1.5 px-2.5 py-1 font-medium", (v === "phone") === (pageMode === "phone" && !!slide.canvas?.phone) ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
                      >
                        {v === "phone" && snapping && <Loader2 className="size-3 animate-spin" />}
                        {v === "desk" ? t("dock.deskLayout") : t("dock.mobileOnly")}
                      </button>
                    ))}
                  </div>
                  {pageMode === "phone" && slide.canvas.phone && <span className="text-muted-foreground">{t("dock.mobileOnlyHint")}</span>}
                  {pageMode === "phone" && slide.canvas.phone && (
                    <button type="button" className="underline underline-offset-2 text-muted-foreground hover:text-foreground" onClick={() => (patchSlide({ canvas: { ...slide.canvas!, phone: undefined } }), setPageMode("desk"))}>
                      {t("dock.mobileReset")}
                    </button>
                  )}
                  {!(pageMode === "phone") && slide.canvas.phone && <span className="text-muted-foreground">· {t("dock.hasPhone")}</span>}
                </div>
                {pageMode === "phone" && slide.canvas.phone ? (
                <CanvasEditor
                  key={`${slide.id}-phone`}
                  deck={deck}
                  canvas={{ bg: slide.canvas.phone.bg ?? slide.canvas.bg, els: slide.canvas.phone.els }}
                  page={{ w: PHONE_W, h: PHONE_H }}
                  lang={editLang}
                  fallback={deck.defaultLanguage}
                  zoom={zoom}
                  onChange={(c) => patchSlide({ canvas: { ...slide.canvas!, phone: { bg: c.bg, els: c.els } } })}
                  onPrev={() => go(index - 1)}
                  onNext={() => go(index + 1)}
                  dock={dockSlot}
                  bar={barSlot}
                  area={stageEl}
                  kit={deckKit}
                />
                ) : (
                <CanvasEditor
                  key={slide.id}
                  deck={deck}
                  canvas={slide.canvas}
                  lang={editLang}
                  fallback={deck.defaultLanguage}
                  zoom={zoom}
                  onChange={(canvas) => patchSlide({ canvas: { ...canvas, phone: syncPhone(slide.canvas!.phone, canvas.els) } })}
                  onPrev={() => go(index - 1)}
                  onNext={() => go(index + 1)}
                  dock={dockSlot}
                  bar={barSlot}
                  area={stageEl}
                  kit={deckKit}
                />
                )}
                </>
              ) : (
                <div className="mx-auto shrink-0" style={{ width: `calc(min(64rem, 100%) * ${zoom / 100})` }}>
                  <SlideFrame slide={slide} lang={editLang} fallback={deck.defaultLanguage} animate entry={NO_ENTRY} video="muted" className="shadow-[0_20px_60px_-30px_rgba(0,0,0,0.35)]" />
                </div>
              )}
            </>
          ) : (
            <p className="text-center text-muted-foreground">{t("editor.selectSlide")}</p>
          )}
          </div>
        </main>
        {/* Slide nav + zoom: fixed at the bottom of the stage, above the dock */}
        {slide && (
        <div className="flex shrink-0 items-center gap-2 border-t border-border bg-background px-4 py-1.5 lg:px-8">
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
          <div className="label-xs ml-auto flex items-center gap-1 text-muted-foreground" title={t("editor.zoomHint")}>
            <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => z / 1.2)} aria-label={t("editor.zoomOut")}>
              <Minus />
            </Button>
            <input type="range" min={25} max={300} step={5} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-24" aria-label={t("cv.zoom")} />
            <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => z * 1.2)} aria-label={t("editor.zoomIn")}>
              <Plus />
            </Button>
            <button type="button" className="w-12 tabular-nums hover:text-foreground" onClick={() => setZoom(100)} title={t("editor.zoomFit")}>
              {zoom}%
            </button>
          </div>
          )}
          <span className="label-xs text-muted-foreground">{t(`layout.${slide.layout}`)}</span>
        </div>
        )}
        {/* Footer: the canvas Edit mode dock (text, colour, adjustments) — portal target */}
        <div ref={setDockSlot} className={cn("shrink-0 border-t border-foreground bg-background px-4 pt-3 pb-4 lg:max-h-[46vh] lg:overflow-y-auto lg:px-8", !(canvasSlide && !devices) && "hidden")} />
        </div>

        {/* Right drawer: content (library, uploads, elements, brand kit, import, settings). It sits beside the stage and pushes it, never on top. */}
        {panel && (
        <aside className="order-3 border-t border-border bg-background lg:w-[24rem] lg:shrink-0 lg:overflow-y-auto lg:border-t-0 lg:border-l xl:w-[28rem]">
          <Tabs value={tab} onValueChange={setTab} className="flex flex-col">
            <div className="z-30 flex items-center gap-2 border-b border-foreground bg-background/95 px-4 py-3 backdrop-blur lg:sticky lg:top-0">
              <span className="flex-1 truncate text-[0.95rem] font-semibold tracking-tight">{TABS.find((x) => x.v === tab)?.label}</span>
              <Button variant="ghost" size="icon-sm" onClick={() => setPanel(false)} aria-label={t("editor.closePanel")} title={t("editor.closePanel")}>
                <PanelRightClose className="hidden lg:block" />
                <X className="lg:hidden" />
              </Button>
            </div>
            <div className="p-4 pb-24 lg:pb-8">
              <TabsContent value="content">
                {slide?.canvas && canvasSlide && (
                  <div className="mb-6">
                    <CanvasContentLive
                      slideId={slide.id}
                      deckId={deck.id}
                      els={pageMode === "phone" && slide.canvas.phone ? slide.canvas.phone.els : slide.canvas.els}
                      lang={editLang}
                      fallback={deck.defaultLanguage}
                      onEls={(fn) => {
                        const c = slide.canvas!;
                        if (pageMode === "phone" && c.phone) patchSlide({ canvas: { ...c, phone: { ...c.phone, els: fn(c.phone.els) } } });
                        else {
                          const els = fn(c.els);
                          patchSlide({ canvas: { ...c, els, phone: syncPhone(c.phone, els) } });
                        }
                      }}
                    />
                  </div>
                )}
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
                <div className="mb-6">
                  <KitFontsPanel kit={deckKit} />
                </div>
                <IdentityPanel deck={deck} slide={slide} onChange={update} onSlide={patchSlide} />
              </TabsContent>
              <TabsContent value="devices">
                <DevicesPanel deck={deck} slide={slide} lang={editLang} view={view} onView={setView} />
              </TabsContent>
              <TabsContent value="assets">
                <AssetsPanel deck={deck} lang={editLang} canvasOpen={canvasSlide} />
              </TabsContent>
              <TabsContent value="motion">
                <MotionPanel deck={deck} slide={slide} lang={editLang} onDeck={update} onSlide={patchSlide} />
              </TabsContent>
              <TabsContent value="graphics">
                <GraphicsPanel canvasOpen={canvasSlide} brand={lookOf(deck).brand} />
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
        )}
      </div>

      <ShareDialog id={deck.id} title={title} open={shareOpen} onOpenChange={setShareOpen} />
    </div>
    </DeckLook>
  );
}
