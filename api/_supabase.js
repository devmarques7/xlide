// Supabase no servidor (funções da Vercel e servidor local), pela API REST (PostgREST + Storage).
// Ligado quando SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY existem; sem elas tudo segue no Redis / arquivo local.
// A chave de serviço só vive no servidor: nunca vai para o navegador.
import { AsyncLocalStorage } from "node:async_hooks";
const URL_ = process.env.SUPABASE_URL;
// Chave secreta: a nova (sb_secret_…, "Secret key") ou a antiga service_role (JWT). As duas valem.
const KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
// A chave nova não é um JWT: vai só no cabeçalho apikey (o Supabase troca por um token de serviço).
const keyAuth = KEY && KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${KEY}` };
export const hasSupabase = !!(URL_ && KEY);

// Quem fez a chamada (dono da chave do MCP): vai no cabeçalho x-xlide-user e a auditoria grava no nome da pessoa.
const actorStore = new AsyncLocalStorage();
export const currentActorId = () => actorStore.getStore()?.id || null;
export const currentActor = () => actorStore.getStore() || null;
export const runAs = (actor, fn) => actorStore.run(actor || {}, fn);

const headers = (extra = {}) => {
  const who = currentActorId();
  return { apikey: KEY, ...keyAuth, "Content-Type": "application/json", ...(who ? { "x-xlide-user": who } : {}), ...extra };
};

async function rest(path, init = {}) {
  const res = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: headers(init.headers) });
  if (!res.ok) throw new Error(`supabase ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
  return res.status === 204 ? null : res.json().catch(() => null);
}

/** Tabela com { id, doc } guardando o objeto inteiro (decks e boards). */
function docTable(table, titleOf) {
  return {
    async list() { return (await rest(`${table}?select=doc&order=updated_at.desc`)).map((r) => r.doc); },
    async get(id) { const r = await rest(`${table}?select=doc&id=eq.${encodeURIComponent(id)}`); return r[0]?.doc ?? null; },
    /** Só o doc.updatedAt (sem trafegar o documento): null quando não existe. */
    async stamp(id) { const r = await rest(`${table}?select=u:doc->updatedAt&id=eq.${encodeURIComponent(id)}`); return r[0] ? Number(r[0].u) || 0 : null; },
    async put(doc, extra = {}) {
      await rest(table, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ id: doc.id, title: titleOf(doc), doc, ...extra }]) });
    },
    async del(id) { await rest(`${table}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" }); },
  };
}
const titleText = (t) => (typeof t === "string" ? t : t && (t.pt || t["pt-BR"] || t.en || Object.values(t)[0])) || null;
export const deckStore = docTable("xlide_decks", (d) => titleText(d.title));
export const boardStoreSb = docTable("xlide_boards", (b) => titleText(b.title || b.name));

export async function logMigration(kind, ref, ok, note) {
  await rest("xlide_migration_log", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify([{ kind, ref, ok, note }]) }).catch(() => {});
}

/** URL pública de um arquivo do bucket xlide-media. */
export const mediaUrl = (path) => `${URL_}/storage/v1/object/public/xlide-media/${path}`;

/** Envia um arquivo para o bucket xlide-media e devolve a URL pública (cache de 1 ano: o nome é o hash). */
export async function uploadMedia(path, bytes, type) {
  const res = await fetch(`${URL_}/storage/v1/object/xlide-media/${path}`, { method: "POST", headers: { apikey: KEY, ...keyAuth, "Content-Type": type, "x-upsert": "true", "cache-control": "max-age=31536000" }, body: bytes });
  if (!res.ok) throw new Error(`storage ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
  return mediaUrl(path);
}

/** URL assinada para o navegador enviar um arquivo grande (vídeo) direto ao Storage, sem passar pela função
 *  da Vercel (limite de 4,5 MB no corpo). Vale por 2 horas, uma vez. Devolve onde enviar e a URL pública. */
export async function signMediaUpload(path) {
  const res = await fetch(`${URL_}/storage/v1/object/upload/sign/xlide-media/${path}`, { method: "POST", headers: { apikey: KEY, ...keyAuth, "Content-Type": "application/json" }, body: "{}" });
  if (!res.ok) throw new Error(`storage sign ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
  const j = await res.json();
  return { upload: `${URL_}/storage/v1${j.url}`, url: mediaUrl(path) };
}

/* Cache pequeno com validade (vídeo de links, Instagram): tabela xlide_cache, sem Redis. */
export async function cacheGet(key) {
  if (!hasSupabase) return undefined;
  const r = await rest(`xlide_cache?select=value&key=eq.${encodeURIComponent(key)}&expires_at=gt.${new Date().toISOString()}`).catch(() => null);
  return r?.[0] ? r[0].value : undefined;
}
export async function cacheSet(key, value, ttlSeconds) {
  if (!hasSupabase) return;
  const expires_at = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  await rest("xlide_cache", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify([{ key, value, expires_at }]) }).catch(() => {});
  // Sem pg_cron no projeto: de vez em quando (≈1 em 50 gravações) apaga o que venceu.
  if (Math.random() < 0.02) await rest(`xlide_cache?expires_at=lt.${new Date().toISOString()}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }).catch(() => {});
}

export async function insertEvents(rows) {
  await rest("xlide_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(rows) });
}
export async function auditReport(days = 30) {
  return rest("rpc/xlide_audit_report", { method: "POST", body: JSON.stringify({ days }) });
}
export async function auditFeed(days = 7, person = null, lim = 300) {
  return rest("rpc/xlide_audit_feed", { method: "POST", body: JSON.stringify({ days, person, lim }) });
}
/** O servidor consegue falar com o Supabase? "ok" | "server_key_invalid" | "unreachable" | "off". */
export async function supabaseHealth() {
  if (!hasSupabase) return "off";
  try { await rest("profiles?select=id&limit=1"); return "ok"; }
  catch (e) { return /401|Invalid API key/i.test(String(e?.message)) ? "server_key_invalid" : "unreachable"; }
}
/** Confere o token do usuário (Authorization: Bearer <jwt> do supabase-js) e devolve o id, ou null. */
export async function userFromToken(token) {
  if (!hasSupabase || !token) return null;
  const res = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json().catch(() => null);
  return u?.id || null;
}
/** O usuário do token (id, e-mail, nome, foto) ou null: para convidados de links de compartilhamento. */
export async function authUser(token) {
  if (!hasSupabase || !token) return null;
  const res = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json().catch(() => null);
  if (!u?.id || !u.email) return null;
  const m = u.user_metadata || {};
  return { id: u.id, email: String(u.email).toLowerCase(), name: m.full_name || m.name || null, avatar_url: m.avatar_url || m.picture || null };
}
export { rest };
