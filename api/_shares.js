// Compartilhar projeto com o cliente: um link (/c/<id>) com decks, mapa mental e/ou moodboard de um board,
// permissão (ver, comentar, editar), validade, código opcional e lista opcional de e-mails.
// Quem abre entra com o Google; cada coisa que a pessoa faz vira evento (xlide_share_events) e o dono vê tudo em /shares/<id>.
// Rotas: /api/x/shares (equipe: criar, listar, mudar, insights) e /api/x/share (convidado: abrir, rastrear, comentar).
// MCP: SHARE_TOOLS / callShareTool (share_project, list_shares, update_share, share_insights).
import { authUser, boardStoreSb, currentActor, deckStore, hasSupabase, rest } from "./_supabase.js";
import { actorFrom, requireActor } from "./_auth.js";
import { originOf } from "./_boards.js";
import { stripComments } from "../shared/board.js";
import { randomBytes, randomInt } from "node:crypto";

const enc = encodeURIComponent;
const PERMS = ["view", "comment", "edit"];
const rid = (n = 10) => Array.from(randomBytes(n), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const code4 = () => String(randomInt(0, 10000)).padStart(4, "0");
const bodyOf = (req) => (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {});
const bearer = (req, b) => /^Bearer\s+(.+)$/i.exec(req.headers?.authorization || "")?.[1]?.trim() || b?.auth || "";
const titleOf = (t) => (typeof t === "string" ? t : t && (t.pt || t["pt-BR"] || t.en || Object.values(t)[0])) || "";

/* ───────────── dados ───────────── */
export async function getShare(id) {
  if (!id || !/^[a-z0-9_]{4,40}$/i.test(id)) return null;
  return (await rest(`xlide_shares?select=*&id=eq.${enc(id)}`))[0] || null;
}
export const shareState = (s) => (!s ? "not_found" : s.revoked_at ? "revoked" : s.expires_at && new Date(s.expires_at) <= new Date() ? "expired" : "active");
const linkOf = (origin, s) => `${origin}/c/${s.id}`;
const cleanEmails = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];
const daysToDate = (d) => (d === null || d === 0 || d === "never" ? null : new Date(Date.now() + Math.max(1, Math.min(365, Number(d) || 7)) * 86400_000).toISOString());

/** Os campos que o dono pode mandar (criar ou mudar). */
function fields(a, creating) {
  const row = {};
  if (a.title !== undefined) row.title = String(a.title || "").slice(0, 160);
  if (a.cover_image !== undefined) row.cover_image = /^(https:\/\/|\/)/.test(String(a.cover_image || "")) ? String(a.cover_image).slice(0, 1000) : null;
  if (a.cover_mode !== undefined) row.cover_mode = ["full", "side"].includes(a.cover_mode) ? a.cover_mode : "corner";
  if (a.client !== undefined) row.client = String(a.client || "").trim().slice(0, 80) || null;
  if (a.board_id !== undefined) row.board_id = a.board_id || null;
  if (a.deck_ids !== undefined) row.deck_ids = (Array.isArray(a.deck_ids) ? a.deck_ids : [a.deck_ids]).filter(Boolean).map(String).slice(0, 20);
  for (const k of ["show_deck", "show_map", "show_mood", "allow_reshare", "allow_download", "landscape_only", "tour"]) if (a[k] !== undefined) row[k] = !!a[k];
  if (a.access !== undefined) row.access = a.access === "code" ? "code" : "google";
  if (a.default_lang !== undefined) row.default_lang = ["pt", "en", "nl"].includes(a.default_lang) ? a.default_lang : null;
  if (a.permission !== undefined) { if (!PERMS.includes(a.permission)) throw new Error("permission: view, comment ou edit"); row.permission = a.permission; }
  if (a.days !== undefined) row.expires_at = daysToDate(a.days);
  else if (a.expires_at !== undefined) row.expires_at = a.expires_at || null;
  else if (creating) row.expires_at = daysToDate(7);
  if (a.code !== undefined) row.code = a.code === true ? code4() : a.code ? String(a.code).replace(/\s/g, "").slice(0, 12) : null;
  if (a.emails !== undefined) row.emails = cleanEmails(a.emails);
  if (a.revoked !== undefined) row.revoked_at = a.revoked ? new Date().toISOString() : null;
  return row;
}

