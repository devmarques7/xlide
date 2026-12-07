-- Aplicada em 2026-12-07 (projeto fazbojlfbnglvuzcdcxy).
-- Cache curto do servidor (vídeo de links, Instagram) no lugar do Redis. Só a service role usa.
create table if not exists public.xlide_cache (
  key text primary key,
  value text,
  expires_at timestamptz not null
);
alter table public.xlide_cache enable row level security;
create index if not exists xlide_cache_expires on public.xlide_cache (expires_at);
-- Este projeto não dá permissões automáticas em tabelas novas: conceder à service role.
grant select, insert, update, delete on public.xlide_cache to service_role;
revoke all on public.xlide_cache from anon, authenticated;
comment on table public.xlide_cache is 'Cache curto do servidor (vídeo de links, Instagram). Só a service role lê/grava: RLS ligado sem políticas de propósito.';

-- Índices nas chaves estrangeiras
create index if not exists xlide_boards_owner on public.xlide_boards (owner_id);
create index if not exists xlide_brands_owner on public.xlide_brands (owner_id);
create index if not exists xlide_decks_owner on public.xlide_decks (owner_id);
create index if not exists xlide_events_user on public.xlide_events (user_id);
create index if not exists xlide_files_deck on public.xlide_files (deck_id);
create index if not exists xlide_files_owner on public.xlide_files (owner_id);
create index if not exists xlide_invites_created_by on public.xlide_invites (created_by);
create index if not exists xlide_invites_used_by on public.xlide_invites (used_by);
create index if not exists xlide_kv_updated_by on public.xlide_kv (updated_by);
create index if not exists xlide_programs_owner on public.xlide_programs (owner_id);
create index if not exists xlide_runs_program on public.xlide_runs (program_id);
create index if not exists xlide_runs_updated_by on public.xlide_runs (updated_by);

-- RLS: auth.uid() avaliado uma vez por consulta, não por linha
alter policy "profiles: admin apaga" on public.profiles using (xlide_is_admin() and id <> (select auth.uid()));
alter policy "arquivos: dono e compartilhados" on public.xlide_files
  using (owner_id = (select auth.uid()) or (select auth.uid()) = any (shared_with) or owner_id is null)
  with check (owner_id = (select auth.uid()) or (select auth.uid()) = any (shared_with) or owner_id is null);
alter policy "chave: só a própria pessoa" on public.xlide_tokens using (user_id = (select auth.uid()));

-- Duas políticas UPDATE permissivas em profiles viram uma só (mesmo efeito)
drop policy if exists "profiles: a própria pessoa edita" on public.profiles;
drop policy if exists "profiles: admin edita" on public.profiles;
create policy "profiles: própria pessoa ou admin edita" on public.profiles for update to authenticated
  using (id = (select auth.uid()) or xlide_is_admin())
  with check (id = (select auth.uid()) or xlide_is_admin());
