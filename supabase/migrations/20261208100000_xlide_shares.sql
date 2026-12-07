-- XLIDE · Compartilhar projeto com o cliente.
-- Um link (/c/<id>) junta o que a pessoa escolheu de um projeto: decks, mapa mental e/ou moodboard do board,
-- com permissão (ver, comentar, editar), validade em dias, código opcional e lista opcional de e-mails.
-- Quem abre entra com o Google (o e-mail fica registrado). Tudo que a pessoa faz vira evento para o dono ver.
-- Acesso só pelo servidor (chave de serviço): RLS ligada sem políticas para anon/authenticated.

create table if not exists public.xlide_shares (
  id text primary key,
  title text not null default '',
  board_id text,
  deck_ids text[] not null default '{}',
  show_deck boolean not null default true,
  show_map boolean not null default false,
  show_mood boolean not null default false,
  permission text not null default 'view' check (permission in ('view', 'comment', 'edit')),
  code text,
  emails text[] not null default '{}',
  allow_reshare boolean not null default false,
  expires_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists xlide_shares_board on public.xlide_shares (board_id);
create index if not exists xlide_shares_created_by on public.xlide_shares (created_by);

create table if not exists public.xlide_share_guests (
  id uuid primary key default gen_random_uuid(),
  share_id text not null references public.xlide_shares (id) on delete cascade,
  email text not null,
  name text,
  avatar_url text,
  user_id uuid,
  invited_by uuid references public.xlide_share_guests (id) on delete set null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  visits int not null default 1,
  unique (share_id, email)
);
create index if not exists xlide_share_guests_invited_by on public.xlide_share_guests (invited_by);

create table if not exists public.xlide_share_events (
  id bigserial primary key,
  share_id text not null references public.xlide_shares (id) on delete cascade,
  guest_id uuid references public.xlide_share_guests (id) on delete cascade,
  session text,
  kind text not null,
  area text,
  ref text,
  label text,
  ms int,
  meta jsonb,
  at timestamptz not null default now()
);
create index if not exists xlide_share_events_share on public.xlide_share_events (share_id, at desc);
create index if not exists xlide_share_events_guest on public.xlide_share_events (guest_id);

create table if not exists public.xlide_share_comments (
  id uuid primary key default gen_random_uuid(),
  share_id text not null references public.xlide_shares (id) on delete cascade,
  guest_id uuid references public.xlide_share_guests (id) on delete set null,
  author_email text,
  author_name text,
  area text,
  ref text,
  label text,
  body text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists xlide_share_comments_share on public.xlide_share_comments (share_id, created_at desc);
create index if not exists xlide_share_comments_guest on public.xlide_share_comments (guest_id);

-- Pedido de entrada com o Google feito a partir de um link válido: libera criar a conta de convidado (vale 15 min, uma vez).
create table if not exists public.xlide_share_intents (
  id uuid primary key default gen_random_uuid(),
  share_id text not null references public.xlide_shares (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists xlide_share_intents_share on public.xlide_share_intents (share_id);
create index if not exists xlide_share_intents_open on public.xlide_share_intents (created_at) where used_at is null;

do $$ declare t text; begin
  foreach t in array array['xlide_shares', 'xlide_share_guests', 'xlide_share_events', 'xlide_share_comments', 'xlide_share_intents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant usage, select on sequence public.xlide_share_events_id_seq to service_role;

-- Conta nova no Supabase: com convite da equipe OU vindo de um link de compartilhamento (convidado, sem perfil).
create or replace function public.xlide_gate_signup() returns trigger
language plpgsql security definer set search_path = public as $$
declare it uuid;
begin
  if new.email is not null and exists (
    select 1 from public.xlide_invites where email = lower(new.email) and used_at is null and revoked_at is null and expires_at > now()
  ) then
    return new;
  end if;
  select id into it from public.xlide_share_intents
   where used_at is null and created_at > now() - interval '15 minutes'
   order by created_at limit 1 for update skip locked;
  if new.email is not null and it is not null then
    update public.xlide_share_intents set used_at = now() where id = it;
    return new;
  end if;
  raise exception 'xlide_sem_convite' using hint = 'O XLIDE é só por convite.';
end $$;
