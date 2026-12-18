import { G_DIRT, G_GRASS, G_SAND, G_WATER } from './constants';
import { tileKey } from './iso';
import { clearedGrass } from './cleared';
import { groundOf, isOccupied, type WorldEdits } from './placement';
import { sampleTile, treeAt, type World } from './world';

/** Водоём больше этого (в клетках) засыпать нельзя: это река или озеро, а не лужа. */
export const MAX_POND = 40;

/** Размер водоёма (4-связность) с клеткой (x, y), но не больше limit + 1 — дальше не считаем. */
export function waterBodySize(w: World, edits: WorldEdits, x: number, y: number, limit = MAX_POND) {
  const seen = new Set<string>([tileKey(x, y)]);
  const stack: [number, number][] = [[x, y]];
  while (stack.length && seen.size <= limit) {
    const [cx, cy] = stack.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy, k = tileKey(nx, ny);
      if (seen.has(k) || groundOf(w, edits, nx, ny) !== G_WATER) continue;
      seen.add(k);
      stack.push([nx, ny]);
    }
  }
  return seen.size;
}

/** Цена расчистки одной клетки из казны. */
export const CLEAR_COST = { tree: 300, dirt: 300, sand: 500, water: 2000 } as const;

export type ClearCheck =
  | { ok: true; kind: keyof typeof CLEAR_COST; label: string; cost: number }
  | { ok: false; reason: string };

/** Стоит ли на клетке дерево с учётом правок (вырублено, расчищено). */
export function treeOn(w: World, edits: WorldEdits, x: number, y: number) {
  const k = tileKey(x, y);
  if (edits.removedTrees.has(k) || edits.cleared.has(k)) return null;
  return treeAt(w, x, y, sampleTile(w, x, y).ground);
}

/**
 * Что сделает расчистка клетки. Одна проверка для подсказки на клиенте и для сервера:
 * дерево — срубить; песок и земля — засеять травой; лужу или озерцо — засыпать.
 * Реку и большие водоёмы (больше MAX_POND клеток), здания и уже чистую траву — нельзя.
 * paths — тропинки: дерево на тропинке уже «вытоптано» и не считается.
 */
export function canClear(w: World, edits: WorldEdits, x: number, y: number, paths?: Set<string>): ClearCheck {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, reason: 'Некорректные координаты' };
  if (isOccupied(edits, x, y)) return { ok: false, reason: 'Здесь здание' };
  if (edits.roads.has(tileKey(x, y))) return { ok: false, reason: 'Здесь дорога' };
  if (edits.lamps.has(tileKey(x, y))) return { ok: false, reason: 'Здесь фонарь' };
  const k = tileKey(x, y);
  if (treeOn(w, edits, x, y) && !paths?.has(k)) return { ok: true, kind: 'tree', label: 'Срубить дерево', cost: CLEAR_COST.tree };
  if (clearedGrass(edits.cleared, x, y)) return { ok: false, reason: 'Здесь уже трава' };
  const s = sampleTile(w, x, y);
  switch (s.ground) {
    case G_SAND: return { ok: true, kind: 'sand', label: 'Засеять песок травой', cost: CLEAR_COST.sand };
    case G_DIRT: return { ok: true, kind: 'dirt', label: 'Засеять землю травой', cost: CLEAR_COST.dirt };
    case G_WATER:
      if (waterBodySize(w, edits, x, y) > MAX_POND) return { ok: false, reason: 'Реку и большие водоёмы засыпать нельзя' };
      return { ok: true, kind: 'water', label: 'Засыпать воду', cost: CLEAR_COST.water };
    case G_GRASS:
    default:
      return { ok: false, reason: 'Здесь уже трава' };
  }
}

/** Расчистить клетку. Возвращает результат проверки; при ok правка уже внесена. */
export function clearTile(w: World, edits: WorldEdits, x: number, y: number, paths?: Set<string>): ClearCheck {
  const c = canClear(w, edits, x, y, paths);
  if (!c.ok) return c;
  const k = tileKey(x, y);
  if (c.kind === 'tree') edits.removedTrees.add(k);
  else edits.cleared.add(k);
  return c;
}
