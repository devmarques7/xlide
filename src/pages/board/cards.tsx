import {
  ArrowRight, BarChart3, Check, CheckSquare, File, FileText, Film, Image as ImageIcon, Lightbulb, Link2, PenTool, StickyNote, Target, type LucideIcon,
  MessageSquare, Pin, X,
} from "lucide-react";
import { useRef, type CSSProperties } from "react";
import { toast } from "sonner";
import { usePrefs } from "@/lib/prefs";
import { openComments, unseenBy } from "./notes";
import { VideoTile } from "./inline-video";
import { InstagramFeedCard } from "./instagram-feed";
import { isWideVideo, useLinkVideo } from "@/lib/link-video";
import { PlatformRow } from "./platforms";
import { NODE_W, parseInstagramProfile, parseVideo } from "../../../shared/board.js";
import type { BoardNode, NodeKind } from "@/lib/boards";
import { cn } from "@/lib/utils";

export const KIND_ICON: Record<NodeKind, LucideIcon> = {
  idea: Lightbulb,
  stage: Target,
  note: StickyNote,
  media: ImageIcon,
  video: Film,
  asset: File,
  list: CheckSquare,
  metric: BarChart3,
};

export function assetIcon(type?: string): LucideIcon {
  const t = (type ?? "").toLowerCase();
  if (t.includes("pdf") || t.includes("doc")) return FileText;
  if (t.includes("figma") || t.includes("design")) return PenTool;
  if (t.includes("jpg") || t.includes("png") || t.includes("image")) return ImageIcon;
  if (t.includes("video") || t.includes("mp4")) return Film;
  return Link2;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** Cover of a video card: the given poster, the provider's thumbnail, or none. */
export function videoPoster(n: BoardNode) {
  return n.poster || parseVideo(n.video)?.poster || null;
}

interface CardProps {
  node: BoardNode;
  accent: string;
  selected: boolean;
  childCount: number;
  onPlay: (id: string) => void;
  onToggleItem: (i: number) => void;
  /** Writing inside the card (double-click). */
  editing?: boolean;
  onEdit?: (patch: Partial<BoardNode>) => void;
  onDone?: () => void;
  /** Live size while the corner is dragged. */
  size?: { w: number; h: number };
  /** Tira a etiqueta do card (Proposta, A completar…). */
  onClearTag?: () => void;
  /** Abre os comentários do card. */
  onNotes?: () => void;
  /** Nome de quem está usando (comentários por ver). */
  me?: string;
  /** A highlighted word was clicked. */
  onWord?: (word: string) => void;
  /** O board trata o toque no destaque (data-word): o card arrasta, seleciona e abre com duplo clique também por cima dele. */
  wordTap?: boolean;
}

/**
 * Text with highlighted words: ==word== shows as a marker highlight. Clicking a
 * highlight asks the board to light up the card that word refers to.
 */
const URL_RE = /(https?:\/\/[^\s)]+|(?:www\.)?(?:instagram\.com|youtu\.be|youtube\.com|tiktok\.com|linkedin\.com|open\.spotify\.com)\/[^\s)]+)/g;

/** Text where every web address is a link (opens in a new tab and never starts a drag). */
export function Linkify({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        const clean = p.replace(/[.,;:!?”’"']+$/, "");
        const rest = p.slice(clean.length);
        const href = /^https?:\/\//.test(clean) ? clean : `https://${clean}`;
        return (
          <span key={i}>
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              className="break-all underline decoration-1 underline-offset-2 hover:opacity-70"
            >
              {clean.replace(/^https?:\/\/(www\.)?/, "")}
            </a>
            {rest}
          </span>
        );
      })}
    </>
  );
}

/** ==destaque== (liga a outros cards) e ??para analisar?? (trecho guardado para revisar depois). */
export const MARK_RE = /(==|\?\?)([^\n]{1,2000}?)\1/g;
export const REVIEW_COLOR = "#F5A524";

