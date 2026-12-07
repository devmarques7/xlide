import { ExternalLink, Link2, Pencil, Play, Plus, Presentation as PresentationIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { usePrefs } from "@/lib/prefs";
import { savePresentation, updatePresentation, usePresentations } from "@/lib/store";
import { tx, type Locale, type Presentation } from "@/lib/types";
import { useRemoteDeck } from "@/lib/use-remote-deck";
import { cn, uid } from "@/lib/utils";
import { DeckLook } from "@/slides/look";
import { SlideFrame } from "@/slides/SlideView";

/** Decks made for this board: a deck is linked when its identity points at the board. */
export function useBoardDecks(boardId: string) {
  const all = usePresentations();
  return useMemo(() => all.filter((p) => p.identity?.board === boardId).sort((a, b) => b.updatedAt - a.updatedAt), [all, boardId]);
}

function Slides({ deck, lang }: { deck: Presentation; lang: string }) {
  const l: Locale = (deck.languages as string[]).includes(lang) ? (lang as Locale) : deck.defaultLanguage;
  return (
    <DeckLook deck={deck} lang={l}>
      <ol className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        {deck.slides.map((s, i) => (
          <li key={s.id} className="flex flex-col gap-1.5">
            <span className="label-xs flex gap-2 text-muted-foreground">
              <span className="tabular-nums text-foreground">{String(i + 1).padStart(2, "0")}</span>
              {tx(s.title, l, deck.defaultLanguage)}
            </span>
            <SlideFrame slide={s} lang={l} fallback={deck.defaultLanguage} className="shadow-[0_20px_60px_-30px_rgba(0,0,0,0.45)]" />
          </li>
        ))}
      </ol>
    </DeckLook>
  );
}

/** The "Deck" view of a board: the board's decks, slide after slide, with edit / present / site. */
export function BoardDeckView({
  boardId,
  boardTitle,
  owner,
  lang,
  liveDeck,
  onPick,
}: {
  boardId: string;
  boardTitle: string;
  owner: boolean;
  lang: string;
  /** Readers follow the deck the owner has open. */
  liveDeck: string | null;
  onPick: (id: string | null) => void;
}) {
  const { t, locale } = usePrefs();
  const navigate = useNavigate();
  const all = usePresentations();
  const linked = useBoardDecks(boardId);
  const [pick, setPick] = useState<string | null>(null);
  const ownerDeck = linked.find((d) => d.id === pick) ?? linked[0];
  const remote = useRemoteDeck(owner ? undefined : liveDeck ?? undefined);
  const deck = owner ? ownerDeck : remote.deck;
  useEffect(() => {
    if (owner) onPick(ownerDeck?.id ?? null);
  }, [owner, ownerDeck?.id, onPick]);

  const create = () => {
    const p: Presentation = {
      id: uid("p_"),
      title: { [locale]: boardTitle || t("common.untitled") },
      languages: [locale],
      defaultLanguage: locale,
      tags: [],
      identity: { apply: true, board: boardId },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      slides: [{ id: uid("s_"), layout: "cover", title: { [locale]: boardTitle || "Title" }, eyebrow: "XLIDE" }],
    };
    savePresentation(p);
    navigate(`/p/${p.id}?tab=identidade`);
  };
  const link = (id: string) => updatePresentation(id, (p) => ({ ...p, identity: { ...p.identity, board: boardId } }));

  return (
    <div className="absolute inset-0 overflow-y-auto px-4 pt-20 pb-28 sm:px-8 sm:pt-24">
      {deck ? (
        <>
          <div className="mx-auto mb-6 flex w-full max-w-5xl flex-wrap items-end gap-3 border-b border-border pb-4">
            <div className="min-w-0 flex-1">
              <p className="label-xs text-muted-foreground">
                {t("bdeck.label")} · {deck.slides.length} slides
              </p>
              <h2 className="truncate text-2xl font-medium tracking-tight">{tx(deck.title, deck.defaultLanguage)}</h2>
            </div>
            {owner && (
              <Button asChild variant="outline" size="sm">
                <Link to={`/p/${deck.id}`}>
                  <Pencil /> {t("bdeck.edit")}
                </Link>
              </Button>
            )}
            {owner && (
              <Button asChild variant="outline" size="sm">
                <Link to={`/present/${deck.id}`}>
                  <Play /> {t("editor.present")}
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm">
              <a href={`/s/${deck.id}`} target="_blank" rel="noreferrer">
                <ExternalLink /> {t("share.openSite")}
              </a>
            </Button>
          </div>
          {owner && linked.length > 1 && (
            <div className="mx-auto mb-6 flex w-full max-w-5xl flex-wrap gap-1.5" role="tablist">
              {linked.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setPick(d.id)}
                  className={cn("label-xs border px-2.5 py-1.5", d.id === deck.id ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground")}
                >
                  {tx(d.title, d.defaultLanguage)}
                </button>
              ))}
            </div>
          )}
          <Slides deck={deck} lang={lang} />
        </>
      ) : owner ? (
        <div className="mx-auto mt-[12vh] flex max-w-md flex-col items-center gap-4 border border-border bg-card/90 p-8 text-center backdrop-blur">
          <PresentationIcon className="size-8 text-muted-foreground" strokeWidth={1.25} />
          <p className="text-lg font-medium">{t("bdeck.emptyTitle")}</p>
          <p className="text-sm text-muted-foreground">{t("bdeck.emptyText")}</p>
          <Button onClick={create}>
            <Plus /> {t("bdeck.create")}
          </Button>
          {all.length > 0 && (
            <label className="flex w-full items-center gap-2 text-sm">
              <Link2 className="size-4 shrink-0 text-muted-foreground" />
              <select className="h-9 min-w-0 flex-1 border border-border bg-background px-2" defaultValue="" onChange={(e) => e.target.value && link(e.target.value)} aria-label={t("bdeck.link")}>
                <option value="">{t("bdeck.link")}</option>
                {all.map((p) => (
                  <option key={p.id} value={p.id}>
                    {tx(p.title, p.defaultLanguage)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        <p className="mt-[30vh] text-center text-sm text-muted-foreground">{remote.loading && liveDeck ? "…" : t("bdeck.none")}</p>
      )}
    </div>
  );
}
