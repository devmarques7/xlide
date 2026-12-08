-- O cliente pode baixar o PDF dos decks do link e compartilhar o link pelo celular.
alter table public.xlide_shares add column if not exists allow_download boolean not null default false;
