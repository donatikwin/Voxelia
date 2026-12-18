import { G_DIRT, G_GRASS, G_SAND, G_WATER } from './constants';
import { BUILDING_TYPES, doorTile, type Building } from './buildings';
import { tileKey } from './iso';
import { isOccupied, type WorldEdits } from './placement';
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

/** Кэш выборок клеток на время одного расчёта — шум не пересчитывается повторно. */
export function tileCache(w: World) {
  const m = new Map<string, { ground: number; tree: boolean }>();
  return (x: number, y: number) => {
    const k = tileKey(x, y);
    let v = m.get(k);
    if (!v) {
      const ground = sampleTile(w, x, y).ground;
      v = { ground, tree: !!treeAt(w, x, y, ground) };
      m.set(k, v);
    }
    return v;
  };
}

/**
 * Тропинки между зданиями — производные данные: вычисляются из зданий детерминированно,
 * в базе не хранятся. Каждый дом соединяется со своим ближайшим соседом (от входа ко входу).
 * Тропинка предпочитает уже протоптанные клетки, обходит воду, здания и по возможности лес.
 */
export function computePaths(w: World, edits: WorldEdits): Set<string> {
  const paths = new Set<string>();
  const tile = tileCache(w);
  const blds = [...edits.buildings].sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));

  const cost = (x: number, y: number) => {
    if (isOccupied(edits, x, y)) return Infinity;
    const t = tile(x, y);
    if (t.ground === G_WATER) return Infinity;
    if (paths.has(tileKey(x, y))) return 0.35;
    const treeHere = t.tree && !edits.removedTrees.has(tileKey(x, y));
    if (treeHere) return 6;
    return t.ground === G_DIRT ? 0.9 : t.ground === G_SAND ? 1.8 : 1;
  };
  const add = (p: P[] | null) => { if (p) for (const q of p) paths.add(tileKey(q.x, q.y)); };

  const linked = new Set<string>();
  for (const a of blds) {
    const da = doorTile(a);
    add([da]);
    let best: Building | null = null, bestD = Infinity;
    for (const b of blds) {
      if (b === a) continue;
      const db = doorTile(b);
      const d = Math.abs(da.x - db.x) + Math.abs(da.y - db.y);
      if (d < bestD) { bestD = d; best = b; }
    }
    if (best && bestD <= 70) {
      const key = [a.id, best.id].sort().join('|');
      if (linked.has(key)) continue;
      linked.add(key);
      add(findPath(da, doorTile(best), cost, 6000, 0.35));
    } else {
      // одинокий дом: короткая тропка от крыльца
      const t = BUILDING_TYPES[a.type];
      const stub: P[] = [];
      for (let i = 1; i <= 3; i++) {
        const p = { x: da.x, y: da.y + i };
        if (!Number.isFinite(cost(p.x, p.y))) break;
        stub.push(p);
      }
      if (t) add(stub);
    }
  }
  return paths;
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
    if (paths.has(k)) return 0.5;
    const t = tile(x, y);
    if (t.ground !== G_GRASS && t.ground !== G_DIRT) return Infinity;
    if (t.tree && !edits.removedTrees.has(k)) return Infinity;
    return OFF_PATH_COST;
  };
}