export async function createShare(a, actorId) {
  const row = { id: "c" + rid(9), ...fields(a, true), created_by: actorId || null };
  if (!row.board_id && !(row.deck_ids || []).length) throw new Error("Escolha um board e/ou pelo menos um deck.");
  if (!row.title) {
    const b = row.board_id ? await boardStoreSb.get(row.board_id) : null;
    const d = !b && row.deck_ids?.[0] ? await deckStore.get(row.deck_ids[0]) : null;
    row.title = titleOf(b?.title) || titleOf(d?.title) || "Projeto";
  }
  if (row.show_deck === undefined) row.show_deck = (row.deck_ids || []).length > 0;
  await rest("xlide_shares", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([row]) });
  return getShare(row.id);
}
export async function updateShare(id, a) {
  const row = { ...fields(a, false), updated_at: new Date().toISOString() };
  await rest(`xlide_shares?id=eq.${enc(id)}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(row) });
  return getShare(id);
}

/** Lista com números rápidos (pessoas, última visita). */
export async function listShares({ board_id } = {}) {
  const rows = await rest(`xlide_shares?select=*${board_id ? `&board_id=eq.${enc(board_id)}` : ""}&order=created_at.desc&limit=200`);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id).join(",");
  const guests = await rest(`xlide_share_guests?select=share_id,email,last_seen&share_id=in.(${ids})`);
  const comments = await rest(`xlide_share_comments?select=share_id&share_id=in.(${ids})`);
  return rows.map((r) => {
    const g = guests.filter((x) => x.share_id === r.id);
    return { ...r, state: shareState(r), people: g.length, last_seen: g.map((x) => x.last_seen).sort().pop() || null, comments: comments.filter((c) => c.share_id === r.id).length };
  });
}

/* ───────────── insights ───────────── */
export async function shareInsights(id) {
  const s = await getShare(id);
  if (!s) throw new Error("Link não encontrado: " + id);
  const [guests, events, comments] = await Promise.all([
    rest(`xlide_share_guests?select=*&share_id=eq.${enc(id)}&order=first_seen.asc`),
    rest(`xlide_share_events?select=guest_id,session,kind,area,ref,label,ms,meta,at&share_id=eq.${enc(id)}&order=at.asc&limit=20000`),
    rest(`xlide_share_comments?select=*&share_id=eq.${enc(id)}&order=created_at.desc`),
  ]);
  const byGuest = new Map(guests.map((g) => [g.id, g]));
  const ms = (list) => list.reduce((n, e) => n + (e.ms || 0), 0);
  // nomes dos slides
  const decks = {};
  for (const did of s.deck_ids || []) {
    const d = await deckStore.get(did).catch(() => null);
    if (d) decks[did] = { title: titleOf(d.title), slides: (d.slides || []).map((x, i) => titleOf(x.title) || titleOf(x.eyebrow) || `Slide ${i + 1}`) };
  }
  const people = guests.map((g) => {
    const ev = events.filter((e) => e.guest_id === g.id);
    const time = ev.filter((e) => e.kind === "time");
    const views = ev.filter((e) => e.kind === "view");
    const seq = [];
    for (const e of views) if (!seq.includes(e.ref)) seq.push(e.ref);
    const sessions = new Set(ev.map((e) => e.session).filter(Boolean));
    return {
      id: g.id, email: g.email, name: g.name, avatar_url: g.avatar_url, first_seen: g.first_seen, last_seen: g.last_seen, visits: g.visits, sessions: sessions.size,
      invited_by: g.invited_by ? byGuest.get(g.invited_by)?.email || null : null,
      total_ms: ms(time), deck_ms: ms(time.filter((e) => e.area === "deck")), map_ms: ms(time.filter((e) => e.area === "map")), mood_ms: ms(time.filter((e) => e.area === "mood")),
      slides_seen: seq.filter((r) => r?.includes(":")).length,
      first_pages: seq.slice(0, 6).map((r) => labelOf(r, decks, views)),
      opened: [...new Set(ev.filter((e) => e.kind === "open").map((e) => `${e.area}: ${e.label || e.ref}`))].slice(0, 20),
      clicks: ev.filter((e) => e.kind === "click").length,
      comments: comments.filter((c) => c.guest_id === g.id).length,
      shared_link: ev.some((e) => e.kind === "reshare"),
    };
  });
  // slides: tempo total, média por pessoa, quem viu, ordem média de chegada
  const slideMap = new Map();
  for (const e of events.filter((x) => x.kind === "view" && x.area === "deck")) {
    const k = e.ref;
    const r = slideMap.get(k) || { ref: k, label: labelOf(k, decks, [e]), ms: 0, viewers: new Set(), views: 0 };
    r.ms += e.ms || 0; r.views++; if (e.guest_id) r.viewers.add(e.guest_id);
    slideMap.set(k, r);
  }
  const slides = [...slideMap.values()].map((r) => ({ ref: r.ref, label: r.label, ms: r.ms, views: r.views, viewers: r.viewers.size, avg_ms: r.viewers.size ? Math.round(r.ms / r.viewers.size) : 0 }));
  const avgAll = slides.length ? slides.reduce((n, x) => n + x.avg_ms, 0) / slides.length : 0;
  slides.forEach((x) => (x.slow = avgAll > 0 && x.avg_ms >= avgAll * 1.6 && x.avg_ms >= 8000));
  slides.sort((a, b) => order(a.ref, decks) - order(b.ref, decks));
  const count = (list, key) => { const m = new Map(); for (const e of list) { const k = key(e); if (k) m.set(k, (m.get(k) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([label, n]) => ({ label, n })); };
  const opened = count(events.filter((e) => e.kind === "open"), (e) => `${e.area}: ${e.label || e.ref}`);
  const clicks = count(events.filter((e) => e.kind === "click"), (e) => `${e.area}${e.ref && e.area === "deck" ? " · " + labelOf(e.ref, decks, []) : ""} → ${String(e.label || "").slice(0, 60) || "(área vazia)"}`);
  const areas = ["deck", "map", "mood"].map((a) => ({ area: a, ms: ms(events.filter((e) => e.kind === "time" && e.area === a)), opens: events.filter((e) => e.kind === "tab" && e.area === a).length }));
  const timeline = events.slice(-150).reverse().map((e) => ({ at: e.at, who: byGuest.get(e.guest_id)?.email || "?", kind: e.kind, area: e.area, label: e.area === "deck" && e.ref?.includes(":") ? labelOf(e.ref, decks, [e]) : e.label || e.ref, ms: e.ms }));
  return {
    share: { ...s, state: shareState(s) },
    totals: { people: guests.length, sessions: new Set(events.map((e) => e.session).filter(Boolean)).size, total_ms: ms(events.filter((e) => e.kind === "time")), comments: comments.length, reshared: guests.filter((g) => g.invited_by).length },
    areas, people, slides, slowest: [...slides].sort((a, b) => b.avg_ms - a.avg_ms).slice(0, 5), opened, clicks, comments, timeline,
  };
}
function labelOf(ref, decks, evs) {
  if (!ref) return "";
  const [did, n] = String(ref).split(":");
  const d = decks[did];
  if (d && n !== undefined) return `${Number(n) + 1} · ${d.slides[Number(n)] || "Slide"}`;
  return evs.find((e) => e.ref === ref)?.label || ref;
}
function order(ref, decks) {
  const [did, n] = String(ref).split(":");
  return Object.keys(decks).indexOf(did) * 1000 + Number(n || 0);
}

/* ───────────── convidado ───────────── */
const guestCache = new Map(); // token → { user, at }
async function guestUser(token) {
  if (!token) return null;
  const hit = guestCache.get(token);
  if (hit && Date.now() - hit.at < 60_000) return hit.user;
  const user = await authUser(token).catch(() => null);
  guestCache.set(token, { user, at: Date.now() });
  if (guestCache.size > 500) guestCache.delete(guestCache.keys().next().value);
  return user;
}
const isTeam = async (uid) => !!(await rest(`profiles?select=id&id=eq.${enc(uid)}`).catch(() => []))[0];

/** Confere link, código, login e e-mail. Devolve { share, user, guest, team } ou { error, status }. */
// access "code": o código basta para ver (visitante anônimo, guardado por um id do aparelho); comentar e editar pedem o Google.
const anonEmail = (v) => `visitante-${v}@codigo`;
const cleanVisitor = (v) => (/^[a-z0-9]{8,40}$/i.test(String(v || "")) ? String(v).toLowerCase() : "");
async function admit(id, code, token, { ref, register, visitor } = {}) {
  const s = await getShare(id);
  const st = shareState(s);
  if (st !== "active") return { error: st, status: st === "not_found" ? 404 : 410 };
  if (s.code && String(code || "").replace(/\s/g, "") !== s.code) return { error: "code", status: 401 };
  let user = await guestUser(token);
  let anon = false;
  if (!user) {
    const v = cleanVisitor(visitor);
    if (s.access !== "code" || (s.emails || []).length || !v) return { error: "login", status: 401 };
    user = { id: null, email: anonEmail(v), name: "Visitante (código)", avatar_url: null };
    anon = true;
  }
  const team = anon ? false : await isTeam(user.id);
  let guest = (await rest(`xlide_share_guests?select=*&share_id=eq.${enc(id)}&email=eq.${enc(user.email)}`))[0] || null;
  if (!guest && !team) {
    let inviter = null;
    if (ref && /^[0-9a-f-]{36}$/.test(ref)) inviter = (await rest(`xlide_share_guests?select=id&share_id=eq.${enc(id)}&id=eq.${enc(ref)}`))[0] || null;
    const listed = !(s.emails || []).length || s.emails.includes(user.email);
    if (!listed && !(s.allow_reshare && inviter)) return { error: "email", status: 403, email: user.email };
    if (!register) return { error: "login", status: 401 };
    const rows = await rest("xlide_share_guests", { method: "POST", headers: { Prefer: "return=representation,resolution=ignore-duplicates" }, body: JSON.stringify([{ share_id: id, email: user.email, name: user.name, avatar_url: user.avatar_url, user_id: user.id, invited_by: inviter?.id || null }]) });
    guest = rows?.[0] || (await rest(`xlide_share_guests?select=*&share_id=eq.${enc(id)}&email=eq.${enc(user.email)}`))[0];
  } else if (guest && register) {
    await rest(`xlide_share_guests?id=eq.${guest.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_seen: new Date().toISOString(), visits: (guest.visits || 0) + 1, name: guest.name || user.name, avatar_url: guest.avatar_url || user.avatar_url }) });
  }
  return { share: s, user, guest, team, anon };
}

