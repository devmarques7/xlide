import { useEffect, useState } from "react";
import { fetchPresentation, isBuiltin, loadPresentation, usePresentation } from "./store";
import type { Presentation } from "./types";

/** Loads a deck from this device or, failing that, from the XLIDE server. */
export function useRemoteDeck(id: string | undefined) {
  const local = usePresentation(id);
  const [remote, setRemote] = useState<Presentation | undefined>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    fetchPresentation(id).then((p) => {
      if (!alive) return;
      setRemote(p);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [id]);
  const deck = !local ? remote : !remote ? local : local.updatedAt >= remote.updatedAt ? local : remote;
  return { deck, loading: loading && !deck };
}

/** Deck do editor/apresentação: o deste navegador; se não estiver aqui (recarregou antes de sincronizar,
 *  armazenamento cheio, deck criado em outro aparelho ou pelo MCP), busca no servidor antes de dizer
 *  "não encontrada". */
export function useDeckOrFetch(id: string | undefined) {
  const deck = usePresentation(id);
  const [tried, setTried] = useState<string | undefined>();
  const missing = !deck && !!id && !isBuiltin(id);
  useEffect(() => {
    if (!missing || !id || tried === id) return;
    let alive = true;
    (async () => {
      for (const wait of [0, 1200, 3500]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        if (!alive) return;
        if (await loadPresentation(id)) break;
      }
      if (alive) setTried(id);
    })();
    return () => {
      alive = false;
    };
  }, [missing, id, tried]);
  // Já há cópia neste navegador: mostra-a logo e confere no servidor se há versão mais nova.
  useEffect(() => {
    if (!id || missing || isBuiltin(id)) return;
    void loadPresentation(id);
    // Com a página aberta, vai buscando o que mudou no servidor (MCP, outro aparelho), para a cópia
    // aberta não ficar velha nem gravar por cima.
    const t = setInterval(() => document.visibilityState === "visible" && void loadPresentation(id, { ifChanged: true }), 15000);
    const onFocus = () => void loadPresentation(id, { ifChanged: true });
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [id, missing]);
  return { deck, loading: missing && tried !== id };
}
