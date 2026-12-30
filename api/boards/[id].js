import { boardStore, originOf } from "../_boards.js";
import { renderPreview } from "../_preview.js";
import { needRedis, noStore } from "../_redis.js";
import { actorFrom, guard } from "../_auth.js";
import { mergeComments, stripComments } from "../../shared/board.js";
import { guardRead, guardWrite } from "../_shares.js";

/** Cliente num link (/c/…), sem ser da equipe: não vê nem grava os comentários internos. */
const isGuest = async (req) => !!req.headers["x-xlide-share"] && !(await actorFrom(req.headers, req.query).catch(() => null));

export default async function handler(req, res) {
  noStore(res);
  if (needRedis(res, { supabaseOk: true })) return;
  const { id } = req.query;
  if (req.method === "GET" && req.query.preview) {
    // PNG of the map, moodboard or kanban (for AI tools and quick looks): only the team, with a session or an MCP key.
    if (!(await guard(req, res))) return;
    const b = await boardStore.get(id);
    if (!b) return res.status(404).json({ error: "not_found" });
    const view = ["map", "moodboard", "kanban"].includes(req.query.preview) ? req.query.preview : "map";
    const { png } = await renderPreview(b, view, originOf(req), Number(req.query.width) || 1600);
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "no-store");
    return res.end(png);
  }
  if (req.method === "GET") {
    // o board inteiro também é fechado: equipe com sessão/chave, ou convidado com link de edição (/c/…)
    if (!(await guardRead(req, res, id))) return;
    // ?since=<updatedAt>: the open board asks "changed?" every few seconds; answer 204 without the document.
    const since = Number(req.query.since);
    if (since > 0 && boardStore.stamp) {
      const at = await boardStore.stamp(id);
      if (at !== null && at <= since) return res.status(204).end();
    }
    const b = await boardStore.get(id);
    return b ? res.json((await isGuest(req)) ? stripComments(b) : b) : res.status(404).json({ error: "not_found" });
  }
  if (req.method === "DELETE" && !(await guard(req, res, "edit"))) return;
  // gravar: a equipe que edita, ou o cliente com link de edição (/c/…) só para os ids do link
  if (req.method === "PUT" && !(await guardWrite(req, res, "board", id))) return;
  if (req.method === "PUT") {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (!body || body.id !== id || !Array.isArray(body.nodes)) return res.status(400).json({ error: "invalid" });
    const clean = (await isGuest(req)) ? stripComments(body) : body;
    await boardStore.put(mergeComments(await boardStore.get(id), clean));
    return res.json({ ok: true });
  }
  if (req.method === "DELETE") {
    await boardStore.del(id);
    return res.json({ ok: true });
  }
  res.status(405).end();
}
