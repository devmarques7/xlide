import { useSyncExternalStore } from "react";
import { samplePresentations } from "./samples";
import { SHIPPED_DECKS } from "./decks";
import { brandDeck, pitchDeck } from "./templates";
import type { Presentation } from "./types";
import { uid } from "./utils";
import { apiFetch } from "./supabase";

const KEY = "xlide.presentations";
type Listener = () => void;


/* Decks that ship with the app. They are always present unless the user
   deleted them on purpose, so an older tab rewriting the list cannot lose them. */
const DELETED_KEY = "xlide.deletedBuiltins";
const BUILTINS: Record<string, () => Presentation> = { ...SHIPPED_DECKS, p_pitch: pitchDeck, p_brand: brandDeck };
export const isBuiltin = (id: string) => id in BUILTINS;

function deletedBuiltins(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DELETED_KEY) || "[]");
  } catch {
    return [];
  }
}

function withBuiltins(list: Presentation[]) {
  const deleted = deletedBuiltins();
  // Newer shipped version replaces a copy nobody edited (edits get a newer date).
  list = list.map((p) => {
    const make = BUILTINS[p.id];
    if (!make) return p;
    const fresh = make();
    return p.updatedAt >= fresh.updatedAt ? p : { ...fresh, addedAt: Date.now() };
  });
  const missing = Object.keys(BUILTINS).filter((id) => !deleted.includes(id) && !list.some((p) => p.id === id));
  const now = Date.now();
  if (!missing.length) return list;
  return [...missing.map((id) => ({ ...BUILTINS[id](), addedAt: now })), ...list];
}

function read(): Presentation[] {
  let list: Presentation[] | null = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) list = JSON.parse(raw);
  } catch {
    /* ignore */
  }
  const full = withBuiltins(list ?? samplePresentations());
  if (full !== list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(full));
    } catch {
      /* ignore */
    }
  }
  return full;
}

// Loaded after BUILTINS above is defined.
let cache: Presentation[] = read();
const listeners = new Set<Listener>();

/** A shipped deck opened by link before it was added to this browser's list. */
export function builtinDeck(id: string) {
  return BUILTINS[id]?.();
}

/* Gravar no localStorage = JSON de TODOS os decks (MBs) de forma síncrona: feito a cada clique travava o editor.
   A memória (e a tela) atualizam na hora; o disco grava quando o navegador fica livre, e sempre antes de sair. */
let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Sem espaço (o navegador dá ~5 MB por site e os decks com imagens passam disso): grava os mais
    // recentes que couberem. Os outros continuam em memória e no servidor; sem isto nada ficava
    // gravado e cada visita começava do zero, à espera do servidor.
    const recent = [...cache].sort((a, b) => b.updatedAt - a.updatedAt);
    for (let n = Math.floor(recent.length * 0.75); n > 0; n = Math.floor(n * 0.75)) {
      try {
        localStorage.setItem(KEY, JSON.stringify(recent.slice(0, n)));
        return;
      } catch {
        /* ainda não cabe: tenta com menos */
      }
    }
  }
}
function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(persist, { timeout: 2000 });
    else persist();
  }, 600);
}
window.addEventListener("pagehide", () => persistTimer && persist());
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && persistTimer && persist());

function write(next: Presentation[]) {
  cache = next;
  schedulePersist();
  listeners.forEach((l) => l());
}

function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// Keep tabs in sync.
window.addEventListener("storage", (e) => {
  if (e.key === KEY) {
    // outra aba gravou: junta por deck, ficando com o mais novo (não perde o que esta aba ainda vai gravar)
    const other = read();
    if (persistTimer) {
      const mine = new Map(cache.map((p) => [p.id, p]));
      cache = other.map((p) => {
        const m = mine.get(p.id);
        return m && m.updatedAt > p.updatedAt ? m : p;
      });
      for (const m of mine.values()) if (!cache.some((p) => p.id === m.id) && (m.addedAt ?? m.createdAt ?? 0) > Date.now() - 60_000) cache.push(m);
    } else cache = other;
    listeners.forEach((l) => l());
  }
});

export function usePresentations() {
  return useSyncExternalStore(subscribe, () => cache);
}

export function usePresentation(id: string | undefined) {
  const all = usePresentations();
  return all.find((p) => p.id === id);
}

/** Re-adds a shipped deck the user deleted, when they open its link again. */
export function restoreBuiltin(id: string) {
  const make = BUILTINS[id];
  if (!make || cache.some((p) => p.id === id)) return;
  try {
    localStorage.setItem(DELETED_KEY, JSON.stringify(deletedBuiltins().filter((x) => x !== id)));
  } catch {
    /* ignore */
  }
  write([{ ...make(), addedAt: Date.now() }, ...cache]);
}

export function getPresentation(id: string) {
  return cache.find((p) => p.id === id);
}

/* ───── server mirror (best effort, so phones can load shared decks) ───── */