export function RichText({ text, accent, onWord, wordTap }: { text: string; accent: string; onWord?: (word: string) => void; wordTap?: boolean }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK_RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push(<Linkify key={`t${i}`} text={text.slice(last, i)} />);
    const p = m[2]!;
    if (m[1] === "??") {
      out.push(
        <mark
          key={`r${i}`}
          data-review
          title="Para analisar"
          className="px-0.5 text-inherit underline decoration-dashed decoration-1 underline-offset-[3px]"
          style={{ background: `color-mix(in srgb, ${REVIEW_COLOR} 22%, transparent)`, color: "inherit", textDecorationColor: REVIEW_COLOR }}
        >
          {p}
        </mark>,
      );
    } else {
      out.push(
        <mark
          key={`h${i}`}
          role={onWord ? "button" : undefined}
          tabIndex={onWord ? 0 : undefined}
          data-word={onWord && wordTap ? p : undefined}
          onPointerDown={onWord && !wordTap ? (e) => e.stopPropagation() : undefined}
          onClick={onWord && !wordTap ? () => onWord(p) : undefined}
          onKeyDown={onWord ? (e) => e.key === "Enter" && onWord(p) : undefined}
          className={cn("px-0.5 text-inherit", onWord && "cursor-pointer underline decoration-dotted underline-offset-2 hover:brightness-95")}
          style={{ background: `color-mix(in srgb, ${accent} 30%, transparent)`, color: "inherit" }}
        >
          {p}
        </mark>,
      );
    }
    last = i + m[0].length;
  }
  if (last < text.length) out.push(<Linkify key="end" text={text.slice(last)} />);
  return <>{out}</>;
}

/**
 * Marca (ou desmarca) o trecho [a, b) com ==…== ou ??…??. Trabalha letra a letra, linha a linha: funciona com
 * várias linhas, por cima de outra marca (que se divide) e tira a marca se o trecho todo já a tem.
 */
export function markRange(value: string, a: number, b: number, mark: "==" | "??") {
  const chars: { ch: string; m: string; on: boolean }[] = [];
  let at = 0;
  for (const line of value.split("\n")) {
    if (at) chars.push({ ch: "\n", m: "", on: false });
    const put = (from: number, to: number, m: string) => {
      for (let k = from; k < to; k++) chars.push({ ch: line[k]!, m, on: at + k >= a && at + k < b });
    };
    let last = 0;
    for (const x of line.matchAll(MARK_RE)) {
      put(last, x.index!, "");
      put(x.index! + 2, x.index! + x[0].length - 2, x[1]!);
      last = x.index! + x[0].length;
    }
    put(last, line.length, "");
    at += line.length + 1;
  }
  // espaços nas pontas do trecho ficam de fora da marca
  const on = chars.filter((c) => c.on);
  while (on.length && !on[0]!.ch.trim()) on.shift()!.on = false;
  while (on.length && !on[on.length - 1]!.ch.trim()) on.pop()!.on = false;
  if (!on.length) return null;
  const off = on.every((c) => c.m === mark);
  for (const c of on) c.m = off ? "" : mark;
  let out = "", cur = "", start = -1, end = 0;
  for (const c of chars) {
    if (c.m !== cur) {
      out += cur + c.m;
      cur = c.m;
    }
    if (c.on && start < 0) start = out.length;
    out += c.ch;
    if (c.on) end = out.length;
  }
  return { value: out + cur, a: start, b: end };
}

/** Texto sem marcas ==…== e ??…?? (as palavras ficam). */
export const unmark = (s: string) => s.replace(MARK_RE, "$2");
export const hasMarks = (n: BoardNode) => [n.title, n.text, ...(n.items ?? []).map((i) => i.text)].some((s) => !!s && unmark(s) !== s);
/** Tira todas as marcas de um card de uma vez. */
export const clearMarks = (n: BoardNode): Partial<BoardNode> => ({
  title: unmark(n.title),
  ...(n.text ? { text: unmark(n.text) } : {}),
  ...(n.items ? { items: n.items.map((i) => ({ ...i, text: unmark(i.text) })) } : {}),
});

/** Uma linha por item; "[x] " no começo = feito. */
export const itemsPatch = (v: string): Partial<BoardNode> => ({
  items: v.split("\n").filter((l) => l.trim()).map((l) => (/^\[x\]\s*/i.test(l) ? { text: l.replace(/^\[x\]\s*/i, ""), done: true } : { text: l })),
});

/** Marca o trecho selecionado de um textarea; null quando não há nada selecionado. */
export function toggleHighlight(ta: HTMLTextAreaElement, mark: "==" | "??" = "==") {
  const r = markRange(ta.value, ta.selectionStart, ta.selectionEnd, mark);
  if (!r) return null;
  ta.value = r.value;
  ta.setSelectionRange(r.a, r.b);
  return r.value;
}

