/* Camadas a partir de uma imagem, tudo no navegador (sem custo, sem chave):
   - recorte: separa o objeto principal do fundo (modelo de remoção de fundo, ~40 MB no 1.º uso, depois em cache)
   - texto: lê as linhas de texto da imagem (OCR) com posição, para virarem camadas de texto editáveis */

async function blobOf(src: string): Promise<Blob> {
  const res = await fetch(src, { mode: "cors" });
  if (!res.ok) throw new Error("image_fetch");
  return res.blob();
}

/** PNG/WebP com o fundo transparente, do mesmo tamanho da imagem original (encaixa por cima dela). */
export async function cutoutSubject(src: string, onProgress?: (p: number) => void): Promise<Blob> {
  const { removeBackground } = await import("@imgly/background-removal");
  return removeBackground(await blobOf(src), {
    output: { format: "image/png" },
    progress: (_key: string, cur: number, total: number) => onProgress?.(total ? cur / total : 0),
  });
}

export type OcrLine = { text: string; x: number; y: number; w: number; h: number; dark: boolean };

/** Linhas de texto da imagem, em px da imagem, e se a letra é escura (para a cor da camada). */
export async function readTextLines(src: string): Promise<{ lines: OcrLine[]; w: number; h: number }> {
  const blob = await blobOf(src);
  const bmp = await createImageBitmap(blob);
  const cv = document.createElement("canvas");
  cv.width = bmp.width;
  cv.height = bmp.height;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker(["por", "eng", "nld"]);
  try {
    const { data } = await worker.recognize(cv, {}, { blocks: true });
    const lines: OcrLine[] = [];
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines) {
          const text = l.text.trim();
          if (!text || l.confidence < 55) continue;
          const { x0, y0, x1, y1 } = l.bbox;
          lines.push({ text, x: x0, y: y0, w: x1 - x0, h: y1 - y0, dark: inkIsDark(g, x0, y0, x1 - x0, y1 - y0) });
        }
    return { lines, w: bmp.width, h: bmp.height };
  } finally {
    await worker.terminate();
    bmp.close();
  }
}

/** A letra é mais escura que o fundo? Compara os pixels mais escuros e mais claros da linha. */
function inkIsDark(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const d = g.getImageData(Math.max(0, x), Math.max(0, y), Math.max(1, w), Math.max(1, h)).data;
  const ls: number[] = [];
  for (let i = 0; i < d.length; i += 16) ls.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
  ls.sort((a, b) => a - b);
  const mid = ls[Math.floor(ls.length / 2)] ?? 128;
  // o fundo ocupa a maior parte: se a mediana (fundo) for clara, a letra é escura
  return mid > 128;
}
