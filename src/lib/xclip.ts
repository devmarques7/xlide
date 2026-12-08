/* Área de transferência do sistema para elementos e slides do XLIDE.
 * O localStorage só vale para o mesmo navegador; gravando também no clipboard do sistema,
 * copiar num navegador (Chrome) e colar em outro (Safari) funciona. */

const PREFIX = "xlide-clip/v1:";

export type XClip = { kind: "els"; data: unknown[] } | { kind: "slide"; data: Record<string, unknown> };

export function encodeClip(clip: XClip): string {
  return PREFIX + JSON.stringify(clip);
}

/** Lê o texto do clipboard; aceita também o JSON cru de slide que versões antigas gravavam. */
export function decodeClip(text: string | null | undefined): XClip | null {
  const s = (text ?? "").trim();
  if (!s) return null;
  try {
    if (s.startsWith(PREFIX)) {
      const c = JSON.parse(s.slice(PREFIX.length));
      if (c?.kind === "els" && Array.isArray(c.data) && c.data.length) return c;
      if (c?.kind === "slide" && c.data && typeof c.data === "object" && c.data.layout) return c;
      return null;
    }
    if (s.startsWith("{") && s.includes('"layout"')) {
      const d = JSON.parse(s);
      if (d && typeof d === "object" && d.layout && d.id) return { kind: "slide", data: d };
    }
  } catch {
    /* não é nosso */
  }
  return null;
}

/** Grava no clipboard do sistema (chamar dentro do gesto do usuário: tecla ou clique). */
export function writeSystemClip(clip: XClip) {
  const text = encodeClip(clip);
  const fallback = () => {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
      const prev = document.activeElement as HTMLElement | null;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      prev?.focus?.({ preventScroll: true });
    } catch {
      /* sem clipboard: fica só o localStorage */
    }
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback);
  else fallback();
}

/** Lê o clipboard do sistema (botão "Colar"); o navegador pode pedir permissão. */
export async function readSystemClip(): Promise<XClip | null> {
  try {
    if (!navigator.clipboard?.readText) return null;
    return decodeClip(await navigator.clipboard.readText());
  } catch {
    return null;
  }
}

/** Só o texto de um conteúdo copiado (textos dos elementos ou do slide), sem marcação de cor. */
export function clipPlainText(c: XClip): string {
  const textOf = (v: unknown): string => {
    if (typeof v === "string") return v;
    if (v && typeof v === "object") {
      const o = v as Record<string, string>;
      return o.pt || o.en || o.nl || Object.values(o).find((x) => typeof x === "string" && x) || "";
    }
    return "";
  };
  const els = (c.kind === "els" ? c.data : ((c.data as { canvas?: { els?: unknown[] } }).canvas?.els ?? [])) as { kind?: string; text?: unknown; y?: number; x?: number }[];
  return els
    .filter((e) => e && e.kind === "text")
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    .map((e) => textOf(e.text).replace(/\{#[0-9a-fA-F]+\}|\{\/\}/g, "").trim())
    .filter(Boolean)
    .join("\n");
}

const typing = (n: EventTarget | null) => {
  const el = n as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|url|email|tel|number|password|)$/i.test((el as HTMLInputElement).type)));
};
/* Colar dentro de um texto ou campo: o código interno do XLIDE nunca aparece; entra só o texto dos elementos
   copiados. E dentro de um texto do slide (contentEditable) tudo entra como texto puro, herdando a fonte,
   o tamanho e a cor daquele texto (negrito, fonte etc. só se a pessoa mudar depois). */
if (typeof document !== "undefined" && !(window as unknown as { __xclipGuard?: boolean }).__xclipGuard) {
  (window as unknown as { __xclipGuard?: boolean }).__xclipGuard = true;
  document.addEventListener(
    "paste",
    (e) => {
      if (!typing(e.target)) return;
      const raw = e.clipboardData?.getData("text/plain") ?? "";
      const c = decodeClip(raw);
      const rich = (e.target as HTMLElement).isContentEditable;
      if (!c && !rich) return; // campo comum com texto comum: colar normal
      if (!c && (!raw || e.clipboardData?.files.length)) return; // imagem/arquivo: deixa quem cuida disso agir
      const text = c ? clipPlainText(c) : raw;
      e.preventDefault();
      e.stopPropagation();
      if (text) document.execCommand("insertText", false, text);
    },
    true,
  );
}
