-- Como o cliente vê o link: só na horizontal (slides como foram feitos), língua em que abre e tutorial na primeira vez.
alter table public.xlide_shares add column if not exists landscape_only boolean not null default false;
alter table public.xlide_shares add column if not exists default_lang text check (default_lang in ('pt', 'en', 'nl'));
alter table public.xlide_shares add column if not exists tour boolean not null default true;
