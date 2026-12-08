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
