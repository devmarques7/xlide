import { Check, Link2, Pin, RotateCcw, Send, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { newId } from "../../../shared/board.js";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { BoardNode } from "@/lib/boards";
import { usePrefs } from "@/lib/prefs";
import { appUrl, usePublicOrigin } from "@/lib/sync";
import { cn } from "@/lib/utils";

/** Comentários por resolver de um card. */
export const openComments = (n: BoardNode) => (n.comments ?? []).filter((c) => !c.done && !c.gone);
/** Comentários de outras pessoas que `me` ainda não viu. */
export const unseenBy = (n: BoardNode, me?: string) => (me ? openComments(n).filter((c) => c.by !== me && !c.seen?.includes(me)) : []);

const REVIEW = "#F5A524";
const STATES = ["board.state.missing", "board.state.proposal", "board.state.ready"] as const;

/** Conversa da equipe sobre um bloco: estado, comentários (com "visto por") e o link para mandar a alguém. */
export function CardNotes({ boardId, boardTitle, node: n, me, accent, onChange }: {
  boardId: string;
  boardTitle: string;
  node: BoardNode;
  me?: string;
  accent: string;
  onChange: (fn: (n: BoardNode) => void) => void;
}) {
  const { t, locale } = usePrefs();
  const { origin } = usePublicOrigin();
  const [text, setText] = useState("");
  const list = (n.comments ?? []).filter((c) => !c.gone);
  const open = list.filter((c) => !c.done);
  const done = list.filter((c) => c.done);
  const title = n.title.replace(/==|\?\?/g, "");
  const link = appUrl(origin, `/b/${boardId}?card=${encodeURIComponent(n.id)}`);
  const message = `${t("board.notes.ask")} ${title} · ${boardTitle}\n${link}`;

  // Quem abre o card fica como "visto" nos comentários dos outros.
  const unseen = unseenBy(n, me).length;
  useEffect(() => {
    if (!me || !unseen) return;
    const timer = setTimeout(
      () => onChange((x) => {
        x.comments = (x.comments ?? []).map((c) => (c.by === me || c.gone || c.seen?.includes(me) ? c : { ...c, seen: [...(c.seen ?? []), me] }));
      }),
      1200,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, unseen]);

  const send = () => {
    const body = text.trim();
    if (!body) return;
    onChange((x) => {
      x.comments = [...(x.comments ?? []), { id: newId("c_"), by: me ?? "XLIDE", text: body, at: Date.now() }];
    });
    setText("");
  };
  const patch = (id: string, p: { done?: boolean; gone?: boolean; text?: string }) =>
    onChange((x) => {
      x.comments = (x.comments ?? []).map((c) => (c.id === id ? { ...c, ...p, upd: Date.now() } : c));
    });
  const when = (at: number) => new Date(at).toLocaleString(locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  const row = (c: (typeof list)[number]) => (
    <li key={c.id} className={cn("border border-border p-3", c.done && "opacity-60")}>
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-xs font-medium">{c.by}</span>
        <span className="label-xs text-muted-foreground">{when(c.at)}</span>
        <button type="button" onClick={() => patch(c.id, { done: !c.done })} title={t(c.done ? "board.notes.reopen" : "board.notes.resolve")} aria-label={t(c.done ? "board.notes.reopen" : "board.notes.resolve")} className="grid size-7 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground">
          {c.done ? <RotateCcw className="size-3.5" /> : <Check className="size-3.5" />}
        </button>
        {(!me || c.by === me) && (
          <button type="button" onClick={() => patch(c.id, { gone: true, text: "" })} title={t("board.notes.delete")} aria-label={t("board.notes.delete")} className="grid size-7 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground">
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>
      <p className="mt-1 text-sm break-words whitespace-pre-line">{c.text}</p>
      {(c.seen?.length ?? 0) > 0 && <p className="mt-1.5 text-[11px] text-muted-foreground">{t("board.notes.seen", { n: c.seen!.join(", ") })}</p>}
    </li>
  );

  const chip = "label-xs flex h-8 items-center gap-1.5 border px-2.5";
  return (
    <section className="space-y-5 border-y border-border py-5">
      <div>
        <p className="label-xs text-muted-foreground">{t("board.state.title")}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          <button
            type="button"
            aria-pressed={!!n.review}
            onClick={() => onChange((x) => { if (x.review) delete x.review; else x.review = true; })}
            className={cn(chip, n.review ? "border-transparent text-black" : "border-border hover:bg-accent")}
            style={n.review ? { background: REVIEW } : undefined}
          >
            <Pin className="size-3" /> {t("board.state.review")}
          </button>
          {[...STATES.map((k) => t(k)), ...(n.tag && !STATES.some((k) => t(k) === n.tag) ? [n.tag] : [])].map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={n.tag === s}
              onClick={() => onChange((x) => { if (x.tag === s) delete x.tag; else x.tag = s; })}
              className={cn(chip, n.tag === s ? "border-transparent text-white" : "border-border hover:bg-accent")}
              style={n.tag === s ? { background: accent } : undefined}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="label-xs text-muted-foreground">{t("board.notes.title")}{open.length ? ` · ${open.length}` : ""}</p>
        {list.length === 0 && <p className="mt-2 text-sm text-muted-foreground">{t("board.notes.empty")}</p>}
        {open.length > 0 && <ul className="mt-2 space-y-1.5">{open.map(row)}</ul>}
        <Textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={t("board.notes.ph")}
          aria-label={t("board.notes.ph")}
          className="mt-2"
        />
        <Button size="sm" className="mt-2 w-full" disabled={!text.trim()} onClick={send}>
          <Send /> {t("board.notes.send")}
        </Button>
        {done.length > 0 && (
          <details className="mt-3">
            <summary className="label-xs cursor-pointer text-muted-foreground">{t("board.notes.done", { n: done.length })}</summary>
            <ul className="mt-2 space-y-1.5">{done.map(row)}</ul>
          </details>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <Button size="sm" variant="outline" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast(t("board.notes.copied")), () => toast(link))}>
          <Link2 /> {t("board.notes.copy")}
        </Button>
        <Button size="sm" variant="outline" asChild>
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
            <Send /> WhatsApp
          </a>
        </Button>
      </div>
    </section>
  );
}