function filterBoard(b, s) {
  if (!b) return null;
  if (s.permission === "edit") return b; // quem edita recebe o board inteiro (o app só mostra as abas liberadas)
  return { ...b, nodes: s.show_map ? b.nodes : (b.nodes || []).filter((n) => n.kind === "idea"), edges: s.show_map ? b.edges : [], mood: s.show_mood ? b.mood : { items: [] } };
}

async function guestRoute(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!hasSupabase) return res.status(503).json({ error: "supabase_off" });
  const b = req.method === "POST" ? bodyOf(req) : {};
  const id = String(req.query.id || b.id || "");
  const op = String(req.query.op || b.op || "meta");
  const token = bearer(req, b);
  if (op === "meta") {
    const s = await getShare(id);
    const st = shareState(s);
    if (st === "not_found") return res.status(404).json({ state: st });
    return res.json({ id: s.id, title: s.title, client: s.client || null, cover_image: s.cover_image || null, cover_mode: s.cover_mode || "corner", updated: s.updated_at || s.created_at || null, state: st, access: s.access === "code" ? "code" : "google", needs_code: !!s.code, code_len: s.code ? String(s.code).length : 0, permission: s.permission, show_deck: s.show_deck && (s.deck_ids || []).length > 0, show_map: !!(s.board_id && s.show_map), show_mood: !!(s.board_id && s.show_mood), expires_at: s.expires_at, restricted: (s.emails || []).length > 0 });
  }
  if (op === "check") {
    // 1ª etapa da entrada: só confere o código (sem registrar nada)
    const s = await getShare(id);
    if (shareState(s) !== "active") return res.status(410).json({ error: shareState(s) });
    if (s.code && String(b.code || "").replace(/\s/g, "") !== s.code) return res.status(401).json({ error: "code" });
    return res.json({ ok: true });
  }
  if (op === "intent") {
    const s = await getShare(id);
    if (shareState(s) !== "active") return res.status(410).json({ error: shareState(s) });
    if (s.code && String(b.code || "").replace(/\s/g, "") !== s.code) return res.status(401).json({ error: "code" });
    await rest("xlide_share_intents", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ share_id: id }]) });
    return res.json({ ok: true });
  }
  const adm = await admit(id, b.code ?? req.query.code, token, { ref: b.ref, register: op === "open", visitor: b.visitor });
  if (adm.error) return res.status(adm.status).json({ error: adm.error, email: adm.email });
  const { share: s, guest, team } = adm;
  const gid = guest?.id || null;
  if (op === "open") {
    // decks, board e comentários ao mesmo tempo (antes um depois do outro)
    const [deckList, rawBoard, comments] = await Promise.all([
      s.show_deck || s.permission === "edit" ? Promise.all((s.deck_ids || []).map((did) => deckStore.get(did).catch(() => null))) : [],
      s.board_id && (s.show_map || s.show_mood || s.permission === "edit") ? boardStoreSb.get(s.board_id).catch(() => null) : null,
      s.permission !== "view" ? rest(`xlide_share_comments?select=id,author_name,author_email,area,ref,label,body,created_at,resolved_at&share_id=eq.${enc(id)}&order=created_at.asc`) : [],
    ]);
    const decks = deckList.filter(Boolean);
    const board = rawBoard ? filterBoard(stripComments(rawBoard), s) : null; // comentários internos nunca saem no link
    return res.json({
      share: { id: s.id, title: s.title, permission: s.permission, show_deck: s.show_deck, show_map: s.show_map, show_mood: s.show_mood, allow_reshare: s.allow_reshare, allow_download: !!s.allow_download, landscape_only: !!s.landscape_only, default_lang: s.default_lang || null, tour: s.tour !== false, access: s.access === "code" ? "code" : "google", expires_at: s.expires_at, board_id: s.board_id, deck_ids: s.deck_ids },
      me: { email: adm.anon ? null : adm.user.email, name: adm.anon ? null : adm.user.name, guest_id: gid, team, anon: !!adm.anon },
      reshare_link: s.allow_reshare && gid ? `${originOf(req)}/c/${s.id}?de=${gid}` : null,
      decks, board, comments,
    });
  }
  if (op === "track") {
    if (!gid) return res.json({ ok: true, skipped: "team" }); // a equipe abrindo o próprio link não suja os números
    const evs = (Array.isArray(b.events) ? b.events : []).slice(0, 300).map((e) => ({
      share_id: id, guest_id: gid, session: String(e.session || "").slice(0, 40) || null, kind: String(e.kind || "").slice(0, 20), area: e.area ? String(e.area).slice(0, 10) : null,
      ref: e.ref ? String(e.ref).slice(0, 120) : null, label: e.label ? String(e.label).slice(0, 200) : null, ms: Number.isFinite(e.ms) ? Math.max(0, Math.min(3_600_000, Math.round(e.ms))) : null, meta: e.meta && typeof e.meta === "object" ? e.meta : null,
    })).filter((e) => e.kind);
    if (evs.length) await rest("xlide_share_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(evs) });
    await rest(`xlide_share_guests?id=eq.${gid}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_seen: new Date().toISOString() }) });
    return res.json({ ok: true, n: evs.length });
  }
  if (op === "comment") {
    if (s.permission === "view") return res.status(403).json({ error: "forbidden" });
    if (adm.anon) return res.status(401).json({ error: "login" }); // comentar pede o Google
    const text = String(b.body || "").trim().slice(0, 4000);
    if (!text) return res.status(400).json({ error: "empty" });
    const rows = await rest("xlide_share_comments", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify([{ share_id: id, guest_id: gid, author_email: adm.user.email, author_name: adm.user.name, area: b.area || null, ref: b.ref || null, label: b.label ? String(b.label).slice(0, 200) : null, body: text }]) });
    if (gid) await rest("xlide_share_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ share_id: id, guest_id: gid, kind: "comment", area: b.area || null, ref: b.ref || null, label: b.label || null }]) });
    return res.json(rows?.[0] || { ok: true });
  }
  if (op === "comments") {
    if (s.permission === "view") return res.json([]);
    return res.json(await rest(`xlide_share_comments?select=id,author_name,author_email,area,ref,label,body,created_at,resolved_at&share_id=eq.${enc(id)}&order=created_at.asc`));
  }
  res.status(400).json({ error: "op" });
}

/** Gravar deck/board pelo link (permissão editar): só os ids do link. Usado por /api/presentations/:id e /api/boards/:id. */
export async function shareCanWrite(req, kind, resId) {
  const id = req.headers["x-xlide-share"];
  if (!id || !hasSupabase) return false;
  const adm = await admit(String(id), req.headers["x-xlide-share-code"], bearer(req, null)).catch(() => ({ error: "x" }));
  if (adm.error || adm.anon || adm.share.permission !== "edit") return false;
  const ok = kind === "deck" ? (adm.share.deck_ids || []).includes(resId) : adm.share.board_id === resId;
  if (ok && adm.guest) rest("xlide_share_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ share_id: adm.share.id, guest_id: adm.guest.id, kind: "edit", area: kind === "deck" ? "deck" : "board", ref: resId }]) }).catch(() => {});
  return ok;
}
/** guard de leitura de um board: membro com sessão/chave, OU convidado com link de edição daquele board. */
export async function guardRead(req, res, resId) {
  if (!hasSupabase) return true;
  const id = req.headers["x-xlide-share"];
  if (id) {
    const adm = await admit(String(id), req.headers["x-xlide-share-code"], bearer(req, null)).catch(() => ({ error: "x" }));
    if (!adm.error && !adm.anon && adm.share.permission === "edit" && adm.share.board_id === resId) return true;
  }
  return !!(await requireActor(req, res));
}
/** guard de gravação: membro que edita OU convidado com link de edição para aquele id. */
export async function guardWrite(req, res, kind, resId) {
  if (!hasSupabase) return true;
  if (req.headers["x-xlide-share"]) {
    const a = await actorFrom(req.headers, req.query).catch(() => null);
    if (a?.canEdit) return true;
    if (await shareCanWrite(req, kind, resId)) return true;
    res.status(403).json({ error: "forbidden" });
    return false;
  }
  return !!(await requireActor(req, res, "edit"));
}

/* ───────────── equipe ───────────── */
async function ownerRoute(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!hasSupabase) return res.status(503).json({ error: "supabase_off" });
  const actor = await requireActor(req, res, "edit");
  if (!actor) return;
  const origin = originOf(req);
  const out = (s) => s && { ...s, state: shareState(s), link: linkOf(origin, s) };
  try {
    if (req.method === "GET") {
      if (req.query.id && req.query.insights) return res.json(await shareInsights(String(req.query.id)));
      if (req.query.id) return res.json(out(await getShare(String(req.query.id))));
      return res.json((await listShares({ board_id: req.query.board_id })).map(out));
    }
    const b = bodyOf(req);
    if (b.op === "create") return res.json(out(await createShare(b, actor.id)));
    if (b.op === "update") return res.json(out(await updateShare(String(b.id), b)));
    if (b.op === "delete") { await rest(`xlide_shares?id=eq.${enc(String(b.id))}`, { method: "DELETE" }); return res.json({ ok: true }); }
    if (b.op === "resolve_comment") { await rest(`xlide_share_comments?id=eq.${enc(String(b.comment_id))}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ resolved_at: b.undo ? null : new Date().toISOString() }) }); return res.json({ ok: true }); }
    return res.status(400).json({ error: "op" });
  } catch (e) {
    return res.status(400).json({ error: String(e?.message || e) });
  }
}

