import { B } from "./brand-text";
import { KIT_ICONS, kitSvg } from "./kit-icons";
/* Biblioteca de elementos gráficos do XLIDE: SVGs desenhados em código, agrupados por estilo.
   Tudo usa currentColor: no canvas o elemento entra como bloco "html" e a cor vem de el.color,
   então o mesmo desenho serve em slide claro, escuro ou na cor da marca.
   Para criar um elemento novo: some um item em GRAPHICS (id único, estilo, nomes pt/en/nl, tags e o desenho). */

export type GraphicStyle = "tecnico" | "geometrico" | "etiqueta" | "tipografico" | "dados" | "y2k" | "hifi" | "lockup" | "kit";

export const GRAPHIC_STYLES: { id: GraphicStyle; name: [string, string, string]; desc: [string, string, string] }[] = [
  {
    id: "tecnico",
    name: ["Técnico", "Technical", "Technisch"],
    desc: ["Interface de sistema, HUD, mira, status e leituras de máquina.", "System UI, HUD, crosshairs, status lines and machine readouts.", "Systeem-UI, HUD, vizieren, statusregels en machine-uitlezingen."],
  },
  {
    id: "geometrico",
    name: ["Moderno · geométrico", "Modern · geometric", "Modern · geometrisch"],
    desc: ["Formas puras de traço fino: raios, estrelas, globos, anéis e arcos.", "Pure thin-line shapes: rays, stars, globes, rings and arcs.", "Pure dunne lijnvormen: stralen, sterren, globes, ringen en bogen."],
  },
  {
    id: "etiqueta",
    name: ["Etiqueta · industrial", "Label · industrial", "Label · industrieel"],
    desc: ["Código de barras, QR, envio, listras de perigo, tabelas de cor e selos.", "Barcodes, QR, shipping, hazard stripes, colour tables and stamps.", "Barcodes, QR, verzending, gevarenstrepen, kleurtabellen en stempels."],
  },
  {
    id: "tipografico",
    name: ["Tipográfico · códigos", "Typographic · codes", "Typografisch · codes"],
    desc: ["Números grandes, coordenadas, colchetes, katakana e cabeçalhos de arquivo.", "Big numerals, coordinates, brackets, katakana and file headers.", "Grote cijfers, coördinaten, haken, katakana en bestandskoppen."],
  },
  {
    id: "dados",
    name: ["Dados · diagramas", "Data · diagrams", "Data · diagrammen"],
    desc: ["Árvores de nós, matrizes, ondas, barras, medidores e linhas do tempo.", "Node trees, matrices, waves, bars, gauges and timelines.", "Knooppuntbomen, matrices, golven, staven, meters en tijdlijnen."],
  },
  {
    id: "y2k",
    name: ["Y2K · ácido", "Y2K · acid", "Y2K · acid"],
    desc: ["Ícones cheios de traço grosso: brilhos longos, selos ondulados, cruzes macias, camadas, anéis e cata-ventos.", "Bold filled icons: long sparkles, wavy seals, soft crosses, layers, rings and pinwheels.", "Vette gevulde iconen: lange sterren, golvende zegels, zachte kruisen, lagen, ringen en molentjes."],
  },
  {
    id: "hifi",
    name: ["Hi-fi · pictogramas", "Hi-fi · pictograms", "Hi-fi · pictogrammen"],
    desc: ["Aparelhos de som em formas chapadas: botões, grades, discos, fitas e painéis, com um ponto de acento.", "Audio devices as flat shapes: knobs, grilles, records, tapes and panels, with one accent dot.", "Audioapparaten als vlakke vormen: knoppen, roosters, platen, tapes en panelen, met één accentpunt."],
  },
  {
    id: "kit",
    name: ["Kit · pictogramas", "Kit · pictograms", "Kit · pictogrammen"],
    desc: ["Ícones de kit de marca numa grade de 24: cheios para pessoas, produto e movimento; traço 1,8 para interface e informação.", "Brand-kit icons on a 24 grid: solid for people, product and motion; a 1.8 line for interface and info.", "Brandkit-iconen op een 24-raster: gevuld voor mensen, product en beweging; lijn 1,8 voor interface en info."],
  },
  {
    id: "lockup",
    name: ["Lockups · assinatura", "Lockups · signature", "Lockups · signatuur"],
    desc: ["Composições de assinatura: nome em volta de um quadrado, letras em grade, escada e rotação. Troque o texto no HTML.", "Signature layouts: name around a square, letter grids, staircase and rotation. Swap the text in the HTML.", "Signatuuropbouw: naam rond een vierkant, letterrasters, trap en rotatie. Vervang de tekst in de HTML."],
  },
];

export interface Graphic {
  id: string;
  style: GraphicStyle;
  name: [string, string, string];
  tags: string;
  /** viewBox width/height (the element keeps this ratio on the canvas). */
  w: number;
  h: number;
  svg: string;
}

/* ───── helpers ───── */
const MONO = "font-family:'Space Mono','Noto Sans JP',monospace";
const GROT = "font-family:'Archivo','Noto Sans JP',sans-serif";

function svg(w: number, h: number, body: string, font = MONO, sw = 2) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="square" style="${font};display:block;overflow:visible">${body}</svg>`;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Text (filled, no stroke). a = anchor start|middle|end, wt = weight. */
function T(x: number, y: number, s: number, txt: string, a = "start", wt = 400, extra = "") {
  return `<text x="${x}" y="${y}" font-size="${s}" font-weight="${wt}" text-anchor="${a}" fill="currentColor" stroke="none"${extra}>${esc(txt)}</text>`;
}
const L = (x1: number, y1: number, x2: number, y2: number, extra = "") => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"${extra}/>`;
const C = (cx: number, cy: number, r: number, extra = "") => `<circle cx="${cx}" cy="${cy}" r="${r}"${extra}/>`;
const R = (x: number, y: number, w: number, h: number, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}"${extra}/>`;
const FILL = ' fill="currentColor" stroke="none"';
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Deterministic pseudo-random numbers (barcodes, QR, matrices stay the same on every render). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const polar = (cx: number, cy: number, r: number, deg: number) => [r2(cx + r * Math.cos((deg * Math.PI) / 180)), r2(cy + r * Math.sin((deg * Math.PI) / 180))];
function rays(cx: number, cy: number, r0: number, r1: number, n: number, from = 0, to = 360, extra = "") {
  let out = "";
  const full = to - from >= 360;
  for (let i = 0; i < n; i++) {
    const a = from + ((to - from) * i) / (full ? n : n - 1);
    const [x1, y1] = polar(cx, cy, r0, a);
    const [x2, y2] = polar(cx, cy, r1, a);
    out += L(x1, y1, x2, y2, extra);
  }
  return out;
}
function barcode(x: number, y: number, w: number, h: number, seed: number) {
  const rnd = rng(seed);
  let out = "";
  let cx = x;
  while (cx < x + w - 4) {
    const bw = 1 + Math.floor(rnd() * 4);
    if (rnd() > 0.35) out += R(r2(cx), y, bw, h, FILL);
    cx += bw + 1 + Math.floor(rnd() * 2);
  }
  return out;
}
function qr(x: number, y: number, size: number, seed: number) {
  const n = 25;
  const c = size / n;
  const rnd = rng(seed);
  const finder = (i: number, j: number) => R(x + i * c, y + j * c, 7 * c, 7 * c, FILL) + R(x + (i + 1) * c, y + (j + 1) * c, 5 * c, 5 * c, ' fill="var(--xg-bg,#fff)" stroke="none"') + R(x + (i + 2) * c, y + (j + 2) * c, 3 * c, 3 * c, FILL);
  const inFinder = (i: number, j: number) => (i < 8 && j < 8) || (i > 16 && j < 8) || (i < 8 && j > 16);
  let out = "";
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!inFinder(i, j) && rnd() > 0.52) out += R(r2(x + i * c), r2(y + j * c), r2(c), r2(c), FILL);
  return out + finder(0, 0) + finder(18, 0) + finder(0, 18);
}

const ACC = ' fill="var(--xg-accent,#FF4D1F)" stroke="none"';
/** Star polygon: n points between radius r (tips) and ri (valleys). */
function starPath(cx: number, cy: number, r: number, ri: number, n: number, rot = 0, reverse = false) {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const [x, y] = polar(cx, cy, i % 2 ? ri : r, rot - 90 + (i * 180) / n);
    pts.push(`${x} ${y}`);
  }
  if (reverse) pts.reverse();
  return "M" + pts.join(" L") + " Z";
}
/** Circle with n soft bumps (seals, badges). */
function wavyPath(cx: number, cy: number, r: number, amp: number, n: number) {
  const pts: string[] = [];
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * 360;
    const [x, y] = polar(cx, cy, r + amp * Math.cos((a * n * Math.PI) / 180), a);
    pts.push(`${x} ${y}`);
  }
  return "M" + pts.join(" L") + " Z";
}

