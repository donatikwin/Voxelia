import { G_DIRT, G_GRASS, G_WATER } from './constants';
import { tileKey } from './iso';
import { groundOf, isOccupied, type WorldEdits } from './placement';
import { clearedGrass } from './cleared';
import { sampleTile, treeAt, type World } from './world';

export interface P { x: number; y: number }
const DIRS: readonly [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * A* по 4 направлениям. cost(x, y) — стоимость входа в клетку, Infinity — непроходимо.
 * Ограничен maxNodes, чтобы не подвесить кадр на недостижимой цели.
 */
export function findPath(start: P, goal: P, cost: (x: number, y: number) => number, maxNodes = 4000, minCost = 0.4): P[] | null {
  if (start.x === goal.x && start.y === goal.y) return [start];
  if (!Number.isFinite(cost(goal.x, goal.y))) return null;
  const h = (x: number, y: number) => (Math.abs(x - goal.x) + Math.abs(y - goal.y)) * minCost;
  const open = new MinHeap();
  const g = new Map<string, number>();
  const came = new Map<string, string>();
  const sk = tileKey(start.x, start.y);
  g.set(sk, 0);
  open.push(h(start.x, start.y), start.x, start.y);
  let expanded = 0;
  while (open.size) {
    const [x, y] = open.pop();
    const k = tileKey(x, y);
    if (x === goal.x && y === goal.y) {
      const path: P[] = [{ x, y }];
      let c = came.get(k);
      while (c) { const [px, py] = c.split(',').map(Number); path.push({ x: px, y: py }); c = came.get(c); }
      return path.reverse();
    }
    if (++expanded > maxNodes) return null;
    const gk = g.get(k)!;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      const c = cost(nx, ny);
      if (!Number.isFinite(c)) continue;
      const nk = tileKey(nx, ny);
      const ng = gk + c;
      const old = g.get(nk);
      if (old === undefined || ng < old) {
        g.set(nk, ng);
        came.set(nk, k);
        open.push(ng + h(nx, ny), nx, ny);
      }
    }
  }
  return null;
}

class MinHeap {
  private a: [number, number, number][] = [];
  get size() { return this.a.length; }
  push(f: number, x: number, y: number) {
    const a = this.a; a.push([f, x, y]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop(): [number, number] {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return [top[1], top[2]];
  }
}

/**
 * Кэш выборок клеток — шум не пересчитывается повторно.
 * С edits учитывает расчистку (проверяется при каждом обращении, поэтому кэш не устаревает).
 */
export function tileCache(w: World, edits?: WorldEdits) {
  const m = new Map<string, { ground: number; tree: boolean }>();
  return (x: number, y: number) => {
    const k = tileKey(x, y);
    let v = m.get(k);
    if (!v) {
      const ground = sampleTile(w, x, y).ground;
      v = { ground, tree: !!treeAt(w, x, y, ground) };
      m.set(k, v);
    }
    // расчищенная клетка — трава без дерева; «окружённая» расчисткой — трава, дерево (если было) остаётся
    if (edits && clearedGrass(edits.cleared, x, y)) return { ground: G_GRASS, tree: v.tree && !edits.cleared.has(k) };
    return v;
  };
}

/** Цена клетки тропинки из казны. */
export const PATH_COST = 20;

export type PathCheck = { ok: true; cost: number } | { ok: false; reason: string };

/** Можно ли проложить тропинку по клетке: суша, не здание, не дорога. */
export function canPlacePath(w: World, edits: WorldEdits, x: number, y: number): PathCheck {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, reason: 'Некорректные координаты' };
  const k = tileKey(x, y);
  if (edits.paths.has(k)) return { ok: false, reason: 'Здесь уже тропинка' };
  if (edits.roads.has(k)) return { ok: false, reason: 'Здесь дорога' };
  if (isOccupied(edits, x, y)) return { ok: false, reason: 'Здесь здание' };
  if (groundOf(w, edits, x, y) === G_WATER) return { ok: false, reason: 'Вода — нужен мост (дорога)' };
  return { ok: true, cost: PATH_COST };
}

export type PathPlan =
  | { ok: true; tiles: P[]; cost: number }
  | { ok: false; reason: string; at: P | null; tiles: P[] };

/** Проверить линию тропинки целиком: уже проложенные клетки пропускаются, одна плохая — линия не строится. */
export function planPath(w: World, edits: WorldEdits, line: P[]): PathPlan {
  const tiles: P[] = [];
  let cost = 0;
  const seen = new Set<string>();
  for (const p of line) {
    const k = tileKey(p.x, p.y);
    if (edits.paths.has(k) || seen.has(k)) continue;
    const c = canPlacePath(w, edits, p.x, p.y);
    if (!c.ok) return { ok: false, reason: c.reason, at: p, tiles };
    seen.add(k);
    tiles.push(p);
    cost += c.cost;
  }
  if (!tiles.length) return { ok: false, reason: 'Здесь уже тропинка', at: null, tiles };
  return { ok: true, tiles, cost };
}

/** Проложить проверенную линию. Деревья на ней вырубаются. */
export function buildPath(w: World, edits: WorldEdits, line: P[]): PathPlan {
  const plan = planPath(w, edits, line);
  if (!plan.ok) return plan;
  for (const p of plan.tiles) {
    const k = tileKey(p.x, p.y);
    edits.paths.add(k);
    edits.removedTrees.add(k);
  }
  return plan;
}

/** Шаг вне тропинки втрое дороже: жители ходят по тропинкам, а не напрямик по траве. */
export const OFF_PATH_COST = 1.6;

/**
 * Стоимость шага жителя. Ходят только по траве, земле и тропинкам;
 * вода, песок, здания и стволы деревьев непроходимы. Тропинки — дешевле.
 */
export function walkCost(w: World, edits: WorldEdits, paths: Set<string>, tile: ReturnType<typeof tileCache>) {
  return (x: number, y: number) => {
    const k = tileKey(x, y);
    if (edits.occupied.has(k)) return Infinity;
    if (edits.roads.has(k)) return 0.4; // тротуар (и на мосту тоже)
    if (paths.has(k)) return 0.5;
    const t = tile(x, y);
    if (t.ground !== G_GRASS && t.ground !== G_DIRT) return Infinity;
    if (t.tree && !edits.removedTrees.has(k)) return Infinity;
    return OFF_PATH_COST;
  };
}
