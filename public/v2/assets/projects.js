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
  /* Tudo é pasta: as pastas de culto (Avisos, Pregação…) viram pastas iguais às outras (id pf_<chave>, slideFolder = chave).
     Os arquivos de slides continuam com f.folder; a pasta pf_<chave> mostra os dela por esse campo. */
  PROJECTS.ensureFolders = () => {
    if (!window.FILES) return;
    const L = read(); let changed = false;
    FILES.FOLDERS.forEach(([k, n, d]) => {
      if (L.some((p) => p.slideFolder === k)) return;
      L.push({ id: "pf_" + k, name: n, desc: d, slideFolder: k, items: [], status: "ativo", updated: new Date().toISOString() }); changed = true;
    });
    if (changed) write(L);
  };
  /* arquivos de slides que estão numa pasta (pelas duas formas: f.folder da pasta de culto, ou item "file") */
  PROJECTS.files = (p, list) => (list || (window.FILES ? FILES.all() : [])).filter((f) => (p.slideFolder && f.folder === p.slideFolder) || p.items.some((x) => x.kind === "file" && x.id === f.id));
  PROJECTS.count = (p) => p.items.filter((x) => x.kind !== "file").length + PROJECTS.files(p).filter((f) => f.status === "ativo").length;
  PROJECTS.slideOf = (k) => read().find((p) => p.slideFolder === k) || null;
  window.PROJECTS = PROJECTS;
})();
