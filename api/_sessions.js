// Sessões de um projeto: os boards do mesmo projeto (Meus arquivos), na ordem da pasta.
// GET /api/x/sessions?board=<id> → { project, sessions: [{ id, title }] }. Usado pela barra "Sessões" do mapa.
import { hasSupabase, rest } from "./_supabase.js";

export default async function sessions(req, res) {
  const id = String(req.query.board || "");
  if (!hasSupabase || !/^[\w-]{3,40}$/.test(id)) return res.status(200).json({ sessions: [] });
  try {
    const r = await rest(`xlide_kv?select=value&key=eq.projects`);
    const list = Array.isArray(r?.[0]?.value) ? r[0].value : [];
    const p = list.find((x) => x.status !== "arquivado" && (x.items || []).some((it) => it.kind === "board" && it.id === id));
    const items = p ? p.items.filter((it) => it.kind === "board") : [];
    if (items.length < 2) return res.status(200).json({ sessions: [] });
    const ids = items.map((it) => it.id).join(",");
    const rows = await rest(`xlide_boards?select=id,title&id=in.(${ids})`);
    const title = Object.fromEntries((rows || []).map((b) => [b.id, b.title]));
    res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=300");
    return res.status(200).json({
      project: { id: p.id, name: p.name },
      sessions: items.filter((it) => title[it.id] !== undefined).map((it) => ({ id: it.id, title: it.label || title[it.id] })),
    });
  } catch {
    return res.status(200).json({ sessions: [] });
  }
}
