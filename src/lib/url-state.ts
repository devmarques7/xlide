/* Onde a pessoa estava dentro da página (slide aberto, aba, visão do board) fica na URL ou na sessão,
   para que atualizar a página volte exatamente ao mesmo lugar. */

export const readParam = (k: string) => new URLSearchParams(location.search).get(k);

/** Troca um parâmetro da URL sem navegar (não entra no histórico nem redesenha a página). */
export function writeParam(k: string, v: string | null | undefined) {
  const u = new URL(location.href);
  if (v == null || v === "") u.searchParams.delete(k);
  else u.searchParams.set(k, v);
  if (u.href !== location.href) history.replaceState(history.state, "", u);
}

/** Valor guardado só nesta aba (sessionStorage), com fallback seguro. */
export function readSession<T>(k: string): T | null {
  try {
    const v = sessionStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Grava na sessão com um pequeno atraso (zoom e arrasto mudam muitas vezes por segundo). */
export function writeSession(k: string, v: unknown, delay = 300) {
  clearTimeout(timers.get(k));
  timers.set(
    k,
    setTimeout(() => {
      try {
        sessionStorage.setItem(k, JSON.stringify(v));
      } catch {
        /* ignore */
      }
    }, delay),
  );
}