const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Versão do servidor que este navegador viu por último, por deck. Vai em cada gravação: se o servidor
 *  já tiver uma versão mais nova (MCP, outro aparelho, outra pessoa), recusa (409) em vez de apagar o
 *  que foi feito lá, e este navegador passa a usar a versão do servidor. */
const serverVersion = new Map<string, number>();
const seen = (p: Presentation) => serverVersion.set(p.id, Math.max(serverVersion.get(p.id) ?? 0, p.updatedAt));
export const DECK_CONFLICT = "xlide:deck-conflict";
function takeServer(r: Presentation) {
  seen(r);
  write(cache.some((p) => p.id === r.id) ? cache.map((p) => (p.id === r.id ? r : p)) : [r, ...cache]);
  window.dispatchEvent(new CustomEvent(DECK_CONFLICT, { detail: { id: r.id } }));
}
function pushToServer(p: Presentation) {
  clearTimeout(pushTimers.get(p.id));
  pushTimers.set(
    p.id,
    setTimeout(async () => {
      const base = serverVersion.get(p.id);
      const cur = cache.find((x) => x.id === p.id) ?? p;
      try {
        const res = await apiFetch(`/api/presentations/${p.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...(base ? { "X-Base-Version": String(base) } : {}) },
          body: JSON.stringify(cur),
        });
        if (res.ok) serverVersion.set(p.id, cur.updatedAt);
        else if (res.status === 409) {
          const j = await res.json().catch(() => null);
          if (j?.deck?.id === p.id) takeServer(j.deck);
        }
      } catch {
        /* offline */
      }
    }, 500),
  );
}

/* Ao recarregar, o token salvo pode ter vencido (401) ou a rede ainda não voltou: tenta de novo,
   em vez de deixar o navegador só com a cópia local (que pode não ter o deck aberto). */
const SYNC_RETRY = [1500, 4000, 10000];
export async function syncFromServer(attempt = 0): Promise<void> {
  const retry = () => {
    if (attempt < SYNC_RETRY.length) setTimeout(() => void syncFromServer(attempt + 1), SYNC_RETRY[attempt]);
  };
  try {
    const res = await apiFetch("/api/presentations");
    if (!res.ok) return retry();
    const remote: Presentation[] = await res.json();
    const byId = new Map(cache.map((p) => [p.id, p]));
    let changed = false;
    for (const r of remote) {
      seen(r);
      const local = byId.get(r.id);
      if (!local || r.updatedAt > local.updatedAt) {
        byId.set(r.id, r);
        changed = true;
      }
    }
    if (changed) write([...byId.values()]);
    for (const p of cache) {
      const r = remote.find((x) => x.id === p.id);
      if (!r || p.updatedAt > r.updatedAt) pushToServer(p);
    }
  } catch {
    /* offline / static hosting */
    retry();
  }
}

/** Busca um deck no servidor e o põe na lista deste navegador (se faltar ou estiver mais velho). */
export async function loadPresentation(id: string): Promise<Presentation | undefined> {
  try {
    const res = await apiFetch(`/api/presentations/${id}`);
    if (!res.ok) return undefined;
    const r: Presentation = await res.json();
    if (!r || r.id !== id) return undefined;
    seen(r);
    const local = cache.find((p) => p.id === id);
    if (!local) write([r, ...cache]);
    else if (r.updatedAt > local.updatedAt) write(cache.map((p) => (p.id === id ? r : p)));
    return r;
  } catch {
    return undefined;
  }
}

export async function fetchPresentation(id: string): Promise<Presentation | undefined> {
  try {
    const res = await apiFetch(`/api/presentations/${id}`);
    if (res.ok) return await res.json();
  } catch {
    /* fall through */
  }
  return getPresentation(id) ?? builtinDeck(id);
}

/* ───── mutations ───── */

export function savePresentation(p: Presentation) {
  const next = { ...p, updatedAt: Date.now() };
  const exists = cache.some((x) => x.id === p.id);
  write(exists ? cache.map((x) => (x.id === p.id ? next : x)) : [next, ...cache]);
  pushToServer(next);
  return next;
}

export function updatePresentation(id: string, fn: (p: Presentation) => Presentation) {
  const p = getPresentation(id);
  if (p) savePresentation(fn(p));
}

export function deletePresentation(id: string) {
  if (isBuiltin(id)) {
    try {
      localStorage.setItem(DELETED_KEY, JSON.stringify([...new Set([...deletedBuiltins(), id])]));
    } catch {
      /* ignore */
    }
  }
  write(cache.filter((p) => p.id !== id));
  apiFetch(`/api/presentations/${id}`, { method: "DELETE" }).catch(() => {});
}

export function duplicatePresentation(id: string) {
  const p = getPresentation(id);
  if (!p) return;
  const copy: Presentation = structuredClone(p);
  copy.id = uid("p_");
  copy.createdAt = Date.now();
  if (typeof copy.title === "string") copy.title += " (copy)";
  else copy.title = Object.fromEntries(Object.entries(copy.title).map(([k, v]) => [k, `${v} (2)`]));
  return savePresentation(copy);
}
