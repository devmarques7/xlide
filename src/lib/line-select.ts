/* Seleção por linhas dentro de um texto em edição (canvas) ou de uma caixa de texto (barra lateral):
     ⌘A            → todo o texto do container
     ⌘A, ← ou →    → só a linha onde estava o cursor (sem cursor: ← a primeira, → a última)
     depois ↑ / ↓  → soma a linha de cima / de baixo, uma por toque (segurar vai somando todas)
   No canvas as linhas são as que se veem (com a quebra automática); na caixa de texto, as do Enter.
   Qualquer outra tecla volta ao comportamento normal. */

type Pt = { node: Node; offset: number };
type Line = { start: Pt; end: Pt };
type State = { stage: "all" | "lines"; caret: number | null; lo: number; hi: number };
const states = new WeakMap<HTMLElement, State>();

const isArea = (el: HTMLElement): el is HTMLTextAreaElement => el.tagName === "TEXTAREA";

/** Linhas visuais de um contentEditable: agrupa os caracteres pela altura em que aparecem. */
function visualLines(root: HTMLElement): Line[] {
  const lines: Line[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let top = -Infinity;
  let cur: Line | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const len = n.textContent?.length ?? 0;
    for (let i = 0; i < len; i++) {
      r.setStart(n, i);
      r.setEnd(n, i + 1);
      const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
      const fresh = rect.height > 0 && rect.top > top + rect.height * 0.5;
      if (!cur || fresh) {
        cur = { start: { node: n, offset: i }, end: { node: n, offset: i + 1 } };
        lines.push(cur);
        if (rect.height > 0) top = rect.top;
      } else cur.end = { node: n, offset: i + 1 };
    }
  }
  return lines;
}

/** Linhas da caixa de texto: [início, fim] de cada linha do Enter. */
function areaLines(ta: HTMLTextAreaElement): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  for (const part of ta.value.split("\n")) {
    out.push([at, at + part.length]);
    at += part.length + 1;
  }
  return out;
}

/** Em que linha está o cursor (null se não há cursor, só uma seleção). */
function caretLine(el: HTMLElement): number | null {
  if (isArea(el)) {
    if (el.selectionStart !== el.selectionEnd) return null;
    const p = el.selectionStart;
    const i = areaLines(el).findIndex(([, b]) => p <= b);
    return i < 0 ? null : i;
  }
  const sel = getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !el.contains(sel.focusNode)) return null;
  const lines = visualLines(el);
  if (!lines.length) return null;
  const probe = document.createRange();
  for (let i = 0; i < lines.length; i++) {
    probe.setStart(lines[i].start.node, lines[i].start.offset);
    probe.setEnd(lines[i].end.node, lines[i].end.offset);
    if (probe.comparePoint(sel.focusNode!, sel.focusOffset) <= 0) return i;
  }
  return lines.length - 1;
}

function selectAll(el: HTMLElement) {
  if (isArea(el)) return el.setSelectionRange(0, el.value.length);
  const r = document.createRange();
  r.selectNodeContents(el);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(r);
}

/** Seleciona das linhas lo a hi; devolve quantas linhas o texto tem. */
function selectLines(el: HTMLElement, lo: number, hi: number): number {
  if (isArea(el)) {
    const lines = areaLines(el);
    if (!lines.length) return 0;
    el.setSelectionRange(lines[lo][0], lines[hi][1]);
    return lines.length;
  }
  const lines = visualLines(el);
  if (!lines.length) return 0;
  const r = document.createRange();
  r.setStart(lines[lo].start.node, lines[lo].start.offset);
  r.setEnd(lines[hi].end.node, lines[hi].end.offset);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
  // deixa a linha escolhida à vista (texto longo com rolagem)
  (lines[lo].start.node.parentElement ?? el).scrollIntoView?.({ block: "nearest" });
  return lines.length;
}

const countLines = (el: HTMLElement) => (isArea(el) ? areaLines(el).length : visualLines(el).length);

/** Chamar no onKeyDown do texto; devolve true quando a tecla foi usada (já com preventDefault). */
export function lineSelectKey(ev: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; preventDefault(): void; stopPropagation(): void }, el: HTMLElement): boolean {
  const { key } = ev;
  if (key === "Meta" || key === "Control" || key === "Shift" || key === "Alt") return false;
  const mod = ev.metaKey || ev.ctrlKey;
  const done = () => (ev.preventDefault(), ev.stopPropagation(), true);

  if (mod && !ev.shiftKey && !ev.altKey && key.toLowerCase() === "a") {
    const caret = caretLine(el);
    selectAll(el);
    states.set(el, { stage: "all", caret, lo: 0, hi: 0 });
    return done();
  }
  const st = states.get(el);
  if (!st) return false;

  if (st.stage === "all" && (key === "ArrowLeft" || key === "ArrowRight")) {
    const n = countLines(el);
    if (!n) return (states.delete(el), false);
    const i = Math.min(n - 1, st.caret ?? (key === "ArrowLeft" ? 0 : n - 1));
    selectLines(el, i, i);
    states.set(el, { stage: "lines", caret: st.caret, lo: i, hi: i });
    return done();
  }
  if (st.stage === "lines" && (key === "ArrowUp" || key === "ArrowDown")) {
    const n = countLines(el);
    const lo = key === "ArrowUp" ? Math.max(0, st.lo - 1) : st.lo;
    const hi = key === "ArrowDown" ? Math.min(n - 1, st.hi + 1) : st.hi;
    selectLines(el, lo, hi);
    states.set(el, { ...st, lo, hi });
    return done();
  }
  // qualquer outra tecla: volta ao normal (← → com linhas escolhidas só soltam a seleção, como de costume)
  states.delete(el);
  return false;
}

/** Clique ou saída do texto: esquece a sequência. */
export const resetLineSelect = (el: HTMLElement | null) => el && states.delete(el);
