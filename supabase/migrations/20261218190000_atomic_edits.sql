-- Аудит безопасности:
-- 1) Правка мира записывается ОДНОЙ транзакцией (деньги + здания + клетки): не бывает «деньги списаны, а дом не сохранился».
-- 2) Защита от гонки: world.version — сервер проверил правку на версии N, записать можно только если версия всё ещё N.
-- 3) Кто сделал правку (actor) хранится отдельно и наружу не читается: публичный журнал казны без id админа.

alter table public.world add column if not exists version bigint not null default 0;
alter table public.treasury_log add column if not exists actor uuid;

-- убрать id админа, уже попавший в публичный ref
update public.treasury_log
   set actor = coalesce(actor, nullif(ref::jsonb ->> 'by', '')::uuid),
       ref = (ref::jsonb -> 'action')::text
 where ref is not null and ref like '{%' and ref::jsonb ? 'by';
update public.treasury_log
   set actor = coalesce(actor, ref::uuid), ref = null
 where ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- журнал казны: публично — только сумма, причина, ссылка и время
revoke select on public.treasury_log from anon, authenticated;
grant select (id, amount, reason, ref, created_at) on public.treasury_log to anon, authenticated;

create or replace function public.apply_world_edit(
  p_expected_version bigint,
  p_amount bigint,              -- изменение казны: минус — трата, плюс — пополнение
  p_reason text,
  p_ref text,
  p_actor uuid,
  p_add_buildings jsonb default '[]',
  p_remove_buildings text[] default '{}',
  p_add_tiles jsonb default '[]',
  p_remove_tiles jsonb default '[]'
) returns table (treasury bigint, version bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare v_t bigint; v_v bigint;
begin
  update public.world w
     set treasury = w.treasury + p_amount, version = w.version + 1, updated_at = now()
   where w.id = 1 and w.version = p_expected_version and w.treasury + p_amount >= 0
  returning w.treasury, w.version into v_t, v_v;
  if v_v is null then
    if exists (select 1 from public.world w where w.id = 1 and w.version <> p_expected_version) then
      raise exception 'version_conflict';
    end if;
    raise exception 'insufficient_funds';
  end if;

  if p_amount <> 0 then
    insert into public.treasury_log (amount, reason, ref, actor) values (p_amount, p_reason, p_ref, p_actor);
  end if;

  delete from public.buildings b where b.id = any (p_remove_buildings);
  insert into public.buildings (id, type, x, y, started_at)
    select r.id, r.type, r.x, r.y, r.started_at
      from jsonb_to_recordset(p_add_buildings) as r(id text, type text, x int, y int, started_at timestamptz);

  delete from public.tile_edits t
   using jsonb_to_recordset(p_remove_tiles) as r(x int, y int, layer text)
   where t.x = r.x and t.y = r.y and t.layer = r.layer;
  insert into public.tile_edits (x, y, layer)
    select r.x, r.y, r.layer from jsonb_to_recordset(p_add_tiles) as r(x int, y int, layer text)
  on conflict do nothing;

  treasury := v_t; version := v_v;
  return next;
end $$;

revoke all on function public.apply_world_edit(bigint, bigint, text, text, uuid, jsonb, text[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.apply_world_edit(bigint, bigint, text, text, uuid, jsonb, text[], jsonb, jsonb) to service_role;
