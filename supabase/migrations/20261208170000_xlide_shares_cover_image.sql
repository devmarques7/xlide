-- Imagem da capa do link do cliente: num canto (corner) ou no fundo todo (full).
alter table public.xlide_shares add column if not exists cover_image text, add column if not exists cover_mode text not null default 'corner';
