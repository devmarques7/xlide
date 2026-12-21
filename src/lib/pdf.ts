/** Page size of the PDF, the same as the slide frame on the print page. */
export const PDF_W = 1600;
export const PDF_H = 900;

/** Same-size placeholder for a photo that cannot be fetched, so one bad link never blanks the page. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * Swaps every remote photo for a data: URL already decoded in the page.
 * html-to-image otherwise fetches each photo again inside every capture, and
 * with many photos on a page (moodboards) the browser draws the snapshot
 * before they have decoded, so they come out blank. Returns an undo.
 */
async function inlineImages(imgs: HTMLImageElement[]) {
  const cache = new Map<string, Promise<string | null>>();
  const load = (url: string) => {
    if (!cache.has(url))
      cache.set(
        url,
        fetch(url, { mode: "cors", cache: "force-cache" })
          .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
          .then(toDataUrl)
          .catch(() => null),
      );
    return cache.get(url)!;
  };
  const undo: (() => void)[] = [];
  const queue = imgs.filter((img) => img.currentSrc && !img.currentSrc.startsWith("data:"));
  // A few at a time: a moodboard deck can hold dozens of photos.
  const worker = async () => {
    for (let img = queue.shift(); img; img = queue.shift()) {
      const old = img.getAttribute("src") ?? "";
      const oldSet = img.getAttribute("srcset");
      const data = await load(img.currentSrc);
      if (!data) continue;
      img.removeAttribute("srcset");
      img.src = data;
      await img.decode().catch(() => {});
      undo.push(() => {
        img.src = old;
        if (oldSet != null) img.setAttribute("srcset", oldSet);
      });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return () => undo.forEach((u) => u());
}

/**
 * Renders each page element to a JPEG and downloads one PDF at exactly
 * 1600×900 per page, so the size never depends on the browser's print settings.
 * Libraries load on demand: they are only needed here.
 */
export async function downloadPdf(pages: HTMLElement[], filename: string, onProgress?: (done: number, total: number) => void) {
  const [{ toJpeg }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  (document.activeElement as HTMLElement | null)?.blur?.();
  await document.fonts.ready;
  // Slide photos load lazily: fetch them all now, then leave out any that failed.
  const imgs = pages.flatMap((p) => [...p.querySelectorAll("img")]);
  imgs.forEach((img) => (img.loading = "eager"));
  await Promise.all(imgs.map((img) => img.decode().catch(() => {})));
  const restore = await inlineImages(imgs.filter((img) => img.complete && img.naturalWidth > 0));
  const broken = new Set(imgs.filter((img) => !img.complete || img.naturalWidth === 0));

  const opts = {
    width: PDF_W,
    height: PDF_H,
    pixelRatio: 2,
    quality: 0.9,
    imagePlaceholder: BLANK,
    // Empty photo pickers ("+") are for the screen only.
    filter: (n: HTMLElement) =>
      !broken.has(n as HTMLImageElement) && !(n.classList?.contains("xs-fill-img") && !n.querySelector("img")),
  };
  try {
    const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [PDF_W, PDF_H], hotfixes: ["px_scaling"], compress: true });
    for (let i = 0; i < pages.length; i++) {
      // A capture can miss photos and fonts the browser is still decoding inside the snapshot;
      // a warm-up pass on every page (not only the first) lets each one settle.
      await toJpeg(pages[i], opts);
      const img = await toJpeg(pages[i], opts);
      if (i > 0) pdf.addPage([PDF_W, PDF_H], "landscape");
      pdf.addImage(img, "JPEG", 0, 0, PDF_W, PDF_H);
      onProgress?.(i + 1, pages.length);
    }
    pdf.save(filename);
  } finally {
    restore();
  }
}
