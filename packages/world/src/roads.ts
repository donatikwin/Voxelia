import { G_WATER } from './constants';
import { tileKey } from './iso';
import { groundOf, isOccupied, type WorldEdits } from './placement';
import type { P } from './paths';
import type { World } from './world';

/**
 * Дороги и мосты. Дорога — клетка в WorldEdits.roads; если под ней вода, это мост.
 * Тротуары — часть тайла дороги (поребрик по краям, где нет соседней дороги).
 * Правила одни для клиента (подсказка) и сервера (закон).
 */

/** Цена клетки из казны. */
export const ROAD_COST = 200;
export const BRIDGE_COST = 1500;
/** Самый длинный мост (клеток над водой подряд). */
export const MAX_BRIDGE = 16;

export const isRoad = (edits: WorldEdits, x: number, y: number) => edits.roads.has(tileKey(x, y));
export const isBridge = (w: World, edits: WorldEdits, x: number, y: number) =>
  isRoad(edits, x, y) && groundOf(w, edits, x, y) === G_WATER;

export type RoadCheck = { ok: true; bridge: boolean; cost: number } | { ok: false; reason: string };

const AXES = [[1, 0], [0, 1]] as const;

/** Мост прямой: дороги-соседи у клетки моста только вдоль одной оси. */
function straight(edits: WorldEdits, x: number, y: number, extra?: string) {
  const has = (i: number, j: number) => isRoad(edits, i, j) || tileKey(i, j) === extra;
  const ax = has(x - 1, y) || has(x + 1, y);
  const ay = has(x, y - 1) || has(x, y + 1);
  return !(ax && ay);
}

/** Длина моста вдоль оси (dx, dy), если поставить ещё клетку (x, y). */
function bridgeRun(w: World, edits: WorldEdits, x: number, y: number, dx: number, dy: number) {
  let n = 1;
  for (const s of [1, -1]) {
    let i = x + dx * s, j = y + dy * s;
    while (isBridge(w, edits, i, j)) { n++; i += dx * s; j += dy * s; }
  }
  return n;
}

export function canPlaceRoad(w: World, edits: WorldEdits, x: number, y: number): RoadCheck {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, reason: 'Некорректные координаты' };
  if (isRoad(edits, x, y)) return { ok: false, reason: 'Здесь уже дорога' };
  if (isOccupied(edits, x, y)) return { ok: false, reason: 'Здесь здание' };
  const k = tileKey(x, y);
  if (edits.lamps.has(k)) return { ok: false, reason: 'Здесь фонарь' };
  // соседний мост должен остаться прямым
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (isBridge(w, edits, nx, ny) && !straight(edits, nx, ny, k)) return { ok: false, reason: 'Мост должен быть прямым' };
  }
  if (groundOf(w, edits, x, y) !== G_WATER) return { ok: true, bridge: false, cost: ROAD_COST };

  // мост: растёт от дороги, прямой, не длиннее MAX_BRIDGE
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => isRoad(edits, x + dx, y + dy));
  if (!nb.length) return { ok: false, reason: 'Мост строится от дороги на берегу' };
  if (!straight(edits, x, y)) return { ok: false, reason: 'Мост должен быть прямым' };
  for (const [dx, dy] of AXES) {
    if (!isRoad(edits, x + dx, y + dy) && !isRoad(edits, x - dx, y - dy)) continue;
    if (bridgeRun(w, edits, x, y, dx, dy) > MAX_BRIDGE) return { ok: false, reason: `Мост длиннее ${MAX_BRIDGE} клеток` };
  }
  return { ok: true, bridge: true, cost: BRIDGE_COST };
}

/**
 * Линия дороги от a до b: сначала вдоль длинной оси, потом вдоль короткой (буквой «Г»).
 * Так через реку она идёт прямо.
 */
export function roadLine(a: P, b: P): P[] {
  const out: P[] = [];
  const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
  let x = a.x, y = a.y;
  out.push({ x, y });
  const xFirst = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const stepX = () => { while (x !== b.x) { x += dx; out.push({ x, y }); } };
  const stepY = () => { while (y !== b.y) { y += dy; out.push({ x, y }); } };
  if (xFirst) { stepX(); stepY(); } else { stepY(); stepX(); }
  return out;
}

export type RoadPlan =
  | { ok: true; tiles: P[]; cost: number; bridges: number }
  | { ok: false; reason: string; at: P | null; tiles: P[] };

/**
 * Проверить линию дороги целиком (клетки ставятся по порядку, уже готовая дорога пропускается).
 * Всё или ничего: одна плохая клетка — линия не строится.
 */
export function planRoad(w: World, edits: WorldEdits, line: P[]): RoadPlan {
  const sim: WorldEdits = { ...edits, roads: new Set(edits.roads) };
  const tiles: P[] = [];
  let cost = 0, bridges = 0;
  for (const p of line) {
    if (sim.roads.has(tileKey(p.x, p.y))) continue;
    const c = canPlaceRoad(w, sim, p.x, p.y);
    if (!c.ok) return { ok: false, reason: c.reason, at: p, tiles };
    sim.roads.add(tileKey(p.x, p.y));
    tiles.push(p);
    cost += c.cost;
    if (c.bridge) bridges++;
  }
  if (!tiles.length) return { ok: false, reason: 'Здесь уже дорога', at: null, tiles };
  // мост не должен обрываться над водой
  for (const p of tiles) {
    if (!isBridge(w, sim, p.x, p.y)) continue;
    for (const [dx, dy] of AXES) {
      if (!sim.roads.has(tileKey(p.x + dx, p.y + dy)) && !sim.roads.has(tileKey(p.x - dx, p.y - dy))) continue;
      for (const s of [1, -1]) {
        let i = p.x, j = p.y;
        while (isBridge(w, sim, i, j)) { i += dx * s; j += dy * s; }
        if (groundOf(w, sim, i, j) === G_WATER) return { ok: false, reason: 'Мост должен дойти до другого берега', at: p, tiles };
      }
    }
  }
  return { ok: true, tiles, cost, bridges };
}

/** Построить проверенную линию. Деревья на ней вырубаются. */
export function buildRoad(w: World, edits: WorldEdits, line: P[]): RoadPlan {
  const plan = planRoad(w, edits, line);
  if (!plan.ok) return plan;
  for (const p of plan.tiles) {
    const k = tileKey(p.x, p.y);
    edits.roads.add(k);
    edits.removedTrees.add(k);
    edits.paths.delete(k); // дорога ложится поверх тропинки
  }
  return plan;
}

/**
 * Убрать клетку дороги. Мост разбирается целиком (иначе останется обрывок над водой),
 * поэтому возвращается список убранных клеток.
 */
export function removeRoad(w: World, edits: WorldEdits, x: number, y: number): P[] {
  if (!isRoad(edits, x, y)) return [];
  const out: P[] = [];
  const seen = new Set<string>();
  const stack: P[] = [{ x, y }];
  const bridge = isBridge(w, edits, x, y);
  while (stack.length) {
    const p = stack.pop()!, k = tileKey(p.x, p.y);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
    if (!bridge) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      if (isBridge(w, edits, p.x + dx, p.y + dy)) stack.push({ x: p.x + dx, y: p.y + dy });
  }
  for (const p of out) edits.roads.delete(tileKey(p.x, p.y));
  return out;
}
