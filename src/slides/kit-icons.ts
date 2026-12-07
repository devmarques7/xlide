/* Kit pictograms: one family of icons drawn on a 24 × 24 grid, for brand kits and presentations.
   Solid shapes for things and motion (people, products, power), a 1.8 line for interface and info
   (mobile, scan, cart, play, download). Pure data (no imports), so scripts can read it too. */

export interface KitIcon {
  id: string;
  name: [string, string, string];
  tags: string;
  /** solid = filled pictogram · stroke = line icon for UI and secondary info */
  kind: "solid" | "stroke";
  body: string;
}

const F = (d: string, extra = "") => `<path d="${d}" fill="currentColor" stroke="none"${extra}/>`;
const FE = (d: string) => `<path d="${d}" fill="currentColor" stroke="none" fill-rule="evenodd"/>`;
const S = (d: string, w = 1.8) => `<path d="${d}" stroke-width="${w}"/>`;
const DOT = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const RING = (x: number, y: number, r: number, w = 1.8) => `<circle cx="${x}" cy="${y}" r="${r}" stroke-width="${w}"/>`;
const hole = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

/** Full svg for one icon (currentColor, scales to its box). */
export const kitSvg = (i: KitIcon) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="display:block;overflow:visible">${i.body}</svg>`;

export const KIT_ICONS: KitIcon[] = [
  /* ── motion ── */
  { id: "run", kind: "solid", name: ["Correr", "Run", "Rennen"], tags: "corrida atleta movimento", body: DOT(15.6, 3.9, 2.3) + S("M13.6 7.6 10.6 13M13.4 8.2l-3.6.9-2.3 2.4M13.6 8.2l2.6 2.6 2.6-.9M10.6 13l3.4 2.5-1.1 5M10.6 13l-2.5 3.5-3.7.4", 2.7) },
  { id: "sprint", kind: "solid", name: ["Arrancada", "Accelerate", "Versnellen"], tags: "largada sprint velocidade", body: DOT(18, 6.2, 2.2) + S("M15.6 9 9.4 11.8M15.4 9.6l1.8 3.5 2 3.4M15 9.6l-3.3-2M9.4 11.8l3.1 3.5-1.4 4.2M9.4 11.8l-3.5 3.1-3.3.9", 2.6) },
  { id: "speed", kind: "solid", name: ["Velocidade", "Speed", "Snelheid"], tags: "asa rapidez vento", body: F("M2.5 16.5c6-.3 11-3.2 15-8.8L21.5 4c-.6 3.6-2.5 6.6-5.3 8.6l3.3-.3c-2.3 2.2-5.4 3.5-8.7 3.9l2.5.6c-3.4 1.6-7.4 1.6-10.8-.3z") + S("M2.5 20h9", 1.6) },
  { id: "forward", kind: "solid", name: ["Avançar", "Forward", "Vooruit"], tags: "seta próximo direção", body: F("M6.5 3.5h5.4L20 12l-8.1 8.5H6.5L14.6 12z") },
  { id: "athlete", kind: "solid", name: ["Atleta", "Athlete", "Atleet"], tags: "pessoa vitória braços", body: DOT(12, 4.2, 2.4) + S("M12 8.2v6.2M12 9.6 7.6 5.8M12 9.6l4.4-3.8M12 14.4l-2.6 6.3M12 14.4l2.6 6.3", 2.8) },
  { id: "training", kind: "solid", name: ["Treino", "Training", "Training"], tags: "halter força academia", body: F("M2.5 9.5h2v5h-2zM19.5 9.5h2v5h-2z") + `<rect x="5" y="6.5" width="3.2" height="11" rx="1" fill="currentColor" stroke="none"/><rect x="15.8" y="6.5" width="3.2" height="11" rx="1" fill="currentColor" stroke="none"/>` + F("M8.2 10.8h7.6v2.4H8.2z") },
  { id: "endurance", kind: "solid", name: ["Resistência", "Endurance", "Uithouding"], tags: "montanha subida trilha", body: F("M1.5 20 8.6 8.5l3.6 5.6 2.9-4L22.5 20z") + F("M8.6 8.5l1.9 3-1.2-.6-.9 1.3-.9-1.1-1 .6z", ' fill="var(--xg-bg,#111)"') },
  { id: "power", kind: "solid", name: ["Potência", "Power", "Kracht"], tags: "raio energia", body: F("M14 1.8 4.8 13.6h6.3l-1.6 8.6 9.7-12.6h-6.6z") },
  { id: "focus", kind: "stroke", name: ["Foco", "Focus", "Focus"], tags: "alvo mira precisão", body: RING(12, 12, 8) + RING(12, 12, 3.6) + DOT(12, 12, 1.4) + S("M12 1.8v3.2M12 19v3.2M1.8 12H5M19 12h3.2") },
  { id: "performance", kind: "stroke", name: ["Performance", "Performance", "Prestatie"], tags: "cronômetro tempo", body: RING(12, 13.6, 7.6, 2) + F("M10 2.2h4v2.2h-4z") + S("M12 4.4V6M18 7.4l1.6-1.6M12 13.6l3.2-3.2", 2) + DOT(12, 13.6, 1.3) },
  /* ── product / 3D ── */
  { id: "sneaker", kind: "solid", name: ["Tênis", "Footwear", "Schoen"], tags: "calçado produto sapato", body: F("M2 17.2v-3.6c0-.7.5-1.2 1.2-1.2h2.4l1.9-3.6 2.4 1.2 2.1 2.4h2.6c2.1 0 4.1.6 5.8 1.7l1.4 1c.4.3.7.7.7 1.2v.9z") + S("M2 19.6h20", 1.6) },
  { id: "sole", kind: "solid", name: ["Sola", "Traction", "Zool"], tags: "tração cravos solado", body: FE("M8 2.5c3.2 0 5.2 3 5.2 7.4 0 4.7-1.7 11.6-5.4 11.6S2.8 17 2.8 12.2 4.6 2.5 8 2.5z" + hole(6.6, 7, 1.1) + hole(9.4, 7, 1.1) + hole(6.4, 10.6, 1.1) + hole(9.6, 10.6, 1.1) + hole(7.4, 16.8, 1.1)) + S("M16 6h5M16 10h5M16 14h3.5", 1.8) },
  { id: "lattice", kind: "stroke", name: ["Treliça 3D", "3D lattice", "3D-rooster"], tags: "malha favo estrutura impressão", body: S("M12 2.5 20.2 7.2v9.6L12 21.5l-8.2-4.7V7.2zM12 2.5V12m8.2-4.8L12 12m-8.2-4.8L12 12m0 0v9.5m8.2-4.7L12 12m-8.2 4.8L12 12", 1.6) + DOT(12, 12, 1.6) },
  { id: "print3d", kind: "solid", name: ["Impressão 3D", "3D print", "3D-print"], tags: "camadas bico fabricação", body: F("M8.5 2.5h7v3.8l-2.3 3.2h-2.4L8.5 6.3z") + DOT(12, 11.2, 1) + S("M5 14.5h14M5 17.6h14M7 20.7h10", 2) },
  { id: "layers", kind: "solid", name: ["Camadas", "Layers", "Lagen"], tags: "camada por camada pilha", body: F("M12 2.8 21.5 8 12 13.2 2.5 8z") + S("M2.5 12.2 12 17.4l9.5-5.2M2.5 16.4 12 21.6l9.5-5.2", 1.9) },
  { id: "footscan", kind: "solid", name: ["Molde do pé", "Foot scan", "Voetscan"], tags: "sob medida escaneamento pé", body: F("M12 10c2.4 0 3.6 2.1 3.3 4.9-.4 3-1.3 6.1-3.6 6.1s-3-2.9-3.1-5.6C8.5 12.4 9.6 10 12 10z") + DOT(9.6, 7.3, 1.25) + DOT(11.9, 6, 1.15) + DOT(14, 6.5, 1.05) + DOT(15.6, 7.8, 0.95) + S("M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4", 1.6) },
  { id: "cushion", kind: "stroke", name: ["Amortecimento", "Cushion", "Demping"], tags: "ondas conforto impacto", body: S("M2.5 7.5c3.2-2.4 6.3 2.4 9.5 0s6.3-2.4 9.5 0M2.5 12c3.2-2.4 6.3 2.4 9.5 0s6.3-2.4 9.5 0M2.5 16.5c3.2-2.4 6.3 2.4 9.5 0s6.3-2.4 9.5 0", 2) },
  { id: "air", kind: "solid", name: ["Ar", "Air", "Lucht"], tags: "cápsula bolha leve", body: `<rect x="2.5" y="7" width="19" height="10" rx="5" stroke-width="1.9"/>` + `<rect x="5.5" y="9.6" width="9" height="4.8" rx="2.4" fill="currentColor" stroke="none"/>` + DOT(17.6, 12, 1.2) },
  { id: "recovery", kind: "stroke", name: ["Recuperação", "Recovery", "Herstel"], tags: "volta ciclo descanso", body: S("M19.2 12a7.2 7.2 0 1 1-2.1-5.1", 2.2) + F("M20.6 3.4v6.4h-6.4z") + DOT(12, 12, 1.8) },
  { id: "light", kind: "solid", name: ["Leveza", "Lightness", "Lichtheid"], tags: "pena leve", body: F("M20.5 3.5c-7.2.2-12.3 4.4-13.6 10.6l-.5 2.6 1.6.5 1-2.2c6.6-.9 10.9-5 11.5-11.5z") + S("M3.5 21 12.5 11", 1.7) },
  { id: "vent", kind: "solid", name: ["Ventilado", "Ventilated", "Geventileerd"], tags: "furos respiro malha", body: FE("M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" + [7.5, 12, 16.5].flatMap((y) => [7.5, 12, 16.5].map((x) => hole(x, y, 1.35))).join("")) },
  { id: "gauge", kind: "stroke", name: ["Dureza", "Hardness", "Hardheid"], tags: "shore medidor escala", body: S("M3.5 17.5a8.5 8.5 0 1 1 17 0", 2) + S("M12 17.5l4.2-6", 2.2) + DOT(12, 17.5, 1.8) + S("M5.6 11.4l1.3.9M12 6.5v1.6M18.4 11.4l-1.3.9", 1.6) },
  { id: "hanger", kind: "stroke", name: ["Vestiário", "Locker room", "Kleedkamer"], tags: "cabide roupa", body: S("M10 5.6a2 2 0 1 1 2 2v1.6L2.8 15.6c-.6.4-.3 1.4.4 1.4h17.6c.7 0 1-1 .4-1.4L12 9.2", 1.9) },
  { id: "recycle", kind: "stroke", name: ["Reciclável", "Recyclable", "Recyclebaar"], tags: "ciclo reuso sustentável", body: S("M5.2 13.5A7 7 0 0 1 16.4 6.6M18.8 10.5A7 7 0 0 1 7.6 17.4", 2) + F("M18.6 3.2 18 8.9l-5.3-2.3zM5.4 20.8 6 15.1l5.3 2.3z") },
  { id: "pin", kind: "solid", name: ["Local", "Location", "Locatie"], tags: "lugar cidade mapa", body: FE("M12 2.2a7.4 7.4 0 0 1 7.4 7.4c0 5.3-7.4 12.2-7.4 12.2S4.6 14.9 4.6 9.6A7.4 7.4 0 0 1 12 2.2z" + hole(12, 9.6, 2.7)) },
  { id: "number", kind: "stroke", name: ["Numerado", "Numbered", "Genummerd"], tags: "edição série número", body: S("M9.5 3.5 7.5 20.5M16.5 3.5l-2 17M4 9h16.5M3.5 15H20", 2.1) },
  /* ── people / values ── */
  { id: "community", kind: "solid", name: ["Comunidade", "Community", "Gemeenschap"], tags: "grupo clube pessoas", body: DOT(12, 6.8, 2.7) + DOT(5.4, 8.4, 2.1) + DOT(18.6, 8.4, 2.1) + F("M6.8 19.5v-1.8a5.2 5.2 0 0 1 10.4 0v1.8zM1.5 18.5V17a4 4 0 0 1 5.6-3.7 6.6 6.6 0 0 0-1.6 4.3v.9zM22.5 18.5V17a4 4 0 0 0-5.6-3.7 6.6 6.6 0 0 1 1.6 4.3v.9z") },
  { id: "global", kind: "stroke", name: ["Global", "Global", "Wereldwijd"], tags: "mundo globo internacional", body: RING(12, 12, 9.2, 1.6) + `<ellipse cx="12" cy="12" rx="4.2" ry="9.2" stroke-width="1.6"/>` + S("M2.8 12h18.4M4.2 7.4h15.6M4.2 16.6h15.6", 1.4) },
  { id: "passion", kind: "stroke", name: ["Paixão", "Passion", "Passie"], tags: "coração amor", body: S("M12 20.2s-8.3-4.8-8.3-10.6A4.5 4.5 0 0 1 12 7.1a4.5 4.5 0 0 1 8.3 2.5c0 5.8-8.3 10.6-8.3 10.6z", 1.9) },
  { id: "excellence", kind: "stroke", name: ["Excelência", "Excellence", "Uitmuntendheid"], tags: "estrela qualidade", body: S("M12 2.6l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8l-5.8 3.3 1.4-6.4-4.9-4.4 6.5-.7z", 1.8) },
  /* ── interface ── */
  { id: "mobile", kind: "stroke", name: ["Celular", "Mobile", "Mobiel"], tags: "telefone app digital", body: `<rect x="6.2" y="2.5" width="11.6" height="19" rx="2" stroke-width="1.8"/>` + S("M10.5 18.4h3") },
  { id: "scan", kind: "stroke", name: ["Escanear", "Scan", "Scannen"], tags: "qr código leitura", body: S("M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5") + F("M7 7h4v4H7zM13 7h4v4h-4zM7 13h4v4H7zM13 13h1.8v1.8H13zM15.2 15.2H17V17h-1.8z") },
  { id: "cart", kind: "stroke", name: ["Loja", "Shop", "Winkel"], tags: "carrinho comprar ecommerce", body: S("M2.5 4h2.8l2.4 11.2h10.8l2-7.6H6.6") + DOT(9.4, 19.2, 1.5) + DOT(17.6, 19.2, 1.5) },
  { id: "play", kind: "stroke", name: ["Mídia", "Media", "Media"], tags: "vídeo tocar reel", body: S("M7 4.2v15.6L19.6 12z", 1.9) },
  { id: "download", kind: "stroke", name: ["Baixar", "Download", "Downloaden"], tags: "arquivo salvar", body: S("M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4 16.5V20h16v-3.5") },
];

export const kitIcon = (id: string) => KIT_ICONS.find((i) => i.id === id);
