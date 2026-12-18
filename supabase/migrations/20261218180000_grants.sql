-- В новых проектах Supabase таблицы из миграций не открыты ролям Data API автоматически:
-- без GRANT даже политика RLS «public read» не срабатывает (permission denied).
-- Даём ровно нужное: чтение — всем (RLS решает, какие строки), запись — только серверу (service_role).

grant select on public.world, public.buildings, public.tile_edits, public.treasury_log to anon, authenticated;

-- Жители: telegram_id наружу не отдаём — только публичные поля.
grant select (id, display_name, persona, home_building_id, status, joined_at) on public.citizens to anon, authenticated;

grant select on public.admins to authenticated;

grant select, insert, update, delete on
  public.world, public.buildings, public.tile_edits, public.citizens, public.treasury_log, public.admins
  to service_role;
grant usage, select on sequence public.treasury_log_id_seq to service_role;

-- Лишнее у клиентских ролей убираем (TRUNCATE через API не вызвать, но права не должно быть вовсе).
revoke truncate, trigger, references on
  public.world, public.buildings, public.tile_edits, public.citizens, public.treasury_log, public.admins
  from anon, authenticated;
