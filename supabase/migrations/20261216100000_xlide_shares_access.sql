-- XLIDE · links para clientes: modo de entrada.
-- access = 'google' (login com Google + código, se houver) ou 'code' (só o código; comentar/perguntar pede o Google).
alter table public.xlide_shares add column if not exists access text not null default 'google' check (access in ('code', 'google'));