export const shareGuest = guestRoute;
export const shareOwner = ownerRoute;

/* ───────────── MCP ───────────── */
const S = (props, required = []) => ({ type: "object", properties: props, required });
const shareProps = {
  title: { type: "string", description: "Nome que o cliente vê (padrão: título do board)." },
  cover_image: { type: "string", description: "Imagem da capa do link (URL https, ex. uma foto de um slide). \"\" tira." },
  cover_mode: { type: "string", enum: ["corner", "side", "full"], description: "corner = a foto num canto da capa · side = a foto na coluna esquerda inteira (como a entrada do XLIDE) · full = a foto no fundo todo." },
  client: { type: "string", description: "Nome do cliente: aparece na capa do link (prévia no WhatsApp/e-mail) e na página de entrada, como \"Para <cliente>\"." },
  board_id: { type: "string", description: "Board do projeto (mapa mental + moodboard)." },
  deck_ids: { type: "array", items: { type: "string" }, description: "Decks que entram no link (ex. o brand guideline oficial)." },
  show_deck: { type: "boolean" }, show_map: { type: "boolean", description: "Mostrar o mapa mental do board." }, show_mood: { type: "boolean", description: "Mostrar o moodboard do board." },
  permission: { type: "string", enum: PERMS, description: "view = só ver · comment = ver e comentar · edit = editar os decks e o board do link." },
  days: { type: ["number", "string"], description: "Validade em dias (1–365). 0 ou \"never\" = sem prazo. Padrão 7." },
  code: { type: ["string", "boolean"], description: "Código de acesso: true gera 4 dígitos, texto define o código, \"\" tira o código." },
  emails: { type: "array", items: { type: "string" }, description: "Só estes e-mails entram (vazio = qualquer pessoa com o link, sempre com login Google)." },
  allow_reshare: { type: "boolean", description: "O cliente pode repassar: ganha um link próprio e quem entra por ele fica registrado como convidado dele." },
  allow_download: { type: "boolean", description: "O cliente pode baixar o PDF dos decks (na língua escolhida) e compartilhar o link pelo celular." },
  landscape_only: { type: "boolean", description: "Só na horizontal: o cliente vê os slides como foram feitos (página 16:9 do desktop, nunca o layout de celular). No celular em pé aparece um aviso para girar o telefone (com 'ver assim mesmo'). Use quando o deck não tem layout de celular ou quando ele deve ser visto exatamente como produzido." },
  default_lang: { type: "string", enum: ["pt", "en", "nl"], description: "Língua em que a apresentação abre para o cliente (ele ainda pode trocar). Sem ela: a língua do aparelho, se o deck tiver; senão a principal do deck." },
  access: { type: "string", enum: ["code", "google"], description: "Como o cliente entra: code = só o código (sem conta; para comentar ou perguntar ele entra com o Google na hora) · google = login com Google (e o código, se houver). Padrão: google. Com e-mails na lista, sempre Google." },
  tour: { type: "boolean", description: "Tutorial rápido na primeira vez que o cliente abre (botões e navegação; ele pode pular ou ir passo a passo). Padrão: true." },
};
export const SHARE_TOOLS = [
  { name: "share_project", description: "Cria um link para o cliente ver o projeto (/c/<id>): decks escolhidos + mapa mental e/ou moodboard do board, com permissão (ver, comentar, editar), validade em dias, código opcional, e-mails permitidos e se ele pode repassar. Quem abre entra com o Google; o dono acompanha tudo em share_insights. Devolve o link e o código.", inputSchema: S(shareProps) },
  { name: "list_shares", description: "Lista os links de compartilhamento (de um board ou todos): estado (ativo, vencido, cancelado), validade, permissão, código, quantas pessoas entraram, última visita e comentários.", inputSchema: S({ board_id: { type: "string" } }) },
  { name: "update_share", description: "Muda um link: mais dias, outra permissão, código novo ou sem código, e-mails, repasse, o que mostra; revoked true cancela (false reativa).", inputSchema: S({ share_id: { type: "string" }, revoked: { type: "boolean" }, ...shareProps }, ["share_id"]) },
  { name: "share_insights", description: "O que o cliente fez no link: quem entrou (e-mail do Google), visitas, tempo total e por área (deck, mapa, moodboard), primeiras páginas, slides onde passou mais devagar, o que abriu, onde clicou, comentários, se repassou e para quem, e a linha do tempo.", inputSchema: S({ share_id: { type: "string" } }, ["share_id"]) },
];
const NAMES = new Set(SHARE_TOOLS.map((t) => t.name));
export const isShareTool = (n) => NAMES.has(n);
const mins = (ms) => Math.round((ms || 0) / 6000) / 10;
export async function callShareTool(name, a = {}, origin = "") {
  if (!hasSupabase) throw new Error("Supabase não configurado.");
  const out = (s) => s && { id: s.id, link: linkOf(origin, s), code: s.code || null, title: s.title, client: s.client || null, cover: `${origin}/api/x/sharecover?id=${s.id}`, state: shareState(s), permission: s.permission, expires_at: s.expires_at, board_id: s.board_id, deck_ids: s.deck_ids, show: { deck: s.show_deck, map: s.show_map, mood: s.show_mood }, emails: s.emails, allow_reshare: s.allow_reshare, allow_download: !!s.allow_download, landscape_only: !!s.landscape_only, default_lang: s.default_lang || null, tour: s.tour !== false, access: s.access === "code" ? "code" : "google", insights: `${origin}/shares/${s.id}` };
  switch (name) {
    case "share_project": return out(await createShare(a, currentActor()?.id));
    case "list_shares": return (await listShares(a)).map((s) => ({ ...out(s), people: s.people, last_seen: s.last_seen, comments: s.comments }));
    case "update_share": return out(await updateShare(a.share_id, a));
    case "share_insights": {
      const r = await shareInsights(a.share_id);
      return {
        share: out(r.share), totals: { ...r.totals, total_min: mins(r.totals.total_ms) },
        areas: r.areas.map((x) => ({ ...x, min: mins(x.ms) })),
        people: r.people.map((p) => ({ ...p, total_min: mins(p.total_ms), deck_min: mins(p.deck_ms), map_min: mins(p.map_ms), mood_min: mins(p.mood_ms) })),
        slides: r.slides.map((x) => ({ slide: x.label, avg_s: Math.round(x.avg_ms / 1000), total_s: Math.round(x.ms / 1000), viewers: x.viewers, slow: x.slow })),
        slowest: r.slowest.map((x) => ({ slide: x.label, avg_s: Math.round(x.avg_ms / 1000) })), opened: r.opened, clicks: r.clicks.slice(0, 15),
        comments: r.comments.map((c) => ({ who: c.author_email, about: c.label, text: c.body, at: c.created_at, resolved: !!c.resolved_at })), timeline: r.timeline.slice(0, 40),
      };
    }
  }
  throw new Error("Ferramenta desconhecida: " + name);
}
