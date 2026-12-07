/* XLIDE v2 · Projetos em Meus arquivos: uma pasta por projeto (cliente, ministério, série) que junta tudo dele —
   boards (mapa + moodboard), decks, músicas, programas, brand kit e links para clientes.
   Mora inteiro no xlide_kv (chave "projects"); o cloud.js sincroniza (localStorage "xlide.v2.projects").
   O MCP lê e grava a mesma lista (list_projects, save_project). */
(function () {
  const KEY = "xlide.v2.projects";
  const KINDS = [["board", "Boards", "Mapa mental e moodboard"], ["deck", "Apresentações", "Decks e guias"], ["song", "Músicas", "Letras e trilhas"], ["program", "Programas", "Cultos e eventos"], ["brand", "Brand kit", "Identidade"], ["share", "Links para clientes", "O que o cliente vê"]];
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  const write = (L) => localStorage.setItem(KEY, JSON.stringify(L));
  const rid = () => "pj_" + Math.random().toString(36).slice(2, 9);

  const PROJECTS = {
    KEY, KINDS,
    list: (all = false) => read().filter((p) => all || p.status !== "arquivado"),
    get: (id) => read().find((p) => p.id === id) || null,
    save(p) {
      const L = read(); const i = L.findIndex((x) => x.id === p.id);
      const next = { items: [], status: "ativo", ...p, updated: new Date().toISOString() };
      if (i < 0) L.unshift(next); else L[i] = next;
      write(L); return next;
    },
    create(name, extra = {}) { return PROJECTS.save({ id: rid(), name: name || "Novo projeto", items: [], ...extra }); },
    remove(id) { write(read().filter((p) => p.id !== id)); },
    add(id, kind, ref) { const p = PROJECTS.get(id); if (!p || p.items.some((x) => x.kind === kind && x.id === ref)) return p; p.items.push({ kind, id: ref }); return PROJECTS.save(p); },
    drop(id, kind, ref) { const p = PROJECTS.get(id); if (!p) return null; p.items = p.items.filter((x) => !(x.kind === kind && x.id === ref)); return PROJECTS.save(p); },
    /* em qual projeto está um item (para "já está em …") */
    of(kind, ref) { return read().filter((p) => p.items.some((x) => x.kind === kind && x.id === ref)); },
    /* o que existe e ainda não tem projeto */
    loose() {
      const used = new Set(read().flatMap((p) => p.items.map((x) => x.kind + ":" + x.id)));
      const out = [];
      Object.keys((window.XL && XL.boards) || {}).forEach((id) => XL.boards[id].real && !used.has("board:" + id) && out.push({ kind: "board", id }));
      Object.keys((window.XL && XL.decks) || {}).forEach((id) => XL.decks[id].real && !used.has("deck:" + id) && out.push({ kind: "deck", id }));
      return out;
    },
  };
  window.PROJECTS = PROJECTS;
})();
