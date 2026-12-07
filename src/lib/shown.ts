import type { Presentation } from "./types";

/* Hidden slides ("arquivados") stay in the editor but are never presented: Present, the follow
   link, the remote, the site, print / PDF and Play all see the deck without them. Cached per deck
   object, so the result is stable between renders. */
const cache = new WeakMap<Presentation, Presentation>();
export function shownDeck<T extends Presentation | null | undefined>(deck: T): T {
  if (!deck || !deck.slides?.some((s) => s.hidden)) return deck;
  let out = cache.get(deck);
  if (!out) {
    const slides = deck.slides.filter((s) => !s.hidden);
    out = { ...deck, slides: slides.length ? slides : deck.slides.slice(0, 1) };
    cache.set(deck, out);
  }
  return out as T;
}
