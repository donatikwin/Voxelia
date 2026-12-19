-- Время года города хранится в базе: его выбирает админ в редакторе, видят все зрители.
-- Правила мира от сезона не зависят, поэтому world.version при смене сезона не растёт
-- (иначе смена сезона ломала бы одновременные правки стройки).

alter table public.world
  add column if not exists season text not null default 'summer'
  check (season in ('summer', 'winter'));
