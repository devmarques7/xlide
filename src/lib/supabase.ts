import { createClient, type Session } from "@supabase/supabase-js";

/* Cliente do Supabase no navegador (só a chave anon, pública). Sem as variáveis,
   o app segue como antes: código de acesso e dados pelo servidor. */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/* ───── storage do login (Safari/iOS) ─────
   No PKCE o supabase-js grava o "code verifier" no localStorage e sai para o Google na mesma hora. O Safari
   (iPhone/iPad) às vezes perde essa gravação (navegação para outro site logo depois, proteção anti-rastreio)
   e, na volta, o supabase-js ignora o ?code= em silêncio: a pessoa fica presa no login. Guardamos o verifier
   também num cookie do próprio site (10 min), que o Safari não perde. E se o localStorage estiver cheio,
   abrimos espaço apagando a cópia de dados do v2 (ela é refeita do banco) para a sessão caber. */
const VERIFIER = /-code-verifier$/;
const CACHE_KEYS = ["xlide.v2.cloud", "xlide.v2.cloud.public"];
function cookieGet(k: string): string | null {
  const name = encodeURIComponent(k) + "=";
  const c = document.cookie.split("; ").find((x) => x.startsWith(name));
  return c ? decodeURIComponent(c.slice(name.length)) : null;
}
function cookieSet(k: string, v: string | null) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${encodeURIComponent(k)}=${v === null ? "" : encodeURIComponent(v)}; Path=/; Max-Age=${v === null ? 0 : 600}; SameSite=Lax${secure}`;
}
const memory = new Map<string, string>(); // último recurso: storage bloqueado
const authStorage = {
  getItem(k: string): string | null {
    let v: string | null = null;
    try { v = localStorage.getItem(k); } catch { /* sem storage */ }
    if (v === null && VERIFIER.test(k)) v = cookieGet(k);
    return v ?? memory.get(k) ?? null;
  },
  setItem(k: string, v: string) {
    if (VERIFIER.test(k)) cookieSet(k, v);
    try {
      localStorage.setItem(k, v);
    } catch {
      // cheio (o Safari dá só ~5 MB): tira a cópia do v2 e tenta de novo
      CACHE_KEYS.forEach((c) => { try { localStorage.removeItem(c); } catch { /* */ } });
      try { localStorage.setItem(k, v); } catch { memory.set(k, v); }
    }
  },
  removeItem(k: string) {
    if (VERIFIER.test(k)) cookieSet(k, null);
    memory.delete(k);
    try { localStorage.removeItem(k); } catch { /* sem storage */ }
  },
};

export const supabase = url && anon ? createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce", storage: authStorage } }) : null;

/** Volta do Google/e-mail com ?code= que o supabase-js não trocou (verifier perdido): tenta trocar e explica o erro. */
export async function finishCodeLogin(code: string): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (data.session) return null;
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  return error ? error.message : null;
}
export const supabaseEnabled = !!supabase;

/* ───── sessão resistente ─────
   Duas abas (ou o app e as telas /v2) renovam o mesmo refresh token ao mesmo tempo; uma ganha e a outra
   recebe erro 500, e o supabase-js apaga a sessão de TODAS as abas (a pessoa cai no login sem ter saído).
   Guardamos uma cópia da última sessão boa e, se ela sumir sem a pessoa ter clicado em Sair, renovamos com a cópia. */
const BACKUP_KEY = "xlide.auth.backup";
type Backup = { refresh_token: string; at: number };
function saveBackup(s: Session | null) {
  if (!s?.refresh_token) return;
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ refresh_token: s.refresh_token, at: Date.now() } satisfies Backup)); } catch { /* sem storage */ }
}
function readBackup(): Backup | null {
  try {
    const b = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? "null") as Backup | null;
    return b?.refresh_token && Date.now() - b.at < 30 * 864e5 ? b : null;
  } catch {
    return null;
  }
}
export function clearBackup() {
  try { localStorage.removeItem(BACKUP_KEY); } catch { /* sem storage */ }
}
let recovering: Promise<boolean> | null = null;
/** Tenta voltar à sessão pela cópia (só quando a pessoa não saiu de propósito). */
export function recoverSession(): Promise<boolean> {
  if (!supabase) return Promise.resolve(false);
  const b = readBackup();
  if (!b) return Promise.resolve(false);
  recovering ??= supabase.auth
    .refreshSession({ refresh_token: b.refresh_token })
    .then(({ data, error }) => {
      if (data.session) return true;
      // token recusado de vez (revogado/expirado): não insiste
      if (error && !/fetch|network|5\d\d|context canceled/i.test(`${error.status ?? ""} ${error.message}`)) clearBackup();
      return false;
    })
    .catch(() => false)
    .finally(() => { recovering = null; });
  return recovering;
}
if (supabase) {
  supabase.auth.onAuthStateChange((event, session) => {
    if (session) saveBackup(session);
    // fora do callback: chamar o auth dentro dele trava o lock do supabase-js
    else if (event === "SIGNED_OUT") setTimeout(() => void recoverSession(), 400);
  });
  // abriu sem sessão (outra aba apagou no meio de uma renovação): volta pela cópia, se houver
  setTimeout(() => { if (!hasStoredSession()) void recoverSession(); }, 0);
}

function storedSession(): (Partial<Session> & { expires_at?: number }) | null {
  if (!url) return null;
  try {
    const ref = new URL(url).hostname.split(".")[0];
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Sessão guardada (síncrono, para a guarda de rota): o próprio supabase-js grava em localStorage. */
export function hasStoredSession(): boolean {
  const s = storedSession();
  return !!s?.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() - 60_000 || !!s.refresh_token);
}

/* Link de compartilhamento aberto (/c/<id>): com permissão de editar, o cliente grava os decks e o board do link.
   Fica na aba (sessionStorage) e vai nos cabeçalhos x-xlide-share e x-xlide-share-code. */
export interface ShareCtx { id: string; code?: string; permission: "view" | "comment" | "edit"; deckIds: string[]; boardId: string | null }
const SHARE_KEY = "xlide.share";
export function shareCtx(): ShareCtx | null {
  try {
    const raw = sessionStorage.getItem(SHARE_KEY);
    return raw ? (JSON.parse(raw) as ShareCtx) : null;
  } catch {
    return null;
  }
}
export function setShareCtx(c: ShareCtx | null) {
  try {
    if (c) sessionStorage.setItem(SHARE_KEY, JSON.stringify(c));
    else sessionStorage.removeItem(SHARE_KEY);
  } catch {
    /* sem storage */
  }
}
/** A rota pode abrir pelo link de edição? (/p/<deck do link> ou /b/<board do link>) */
export function shareAllows(path: string): boolean {
  const c = shareCtx();
  if (!c || c.permission !== "edit") return false;
  const m = /^\/(p|b)\/([^/?#]+)/.exec(path);
  return !!m && (m[1] === "p" ? c.deckIds.includes(m[2]) : c.boardId === m[2]);
}
/** O token da sessão (convidado ou equipe). */
export const accessToken = () => storedSession()?.access_token ?? null;

/** fetch para a API do XLIDE levando a sessão (com o Supabase, decks, boards e imagens só abrem para a equipe). */
export function apiFetch(input: string, init: RequestInit = {}) {
  const token = storedSession()?.access_token;
  const share = shareCtx();
  if (!token && !share) return fetch(input, init);
  const headers = new Headers(init.headers);
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  if (share?.permission === "edit" && /^\/api\/(presentations|boards)\//.test(input)) {
    headers.set("x-xlide-share", share.id);
    if (share.code) headers.set("x-xlide-share-code", share.code);
  }
  return fetch(input, { ...init, headers });
}

/* ───── convite e equipe (sistema fechado: só entra quem foi convidado) ───── */

const INVITE_KEY = "xlide.invite";
/** O token do convite atravessa a ida e a volta do Google. */
export function rememberInvite(token: string | null) {
  try {
    if (token) sessionStorage.setItem(INVITE_KEY, token);
    else sessionStorage.removeItem(INVITE_KEY);
  } catch {
    /* ignore */
  }
}
export function pendingInvite(): string | null {
  try {
    return sessionStorage.getItem(INVITE_KEY);
  } catch {
    return null;
  }
}

export interface InviteInfo {
  email: string;
  name: string | null;
  role: "admin" | "editor" | "operator" | "reader";
  status: "valid" | "used" | "expired" | "revoked";
  expires_at: string;
}
export async function inviteInfo(token: string): Promise<InviteInfo | null> {
  if (!supabase) return null;
  const { data } = await supabase.rpc("xlide_invite_info", { tok: token });
  return (data as InviteInfo | null) ?? null;
}

/** Depois de entrar: a pessoa é da equipe? Se não for, tenta o convite pendente do e-mail dela. */
export async function ensureMember(token: string | null = pendingInvite()): Promise<boolean> {
  if (!supabase) return true;
  // getSession (local) e não getUser: um token vencendo no meio da renovação não pode virar "fora da equipe".
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) return false;
  const { data, error } = await supabase.from("profiles").select("id").eq("id", uid).maybeSingle();
  if (data) return true;
  if (error) return true; // erro de rede/token: não expulsa; a API recusa de qualquer jeito se não for da equipe
  const { data: ok, error: e2 } = await supabase.rpc("xlide_join", { tok: token ?? null });
  return !!ok || !!e2;
}

/** A chave do MCP da pessoa (criada ao entrar pelo convite). */
export async function myMcpToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.from("xlide_tokens").select("token").maybeSingle();
  return (data?.token as string | undefined) ?? null;
}
export async function rotateMcpToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("xlide_rotate_token");
  if (error) throw error;
  return data as string;
}

/** Erro do Supabase quando o e-mail não tem convite (o banco recusa criar a conta). */
export const isNoInviteError = (e: unknown) => /xlide_sem_convite|Database error saving new user|Signups not allowed/i.test(String((e as Error)?.message ?? e));

export async function signInWithGoogle(from = "/") {
  if (!supabase) throw new Error("Supabase não configurado");
  const redirectTo = `${location.origin}/login?from=${encodeURIComponent(from)}`;
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo, queryParams: { prompt: "select_account" } } });
  if (error) throw error;
}

/** Link mágico por e-mail (alternativa ao Google). */
export async function signInWithEmail(email: string, from = "/") {
  if (!supabase) throw new Error("Supabase não configurado");
  const emailRedirectTo = `${location.origin}/login?from=${encodeURIComponent(from)}`;
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo } });
  if (error) throw error;
}

/** Sair só NESTE navegador (scope local): não derruba a mesma conta nos outros aparelhos e abas de outros navegadores. */
export async function signOut() {
  clearBackup();
  try {
    localStorage.removeItem("xlide.role");
  } catch {
    /* sem storage */
  }
  await supabase?.auth.signOut({ scope: "local" });
}

/* Papel de quem entrou (profiles.role). Fica em cache para o menu já abrir certo; atualiza em segundo plano. */
export type Role = "admin" | "editor" | "operator" | "reader";
const ROLE_KEY = "xlide.role";
export function cachedRole(): Role | null {
  try {
    return (localStorage.getItem(ROLE_KEY) as Role | null) ?? null;
  } catch {
    return null;
  }
}
let roleReq: Promise<Role | null> | null = null;
export function fetchRole(): Promise<Role | null> {
  if (!supabase) return Promise.resolve(null);
  roleReq ??= (async () => {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (!id) return null;
    const { data: me } = await supabase.from("profiles").select("role").eq("id", id).maybeSingle();
    const role = (me?.role as Role | undefined) ?? null;
    try {
      if (role) localStorage.setItem(ROLE_KEY, role);
      else localStorage.removeItem(ROLE_KEY);
    } catch {
      /* sem storage */
    }
    return role;
  })().catch(() => cachedRole());
  return roleReq;
}
