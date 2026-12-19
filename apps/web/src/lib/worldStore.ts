import type { SupabaseClient } from '@supabase/supabase-js';
import type { BuildingTypeId, TileLayer, WorldSnapshot } from '@voxelia/world';

/**
 * Чтение мира из Supabase — общее для браузера (ключ publishable, только чтение по RLS)
 * и сервера (секретный ключ). Таблицы: supabase/migrations/*_world_schema.sql.
 */

const PAGE = 1000; // PostgREST отдаёт не больше ~1000 строк за запрос

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Время года города: хранится в world.season, меняет админ в редакторе, видят все. */
export type WorldSeason = 'summer' | 'winter';
export type WorldState = WorldSnapshot & { season: WorldSeason };

export async function loadSnapshot(db: SupabaseClient): Promise<WorldState> {
  // версию мира читаем ДО зданий и клеток: если между чтениями кто-то записал правку,
  // версия уже устарела и сервер её не примет (apply_world_edit) — снимок перечитается.
  const world = await db.from('world').select('seed, treasury, version, season').eq('id', 1).single();
  if (world.error) throw new Error(world.error.message);
  const [buildings, tiles] = await Promise.all([
    all<{ id: string; type: string; x: number; y: number; started_at: string }>((a, b) =>
      db.from('buildings').select('id, type, x, y, started_at').order('id').range(a, b)),
    all<{ x: number; y: number; layer: TileLayer }>((a, b) =>
      db.from('tile_edits').select('x, y, layer').order('x').order('y').order('layer').range(a, b)),
  ]);
  return {
    version: Number(world.data.version),
    seed: world.data.seed,
    treasury: Number(world.data.treasury),
    season: world.data.season === 'winter' ? 'winter' : 'summer',
    buildings: buildings.map((b) => ({ id: b.id, type: b.type as BuildingTypeId, x: b.x, y: b.y, startedAt: Date.parse(b.started_at) })),
    tiles,
  };
}
