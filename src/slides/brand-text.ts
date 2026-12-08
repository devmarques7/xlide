import type { BrandTexts, DeckIdentity } from "@/lib/types";

/* Textos da marca nos elementos gráficos.
   Os desenhos guardam campos {{chave|padrão}} no lugar do texto fixo. Na hora de desenhar, cada campo
   vira o texto do kit do deck (identity.texts, que o MCP preenche com set_deck_identity / save_brand);
   sem o campo no kit, fica o padrão de exemplo. Assim o elemento já entra com o nome, ano, versão,
   local etc. do produto, e muda junto quando o kit muda.

   Chave = base + modificadores separados por ponto:
     name · short · tagline · product · edition · year · place · coords · code · site · handle · author · date
     words.N (N-ésima palavra-chave) · pal.N / palname.N (hex e nome da N-ésima cor do kit)
     palfill.N / palop.N (preenchimento e opacidade para desenhar com a cor do kit)
     .u = MAIÚSCULAS · .N depois de name/short/product = N-ésima letra · .h0/.h1 = 1ª/2ª metade das palavras */

export const BRAND_TEXT_KEYS = ["name", "short", "tagline", "product", "edition", "year", "place", "coords", "code", "site", "handle", "author", "date"] as const;
export type BrandTextKey = (typeof BRAND_TEXT_KEYS)[number];

/** Campo de texto da marca com o texto de exemplo (usado dentro dos SVGs da biblioteca). */
export const B = (key: string, def: string) => `{{${key}|${def}}}`;

export interface BrandTextCtx {
  texts?: BrandTexts;
  palette?: DeckIdentity["palette"];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TOKEN = /\{\{([a-z]+(?:\.[a-z0-9]+)*)\|([^{}]*)\}\}/g;

function letters(s: string) {
  return [...s.replace(/[^\p{L}\p{N}]/gu, "")];
}

/** Valor do campo, ou undefined (fica o padrão). */
function resolve(key: string, ctx: BrandTextCtx): string | undefined {
  const [base, ...mods] = key.split(".");
  const idx = mods.find((m) => /^\d+$/.test(m));
  const n = idx != null ? Number(idx) : undefined;
  const t = ctx.texts ?? {};
  const pal = (ctx.palette ?? []).filter((c) => /^#[0-9a-f]{6}$/i.test(c.hex));
  let v: string | undefined;
  if (base === "words") v = n != null ? t.words?.[n] : t.words?.join(" · ");
  // com paleta no kit, linhas além das cores dele ficam vazias (não misturam com as cores de exemplo)
  else if (base === "pal") v = n == null || !pal.length ? undefined : pal[n] ? pal[n].hex.toUpperCase() : "—";
  else if (base === "palname") v = n != null ? pal[n]?.name || undefined : undefined;
  else if (base === "palfill") v = n == null || !pal.length ? undefined : pal[n] ? pal[n].hex : "none";
  else if (base === "palop") v = n == null || !pal.length ? undefined : pal[n] ? "1" : "0";
  else {
    let raw = t[base as BrandTextKey];
    // sigla sem valor própria: iniciais/primeiras letras do nome
    if (base === "short" && !raw && t.name) {
      const w = t.name.trim().split(/\s+/);
      raw = w.length > 1 ? w.map((x) => letters(x)[0] ?? "").join("") : letters(t.name).slice(0, 4).join("");
    }
    if (typeof raw !== "string" || !raw.trim()) return undefined;
    v = raw.trim();
    if (n != null) {
      const l = letters(v);
      if (!l.length) return undefined;
      v = l[n % l.length];
    }
  }
  if (v == null || v === "") return undefined;
  if (mods.includes("h0") || mods.includes("h1")) {
    const w = v.split(/\s+/);
    const cut = Math.ceil(w.length / 2);
    v = (mods.includes("h0") ? w.slice(0, cut) : w.slice(cut)).join(" ");
  }
  if (mods.includes("u")) v = v.toUpperCase();
  return v;
}

/** Troca os campos {{chave|padrão}} pelos textos da marca (os padrões já vêm escapados). */
export function fillBrandText(html: string, ctx?: BrandTextCtx): string {
  if (!html.includes("{{")) return html;
  return html.replace(TOKEN, (_, key: string, def: string) => {
    const v = ctx ? resolve(key, ctx) : undefined;
    return v == null ? def : esc(v);
  });
}

/** Tem algum campo de marca? (para mostrar o aviso "ligado ao kit"). */
export const hasBrandText = (html?: string) => !!html && /\{\{[a-z]/.test(html);
