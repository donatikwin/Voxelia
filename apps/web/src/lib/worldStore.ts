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

export async function loadSnapshot(db: SupabaseClient): Promise<WorldSnapshot> {
  const [world, buildings, tiles] = await Promise.all([
    db.from('world').select('seed, treasury').eq('id', 1).single(),
    all<{ id: string; type: string; x: number; y: number; started_at: string }>((a, b) =>
      db.from('buildings').select('id, type, x, y, started_at').order('id').range(a, b)),
    all<{ x: number; y: number; layer: TileLayer }>((a, b) =>
      db.from('tile_edits').select('x, y, layer').order('x').order('y').order('layer').range(a, b)),
  ]);
  if (world.error) throw new Error(world.error.message);
  return {
    seed: world.data.seed,
    treasury: Number(world.data.treasury),
    buildings: buildings.map((b) => ({ id: b.id, type: b.type as BuildingTypeId, x: b.x, y: b.y, startedAt: Date.parse(b.started_at) })),
    tiles,
  };
}
