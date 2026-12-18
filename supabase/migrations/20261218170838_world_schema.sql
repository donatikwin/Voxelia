create table public.world (
  id smallint primary key default 1 check (id = 1),
  seed text not null default 'voxelia',
  treasury bigint not null default 150000 check (treasury >= 0),
  updated_at timestamptz not null default now()
);
insert into public.world (id) values (1);

create table public.buildings (
  id text primary key,
  type text not null,
  x int not null,
  y int not null,
  started_at timestamptz not null default now(),
  sponsor_id uuid,
  created_at timestamptz not null default now()
);
create index buildings_xy_idx on public.buildings (x, y);

create table public.tile_edits (
  x int not null,
  y int not null,
  layer text not null check (layer in ('road','path','lamp','cleared','tree_removed')),
  created_at timestamptz not null default now(),
  primary key (x, y, layer)
);

create table public.citizens (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint unique,
  display_name text not null,
  persona text not null default 'woman',
  home_building_id text references public.buildings(id) on delete set null,
  status text not null default 'active' check (status in ('active','left','banned')),
  joined_at timestamptz not null default now()
);
create index citizens_home_idx on public.citizens (home_building_id);

create table public.treasury_log (
  id bigserial primary key,
  amount bigint not null,
  reason text not null,
  ref text,
  created_at timestamptz not null default now()
);
create index treasury_log_created_idx on public.treasury_log (created_at desc);

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.world        enable row level security;
alter table public.buildings    enable row level security;
alter table public.tile_edits   enable row level security;
alter table public.citizens     enable row level security;
alter table public.treasury_log enable row level security;
alter table public.admins       enable row level security;

create policy "public read" on public.world        for select to anon, authenticated using (true);
create policy "public read" on public.buildings    for select to anon, authenticated using (true);
create policy "public read" on public.tile_edits   for select to anon, authenticated using (true);
create policy "public read" on public.citizens     for select to anon, authenticated using (true);
create policy "public read" on public.treasury_log for select to anon, authenticated using (true);
create policy "self read"   on public.admins       for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.treasury_change(p_amount bigint, p_reason text, p_ref text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare v_balance bigint;
begin
  update public.world
     set treasury = treasury + p_amount, updated_at = now()
   where id = 1 and treasury + p_amount >= 0
  returning treasury into v_balance;
  if v_balance is null then
    raise exception 'insufficient_funds';
  end if;
  insert into public.treasury_log (amount, reason, ref) values (p_amount, p_reason, p_ref);
  return v_balance;
end $$;
revoke all on function public.treasury_change(bigint, text, text) from public, anon, authenticated;
grant execute on function public.treasury_change(bigint, text, text) to service_role;

alter publication supabase_realtime add table public.world, public.buildings, public.tile_edits;