/* ───── a biblioteca ───── */
export const GRAPHICS: Graphic[] = [
  /* ══════════ TÉCNICO ══════════ */
  {
    id: "crosshair",
    style: "tecnico",
    name: ["Mira", "Crosshair", "Vizier"],
    tags: "alvo foco target hud",
    w: 200,
    h: 200,
    svg: svg(200, 200, C(100, 100, 60) + C(100, 100, 4, FILL) + L(100, 10, 100, 70) + L(100, 130, 100, 190) + L(10, 100, 70, 100) + L(130, 100, 190, 100) + rays(100, 100, 60, 68, 24, 0, 360, ' stroke-width="1"')),
  },
  {
    id: "circle-x",
    style: "tecnico",
    name: ["Círculo com X", "Circle X", "Cirkel X"],
    tags: "cancelar variante fechar",
    w: 160,
    h: 160,
    svg: svg(160, 160, C(80, 80, 70) + L(30.5, 30.5, 129.5, 129.5) + L(129.5, 30.5, 30.5, 129.5)),
  },
  {
    id: "node-line",
    style: "tecnico",
    name: ["Linha de nó", "Node line", "Knooppuntlijn"],
    tags: "seta status conexão node",
    w: 420,
    h: 60,
    svg: svg(420, 60, T(0, 36, 18, "— NODE") + L(96, 30, 230, 30) + `<path d="M222 22 L232 30 L222 38"/>` + T(244, 36, 18, "B43") + L(290, 30, 410, 30) + C(410, 30, 5, FILL)),
  },
  {
    id: "online-pill",
    style: "tecnico",
    name: ["Pílula ONLINE", "ONLINE pill", "ONLINE-pil"],
    tags: "status botão toggle ativo",
    w: 420,
    h: 110,
    svg: svg(420, 110, R(4, 10, 190, 60, ' rx="30"') + T(99, 50, 26, "ONLINE", "middle", 700) + L(194, 40, 400, 40) + `<path d="M392 33 L402 40 L392 47"/>` + T(194, 100, 14, "PACKET LOSS: 0.3%") + L(330, 95, 416, 95, ' stroke-width="1"')),
  },
  {
    id: "toggle-chain",
    style: "tecnico",
    name: ["Cadeia de chaves", "Toggle chain", "Schakelketen"],
    tags: "ativado círculos ícones header",
    w: 520,
    h: 90,
    svg: svg(
      520,
      90,
      C(30, 40, 26) + L(16, 40, 44, 40) + C(88, 40, 26) + L(70, 58, 106, 22) + C(146, 40, 26) + `<path d="M146 56 L146 26 M136 36 L146 26 L156 36"/>` + C(204, 40, 26) + C(204, 40, 12) + T(244, 32, 18, "[ACTIVATED]", "start", 700) + L(244, 44, 510, 44, ' stroke-width="1"') + `<path d="M502 38 L512 44 L502 50" stroke-width="1"/>` + T(244, 66, 12, B("words.0.u", "PRIMARY") + " · " + B("words.1.u", "ROUTE") + " · " + B("words.2.u", "VERIFIED")) + T(244, 84, 12, "CHECKSUM: OK | THROUGHPUT: HIGH"),
    ),
  },
  {
    id: "processing-bar",
    style: "tecnico",
    name: ["Barra de processo", "Processing bar", "Verwerkingsbalk"],
    tags: "carregando progresso reboot sistema",
    w: 440,
    h: 80,
    svg: svg(
      440,
      80,
      C(16, 22, 14) + T(16, 28, 15, "A", "middle", 700) + C(52, 22, 14) + T(52, 28, 15, "Z", "middle", 700) + T(78, 29, 20, "SYSTEM REBOOT", "start", 700) + Array.from({ length: 9 }, (_, i) => R(272 + i * 9, 12, 5, 20, FILL)).join("") + T(0, 68, 13, "[PROCESSING]") + L(124, 63, 420, 63) + `<path d="M412 57 L422 63 L412 69"/>`,
    ),
  },
  {
    id: "hex-wire",
    style: "tecnico",
    name: ["Hexágono aramado", "Wire hexagon", "Draadzeshoek"],
    tags: "cubo hex rede estrutura",
    w: 180,
    h: 200,
    svg: svg(180, 200, `<path d="M90 8 L168 53 L168 147 L90 192 L12 147 L12 53 Z"/><path d="M90 40 L140 69 L140 131 L90 160 L40 131 L40 69 Z"/>` + L(90, 8, 90, 192, ' stroke-width="1"') + L(12, 53, 168, 147, ' stroke-width="1"') + L(168, 53, 12, 147, ' stroke-width="1"')),
  },
  {
    id: "dot-ring",
    style: "tecnico",
    name: ["Anel de pontos", "Dot ring", "Puntring"],
    tags: "carregando loader radar",
    w: 160,
    h: 160,
    svg: svg(160, 160, Array.from({ length: 12 }, (_, i) => { const [x, y] = polar(80, 80, 62, i * 30); return C(x, y, i % 3 === 0 ? 7 : 4, FILL); }).join("")),
  },
  {
    id: "arrow-circles",
    style: "tecnico",
    name: ["Setas em círculo", "Circled arrows", "Pijlen in cirkel"],
    tags: "seta direção estático comunicação",
    w: 360,
    h: 180,
    svg: svg(360, 180, C(70, 90, 62) + L(8, 90, 132, 90) + `<path d="M118 76 L132 90 L118 104"/>` + C(220, 110, 48) + L(220, 158, 220, 62) + `<path d="M206 76 L220 62 L234 76"/>` + L(268, 110, 352, 110, ' stroke-width="1"') + T(150, 26, 12, "COMMUNICATIONS") + T(150, 42, 12, "RECONNECTING [+]")),
  },
  {
    id: "viewfinder",
    style: "tecnico",
    name: ["Cantoneiras", "Viewfinder corners", "Zoekerhoeken"],
    tags: "moldura frame câmera foco",
    w: 320,
    h: 200,
    svg: svg(320, 200, `<path d="M4 40 V4 H40 M280 4 H316 V40 M316 160 V196 H280 M40 196 H4 V160"/>` + L(150, 100, 170, 100, ' stroke-width="1"') + L(160, 90, 160, 110, ' stroke-width="1"') + T(14, 30, 12, "REC ●") + T(306, 186, 12, "4K · 25FPS", "end")),
  },
  {
    id: "readout",
    style: "tecnico",
    name: ["Leitura de saída", "Output readout", "Uitvoer-uitlezing"],
    tags: "dados texto lista status",
    w: 300,
    h: 110,
    svg: svg(300, 110, T(0, 18, 15, "OUTPUT: DIGITAL") + T(0, 44, 15, "[INDEX] 0000200372", "start", 700) + T(0, 70, 15, "CHANNEL: 04") + T(0, 96, 15, "DRIVE-STATE: INTACT")),
  },
  {
    id: "error-header",
    style: "tecnico",
    name: ["Cabeçalho de erro", "Error header", "Foutkop"],
    tags: "crítico alerta id power",
    w: 420,
    h: 70,
    svg: svg(420, 70, T(0, 22, 16, "CRITICAL ERROR") + L(160, 16, 200, 16, ' stroke-width="1"') + T(208, 22, 16, "ID") + L(236, 16, 330, 16, ' stroke-width="1"') + T(420, 22, 16, "292C", "end") + T(70, 56, 16, "POWER") + L(140, 50, 250, 50, ' stroke-width="1"') + T(258, 56, 16, "3/100")),
  },
  {
    id: "ruler",
    style: "tecnico",
    name: ["Régua", "Ruler", "Liniaal"],
    tags: "escala medida ticks",
    w: 480,
    h: 70,
    svg: svg(480, 70, L(0, 40, 480, 40) + Array.from({ length: 49 }, (_, i) => L(i * 10, 40, i * 10, i % 10 === 0 ? 14 : i % 5 === 0 ? 24 : 32, ' stroke-width="1"')).join("") + [0, 1, 2, 3, 4].map((i) => T(i * 100 + 4, 62, 12, String(i * 10).padStart(2, "0"))).join("")),
  },
  {
    id: "signal-bars",
    style: "tecnico",
    name: ["Barras de sinal", "Signal bars", "Signaalbalken"],
    tags: "equalizador som áudio",
    w: 260,
    h: 80,
    svg: svg(260, 80, Array.from({ length: 18 }, (_, i) => { const h = r2(10 + 60 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.31))); return R(i * 14, 80 - h, 9, h, FILL); }).join("")),
  },

  /* ══════════ GEOMÉTRICO ══════════ */
  {
    id: "starburst",
    style: "geometrico",
    name: ["Explosão de raios", "Starburst", "Stralenkrans"],
    tags: "sol raios asterisco brilho",
    w: 200,
    h: 200,
    svg: svg(200, 200, rays(100, 100, 0, 96, 16, 0, 360)),
  },
  {
    id: "asterisk",
    style: "geometrico",
    name: ["Asterisco", "Asterisk", "Asterisk"],
    tags: "estrela símbolo logo",
    w: 200,
    h: 200,
    svg: svg(200, 200, rays(100, 100, 0, 92, 8, 0, 360), MONO, 10),
  },
  {
    id: "sparkle",
    style: "geometrico",
    name: ["Brilho 4 pontas", "4-point sparkle", "4-punts ster"],
    tags: "estrela brilho twinkle",
    w: 200,
    h: 200,
    svg: svg(200, 200, `<path d="M100 2 C106 70 130 94 198 100 C130 106 106 130 100 198 C94 130 70 106 2 100 C70 94 94 70 100 2 Z"/>`),
  },
  {
    id: "sparkle-solid",
    style: "geometrico",
    name: ["Brilho cheio", "Solid sparkle", "Volle ster"],
    tags: "estrela preenchida",
    w: 200,
    h: 200,
    svg: svg(200, 200, `<path d="M100 2 C106 70 130 94 198 100 C130 106 106 130 100 198 C94 130 70 106 2 100 C70 94 94 70 100 2 Z"${FILL}/>`),
  },
  {
    id: "ray-fan",
    style: "geometrico",
    name: ["Leque de raios", "Ray fan", "Stralenwaaier"],
    tags: "nascer sol leque semicírculo",
    w: 360,
    h: 190,
    svg: svg(360, 190, rays(180, 180, 20, 170, 13, 180, 360) + L(0, 180, 360, 180)),
  },
  {
    id: "protractor",
    style: "geometrico",
    name: ["Meia-lua graduada", "Graduated half-circle", "Gegradueerde halve cirkel"],
    tags: "transferidor arco escala",
    w: 200,
    h: 360,
    svg: svg(200, 360, `<path d="M20 10 A170 170 0 0 1 20 350"/>` + L(20, 10, 20, 350) + rays(20, 180, 150, 170, 37, -90, 90, ' stroke-width="1"') + C(20, 180, 4, FILL)),
  },
  {
    id: "globe",
    style: "geometrico",
    name: ["Globo aramado", "Wire globe", "Draadglobe"],
    tags: "mundo terra internacional web",
    w: 200,
    h: 200,
    svg: svg(200, 200, C(100, 100, 90) + `<ellipse cx="100" cy="100" rx="45" ry="90"/>` + L(100, 10, 100, 190) + L(10, 100, 190, 100) + `<path d="M22 55 Q100 75 178 55 M22 145 Q100 125 178 145"/>`),
  },
  {
    id: "coil",
    style: "geometrico",
    name: ["Mola", "Coil", "Veer"],
    tags: "espiral anéis cilindro pilha",
    w: 160,
    h: 220,
    svg: svg(160, 220, Array.from({ length: 11 }, (_, i) => `<ellipse cx="80" cy="${20 + i * 18}" rx="70" ry="14"/>`).join(""), MONO, 1.5),
  },
  {
    id: "wire-sphere",
    style: "geometrico",
    name: ["Esfera de anéis", "Ring sphere", "Ringbol"],
    tags: "esfera 3d latitude",
    w: 200,
    h: 200,
    svg: svg(200, 200, C(100, 100, 90) + [-60, -30, 0, 30, 60].map((d) => { const y = 100 + 90 * Math.sin((d * Math.PI) / 180); const rx = 90 * Math.cos((d * Math.PI) / 180); return `<ellipse cx="100" cy="${r2(y)}" rx="${r2(rx)}" ry="${r2(rx * 0.22)}"/>`; }).join(""), MONO, 1.5),
  },
  {
    id: "flower-ring",
    style: "geometrico",
    name: ["Flor de círculos", "Circle flower", "Cirkelbloem"],
    tags: "pétalas anel orgânico",
    w: 200,
    h: 200,
    svg: svg(200, 200, Array.from({ length: 8 }, (_, i) => { const [x, y] = polar(100, 100, 50, i * 45); return C(x, y, 32); }).join("") + C(100, 100, 18)),
  },
  {
    id: "concentric",
    style: "geometrico",
    name: ["Círculos concêntricos", "Concentric circles", "Concentrische cirkels"],
    tags: "onda alvo eco",
    w: 200,
    h: 200,
    svg: svg(200, 200, [92, 74, 56, 38, 20].map((r) => C(100, 100, r)).join("") + C(100, 100, 4, FILL)),
  },
  {
    id: "capsule",
    style: "geometrico",
    name: ["Cápsula com círculos", "Capsule", "Capsule"],
    tags: "módulo pílula vertical",
    w: 160,
    h: 320,
    svg: svg(160, 320, R(4, 4, 152, 312, ' rx="76"') + C(80, 82, 62) + C(80, 238, 62) + L(4, 160, 156, 160, ' stroke-width="1"') + T(80, 300, 11, "[" + B("product.u", "MODULE") + "]", "middle")),
  },
  {
    id: "node-burst",
    style: "geometrico",
    name: ["Explosão de nós", "Node burst", "Knooppuntexplosie"],
    tags: "rede conexão hub network",
    w: 240,
    h: 240,
    svg: svg(240, 240, C(120, 120, 10, FILL) + Array.from({ length: 10 }, (_, i) => { const len = i % 2 ? 80 : 108; const [x, y] = polar(120, 120, len, i * 36 - 90); const [x0, y0] = polar(120, 120, 10, i * 36 - 90); return L(x0, y0, x, y) + C(x, y, 7, ' fill="var(--xg-bg,none)"'); }).join("")),
  },
  {
    id: "quad-circle",
    style: "geometrico",
    name: ["Círculo em quadrantes", "Quartered circle", "Gekwarteerde cirkel"],
    tags: "grade quadrado bauhaus",
    w: 200,
    h: 200,
    svg: svg(200, 200, R(4, 4, 192, 192) + C(100, 100, 96) + L(100, 4, 100, 196) + L(4, 100, 196, 100) + `<path d="M100 100 L100 4 A96 96 0 0 1 196 100 Z"${FILL}/>`),
  },
  {
    id: "arrow-tile",
    style: "geometrico",
    name: ["Seta diagonal", "Diagonal arrow", "Diagonale pijl"],
    tags: "seta link ir saída",
    w: 200,
    h: 200,
    svg: svg(200, 200, `<path d="M40 160 L160 40 M70 40 H160 V130"/>`, MONO, 22),
  },
  {
    id: "radial-dots",
    style: "geometrico",
    name: ["Dente-de-leão", "Radial dots", "Paardenbloem"],
    tags: "pontos radial analógico semente",
    w: 200,
    h: 200,
    svg: svg(200, 200, rays(100, 100, 6, 60, 24, 0, 360, ' stroke-width="1"') + Array.from({ length: 24 }, (_, i) => { const [x, y] = polar(100, 100, 66 + (i % 2) * 10, i * 15); return C(x, y, 3, FILL); }).join("") + C(100, 100, 5, FILL)),
  },
  {
    id: "orbit",
    style: "geometrico",
    name: ["Órbita", "Orbit", "Baan"],
    tags: "planeta elipse movimento",
    w: 260,
    h: 160,
    svg: svg(260, 160, C(130, 80, 44) + `<ellipse cx="130" cy="80" rx="126" ry="34" transform="rotate(-14 130 80)"/>` + C(236, 50, 7, FILL)),
  },

  /* ══════════ ETIQUETA ══════════ */
  {
    id: "barcode",
    style: "etiqueta",
    name: ["Código de barras", "Barcode", "Barcode"],
    tags: "produto embalagem envio",
    w: 320,
    h: 120,
    svg: svg(320, 120, barcode(0, 0, 320, 92, 7) + T(0, 116, 15, "8 1925737 1264 0") + T(320, 116, 15, "005", "end")),
  },
  {
    id: "barcode-tall",
    style: "etiqueta",
    name: ["Código vertical", "Vertical barcode", "Verticale barcode"],
    tags: "lateral etiqueta",
    w: 90,
    h: 300,
    svg: svg(90, 300, `<g transform="rotate(90 45 150) translate(-105 105)">${barcode(0, 0, 300, 70, 21)}</g>`),
  },
  {
    id: "qr",
    style: "etiqueta",
    name: ["QR decorativo", "Decorative QR", "Decoratieve QR"],
    tags: "qr código matriz (não lê)",
    w: 200,
    h: 200,
    svg: svg(200, 200, qr(0, 0, 200, 33)),
  },
  {
    id: "hazard",
    style: "etiqueta",
    name: ["Listras de perigo", "Hazard stripes", "Gevarenstrepen"],
    tags: "atenção diagonal aviso",
    w: 320,
    h: 100,
    svg: svg(320, 100, `<defs><clipPath id="xg-hz"><rect width="320" height="100"/></clipPath></defs><g clip-path="url(#xg-hz)">${Array.from({ length: 14 }, (_, i) => `<path d="M${i * 36 - 100} 100 L${i * 36} 0 L${i * 36 + 18} 0 L${i * 36 - 82} 100 Z"${FILL}/>`).join("")}</g>` + R(1, 1, 318, 98)),
  },
  {
    id: "shipping-label",
    style: "etiqueta",
    name: ["Etiqueta de envio", "Shipping label", "Verzendlabel"],
    tags: "prioridade remetente destinatário",
    w: 420,
    h: 260,
    svg: svg(
      420,
      260,
      R(1, 1, 418, 258) + L(1, 50, 419, 50) + T(210, 34, 20, "PRIORITY SHIPPING", "middle", 700) + T(16, 80, 13, "FROM") + T(120, 80, 13, B("name.u", "RAHMAT SEMANGKA"), "start", 700) + T(16, 104, 13, "DATE") + T(120, 104, 13, B("date", "03/12/2024")) + L(1, 120, 419, 120) + T(16, 148, 13, "TO") + T(120, 148, 13, B("product.u", "BUDI KIPAS ANGIN"), "start", 700) + T(120, 168, 13, B("place.u", "DURIAN RUNTUH, RT02/05")) + T(16, 196, 13, "PHONE") + T(120, 196, 13, B("handle", "+52 6623728 826")) + L(1, 212, 419, 212) + barcode(16, 222, 260, 28, 5) + T(404, 244, 13, "NO " + B("code.u", "12345"), "end"),
      GROT,
      1.5,
    ),
  },
  {
    id: "color-table",
    style: "etiqueta",
    name: ["Tabela de cores", "Colour table", "Kleurtabel"],
    tags: "paleta código hex",
    w: 340,
    h: 200,
    svg: svg(
      340,
      200,
      T(0, 16, 13, "COLOR TYPE", "start", 700) + T(340, 16, 13, B("palname.0.u", "BLUE"), "end", 700) + L(0, 28, 340, 28) + [["A1", "#9CAFD5"], ["A2", "#809BD0"], ["A3", "#6684BF"], ["A4", "#4C6CAC"], ["A5", "#37599C"]].map(([k, h], i) => R(0, 42 + i * 30, 16, 16, ` fill="${B(`palfill.${i}`, "currentColor")}" fill-opacity="${B(`palop.${i}`, String(0.25 + i * 0.18))}" stroke="none"`) + T(28, 55 + i * 30, 13, `[${k}]`) + T(110, 55 + i * 30, 13, B(`pal.${i}`, h)) + T(340, 55 + i * 30, 13, "100%", "end")).join("") + L(0, 194, 340, 194, ' stroke-width="1"'),
      GROT,
      1.5,
    ),
  },
  {
    id: "number-cells",
    style: "etiqueta",
    name: ["Caixas numeradas", "Numbered cells", "Genummerde vakjes"],
    tags: "checklist etapas formulário",
    w: 300,
    h: 60,
    svg: svg(300, 60, [1, 2, 3, 4].map((n, i) => R(i * 50 + 1, 10, 44, 40) + T(i * 50 + 23, 37, 16, String(n), "middle")).join("") + R(240, 10, 44, 40, FILL) + `<path d="M254 22 L270 38 M270 22 L254 38" stroke="var(--xg-bg,#fff)"/>`, GROT, 1.5),
  },
  {
    id: "lot-info",
    style: "etiqueta",
    name: ["Lote e data", "Lot & date", "Lot en datum"],
    tags: "número lote envio peso",
    w: 340,
    h: 130,
    svg: svg(340, 130, ["LOT NUMBER:|" + B("code.u", "000/0001"), "SHIP DATE:|" + B("date", "3/12/2024"), "WEIGHT:|2,45 KG", "ORIGIN:|" + B("place.u", "SUKOMAKMUR")].map((row, i) => { const cut = row.indexOf("|"), a = row.slice(0, cut), b = row.slice(cut + 1); return T(0, 22 + i * 32, 14, a) + T(340, 22 + i * 32, 14, b, "end", 700) + L(0, 32 + i * 32, 340, 32 + i * 32, ' stroke-width="1"'); }).join(""), GROT),
  },
  {
    id: "care-icons",
    style: "etiqueta",
    name: ["Ícones de cuidado", "Care icons", "Zorgsymbolen"],
    tags: "frágil reciclar este lado para cima chama",
    w: 260,
    h: 70,
    svg: svg(
      260,
      70,
      `<path d="M14 60 V22 M4 32 L14 20 L24 32 M42 60 V22 M32 32 L42 20 L52 32"/>` + L(4, 64, 52, 64) + `<path d="M86 34 A26 26 0 0 1 138 34 Z M112 34 V60 Q112 66 104 64"/>` + `<path d="M190 14 L214 56 H166 Z"/>` + `<path d="M182 46 L190 32 L198 46 M206 46 H184"/>` + `<path d="M238 62 C226 52 232 40 240 30 C240 42 252 44 250 56 C248 62 242 64 238 62 Z"${FILL}/>`,
    ),
  },
  {
    id: "letter-tile",
    style: "etiqueta",
    name: ["Letra em bloco", "Letter tile", "Lettertegel"],
    tags: "inicial monograma capitular",
    w: 200,
    h: 200,
    svg: svg(200, 200, R(1, 1, 198, 198) + T(14, 24, 13, "Aa") + T(100, 168, 150, "E", "middle", 800) + L(1, 182, 199, 182, ' stroke-width="1"') + T(186, 196, 10, "005", "end"), GROT),
  },
  {
    id: "meters",
    style: "etiqueta",
    name: ["Medidores", "Meters", "Meters"],
    tags: "barras progresso humor esforço porcentagem",
    w: 420,
    h: 120,
    svg: svg(420, 120, [[B("words.0.u", "MOOD"), 10], [B("words.1.u", "INSPIRATION"), 60], [B("words.2.u", "EFFORT"), 5], [B("words.3.u", "CONSISTENCY"), 25]].map(([k, v], i) => { const x = i * 106; const w = 96; return T(x, 14, 11, String(k)) + R(x, 40, w, 30, ` fill="currentColor" fill-opacity="${0.15 + (Number(v) / 100) * 0.85}" stroke="none"`) + T(x, 96, 13, `${v}%`, "start", 700) + L(x, 106, x + w, 106, ' stroke-width="1"'); }).join(""), GROT),
  },
  {
    id: "signature",
    style: "etiqueta",
    name: ["Assinatura", "Signature", "Handtekening"],
    tags: "assinar aprovado documento",
    w: 360,
    h: 110,
    svg: svg(360, 110, T(0, 14, 12, "SIGNATURE", "start", 700) + `<path d="M40 74 C60 30 80 30 70 64 C64 84 100 40 112 56 C120 68 130 46 146 52 C160 58 150 80 176 60 C196 44 214 70 236 54 C250 44 262 58 300 50" stroke-width="2.5" stroke-linecap="round"/>` + L(0, 88, 360, 88, ' stroke-width="1"') + T(0, 106, 11, "DESIGNED BY " + B("author.u", "")) + T(360, 106, 11, "[NO] #" + B("code.u", "005"), "end"), GROT),
  },
  {
    id: "stamp",
    style: "etiqueta",
    name: ["Carimbo", "Stamp", "Stempel"],
    tags: "aprovado selo verificado",
    w: 260,
    h: 110,
    svg: svg(260, 110, `<g transform="rotate(-6 130 55)">${R(10, 14, 240, 82, ' stroke-width="4"')}${R(18, 22, 224, 66, ' stroke-width="1.5"')}${T(130, 68, 34, "APPROVED", "middle", 800, ' letter-spacing="3"')}</g>`, GROT),
  },
  {
    id: "spec-sheet",
    style: "etiqueta",
    name: ["Ficha técnica", "Spec sheet", "Specificatieblad"],
    tags: "shot on data arquivo",
    w: 360,
    h: 150,
    svg: svg(360, 150, R(1, 1, 358, 148) + ["SHOT ON|" + B("product.u", "SMARTPHONE"), "DATE|" + B("date", "12/6/2023 5:55PM"), "FILE NAME|" + B("code.u", "IMG175549"), "FORMAT|4:5 · RAW"].map((row, i) => { const cut = row.indexOf("|"), a = row.slice(0, cut), b = row.slice(cut + 1); return T(14, 30 + i * 32, 13, a) + T(130, 30 + i * 32, 13, ":") + T(150, 30 + i * 32, 13, b, "start", 700); }).join(""), GROT, 1.5),
  },

  /* ══════════ TIPOGRÁFICO ══════════ */
  {
    id: "big-007",
    style: "tipografico",
    name: ["Número grande", "Big numeral", "Groot cijfer"],
    tags: "número contagem 007 capítulo",
    w: 340,
    h: 140,
    svg: svg(340, 140, T(0, 112, 120, "007", "start", 700) + T(340, 30, 16, "02835673", "end") + T(340, 54, 16, "RESET", "end") + L(236, 70, 340, 70, ' stroke-width="1"') + T(0, 136, 11, "ARCHIVE — DECODING // ACCESS GRANTED")),
  },
  {
    id: "index-0079",
    style: "tipografico",
    name: ["Índice 0079", "Index 0079", "Index 0079"],
    tags: "número módulo sync",
    w: 220,
    h: 180,
    svg: svg(220, 180, T(0, 70, 76, "0079", "start", 700) + Array.from({ length: 8 }, (_, i) => R(i * 26, 92, 18, 30, ' rx="9"' + (i < 3 ? FILL : ""))).join("") + T(0, 152, 13, B("product.u", "MODULE")) + T(0, 170, 13, "SYNC COMPLETE")),
  },
  {
    id: "coords",
    style: "tipografico",
    name: ["Coordenadas", "Coordinates", "Coördinaten"],
    tags: "posição alvo números",
    w: 420,
    h: 60,
    svg: svg(420, 60, T(0, 18, 14, "TARGET: " + B("place.u", "SUBSYSTEM-03")) + T(0, 48, 24, B("coords", "02.44 / 118.09 / 352.01"), "start", 700)),
  },
  {
    id: "katakana",
    style: "tipografico",
    name: ["Katakana vertical", "Vertical katakana", "Verticaal katakana"],
    tags: "japonês acesso vertical オフ",
    w: 70,
    h: 280,
    svg: svg(70, 280, ["ア", "ク", "セ", "ス"].map((k, i) => T(35, 56 + i * 64, 56, k, "middle", 700)).join("")),
  },
  {
    id: "brackets",
    style: "tipografico",
    name: ["Etiquetas em colchetes", "Bracket tags", "Haaklabels"],
    tags: "colchete label tag interrogação",
    w: 380,
    h: 60,
    svg: svg(380, 60, T(0, 24, 16, "[01]") + T(54, 24, 16, "[02]") + T(108, 24, 16, "[CRITICAL ERROR]", "start", 700) + T(320, 24, 16, "[ ? ]") + T(0, 52, 13, "[PROCESSING] ———————————→")),
  },
  {
    id: "year-tag",
    style: "tipografico",
    name: ["Ano", "Year tag", "Jaartal"],
    tags: "data ano 2026 rodapé",
    w: 340,
    h: 40,
    svg: svg(340, 40, L(0, 20, 90, 20) + T(170, 27, 20, "YEAR // " + B("year", "2026"), "middle", 700) + L(250, 20, 340, 20)),
  },
  {
    id: "archive-log",
    style: "tipografico",
    name: ["Cabeçalho de arquivo", "Archive header", "Archiefkop"],
    tags: "título log arquivo header",
    w: 380,
    h: 110,
    svg: svg(380, 110, T(0, 32, 30, "ARCHIVE_LOG", "start", 700) + L(0, 46, 380, 46) + T(0, 72, 13, "ACCESS") + T(0, 92, 13, "CONFIRMED") + T(380, 72, 13, "NODE:", "end") + T(380, 92, 13, B("code.u", "EGH-9328"), "end") + `<g transform="translate(360 18)">${rays(0, 0, 6, 12, 8, 0, 360, ' stroke-width="2"')}</g>`),
  },
  {
    id: "giant-word",
    style: "tipografico",
    name: ["Palavra gigante", "Giant word", "Reuzenwoord"],
    tags: "título epoch display",
    w: 470,
    h: 120,
    svg: svg(470, 120, T(0, 84, 92, B("name.u", "EPOCH"), "start", 800) + R(360, 30, 110, 50, ' rx="25"' + FILL) + C(385, 55, 16, ' stroke="var(--xg-bg,#fff)"') + T(0, 112, 13, "FIRMWARE_02 · DATA_842.XML · VERIFY"), GROT),
  },
  {
    id: "file-tag",
    style: "tipografico",
    name: ["Nome de arquivo", "File tag", "Bestandslabel"],
    tags: "arquivo xml txt log",
    w: 300,
    h: 70,
    svg: svg(300, 70, R(1, 1, 220, 30, ' rx="15"') + T(111, 22, 14, "EXPORT//" + B("year", "2026"), "middle") + T(0, 60, 14, "LOG_834.TXT") + C(250, 16, 10) + C(278, 16, 10, FILL)),
  },
  {
    id: "variant",
    style: "tipografico",
    name: ["Variante", "Variant", "Variant"],
    tags: "versão número etiqueta",
    w: 300,
    h: 90,
    svg: svg(300, 90, T(0, 18, 14, "OUTPUT: DIGITAL") + T(0, 40, 14, "[INDEX] 00030741", "start", 700) + T(0, 78, 30, "VARIANT " + B("edition.u", "033"), "start", 700)),
  },

  /* ══════════ DADOS ══════════ */
  {
    id: "circuit-tree",
    style: "dados",
    name: ["Árvore de circuito", "Circuit tree", "Circuitboom"],
    tags: "cluster fluxo hierarquia nós",
    w: 300,
    h: 240,
    svg: svg(300, 240, T(0, 18, 16, B("name.u", "DATACLUSTER"), "start", 700) + L(150, 30, 150, 70) + C(150, 78, 8) + L(40, 100, 260, 100) + L(150, 86, 150, 100) + [40, 110, 190, 260].map((x) => L(x, 100, x, 150) + C(x, 158, 8, FILL)).join("") + L(110, 166, 110, 200) + R(70, 200, 80, 26) + T(110, 218, 12, "[START]", "middle") + L(260, 166, 260, 210) + C(260, 222, 12) + L(252, 214, 268, 230) + L(268, 214, 252, 230)),
  },
  {
    id: "dot-matrix",
    style: "dados",
    name: ["Matriz de pontos", "Dot matrix", "Puntmatrix"],
    tags: "grade pontos pixel display",
    w: 260,
    h: 160,
    svg: (() => { const rnd = rng(11); let o = ""; for (let i = 0; i < 13; i++) for (let j = 0; j < 8; j++) o += C(10 + i * 20, 10 + j * 20, 6, rnd() > 0.45 ? FILL : ' stroke-width="1.5"'); return svg(260, 160, o); })(),
  },
  {
    id: "wave",
    style: "dados",
    name: ["Onda", "Wave", "Golf"],
    tags: "senoide sinal frequência alternada",
    w: 400,
    h: 120,
    svg: svg(400, 120, `<path d="${Array.from({ length: 201 }, (_, i) => `${i ? "L" : "M"}${i * 2} ${r2(60 + 44 * Math.sin(i / 12) * Math.cos(i / 47))}`).join(" ")}"/>` + L(0, 60, 400, 60, ' stroke-width="1" stroke-dasharray="4 6"')),
  },
  {
    id: "sparkline",
    style: "dados",
    name: ["Linha de tendência", "Sparkline", "Sparkline"],
    tags: "gráfico crescimento pontos",
    w: 400,
    h: 160,
    svg: (() => { const pts = [120, 100, 110, 70, 86, 50, 64, 30, 40, 18]; const xy = pts.map((y, i) => [i * 44, y]); return svg(400, 160, `<path d="M${xy.map((p) => p.join(" ")).join(" L")}"/>` + xy.map(([x, y]) => C(x, y, 5, FILL)).join("") + L(0, 150, 400, 150, ' stroke-width="1"') + T(400, 30, 14, "+28%", "end", 700)); })(),
  },
  {
    id: "histogram",
    style: "dados",
    name: ["Histograma", "Histogram", "Histogram"],
    tags: "barras gráfico colunas",
    w: 360,
    h: 160,
    svg: svg(360, 160, [40, 70, 55, 100, 130, 90, 120, 60, 80, 110, 140, 75].map((h, i) => R(i * 30, 150 - h, 22, h, i === 10 ? FILL : "")).join("") + L(0, 150, 360, 150), MONO, 1.5),
  },
  {
    id: "gauge",
    style: "dados",
    name: ["Medidor circular", "Ring gauge", "Ringmeter"],
    tags: "porcentagem progresso donut",
    w: 200,
    h: 200,
    svg: (() => { const [x, y] = polar(100, 100, 80, -90 + 0.68 * 360); return svg(200, 200, C(100, 100, 80, ' stroke-width="1" stroke-dasharray="2 4"') + `<path d="M100 20 A80 80 0 1 1 ${x} ${y}" stroke-width="12" stroke-linecap="butt"/>` + T(100, 112, 34, "68%", "middle", 700)); })(),
  },
  {
    id: "connector",
    style: "dados",
    name: ["Conector", "Connector", "Verbinder"],
    tags: "seta fluxo ligação passo",
    w: 360,
    h: 40,
    svg: svg(360, 40, C(12, 20, 10) + L(22, 20, 344, 20) + `<path d="M332 10 L348 20 L332 30"/>`),
  },
  {
    id: "timeline",
    style: "dados",
    name: ["Linha do tempo", "Timeline", "Tijdlijn"],
    tags: "etapas marcos datas cronologia",
    w: 480,
    h: 90,
    svg: svg(480, 90, L(0, 40, 480, 40) + ["2023", "2024", "2025", "2026", "2027"].map((y, i) => { const x = 20 + i * 110; return C(x, 40, i === 3 ? 10 : 6, i <= 3 ? FILL : ' fill="var(--xg-bg,none)"') + T(x, 76, 13, y, "middle") + L(x, 14, x, 26, ' stroke-width="1"'); }).join("")),
  },
  {
    id: "flow-boxes",
    style: "dados",
    name: ["Fluxo em caixas", "Box flow", "Blokkenstroom"],
    tags: "processo etapas diagrama",
    w: 480,
    h: 80,
    svg: svg(480, 80, [B("words.0.u", "INPUT"), B("words.1.u", "PROCESS"), B("words.2.u", "OUTPUT")].map((k, i) => R(i * 170, 16, 120, 48) + T(i * 170 + 60, 45, 13, k, "middle", 700) + (i < 2 ? L(i * 170 + 120, 40, i * 170 + 166, 40) + `<path d="M${i * 170 + 158} 34 L${i * 170 + 168} 40 L${i * 170 + 158} 46"/>` : "")).join("")),
  },
  {
    id: "network",
    style: "dados",
    name: ["Rede", "Network", "Netwerk"],
    tags: "grafo nós conexões",
    w: 300,
    h: 200,
    svg: (() => { const P = [[30, 40], [120, 20], [210, 60], [270, 30], [70, 130], [160, 110], [250, 160], [130, 180]]; const E = [[0, 1], [1, 2], [2, 3], [0, 4], [1, 5], [4, 5], [5, 2], [5, 6], [4, 7], [7, 6], [2, 6]]; return svg(300, 200, E.map(([a, b]) => L(P[a][0], P[a][1], P[b][0], P[b][1], ' stroke-width="1"')).join("") + P.map(([x, y], i) => C(x, y, i === 5 ? 9 : 5, i === 5 ? FILL : ' fill="var(--xg-bg,none)"')).join("")); })(),
  },
  /* ══════════ Y2K · ÁCIDO ══════════ */
  { id: "spark-long", style: "y2k", name: ["Brilho longo", "Long sparkle", "Lange ster"], tags: "estrela brilho vertical", w: 100, h: 100, svg: svg(100, 100, `<path d="M50 0 C52 36 55 46 66 50 C55 54 52 64 50 100 C48 64 45 54 34 50 C45 46 48 36 50 0 Z"${FILL}/>`) },
  { id: "spark-duo", style: "y2k", name: ["Brilho duplo", "Twin sparkle", "Dubbele ster"], tags: "estrela par brilho", w: 100, h: 100, svg: svg(100, 100, `<path d="M40 10 C43 42 48 50 76 54 C48 58 43 66 40 98 C37 66 32 58 4 54 C32 50 37 42 40 10 Z"${FILL}/><path d="M80 4 C81 16 83 19 94 20 C83 21 81 24 80 36 C79 24 77 21 66 20 C77 19 79 16 80 4 Z"${FILL}/>`) },
  { id: "spark-8", style: "y2k", name: ["Estrela de 8", "8-point star", "8-puntige ster"], tags: "estrela bússola brilho", w: 100, h: 100, svg: svg(100, 100, `<path d="${starPath(50, 50, 48, 7, 8, 0.0)}"${FILL}/><path d="${starPath(50, 50, 26, 6, 4, 45)}"${FILL}/>`) },
  { id: "spark-wide", style: "y2k", name: ["Brilho largo", "Wide sparkle", "Brede ster"], tags: "estrela horizontal lente", w: 160, h: 70, svg: svg(160, 70, `<path d="M80 2 C84 26 92 32 158 35 C92 38 84 44 80 68 C76 44 68 38 2 35 C68 32 76 26 80 2 Z"${FILL}/><path d="M36 22 C37 30 40 33 50 35 C40 37 37 40 36 48 C35 40 32 37 22 35 C32 33 35 30 36 22 Z"${FILL}/><path d="M124 22 C125 30 128 33 138 35 C128 37 125 40 124 48 C123 40 120 37 110 35 C120 33 123 30 124 22 Z"${FILL}/>`) },
  { id: "scallop", style: "y2k", name: ["Selo ondulado", "Wavy seal", "Golvend zegel"], tags: "selo badge flor biscoito", w: 100, h: 100, svg: svg(100, 100, `<path d="${wavyPath(50, 50, 42, 5, 12)}"${FILL}/>`) },
  { id: "spiky-seal", style: "y2k", name: ["Selo espinhoso", "Spiky seal", "Stekelig zegel"], tags: "estouro explosão oferta", w: 100, h: 100, svg: svg(100, 100, `<path d="${starPath(50, 50, 48, 38, 20, 0)}"${FILL}/>`) },
  { id: "gear-flower", style: "y2k", name: ["Flor engrenagem", "Gear flower", "Tandwielbloem"], tags: "selo flor engrenagem estrela", w: 100, h: 100, svg: svg(100, 100, `<path d="${wavyPath(50, 50, 42, 6, 10)}"${FILL}/><path d="${starPath(50, 50, 26, 11, 8, 0)}" fill="var(--xg-bg,#fff)" stroke="none"/>`) },
  { id: "soft-x", style: "y2k", name: ["Cruz macia", "Soft cross", "Zacht kruis"], tags: "x cruz blob", w: 100, h: 100, svg: svg(100, 100, `<rect x="36" y="4" width="28" height="92" rx="14" transform="rotate(45 50 50)"${FILL}/><rect x="36" y="4" width="28" height="92" rx="14" transform="rotate(-45 50 50)"${FILL}/>`) },
  { id: "clover", style: "y2k", name: ["Trevo", "Clover", "Klaver"], tags: "mais cruz flor quatro", w: 100, h: 100, svg: svg(100, 100, [[50, 26], [74, 50], [50, 74], [26, 50]].map(([x, y]) => C(x, y, 22, FILL)).join("") + C(50, 50, 8, ' fill="var(--xg-bg,#fff)" stroke="none"')) },
  { id: "eye-globe", style: "y2k", name: ["Olho globo", "Globe eye", "Globe-oog"], tags: "olho visão mundo", w: 160, h: 70, svg: svg(160, 70, `<path d="M4 35 Q80 -14 156 35 Q80 84 4 35 Z" stroke-width="3"/>` + C(80, 35, 20, FILL) + `<g stroke="var(--xg-bg,#fff)" stroke-width="1.5">${L(60, 35, 100, 35)}<ellipse cx="80" cy="35" rx="9" ry="20"/></g>` + L(4, 35, 50, 35, ' stroke-width="1.5"') + L(110, 35, 156, 35, ' stroke-width="1.5"')) },
  { id: "layers", style: "y2k", name: ["Camadas", "Layers", "Lagen"], tags: "pilha 3d impressão empilhado", w: 100, h: 100, svg: svg(100, 100, [0, 1, 2, 3].map((i) => `<path d="M22 ${20 + i * 18} L60 ${8 + i * 18} L82 ${20 + i * 18} L44 ${32 + i * 18} Z"${FILL} stroke="var(--xg-bg,#fff)" stroke-width="3" stroke-linejoin="round"/>`).reverse().join("")) },
  { id: "rings", style: "y2k", name: ["Anéis ligados", "Linked rings", "Verbonden ringen"], tags: "elo união casal", w: 120, h: 80, svg: svg(120, 80, `<ellipse cx="44" cy="40" rx="30" ry="34" transform="rotate(20 44 40)" stroke-width="7"/><ellipse cx="76" cy="40" rx="30" ry="34" transform="rotate(20 76 40)" stroke-width="7"/>`) },
  { id: "chain", style: "y2k", name: ["Corrente", "Chain", "Ketting"], tags: "elo link pílula", w: 180, h: 50, svg: svg(180, 50, R(4, 10, 92, 30, ' rx="15" stroke-width="4"') + R(84, 10, 92, 30, ' rx="15" stroke-width="4"')) },
  { id: "pinwheel", style: "y2k", name: ["Cata-vento", "Pinwheel", "Molentje"], tags: "espiral giro hélice", w: 100, h: 100, svg: svg(100, 100, Array.from({ length: 6 }, (_, i) => `<path d="M50 50 C58 40 72 34 92 38 C76 44 64 48 50 50 Z" transform="rotate(${i * 60} 50 50)"${FILL}/>`).join("")) },
  { id: "halftone", style: "y2k", name: ["Meio-tom", "Halftone", "Rasterpunt"], tags: "pontos círculo degradê", w: 100, h: 100, svg: svg(100, 100, [[0, 1, 5], [12, 8, 4], [24, 14, 3.2], [36, 20, 2.4], [46, 26, 1.6]].map(([r, n, d]) => (r === 0 ? C(50, 50, d, FILL) : Array.from({ length: n }, (_, i) => { const [x, y] = polar(50, 50, r, (i * 360) / n); return C(x, y, d, FILL); }).join(""))).join("")) },
  { id: "tunnel", style: "y2k", name: ["Túnel", "Tunnel", "Tunnel"], tags: "portal profundidade círculos", w: 100, h: 100, svg: svg(100, 100, Array.from({ length: 9 }, (_, i) => C(50, 50 + i * 4.5, 46 - i * 5)).join(""), MONO, 1.5) },
  { id: "star-coin", style: "y2k", name: ["Moeda estrela", "Star coin", "Stermunt"], tags: "círculo estrela recorte", w: 100, h: 100, svg: svg(100, 100, `<path fill-rule="evenodd" d="M50 4 a46 46 0 1 0 0.01 0 Z ${starPath(50, 50, 34, 6, 4, 0, true)}"${FILL}/>`) },
  { id: "refresh", style: "y2k", name: ["Recomeçar", "Refresh", "Vernieuwen"], tags: "seta circular repetir ciclo", w: 100, h: 100, svg: svg(100, 100, `<path d="M78 30 A36 36 0 1 1 50 14" stroke-width="7"/><path d="M42 2 L58 14 L42 26 Z"${FILL}/>`) },
  { id: "pill-bars", style: "y2k", name: ["Barras pílula", "Pill bars", "Pilbalken"], tags: "linhas velocidade arredondado", w: 160, h: 70, svg: svg(160, 70, R(20, 6, 136, 14, ' rx="7"' + FILL) + R(4, 28, 120, 14, ' rx="7"' + FILL) + R(40, 50, 100, 14, ' rx="7"' + FILL)) },
  { id: "slant-bars", style: "y2k", name: ["Barras inclinadas", "Slanted bars", "Schuine balken"], tags: "velocidade movimento diagonal", w: 120, h: 70, svg: svg(120, 70, [0, 1, 2].map((i) => `<rect x="${8 + i * 34}" y="18" width="20" height="56" rx="10" transform="rotate(-50 ${18 + i * 34} 46)"${FILL}/>`).join("")) },
  { id: "block-x", style: "y2k", name: ["X de blocos", "Block X", "Blok-X"], tags: "pixel cantoneira moldura", w: 100, h: 100, svg: svg(100, 100, `<path d="M8 8 H36 V22 H22 V36 H8 Z M92 8 V36 H78 V22 H64 V8 Z M92 92 H64 V78 H78 V64 H92 Z M8 92 V64 H22 V78 H36 V92 Z"${FILL}/>` + R(36, 36, 28, 28, ' transform="rotate(45 50 50)"' + FILL)) },
  { id: "diamond-pair", style: "y2k", name: ["Par de losangos", "Diamond pair", "Ruitenpaar"], tags: "losango empilhado peças", w: 100, h: 110, svg: svg(100, 110, `<rect x="22" y="6" width="56" height="56" rx="12" transform="rotate(45 50 34)"${FILL}/><rect x="22" y="48" width="56" height="56" rx="12" transform="rotate(45 50 76)" fill="none" stroke-width="6"/>`) },
  { id: "warp-globe", style: "y2k", name: ["Globo quádruplo", "Quad globe", "Viervoudige globe"], tags: "grade esferas rede", w: 100, h: 100, svg: svg(100, 100, [[30, 30], [70, 30], [30, 70], [70, 70]].map(([x, y]) => C(x, y, 20) + `<ellipse cx="${x}" cy="${y}" rx="8" ry="20"/>` + L(x - 20, y, x + 20, y)).join(""), MONO, 2.5) },
  { id: "rotor", style: "y2k", name: ["Rotor", "Rotor", "Rotor"], tags: "flor recorte quatro círculo", w: 100, h: 100, svg: svg(100, 100, C(50, 50, 46, FILL) + [[50, 18], [82, 50], [50, 82], [18, 50]].map(([x, y]) => C(x, y, 12, ' fill="var(--xg-bg,#fff)" stroke="none"')).join("") + C(50, 50, 10, ' fill="var(--xg-bg,#fff)" stroke="none"')) },

  /* ══════════ HI-FI · PICTOGRAMAS ══════════ */
  { id: "hf-knob", style: "hifi", name: ["Botão giratório", "Rotary knob", "Draaiknop"], tags: "volume botão rádio", w: 100, h: 100, svg: svg(100, 100, C(50, 50, 44, FILL) + `<g stroke="var(--xg-bg,#fff)" stroke-width="4">${L(50, 50, 50, 18)}${L(50, 50, 78, 66)}${L(50, 50, 22, 66)}</g>`) },
  { id: "hf-grille", style: "hifi", name: ["Grade de som", "Speaker grille", "Luidsprekerrooster"], tags: "linhas caixa alto-falante", w: 100, h: 100, svg: svg(100, 100, Array.from({ length: 13 }, (_, i) => R(10, 8 + i * 6.6, 80, 3.6, FILL)).join("")) },
  { id: "hf-record", style: "hifi", name: ["Disco", "Record", "Plaat"], tags: "vinil música toca-discos", w: 100, h: 100, svg: svg(100, 100, C(50, 50, 44, FILL) + C(50, 50, 6, ' fill="var(--xg-bg,#fff)" stroke="none"') + `<g stroke="var(--xg-bg,#fff)" stroke-width="2">${L(50, 12, 50, 20)}${L(86, 50, 78, 50)}</g>`) },
  { id: "hf-vinyl", style: "hifi", name: ["Vinil com selo", "Labelled vinyl", "Plaat met label"], tags: "disco laranja acento", w: 100, h: 100, svg: svg(100, 100, C(50, 50, 44, FILL) + C(50, 50, 16, ACC)) },
  { id: "hf-arm", style: "hifi", name: ["Braço do toca-discos", "Tonearm", "Toonarm"], tags: "agulha braço", w: 100, h: 100, svg: svg(100, 100, C(70, 34, 16, FILL) + C(70, 34, 4, ' fill="var(--xg-bg,#fff)" stroke="none"') + L(70, 34, 18, 84, ' stroke-width="3"') + L(10, 84, 26, 84, ' stroke-width="3"')) },
  { id: "hf-speaker", style: "hifi", name: ["Caixa dupla", "Twin speaker", "Dubbele box"], tags: "caixa alto-falante painel", w: 120, h: 70, svg: svg(120, 70, `<path fill-rule="evenodd" d="M4 6 H116 V64 H4 Z M36 18 a17 17 0 1 0 0.01 0 Z M76 22 H104 V48 H76 Z"${FILL}/>`) },
  { id: "hf-dots", style: "hifi", name: ["Pontos de nível", "Level dots", "Niveaupunten"], tags: "led indicador acento", w: 40, h: 120, svg: svg(40, 120, C(20, 14, 9, FILL) + C(20, 42, 9, FILL) + C(20, 70, 9, FILL) + C(20, 98, 9, ACC)) },
  { id: "hf-row", style: "hifi", name: ["Linha de LEDs", "LED row", "Ledrij"], tags: "pontos indicador acento", w: 120, h: 40, svg: svg(120, 40, C(18, 20, 9, ACC) + C(48, 20, 9, FILL) + C(78, 20, 9, FILL)) },
  { id: "hf-dial", style: "hifi", name: ["Mostrador", "Dial", "Wijzerplaat"], tags: "ponteiro relógio medidor", w: 100, h: 100, svg: svg(100, 100, C(50, 50, 44, FILL) + L(50, 50, 74, 22, ' stroke="var(--xg-bg,#fff)" stroke-width="3"')) },
  { id: "hf-tape", style: "hifi", name: ["Fita", "Tape", "Tape"], tags: "cassete gravação rolos", w: 120, h: 80, svg: svg(120, 80, `<path fill-rule="evenodd" d="M4 4 H116 V76 H4 Z M38 22 a16 16 0 1 0 0.01 0 Z M84 22 a16 16 0 1 0 0.01 0 Z M28 60 H92 V68 H28 Z"${FILL}/>` + C(38, 38, 5, FILL) + C(84, 38, 5, FILL)) },
  { id: "hf-reels", style: "hifi", name: ["Dois rolos", "Twin reels", "Twee spoelen"], tags: "rolo fita óculos", w: 120, h: 60, svg: svg(120, 60, C(28, 30, 24, FILL) + C(92, 30, 24, FILL) + L(52, 30, 68, 30, ' stroke-width="4"') + C(28, 30, 7, ' fill="var(--xg-bg,#fff)" stroke="none"') + C(92, 30, 7, ' fill="var(--xg-bg,#fff)" stroke="none"')) },
  { id: "hf-dotgrid", style: "hifi", name: ["Grade de furos", "Hole grid", "Gatenraster"], tags: "alto-falante pontos furos", w: 100, h: 100, svg: svg(100, 100, Array.from({ length: 81 }, (_, k) => C(14 + (k % 9) * 9, 14 + Math.floor(k / 9) * 9, 2.2, FILL)).join("")) },
  { id: "hf-radio", style: "hifi", name: ["Rádio", "Radio", "Radio"], tags: "painel sintonia aparelho", w: 140, h: 80, svg: svg(140, 80, `<path fill-rule="evenodd" d="M4 4 H136 V76 H4 Z M16 16 H124 V34 H16 Z M30 52 a7 7 0 1 0 0.01 0 Z M60 52 a7 7 0 1 0 0.01 0 Z"${FILL}/>` + L(30, 20, 30, 30, ' stroke="var(--xg-accent,#FF4D1F)" stroke-width="3"')) },
  { id: "hf-toggle", style: "hifi", name: ["Chave dupla", "Toggle pair", "Schakelaarpaar"], tags: "liga desliga botão", w: 100, h: 50, svg: svg(100, 50, R(4, 4, 42, 42, FILL) + R(54, 4, 42, 42, ' stroke-width="3"')) },
  { id: "hf-lever", style: "hifi", name: ["Alavanca", "Lever", "Hendel"], tags: "joystick termômetro haste", w: 60, h: 120, svg: svg(60, 120, R(24, 6, 12, 80, ' rx="6"' + FILL) + C(30, 94, 22, FILL)) },
  { id: "hf-reel", style: "hifi", name: ["Carretel", "Reel", "Spoel"], tags: "rolo fita filme", w: 100, h: 100, svg: svg(100, 100, `<path fill-rule="evenodd" d="M50 4 a46 46 0 1 0 0.01 0 Z M50 14 a36 36 0 1 0 0.01 0 Z"${FILL}/>` + C(50, 50, 10, FILL) + [0, 120, 240].map((a) => { const [x, y] = polar(50, 50, 30, a - 90); return L(50, 50, x, y, ' stroke-width="8"'); }).join("")) },
  { id: "hf-meter", style: "hifi", name: ["Medidor de faixa", "Track meter", "Spoormeter"], tags: "barra pílula pontos", w: 140, h: 40, svg: svg(140, 40, R(4, 6, 132, 28, ' rx="14" stroke-width="3"') + [26, 50, 74, 98, 120].map((x) => C(x - 4, 20, 7, FILL)).join("")) },
  { id: "hf-slider", style: "hifi", name: ["Fader", "Fader", "Fader"], tags: "deslizar volume mixer", w: 140, h: 30, svg: svg(140, 30, L(4, 15, 120, 15, ' stroke-width="4" stroke-dasharray="14 4"') + C(128, 15, 7, ACC)) },
  { id: "hf-half", style: "hifi", name: ["Dial meia-lua", "Half dial", "Halve wijzer"], tags: "sintonia círculo metade", w: 100, h: 100, svg: svg(100, 100, C(50, 50, 44, ' stroke-width="4"') + `<path d="M6 50 A44 44 0 0 0 94 50 Z"${FILL}/>` + C(50, 40, 14, FILL)) },
  { id: "hf-display", style: "hifi", name: ["Painel com visor", "Display panel", "Paneel met display"], tags: "tela aparelho botões", w: 140, h: 80, svg: svg(140, 80, R(4, 4, 132, 72, ' stroke-width="3"') + R(80, 14, 46, 22, FILL) + C(22, 56, 5, FILL) + C(40, 56, 5, FILL) + C(58, 56, 5, FILL) + R(80, 46, 46, 18, FILL)) },
  { id: "hf-vents", style: "hifi", name: ["Ventilação", "Vents", "Ventilatie"], tags: "linhas verticais grade", w: 100, h: 100, svg: svg(100, 100, Array.from({ length: 11 }, (_, i) => R(8 + i * 8, 8, 3.2, 84, FILL)).join("")) },
  { id: "hf-mic", style: "hifi", name: ["Microfone", "Microphone", "Microfoon"], tags: "voz podcast gravação", w: 80, h: 120, svg: svg(80, 120, R(22, 4, 36, 64, ' rx="18"' + FILL) + `<path d="M10 52 A30 30 0 0 0 70 52" stroke-width="4"/>` + L(40, 82, 40, 112, ' stroke-width="4"') + L(22, 112, 58, 112, ' stroke-width="4"') + C(40, 22, 5, ACC)) },

  /* ══════════ LOCKUPS ══════════ */
  { id: "lk-frame", style: "lockup", name: ["Nome em volta", "Name around a square", "Naam rondom"], tags: "logo quadrado moldura texto", w: 200, h: 200, svg: svg(200, 200, R(40, 40, 120, 120) + T(100, 30, 15, B("name", "Studio Name"), "middle", 700) + T(100, 182, 15, B("tagline", "Design Office"), "middle", 700) + T(0, 0, 15, B("product", "Visual"), "middle", 700, ' transform="translate(28 100) rotate(-90)"') + T(0, 0, 15, "Since " + B("year", "2026"), "middle", 700, ' transform="translate(172 100) rotate(90)"'), GROT, 2) },
  { id: "lk-grid-line", style: "lockup", name: ["Grade de letras", "Letter grid", "Letterraster"], tags: "monograma caixa mono", w: 340, h: 100, svg: svg(340, 100, R(2, 2, 96, 96, ' stroke-width="2"') + T(22, 40, 22, B("short.0.u", "X")) + T(66, 40, 22, B("short.1.u", "L")) + T(44, 64, 22, B("short.2.u", "I")) + T(22, 88, 22, B("short.3.u", "D")) + T(66, 88, 22, "/") + T(124, 34, 20, B("name.u", "XLIDE_STUDIO")) + T(124, 60, 20, B("tagline.h0.u", "SLIDES, IDEAS")) + T(124, 86, 20, B("tagline.h1.u", "AND SERVICES"))) },
  { id: "lk-grid-solid", style: "lockup", name: ["Grade cheia", "Solid letter grid", "Gevuld letterraster"], tags: "monograma bloco invertido", w: 340, h: 100, svg: svg(340, 100, R(0, 0, 100, 100, FILL) + `<g fill="var(--xg-bg,#fff)">${[`22,40,${B("short.0.u", "X")}`, `66,40,${B("short.1.u", "L")}`, `44,64,${B("short.2.u", "I")}`, `22,88,${B("short.3.u", "D")}`, "66,88,/"].map((v) => { const [x, y, c] = v.split(","); return `<text x="${x}" y="${y}" font-size="22" stroke="none">${c}</text>`; }).join("")}</g>` + T(124, 34, 20, B("name.u", "XLIDE_STUDIO")) + T(124, 60, 20, B("tagline.h0.u", "SLIDES, IDEAS")) + T(124, 86, 20, B("tagline.h1.u", "AND SERVICES"))) },
  { id: "lk-word-stack", style: "lockup", name: ["Sigla + nome", "Acronym + name", "Acroniem + naam"], tags: "wordmark sigla pilha", w: 420, h: 100, svg: svg(420, 100, T(0, 80, 92, B("short.u", "XLDS"), "start", 800, ' letter-spacing="-3"') + T(250, 36, 18, B("name", "Xlide"), "start", 700) + T(250, 60, 18, B("tagline.h0", "Design"), "start", 700) + T(250, 84, 18, B("tagline.h1", "Studio"), "start", 700), GROT) },
  { id: "lk-stairs", style: "lockup", name: ["Escada de letras", "Letter staircase", "Lettertrap"], tags: "monograma diagonal", w: 160, h: 160, svg: svg(160, 160, T(14, 46, 44, B("short.0.u", "X"), "start", 800) + T(64, 96, 44, B("short.1.u", "L"), "start", 800) + T(114, 146, 44, B("short.2.u", "S"), "start", 800), GROT) },
  { id: "lk-rotate", style: "lockup", name: ["Letras giradas", "Rotated letters", "Gedraaide letters"], tags: "vertical monograma rotação", w: 120, h: 240, svg: svg(120, 240, T(24, 62, 56, B("short.0.u", "X"), "start", 800) + T(0, 0, 56, B("short.1.u", "D"), "start", 800, ' transform="translate(84 130) rotate(-90)"') + T(0, 0, 56, B("short.2.u", "L"), "start", 800, ' transform="translate(84 182) rotate(-90)"') + T(0, 0, 56, B("short.3.u", "S"), "start", 800, ' transform="translate(84 236) rotate(-90)"'), GROT) },
  { id: "lk-dash", style: "lockup", name: ["Nome com travessão", "Dashed name", "Naam met streep"], tags: "assinatura tipográfica lista", w: 300, h: 110, svg: svg(300, 110, T(0, 28, 26, B("name", "Xlide Studio"), "start", 700) + T(0, 62, 26, "— " + B("tagline.h0", "Slides &"), "start", 700) + T(0, 96, 26, B("tagline.h1", "Ideas"), "start", 700), GROT) },
];

/* ══════════ KIT · PICTOGRAMAS (kit-icons.ts) ══════════ */
GRAPHICS.push(...KIT_ICONS.map((i): Graphic => ({ id: `kit-${i.id}`, style: "kit", name: i.name, tags: `${i.tags} ${i.kind === "solid" ? "cheio sólido" : "traço linha"} ícone kit`, w: 24, h: 24, svg: kitSvg(i) })));

/** Canvas element size for a graphic: keeps its ratio, longest side ≈ `max` px of the 1920×1080 page. */
export function graphicSize(g: Graphic, max = 480) {
  const k = max / Math.max(g.w, g.h);
  return { w: Math.round(g.w * k), h: Math.round(g.h * k) };
}

export const graphicName = (g: { name: [string, string, string] }, locale: string) => (locale.startsWith("pt") ? g.name[0] : locale === "nl" ? g.name[2] : g.name[1]);
