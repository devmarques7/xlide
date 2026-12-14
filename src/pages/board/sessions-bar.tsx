// Barra "Sessões": quando o board está num projeto (Meus arquivos) com outros boards,
// mostra um botão por sessão (01, 02, 03…) para pular entre os mapas independentes do projeto.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

type Session = { id: string; title: string };

export function SessionsBar({ boardId, accent }: { boardId: string; accent: string }) {
  const { t } = usePrefs();
  const [data, setData] = useState<{ name: string; sessions: Session[] } | null>(null);
  useEffect(() => {
    let off = false;
    fetch(`/api/x/sessions?board=${encodeURIComponent(boardId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j?.sessions?.length > 1) setData({ name: j.project?.name || "", sessions: j.sessions }); })
      .catch(() => {});
    return () => { off = true; };
  }, [boardId]);
  if (!data) return null;
  return (
    <nav
      aria-label={t("board.sessions")}
      className="absolute top-[3.75rem] left-3 flex max-w-[calc(100%-1.5rem)] items-stretch gap-px overflow-x-auto border border-border bg-border backdrop-blur sm:top-[4.25rem] sm:left-4"
    >
      <span className="label-xs hidden shrink-0 items-center bg-card/90 px-2 text-muted-foreground sm:flex" title={data.name}>
        {t("board.sessions")}
      </span>
      {data.sessions.map((s, i) => {
        const on = s.id === boardId;
        return (
          <Link
            key={s.id}
            to={`/b/${s.id}`}
            title={s.title}
            aria-current={on ? "page" : undefined}
            className={cn("flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 text-xs", on ? "text-white" : "bg-card/90 hover:bg-muted")}
            style={on ? { background: accent } : undefined}
          >
            <span className="font-mono">{String(i + 1).padStart(2, "0")}</span>
            <span className="hidden max-w-[11rem] truncate md:inline">{s.title}</span>
          </Link>
        );
      })}
    </nav>
  );
}
