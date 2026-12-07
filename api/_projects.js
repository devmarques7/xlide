// Projetos (pastas de Meus arquivos): cada projeto junta boards, decks, músicas, programas, brand kit e links para clientes.
// A lista inteira mora em xlide_kv (key = "projects"), a mesma que o v2 sincroniza (public/v2/assets/projects.js).
import { hasSupabase, rest } from "./_supabase.js";

const KINDS = ["board", "deck", "song", "program", "brand", "share"];
const S = (props, required = []) => ({ type: "object", properties: props, required });
const itemSchema = S({ kind: { type: "string", enum: KINDS }, id: { type: "string" }, label: { type: "string", description: "Nome para mostrar (programas, brand kits e links)." }, note: { type: "string" } }, ["kind", "id"]);

async function load() {
  const r = await rest(`xlide_kv?select=value&key=eq.projects`);
  const v = r?.[0]?.value;
  return Array.isArray(v) ? v : [];
}
async function store(list) {
  await rest("xlide_kv", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ key: "projects", value: list }]) });
}
const slug = (s) => "pj_" + String(s || "projeto").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) + "_" + Math.random().toString(36).slice(2, 5);
const clean = (items) => (Array.isArray(items) ? items : []).filter((x) => x && KINDS.includes(x.kind) && x.id).map((x) => ({ kind: x.kind, id: String(x.id), ...(x.label ? { label: String(x.label) } : {}), ...(x.note ? { note: String(x.note) } : {}) }));

export const PROJECT_TOOLS = [
  { name: "list_projects", description: "Projetos de Meus arquivos (uma pasta por cliente, ministério ou série): nome, cliente, descrição, estado e os itens de cada um (boards, decks, músicas, programas, brand kit, links para clientes). Com loose: true também lista os boards e decks que ainda não estão em nenhum projeto.", inputSchema: S({ loose: { type: "boolean" }, include_archived: { type: "boolean" } }) },
  { name: "save_project", description: "Cria (sem project_id) ou muda um projeto de Meus arquivos: name, client, desc, status (ativo|arquivado); add [{kind, id, label?}] junta itens (kind: board, deck, song, program, brand, share); remove [{kind, id}] tira; items substitui a lista inteira. delete: true apaga o projeto (os arquivos continuam existindo).", inputSchema: S({ project_id: { type: "string" }, name: { type: "string" }, client: { type: "string" }, desc: { type: "string" }, status: { type: "string", enum: ["ativo", "arquivado"] }, add: { type: "array", items: itemSchema }, remove: { type: "array", items: itemSchema }, items: { type: "array", items: itemSchema }, delete: { type: "boolean" } }) },
];
const NAMES = new Set(PROJECT_TOOLS.map((t) => t.name));
export const isProjectTool = (n) => NAMES.has(n);

export async function callProjectTool(name, a = {}, origin = "") {
  if (!hasSupabase) throw new Error("Supabase não configurado.");
  const list = await load();
  const link = (p) => `${origin}/v2/arquivos.html?pasta=pj:${p.id}`;
  if (name === "list_projects") {
    const out = { projects: list.filter((p) => a.include_archived || p.status !== "arquivado").map((p) => ({ ...p, link: link(p) })) };
    if (a.loose) {
      const used = new Set(list.flatMap((p) => (p.items || []).map((x) => x.kind + ":" + x.id)));
      const boards = await rest("xlide_boards?select=id,title");
      const decks = await rest("xlide_decks?select=id,title,kind");
      out.loose = [...boards.map((b) => ({ kind: "board", id: b.id, title: b.title })), ...decks.map((d) => ({ kind: d.kind === "song" ? "song" : "deck", id: d.id, title: d.title }))].filter((x) => !used.has(x.kind + ":" + x.id));
    }
    return out;
  }
  if (name === "save_project") {
    let p = a.project_id ? list.find((x) => x.id === a.project_id) : null;
    if (a.project_id && !p) throw new Error("Projeto não encontrado: " + a.project_id);
    if (a.delete) {
      if (!p) throw new Error("Diga qual project_id apagar.");
      await store(list.filter((x) => x.id !== p.id));
      return { deleted: p.id };
    }
    if (!p) { if (!a.name) throw new Error("Projeto novo precisa de name."); p = { id: slug(a.name), name: a.name, items: [], status: "ativo" }; list.unshift(p); }
    for (const k of ["name", "client", "desc", "status"]) if (a[k] !== undefined) p[k] = a[k];
    if (a.items) p.items = clean(a.items);
    for (const it of clean(a.add)) if (!p.items.some((x) => x.kind === it.kind && x.id === it.id)) p.items.push(it);
    if (a.remove) { const rm = clean(a.remove).map((x) => x.kind + ":" + x.id); p.items = p.items.filter((x) => !rm.includes(x.kind + ":" + x.id)); }
    p.updated = new Date().toISOString();
    await store(list);
    return { ...p, link: link(p) };
  }
  throw new Error("Ferramenta desconhecida: " + name);
}
