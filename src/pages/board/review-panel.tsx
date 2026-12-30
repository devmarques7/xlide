import { Check, MessageSquare, Pin, X } from "lucide-react";
import type { Board, BoardNode } from "@/lib/boards";
import { usePrefs } from "@/lib/prefs";
import { openComments, unseenBy } from "./notes";
import { KIND_ICON, REVIEW_COLOR } from "./cards";

/** Um ponto "para analisar": um trecho ??…?? de um card ou o card inteiro fixado. */
export interface ReviewPoint {
  key: string;
  node: BoardNode;
  /** Trecho marcado; vazio quando é o card inteiro. */
  snippet?: string;
  field?: "title" | "text" | "items";
  /** Card com comentários em aberto. */
  notes?: number;
}

const REVIEW_RE = /\?\?([^\n]{1,2000}?)\?\?/g;
const strip = (s?: string) => (s ?? "").replace(/(==|\?\?)/g, "");

export function reviewPoints(board: Board): ReviewPoint[] {
  const out: ReviewPoint[] = [];
  for (const n of board.nodes) {
    const open = openComments(n);
    if (open.length) out.push({ key: `${n.id}:notes`, node: n, notes: open.length, snippet: `${open[open.length - 1]!.by}: ${open[open.length - 1]!.text}` });
    if (n.review) out.push({ key: `${n.id}:card`, node: n });
    const scan = (field: ReviewPoint["field"], s?: string) => {
      for (const m of (s ?? "").matchAll(REVIEW_RE)) out.push({ key: `${n.id}:${field}:${m.index}`, node: n, snippet: m[1]!, field });
    };
    scan("title", n.title);
    scan("text", n.text);
    (n.items ?? []).forEach((i) => scan("items", i.text));
  }
  return out;
}

/** Tira a marca de um ponto (o texto fica, só deixa de estar "para analisar"). */
export function resolvePoint(b: Board, p: ReviewPoint) {
  const n = b.nodes.find((x) => x.id === p.node.id);
  if (!n) return;
  if (p.notes) {
    n.comments = (n.comments ?? []).map((c) => (c.done || c.gone ? c : { ...c, done: true, upd: Date.now() }));
    return;
  }
  if (!p.snippet) {
    delete n.review;
    return;
  }
  const mark = `??${p.snippet}??`;
  const un = (s?: string) => (s?.includes(mark) ? s.replace(mark, p.snippet!) : s);
  if (p.field === "title") n.title = un(n.title) ?? n.title;
  else if (p.field === "text") n.text = un(n.text);
  else n.items = (n.items ?? []).map((i) => ({ ...i, text: un(i.text) ?? i.text }));
}

export function ReviewPanel({ me, points, canEdit, onGo, onResolve, onClose }: {
  me?: string;
  points: ReviewPoint[];
  canEdit: boolean;
  onGo: (id: string) => void;
  onResolve: (p: ReviewPoint) => void;
  onClose: () => void;
}) {
  const { t } = usePrefs();
  return (
    <div
      className="absolute top-14 right-3 z-40 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col border border-border bg-card shadow-[0_24px_50px_-24px_rgb(0_0_0/0.5)] sm:right-4"
      style={{ animation: "fade-in 0.15s ease both" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <Pin className="size-3.5" style={{ color: REVIEW_COLOR }} />
        <span className="label-xs flex-1">{t("board.review.title")} · {points.length}</span>
        <button type="button" onClick={onClose} className="grid size-6 place-items-center text-muted-foreground hover:text-foreground" aria-label="Fechar">
          <X className="size-3.5" />
        </button>
      </div>
      {points.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{t("board.review.empty")}</p>
      ) : (
        <ul data-own-scroll className="xl-scroll-y max-h-[min(60dvh,520px)] overflow-y-auto overscroll-contain">
          {points.map((p) => {
            const Icon = KIND_ICON[p.node.kind];
            return (
              <li key={p.key} className="group flex items-start gap-2 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-accent/50">
                <button type="button" onClick={() => onGo(p.node.id)} className="min-w-0 flex-1 text-left">
                  <span className="label-xs flex items-center gap-1.5 text-muted-foreground">
                    {Icon && <Icon className="size-3" />}
                    <span className="truncate">{strip(p.node.title) || "—"}</span>
                    {p.notes && (
                      <span className="ml-auto flex shrink-0 items-center gap-1">
                        <MessageSquare className="size-3" /> {p.notes}
                        {unseenBy(p.node, me).length > 0 && <span className="px-1 text-black" style={{ background: REVIEW_COLOR }}>{t("board.notes.new")}</span>}
                      </span>
                    )}
                  </span>
                  {p.notes ? (
                    <span className="mt-1 line-clamp-3 block text-sm leading-snug">{p.snippet}</span>
                  ) : p.snippet ? (
                    <span
                      className="mt-1 block text-sm leading-snug underline decoration-dashed underline-offset-[3px]"
                      style={{ textDecorationColor: REVIEW_COLOR }}
                    >
                      {strip(p.snippet)}
                    </span>
                  ) : (
                    <span className="mt-1 line-clamp-2 block text-sm leading-snug text-muted-foreground">
                      {strip(p.node.text) || t("board.review.wholeCard")}
                    </span>
                  )}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => onResolve(p)}
                    title={t(p.notes ? "board.notes.resolveAll" : "board.review.done")}
                    className="grid size-6 shrink-0 place-items-center text-muted-foreground opacity-60 hover:text-foreground group-hover:opacity-100"
                  >
                    <Check className="size-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-border px-3 py-2 text-[11px] leading-snug text-muted-foreground">{t("board.review.hint")}</p>
    </div>
  );
}