/** Textareas grow with what is typed (CSS field-sizing), so nothing is hidden while writing. */
const grow = { fieldSizing: "content" } as CSSProperties;

export function NodeCard({ node: n, accent, selected, childCount, onPlay, onToggleItem, editing, onEdit, onDone, size, onWord, wordTap, onClearTag, onNotes, me }: CardProps) {
  const rich = (text: string) => <RichText text={text} accent={accent} onWord={onWord} wordTap={wordTap} />;
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const { t } = usePrefs();
  const hlLabel = t("board.highlight");
  const reviewLabel = t("board.review.mark");
  const pinLabel = t("board.review.pin");
  const lastFocus = useRef<HTMLTextAreaElement | null>(null);
  const w = size?.w ?? n.w ?? NODE_W[n.kind];
  const minH = size?.h ?? n.h;
  const shell = "relative flex-1 border border-border bg-card text-card-foreground shadow-[0_1px_0_rgb(0_0_0/0.03),0_18px_40px_-24px_rgb(0_0_0/0.45)]";
  const ring = selected && "outline-2 outline-offset-4 outline-foreground";
  const style: CSSProperties = { width: w, minHeight: minH, ["--accent" as string]: accent };

  if (editing && onEdit) {
    const stop = { onPointerDown: (e: React.PointerEvent) => e.stopPropagation() };
    /** Sem trecho selecionado, "Analisar" marca o card inteiro e "Destacar" explica o que falta (antes não acontecia nada). */
    const applyMark = (ta: HTMLTextAreaElement, mark: "==" | "??") => {
      const next = toggleHighlight(ta, mark);
      if (next !== null) onEdit(ta === titleRef.current ? { title: next } : n.kind === "list" ? itemsPatch(next) : { text: next });
      else if (mark === "??") {
        onEdit({ review: n.review ? undefined : true });
        toast(t(n.review ? "board.review.unmarked" : "board.review.marked"));
      } else toast(t("board.highlightPick"));
    };
    const highlightFocused = (mark: "==" | "??" = "==") => {
      const ta = lastFocus.current ?? titleRef.current;
      if (!ta) return;
      applyMark(ta, mark);
      ta.focus();
    };
    const keys = (e: React.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key.toLowerCase() === "h" || e.key.toLowerCase() === "a")) {
        e.preventDefault();
        const ta = e.target as HTMLTextAreaElement;
        applyMark(ta, e.key.toLowerCase() === "a" ? "??" : "==");
        return;
      }
      if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        // Keep the key from the board's shortcuts (Escape would also drop the selection).
        e.stopPropagation();
        onDone?.();
      }
    };
    return (
      <div style={style} className="relative flex flex-col">
        <div data-card-edit className={cn(shell, "flex flex-col gap-2 p-4 outline-2 outline-offset-4")} style={{ outlineColor: accent }} {...stop}>
          <textarea
            ref={titleRef}
            onFocus={(e) => (lastFocus.current = e.currentTarget)}
            autoFocus
            rows={1}
            defaultValue={n.title}
            onChange={(e) => onEdit({ title: e.target.value })}
            onKeyDown={keys}
            className="w-full resize-none bg-transparent text-lg leading-tight font-medium break-words outline-none"
            style={grow}
          />
          {n.kind === "list" ? (
            <textarea
              rows={3}
              defaultValue={(n.items ?? []).map((i) => (i.done ? `[x] ${i.text}` : i.text)).join("\n")}
              onFocus={(e) => (lastFocus.current = e.currentTarget)}
              onChange={(e) => onEdit(itemsPatch(e.target.value))}
              onKeyDown={keys}
              className="w-full resize-none bg-transparent text-sm leading-6 outline-none"
              style={grow}
            />
          ) : (
            <textarea
              rows={2}
              defaultValue={n.text ?? ""}
              onFocus={(e) => (lastFocus.current = e.currentTarget)}
              onChange={(e) => onEdit({ text: e.target.value || undefined })}
              onKeyDown={keys}
              placeholder="…"
              className="w-full resize-none bg-transparent text-sm leading-relaxed text-muted-foreground outline-none"
              style={grow}
            />
          )}
          {n.kind === "metric" && (
            <input defaultValue={n.value ?? ""} onChange={(e) => onEdit({ value: e.target.value })} onKeyDown={keys} className="bg-transparent text-3xl font-medium outline-none" />
          )}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              // Keep the textarea's selection: act on mouse down, before focus moves.
              onMouseDown={(e) => {
                e.preventDefault();
                highlightFocused();
              }}
              className="label-xs flex items-center gap-1.5 px-1.5 py-1 hover:bg-accent"
              title="⌘⇧H"
            >
              <span className="px-1" style={{ background: `color-mix(in srgb, ${accent} 30%, transparent)` }}>ab</span> {hlLabel}
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                highlightFocused("??");
              }}
              className="label-xs flex items-center gap-1.5 px-1.5 py-1 hover:bg-accent"
              title={`${reviewLabel} · ⌘⇧A`}
            >
              <span className="px-1 underline decoration-dashed underline-offset-2" style={{ background: `color-mix(in srgb, ${REVIEW_COLOR} 22%, transparent)`, textDecorationColor: REVIEW_COLOR }}>ab</span> {reviewLabel}
            </button>
            {hasMarks(n) && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  // Os campos guardam o próprio texto enquanto se escreve: limpa-os também.
                  e.currentTarget.closest("[data-card-edit]")?.querySelectorAll("textarea").forEach((ta) => (ta.value = unmark(ta.value)));
                  onEdit(clearMarks(n));
                }}
                className="label-xs flex items-center gap-1 px-1.5 py-1 hover:bg-accent"
              >
                <X className="size-3" /> {t("board.marks.clear")}
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onEdit({ review: n.review ? undefined : true })}
              className={cn("label-xs flex items-center gap-1 px-1.5 py-1 hover:bg-accent", n.review && "text-foreground")}
              title={pinLabel}
              aria-pressed={!!n.review}
            >
              <Pin className="size-3" style={n.review ? { color: REVIEW_COLOR, fill: REVIEW_COLOR } : undefined} />
            </button>
            <span className="flex-1" />
            <button type="button" onClick={onDone} className="label-xs text-muted-foreground hover:text-foreground">
              ⌘↵ · Esc
            </button>
          </div>
        </div>
      </div>
    );
  }

  const marked = n.review || [n.title, n.text, ...(n.items ?? []).map((i) => i.text)].some((x) => x?.includes("??"));
  return (
    <div style={style} className="relative flex flex-col">
      {marked && (
        <span
          title={t("board.review.title")}
          className="absolute -top-2.5 -right-2.5 z-10 grid size-6 place-items-center text-black shadow"
          style={{ background: REVIEW_COLOR }}
        >
          <Pin className="size-3" />
        </span>
      )}
      {onNotes && openComments(n).length > 0 && (
        <button
          type="button"
          title={t("board.notes.title")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onNotes}
          className={cn("label-xs absolute -top-2.5 z-10 flex h-6 items-center gap-1 bg-foreground px-1.5 text-background shadow", marked ? "right-5" : "-right-2.5")}
        >
          <MessageSquare className="size-3" /> {openComments(n).length}
          {unseenBy(n, me).length > 0 && <span className="size-1.5" style={{ background: REVIEW_COLOR }} />}
        </button>
      )}
      {n.by && (
        <span
          title={n.by}
          className="label-xs absolute top-0 -left-11 grid size-8 place-items-center bg-foreground text-[10px] text-background"
        >
          {initials(n.by)}
        </span>
      )}
      {n.kind === "idea" && (
        <div className={cn(shell, ring, "border-foreground bg-foreground p-6 text-background")}>
          <div className="flex items-center justify-between">
            <span className="label-xs opacity-60">Idea</span>
            <Lightbulb className="size-4 opacity-60" />
          </div>
          <h3 className="mt-6 text-3xl leading-[0.95] font-medium tracking-tight uppercase">{rich(n.title)}</h3>
          {n.text && <p className="mt-4 text-sm opacity-75">{rich(n.text)}</p>}
          <Tags node={n} dark onClear={onClearTag} />
        </div>
      )}

      {n.kind === "stage" && (
        <div className={cn(shell, ring, "p-5")}>
          <div className="flex items-start justify-between">
            <span className="font-mono text-4xl leading-none tracking-tight" style={{ color: accent }}>
              {String(n.step ?? "·").padStart(2, "0")}
            </span>
            <span className="label-xs text-muted-foreground">{childCount}</span>
          </div>
          <h3 className="mt-5 text-lg leading-tight font-medium uppercase">{rich(n.title)}</h3>
          {n.text && <p className="mt-1.5 text-sm text-muted-foreground">{rich(n.text)}</p>}
          {n.progress !== undefined && (
            <div className="mt-4 flex items-center gap-2">
              <div className="h-1 flex-1 bg-muted">
                <div className="h-full" style={{ width: `${n.progress}%`, background: accent }} />
              </div>
              <span className="label-xs text-muted-foreground">{n.progress}%</span>
            </div>
          )}
          <Tags node={n} onClear={onClearTag} />
        </div>
      )}

      {n.kind === "note" && (
        <div className={cn(shell, ring, "bg-muted p-5")}>
          <div className="flex items-center justify-between">
            <span className="label-xs text-muted-foreground">Note</span>
            <StickyNote className="size-4 text-muted-foreground" />
          </div>
          <h3 className="mt-3 font-medium">{rich(n.title)}</h3>
          {n.text && <p className="mt-1.5 text-sm break-words whitespace-pre-line text-muted-foreground">{rich(n.text)}</p>}
          {n.url && (
            <a
              href={n.url}
              target="_blank"
              rel="noreferrer"
              onPointerDown={(e) => e.stopPropagation()}
              className="mt-4 flex items-center justify-between border border-border bg-card py-1.5 pr-1.5 pl-3 text-xs"
            >
              <span className="break-words">{n.url.replace(/^https?:\/\/(www\.)?/, "")}</span>
              <span className="grid size-6 shrink-0 place-items-center bg-foreground text-background">
                <ArrowRight className="size-3.5" />
              </span>
            </a>
          )}
          <Tags node={n} onClear={onClearTag} />
        </div>
      )}

      {n.kind === "media" && (
        <div className={cn(ring)}>
          <div className="relative h-56">
            {(n.images?.length ? n.images.slice(0, 3) : [null]).map((src, i, arr) => {
              const fromTop = arr.length - 1 - i;
              return (
                <div
                  key={i}
                  className="absolute inset-0 overflow-hidden border border-border bg-muted shadow-[0_18px_40px_-20px_rgb(0_0_0/0.5)]"
                  style={{ transform: `translate(${fromTop * 22}px, ${-fromTop * 14}px) rotate(${fromTop ? (fromTop % 2 ? 3 : -3) : 0}deg) scale(${1 - fromTop * 0.06})`, zIndex: i }}
                >
                  {src ? (
                    <img src={src} alt="" draggable={false} className="size-full object-cover" />
                  ) : (
                    <div className="grid size-full place-items-center text-muted-foreground">
                      <ImageIcon className="size-6" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-3">
            <h3 className="text-sm font-medium">{rich(n.title)}</h3>
            {n.text && <p className="text-xs text-muted-foreground">{rich(n.text)}</p>}
          </div>
        </div>
      )}

      {n.kind === "video" && <VideoCard node={n} ring={!!selected} onPlay={onPlay} />}

      {n.kind === "asset" && <AssetCard node={n} accent={accent} shell={shell} ring={ring} onPlay={onPlay} rich={rich} />}

      {n.kind === "list" && (
        <div className={cn(shell, ring)}>
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h3 className="font-medium">{rich(n.title)}</h3>
            <span className="label-xs text-muted-foreground">
              {n.items?.filter((i) => i.done).length ?? 0}/{n.items?.length ?? 0}
            </span>
          </div>
          <ul className="p-1.5">
            {(n.items ?? []).slice(0, 8).map((it, i) => (
              <li key={i}>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onToggleItem(i)}
                  className="flex w-full items-center gap-3 px-2.5 py-2 text-left text-sm hover:bg-accent"
                >
                  <span
                    className={cn("grid size-5 shrink-0 place-items-center border", it.done ? "border-transparent text-white" : "border-border")}
                    style={it.done ? { background: accent } : undefined}
                  >
                    {it.done && <Check className="size-3" />}
                  </span>
                  <span className={cn("flex-1 break-words", it.done && "text-muted-foreground line-through")}><RichText text={it.text} accent={accent} onWord={onWord} /></span>
                  {it.by && <span className="label-xs text-muted-foreground">{initials(it.by)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {n.kind === "metric" && (
        <div className={cn(shell, ring, "p-5")}>
          <span className="label-xs text-muted-foreground">{n.title}</span>
          <p className="mt-3 text-4xl leading-none font-medium tracking-tight">{n.value ?? "—"}</p>
          {n.text && <p className="mt-2 text-xs text-muted-foreground">{rich(n.text)}</p>}
        </div>
      )}
    </div>
  );
}

type Rich = (text: string) => React.ReactNode;

/**
 * A link card. A video link (or a page with a video in it) plays here like a reel;
 * an Instagram profile shows its feed; anything else stays a link tile.
 */
function AssetCard({ node: n, accent, shell, ring, onPlay, rich }: { node: BoardNode; accent: string; shell: string; ring: string | false; onPlay: (id: string) => void; rich: Rich }) {
  const igUser = parseInstagramProfile(n.url);
  const video = useLinkVideo(igUser ? undefined : n.url);
  if (igUser) return <InstagramFeedCard user={igUser} title={rich(n.title)} text={n.text ? rich(n.text) : undefined} ring={ring || undefined} className={shell} />;
  if (video) {
    const wide = isWideVideo(video) || parseVideo(video)?.provider === "file";
    return (
      <div className={cn(shell, ring, "p-2")}>
        <VideoTile
          url={video}
          poster={n.poster || parseVideo(video)?.poster}
          onExpand={() => onPlay(n.id)}
          className={cn("w-full", wide ? "aspect-video" : "aspect-[9/16]")}
        />
        <div className="px-1 pt-2 pb-1 text-center">
          <h3 className="break-words text-sm font-medium">{rich(n.title)}</h3>
          <a
            href={n.url}
            target="_blank"
            rel="noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            className="break-words text-xs text-muted-foreground hover:underline"
          >
            {n.subtitle ?? n.url?.replace(/^https?:\/\/(www\.)?/, "") ?? ""}
          </a>
        </div>
      </div>
    );
  }
  return (
        <div className={cn(shell, ring, "p-2")}>
          <div
            className="grid aspect-[4/3] place-items-center"
            style={{ background: (n.file_type ?? "").toLowerCase().includes("pdf") ? accent : "var(--foreground)" }}
          >
            {(() => {
              const Icon = assetIcon(n.file_type);
              return (
                <div className="flex flex-col items-center gap-2 text-white">
                  <Icon className="size-8" strokeWidth={1.5} />
                  {n.file_type && <span className="label-xs bg-black/25 px-1.5 text-[10px]">{n.file_type}</span>}
                </div>
              );
            })()}
          </div>
          <div className="px-1 pt-2 pb-1 text-center">
            <h3 className="break-words text-sm font-medium">{rich(n.title)}</h3>
            <p className="break-words text-xs text-muted-foreground">{n.subtitle ?? n.url?.replace(/^https?:\/\/(www\.)?/, "") ?? ""}</p>
          </div>
        </div>
  );
}

function VideoCard({ node: n, ring, onPlay }: { node: BoardNode; ring: boolean; onPlay: (id: string) => void }) {
  return (
    <div className={cn(ring && "outline-2 outline-offset-4 outline-foreground")}>
      <VideoTile
        url={n.video}
        poster={videoPoster(n)}
        title={n.title}
        text={n.text}
        onExpand={() => onPlay(n.id)}
        className="aspect-[9/16] w-full border border-border shadow-[0_18px_40px_-20px_rgb(0_0_0/0.55)]"
      />
    </div>
  );
}

function Tags({ node, dark, onClear }: { node: BoardNode; dark?: boolean; onClear?: () => void }) {
  const { t: tr } = usePrefs();
  const tags = [node.tag, ...(node.tags ?? [])].filter(Boolean) as string[];
  if (!tags.length) return <PlatformRow node={node} dark={dark} />;
  return (
    <>
    <div className="mt-4 flex flex-wrap gap-1.5">
      {tags.map((t, i) => (
        <span
          key={t + i}
          className={cn("label-xs px-1.5 py-0.5 text-[10px]", i === 0 ? "text-white" : dark ? "bg-background/15" : "bg-muted")}
          style={i === 0 ? { background: "var(--accent)" } : undefined}
        >
          {t}
          {i === 0 && node.tag && onClear && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onClear}
              title={tr("board.tag.clear")}
              aria-label={tr("board.tag.clear")}
              className="-mr-1 ml-1 inline-grid size-4 place-items-center align-middle hover:bg-black/25"
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
    </div>
    <PlatformRow node={node} dark={dark} />
    </>
  );
}
