-- Nome do cliente no link (capa da prévia, página de entrada).
alter table public.xlide_shares add column if not exists client text;
