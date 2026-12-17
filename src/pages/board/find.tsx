import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { BoardNode, MoodItem } from "@/lib/boards";
import { usePrefs } from "@/lib/prefs";

/** Sem acento, minúsculo, sem as marcas ==…== / ??…??. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/==|\?\?/g, "").toLowerCase();

/** Palavras da busca (todas precisam aparecer, em qualquer ordem). */
export const findTerms = (q: string) => fold(q).split(/\s+/).filter((w) => w.length > 0);

const hasAll = (hay: string, terms: string[]) => terms.every((t) => hay.includes(t));

export function nodeHay(n: BoardNode) {
  return fold([n.title, n.subtitle, n.text, n.tag, ...(n.tags ?? []), n.value, n.url, n.reach, ...(n.items ?? []).map((i) => i.text), ...(n.platforms ?? [])].filter(Boolean).join(" \n "));
}
export function moodHay(i: MoodItem, refNode?: BoardNode) {
  return fold([i.title, i.text, i.caption, i.name, i.url, i.video, ...(i.items ?? []).map((x) => x.text), refNode ? nodeHay(refNode) : ""].filter(Boolean).join(" \n "));
}

export function matchNodes(nodes: BoardNode[], q: string): string[] {
  const terms = findTerms(q);
  if (!terms.length) return [];
  return nodes.filter((n) => hasAll(nodeHay(n), terms)).map((n) => n.id);
}
export function matchMood(items: MoodItem[], nodes: BoardNode[], q: string): string[] {
  const terms = findTerms(q);
  if (!terms.length) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return items.filter((i) => hasAll(moodHay(i, i.ref ? byId.get(i.ref) : undefined), terms)).map((i) => i.id);
}

/** Barra do ⌘F: escreve e o board mostra só o que tem relação; Enter / ⇧Enter passa pelos resultados. */
export function FindBar({ q, setQ, count, index, onStep, onClose }: {
  q: string;
  setQ: (q: string) => void;
  count: number;
  index: number;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
}) {
  const { t } = usePrefs();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  // ⌘F de novo com a barra aberta: volta o foco e seleciona o texto
  useEffect(() => {
    const again = () => { ref.current?.focus(); ref.current?.select(); };
    window.addEventListener("xlide:find-focus", again);
    return () => window.removeEventListener("xlide:find-focus", again);
  }, []);
  return (
    <div
      className="absolute top-16 left-1/2 z-40 flex w-[min(480px,calc(100%-1.5rem))] -translate-x-1/2 items-center gap-1 border border-foreground bg-card/95 p-1 shadow-[0_18px_40px_-18px_rgb(0_0_0/0.45)] backdrop-blur sm:top-20"
      onPointerDown={(e) => e.stopPropagation()}
      role="search"
    >
      <Search className="ml-2 size-4 shrink-0 text-muted-foreground" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
          if (e.key === "Enter") { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); }
        }}
        placeholder={t("board.find.placeholder")}
        className="h-9 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none"
        aria-label={t("board.find.placeholder")}
      />
      {q.trim() && (
        <span className="label-xs shrink-0 px-1 text-muted-foreground tabular-nums">
          {count ? `${index + 1}/${count}` : t("board.find.none")}
        </span>
      )}
      <button type="button" disabled={!count} onClick={() => onStep(-1)} className="grid size-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" title="⇧↵">
        <ChevronUp className="size-4" />
      </button>
      <button type="button" disabled={!count} onClick={() => onStep(1)} className="grid size-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-30" title="↵">
        <ChevronDown className="size-4" />
      </button>
      <button type="button" onClick={onClose} className="grid size-8 place-items-center text-muted-foreground hover:text-foreground" title="Esc">
        <X className="size-4" />
      </button>
    </div>
  );
}
