import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, ClipboardCopy, ClipboardPaste, Copy, Eye, EyeOff, GripVertical, MoreVertical, Trash2 } from "lucide-react";
import { memo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePrefs } from "@/lib/prefs";
import type { Locale, Slide } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SlideFrame } from "@/slides/SlideView";
import { writeSystemClip } from "@/lib/xclip";

/* Miniatura: só redesenha quando o próprio slide muda (com 60 slides, redesenhar todas a cada clique travava o editor). */
const Preview = memo(function Preview({ slide, lang, fallback }: { slide: Slide; lang: Locale; fallback: Locale }) {
  return <SlideFrame slide={slide} lang={lang} fallback={fallback} className={cn("pointer-events-none", slide.hidden && "opacity-35 grayscale")} />;
});

const CLIP = "xlide.slideclip";
/** Copied slide (kept between decks and tabs). */
export function readSlideClip(): Slide | null {
  try {
    const s = JSON.parse(localStorage.getItem(CLIP) || "null");
    return s && typeof s === "object" && s.layout ? (s as Slide) : null;
  } catch {
    return null;
  }
}
export function writeSlideClip(s: Slide) {
  try {
    localStorage.setItem(CLIP, JSON.stringify(s));
  } catch {
    /* storage cheio: segue pelo clipboard do sistema */
  }
  writeSystemClip({ kind: "slide", data: s as unknown as Record<string, unknown> });
}

interface Props {
  slides: Slide[];
  selected: string | undefined;
  lang: Locale;
  fallback: Locale;
  issueCount: (index: number) => number;
  onSelect: (id: string, mods?: { add?: boolean; range?: boolean }) => void;
  /** Slides marcados junto com o aberto (⌘/Shift-clique): ⌘D e ⌫ valem para todos. */
  marked?: string[];
  onReorder: (slides: Slide[]) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onCopy: (id: string) => void;
  onPaste: (id: string) => void;
  /** Hide / show the slide (hidden = kept here, never presented). */
  onHide: (id: string, hidden: boolean) => void;
  /** Last tile of the list (add slide). */
  footer?: ReactNode;
}

export function SlideList({ slides, onReorder, footer, ...rest }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = slides.findIndex((s) => s.id === active.id);
    const to = slides.findIndex((s) => s.id === over.id);
    onReorder(arrayMove(slides, from, to));
  };

  const move = (id: string, dir: -1 | 1) => {
    const i = slides.findIndex((s) => s.id === id);
    const j = i + dir;
    if (j < 0 || j >= slides.length) return;
    onReorder(arrayMove(slides, i, j));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={slides.map((s) => s.id)} strategy={rectSortingStrategy}>
        <ol className="flex gap-3 overflow-x-auto px-4 py-3 no-scrollbar lg:flex-col lg:overflow-x-visible lg:px-0 lg:py-0">
          {slides.map((s, i) => (
            <SortableThumb key={s.id} slide={s} index={i} total={slides.length} onMove={move} {...rest} />
          ))}
          {footer && <li className="shrink-0 lg:w-full">{footer}</li>}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableThumb({
  slide,
  index,
  total,
  selected,
  lang,
  fallback,
  issueCount,
  onSelect,
  marked,
  onDuplicate,
  onDelete,
  onCopy,
  onPaste,
  onHide,
  onMove,
}: Omit<Props, "slides" | "onReorder" | "footer"> & { slide: Slide; index: number; total: number; onMove: (id: string, d: -1 | 1) => void }) {
  const { t } = usePrefs();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: slide.id });
  const active = selected === slide.id;
  const issues = issueCount(index);
  // right-click opens the same menu as the ⋮ button
  const [menu, setMenu] = useState(false);

  return (
    <li
      ref={setNodeRef}
      // fora da tela o navegador não desenha a miniatura (lista longa rola leve)
      style={{ transform: CSS.Transform.toString(transform), transition, contentVisibility: "auto", containIntrinsicSize: "auto 140px" }}
      className={cn("group relative w-40 shrink-0 lg:w-full", isDragging && "z-10 opacity-80")}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!marked?.includes(slide.id)) onSelect(slide.id);
        setMenu(true);
      }}
    >
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className={cn("label-xs tabular-nums", active ? "text-foreground" : "text-muted-foreground")}>
          {String(index + 1).padStart(2, "0")}
        </span>
        <span className="label-xs truncate text-muted-foreground">{t(`layout.${slide.layout}`)}</span>
        {slide.hidden && <EyeOff className="size-3 shrink-0 text-muted-foreground" aria-label={t("sl.hidden")} />}
        {issues > 0 && <span className="ml-auto size-1.5 shrink-0 rounded-full bg-foreground/50" title={`${issues}`} />}
      </div>
      <div className="relative">
        <button
          type="button"
          onClick={(e) => onSelect(slide.id, { add: e.metaKey || e.ctrlKey, range: e.shiftKey })}
          className={cn(
            "block w-full rounded-lg ring-offset-2 ring-offset-background transition-shadow",
            active ? "ring-2 ring-foreground" : marked?.includes(slide.id) ? "ring-2 ring-foreground/50" : "hover:ring-1 hover:ring-border",
          )}
          aria-current={active}
          aria-label={`${index + 1}`}
          {...attributes}
          {...listeners}
        >
          <Preview slide={slide} lang={lang} fallback={fallback} />
          {slide.hidden && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-background/90 px-1.5 py-1 label-xs text-muted-foreground">
              <EyeOff className="size-3" /> {t("sl.hidden")}
            </span>
          )}
        </button>
        <div className="absolute top-1 right-1 flex gap-0.5 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100" style={menu ? { opacity: 1 } : undefined}>
          <span className="hidden size-7 cursor-grab place-items-center rounded-md bg-background/85 text-muted-foreground backdrop-blur lg:grid" title={t("editor.dragHint")}>
            <GripVertical className="size-3.5" />
          </span>
          <DropdownMenu open={menu} onOpenChange={setMenu}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className={cn("size-7 bg-background/85 backdrop-blur", menu && "opacity-100")} aria-label="Menu">
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(slide.id, -1)}>
                <ArrowUp /> {t("editor.moveUp")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index === total - 1} onSelect={() => onMove(slide.id, 1)}>
                <ArrowDown /> {t("editor.moveDown")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onDuplicate(slide.id)}>
                <Copy /> {t("editor.duplicate")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onCopy(slide.id)}>
                <ClipboardCopy /> {t("editor.copySlide")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPaste(slide.id)}>
                <ClipboardPaste /> {t("editor.pasteSlide")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onHide(slide.id, !slide.hidden)}>
                {slide.hidden ? <Eye /> : <EyeOff />} {slide.hidden ? t("sl.show") : t("sl.hide")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={total <= 1} onSelect={() => onDelete(slide.id)}>
                <Trash2 /> {t("editor.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </li>
  );
}
