// Capa do link do cliente (1200×630): a mesma arte na prévia do WhatsApp/Slack (PNG feito no servidor
// com resvg), na página de entrada do link e na prévia do formulário de compartilhar (SVG no navegador).

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Quebra o texto em linhas pelo número de caracteres que cabem (largura média de uma letra ≈ 0,56 do corpo). */
function wrap(text, size, width, maxLines) {
  const per = Math.max(4, Math.floor(width / (size * 0.56)));
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= per || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    keep[maxLines - 1] = keep[maxLines - 1].replace(/\s*\S*$/, "") + "…";
    return keep;
  }
  return lines;
}

export const COVER_LABELS = {
  pt: { kicker: "Projeto compartilhado", for: "Para", deck: "Apresentação", map: "Mapa mental", mood: "Moodboard", until: "Aberto até", login: "Entre com o Google para abrir" },
  en: { kicker: "Shared project", for: "For", deck: "Presentation", map: "Mind map", mood: "Moodboard", until: "Open until", login: "Sign in with Google to open" },
  nl: { kicker: "Gedeeld project", for: "Voor", deck: "Presentatie", map: "Mindmap", mood: "Moodboard", until: "Open tot", login: "Log in met Google om te openen" },
};

/**
 * @param {{ title: string, client?: string|null, parts?: { deck?: boolean, map?: boolean, mood?: boolean }, until?: string|null, lang?: "pt"|"en"|"nl", font?: string, image?: string|null, mode?: "corner"|"side"|"full" }} o
 * image = URL (navegador) ou data URI (servidor); mode corner = foto à direita, side = foto na coluna esquerda inteira
 * (como a entrada do XLIDE), full = foto no fundo todo
 * until = data já formatada (ex. "21 dez 2026")
 */
export function coverSvg(o) {
  const L = COVER_LABELS[o.lang] || COVER_LABELS.pt;
  const font = o.font || "Inter, 'Helvetica Neue', Arial, sans-serif";
  const mono = "'Fragment Mono', 'JetBrains Mono', Menlo, monospace";
  const ink = "#f2efe8", dim = "#8d8a83", bg = "#0f0f0e", red = "#e5322d";
  const title = String(o.title || "").trim() || "XLIDE";
  const img = o.image ? String(o.image) : "";
  const full = !!img && o.mode === "full";
  const side = !!img && o.mode === "side";
  const corner = !!img && !full && !side;
  // side: a foto ocupa 0–SW de cima a baixo e todo o texto começa depois dela
  const SW = 470, X = side ? SW + 64 : 80, R = 1120;
  const narrow = corner || side;
  const maxW = corner ? 600 : side ? R - X : 1040;
  const size = narrow ? (title.length > 30 ? 56 : title.length > 16 ? 68 : 88) : title.length > 46 ? 64 : title.length > 26 ? 80 : 104;
  const lines = wrap(title, size, maxW, narrow ? 4 : 3);
  // título centrado entre o nome do cliente (ou o topo) e a linha de baixo
  const lead = size * 0.98;
  const areaTop = o.client ? 226 : 170, areaBot = 478;
  const top = areaTop + (areaBot - areaTop - (lines.length - 1) * lead - size * 0.74) / 2 + size * 0.74;
  const parts = [o.parts?.deck && L.deck, o.parts?.map && L.map, o.parts?.mood && L.mood].filter(Boolean);
  const client = String(o.client || "").trim();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630">
  <rect width="1200" height="630" fill="${bg}"/>
  ${full ? `<image href="${esc(img)}" x="0" y="0" width="1200" height="630" preserveAspectRatio="xMidYMid slice"/>
  <rect width="1200" height="630" fill="${bg}" fill-opacity="0.5"/>
  <rect width="1200" height="630" fill="url(#xlh)"/>
  <rect width="1200" height="630" fill="url(#xlv)"/>` : ""}
  ${side ? `<image href="${esc(img)}" x="0" y="0" width="${SW}" height="630" preserveAspectRatio="xMidYMid slice"/>` : ""}
  ${corner ? `<image href="${esc(img)}" x="740" y="148" width="380" height="334" preserveAspectRatio="xMidYMid slice"/>` : ""}
  <defs><linearGradient id="xlv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg}" stop-opacity="0.35"/><stop offset="0.55" stop-color="${bg}" stop-opacity="0"/><stop offset="1" stop-color="${bg}" stop-opacity="0.75"/></linearGradient>
  <linearGradient id="xlh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${bg}" stop-opacity="0.8"/><stop offset="0.6" stop-color="${bg}" stop-opacity="0.35"/><stop offset="1" stop-color="${bg}" stop-opacity="0.1"/></linearGradient></defs>
  <rect x="${X}" y="74" width="14" height="14" fill="${ink}"/>
  <text x="${X + 28}" y="87" font-family="${font}" font-size="18" font-weight="600" letter-spacing="2.4" fill="${ink}">XLIDE</text>
  <text x="1120" y="87" text-anchor="end" font-family="${font}" font-size="16" letter-spacing="2.2" fill="${dim}">${esc(L.kicker.toUpperCase())}</text>
  <line x1="${X}" y1="118" x2="1120" y2="118" stroke="#2c2b29" stroke-width="1.5"/>
  ${client ? `<rect x="${X}" y="178" width="10" height="10" fill="${red}"/>
  <text x="${X + 22}" y="188" font-family="${font}" font-size="20" font-weight="600" letter-spacing="2.4" fill="${ink}">${esc(`${L.for} ${client}`.toUpperCase())}</text>` : ""}
  ${lines.map((l, i) => `<text x="${X - 4}" y="${top + i * lead}" font-family="${font}" font-size="${size}" font-weight="600" letter-spacing="${-size * 0.03}" fill="${ink}">${esc(l)}</text>`).join("\n  ")}
  <line x1="${X}" y1="512" x2="1120" y2="512" stroke="#2c2b29" stroke-width="1.5"/>
  ${side
    ? `<text x="${X}" y="552" font-family="${font}" font-size="20" fill="${ink}">${esc(parts.join("  ·  "))}</text>
  <text x="${X}" y="584" font-family="${font}" font-size="16" fill="${dim}">${esc(o.until ? `${L.until} ${o.until}` : L.login)}</text>`
    : `<text x="80" y="556" font-family="${font}" font-size="22" fill="${ink}">${esc(parts.join("  ·  "))}</text>
  <text x="1120" y="556" text-anchor="end" font-family="${font}" font-size="18" fill="${dim}">${esc(o.until ? `${L.until} ${o.until}` : L.login)}</text>`}
</svg>`;
}

/** Data curta na língua do link (21 dez 2026). */
export function coverDate(iso, lang = "pt") {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(lang === "pt" ? "pt-BR" : lang, { day: "2-digit", month: "short", year: "numeric", timeZone: "Europe/Amsterdam" }).replace(/\./g, "");
  } catch {
    return null;
  }
}
