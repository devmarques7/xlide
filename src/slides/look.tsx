import type { BrandTextCtx } from "./brand-text";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEFAULT_ACCENT, tx, type BrandTheme, type DeckIdentity, type EntryAnim, type Locale, type MusicTrack, type Presentation, type Template } from "@/lib/types";

/** Deck-level look shared by every slide: template, attention colour, meta line. */
export interface Look {
  template: Template;
  accent: string;
  company?: string;
  logo?: string;
  theme?: BrandTheme;
  deckTitle?: string;
  /** Music decks: lyric colours and section labels. */
  music?: MusicTrack;
  lang?: Locale;
  /** Fontes da identidade do deck (valem em todos os modelos). */
  fonts?: DeckIdentity["fonts"];
  /** Entry animation of the deck. */
  entry?: EntryAnim;
  /** Textos e cores da marca para os campos dos elementos gráficos. */
  brand?: BrandTextCtx;
}

const LookCtx = createContext<Look>({ template: "editorial", accent: DEFAULT_ACCENT });

export function lookOf(deck: Presentation | undefined, lang?: Locale): Look {
  return {
    template: deck?.template ?? "editorial",
    accent: deck?.accent ?? DEFAULT_ACCENT,
    company: deck?.author,
    logo: deck?.logo,
    theme: deck?.theme,
    deckTitle: deck ? tx(deck.title, lang ?? deck.defaultLanguage, deck.defaultLanguage) : undefined,
    music: deck?.music,
    lang: lang ?? deck?.defaultLanguage,
    fonts: deck?.identity && deck.identity.apply !== false ? deck.identity.fonts : undefined,
    entry: deck?.entry,
    brand: deck?.identity ? { texts: { ...deck.identity.kitTexts, ...deck.identity.texts }, palette: deck.identity.palette } : undefined,
  };
}

export function DeckLook({ deck, lang, children }: { deck: Presentation | undefined; lang?: Locale; children: ReactNode }) {
  // só muda quando muda algo do visual do deck: editar um slide não redesenha todos os slides e miniaturas
  const value = useMemo(
    () => lookOf(deck, lang),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deck?.template, deck?.accent, deck?.author, deck?.logo, deck?.theme, deck?.title, deck?.music, deck?.identity, deck?.entry, deck?.defaultLanguage, lang],
  );
  return <LookCtx.Provider value={value}>{children}</LookCtx.Provider>;
}

export const useLook = () => useContext(LookCtx);

/** Readable text colour on top of an accent (for accent-toned slides). */
export function onAccent(hex: string) {
  const m = hex.replace("#", "").match(/.{2}/g);
  if (!m) return "#ffffff";
  const [r, g, b] = m.map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.4 ? "#0b0b0b" : "#ffffff";
}
