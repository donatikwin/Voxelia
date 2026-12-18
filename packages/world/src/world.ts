import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import alea from 'alea';
import { G_DIRT, G_GRASS, G_SAND, G_WATER } from './constants';
import { hashString, hash2 } from './hash';

export interface World {
  seed: string;
  seedNum: number;
  n: {
    elev: NoiseFunction2D;
    detail: NoiseFunction2D;
    forest: NoiseFunction2D;
    grove: NoiseFunction2D;
    river: NoiseFunction2D;
    width: NoiseFunction2D;
    warpX: NoiseFunction2D;
    warpY: NoiseFunction2D;
    flowers: NoiseFunction2D;
  };
  spawn: { x: number; y: number };
}

/** Радиус поляны вокруг стартовой точки, где не растёт лес. */
export const SPAWN_CLEARING = 6;

export function createWorld(seed: string): World {
  const mk = (salt: string) => createNoise2D(alea(`${seed}:${salt}`));
  const w: World = {
    seed,
    seedNum: hashString(seed),
    n: {
      elev: mk('elev'),
      detail: mk('detail'),
      forest: mk('forest'),
      grove: mk('grove'),
      river: mk('river'),
      width: mk('width'),
      warpX: mk('warpX'),
      warpY: mk('warpY'),
      flowers: mk('flowers'),
    },
    spawn: { x: 0, y: 0 },
  };
  w.spawn = findSpawn(w);
  return w;
}

function fbm(n: NoiseFunction2D, x: number, y: number, octaves: number) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += n(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/**
 * Непрерывные поля рельефа в произвольной точке (X, Y) — координаты клеток,
 * центр клетки (x, y) = (x + 0.5, y + 0.5).
 * Знак поля задаёт тип земли: water < 0 → вода, sand < 0 → песок, dirt < 0 → земля.
 * Благодаря непрерывности берега можно рисовать попиксельно и плавно.
 */
export interface TerrainFields {
  water: number;
  sand: number;
  dirt: number;
  elevation: number;
}

export function terrainFields(w: World, X: number, Y: number): TerrainFields {
  const e = fbm(w.n.elev, X / 170, Y / 170, 4);

  // Река: «нулевая линия» шума. Двухуровневое искажение координат даёт
  // крупные меандры + мелкие изгибы, поэтому русло не идёт ровным каналом.
  const wx = X + 60 * w.n.warpX(X / 150, Y / 150) + 9 * w.n.warpY(X / 28 + 71, Y / 28 - 13);
  const wy = Y + 60 * w.n.warpY(X / 150, Y / 150) + 9 * w.n.warpX(X / 28 - 37, Y / 28 + 91);
  const riverDist = Math.abs(w.n.river(wx / 300, wy / 300));
  // Ширина плавно меняется вдоль русла: от ~1.5 до ~4 клеток.
  const width = 0.006 + 0.01 * ((w.n.width(X / 160, Y / 160) + 1) / 2);

  const water = Math.min(riverDist - width, (e + 0.45) * 0.8);
  // Пляж тоже разной ширины: где-то полоска, где-то коса.
  const shore = 0.0035 + 0.006 * ((w.n.width(X / 45 + 300, Y / 45 - 300) + 1) / 2);
  const dirt = (fbm(w.n.detail, X / 16, Y / 16, 2) - 0.5) * -1;

  return { water, sand: water - shore, dirt, elevation: e };
}

export function classifyFields(f: { water: number; sand: number; dirt: number }): number {
  if (f.water < 0) return G_WATER;
  if (f.sand < 0) return G_SAND;
  if (f.dirt < 0) return G_DIRT;
  return G_GRASS;
}

export interface TileSample {
  ground: number;
  fields: TerrainFields;
}

/** Всё о клетке, что вычисляется из сида. Чистая функция: клиент и сервер получат одно и то же. */
export function sampleTile(w: World, x: number, y: number): TileSample {
  const fields = terrainFields(w, x + 0.5, y + 0.5);
  return { ground: classifyFields(fields), fields };
}

export const groundAt = (w: World, x: number, y: number) => sampleTile(w, x, y).ground;

export const TREE_KINDS = ['pine', 'birch', 'bush'] as const;
export type TreeKind = (typeof TREE_KINDS)[number];

export interface Tree {
  x: number;
  y: number;
  kind: TreeKind;
  /** Вариант спрайта внутри вида. */
  variant: number;
  /** Сдвиг внутри клетки в долях ширины/высоты тайла (небольшой, чтобы не ломать сортировку глубины). */
  ox: number;
  oy: number;
}

/** Дерево на клетке (или null). Зависит только от сида и координат. */
export function treeAt(w: World, x: number, y: number, ground: number): Tree | null {
  if (ground !== G_GRASS && ground !== G_DIRT) return null;

  let density = (fbm(w.n.forest, x / 70, y / 70, 3) + 1) / 2; // 0..1
  const dx = x - w.spawn.x, dy = y - w.spawn.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < SPAWN_CLEARING * 2) density *= smoothstep(SPAWN_CLEARING, SPAWN_CLEARING * 2, d);

  let p = Math.min(0.85, Math.max(0, (density - 0.38) * 2.2));
  if (ground === G_DIRT) p *= 0.3;
  if (hash2(w.seedNum, x, y, 1) >= p) return null;

  const grove = (w.n.grove(x / 25, y / 25) + 1) / 2;
  const r = hash2(w.seedNum, x, y, 2);
  const kind: TreeKind = r < 0.12 ? 'bush' : r < 0.12 + grove * 0.75 ? 'birch' : 'pine';
  return {
    x, y, kind,
    variant: Math.floor(hash2(w.seedNum, x, y, 3) * 3),
    ox: (hash2(w.seedNum, x, y, 4) - 0.5) * 0.19,
    oy: (hash2(w.seedNum, x, y, 5) - 0.5) * 0.12,
  };
}

/** Мелкий декор на земле (запекается в текстуру чанка, на проходимость не влияет). */
export type GroundDecor = 'flower' | 'tuft' | 'stone' | 'pebbles';

export function decorAt(w: World, x: number, y: number, ground: number, nearWater: boolean): { kind: GroundDecor; variant: number } | null {
  const r = hash2(w.seedNum, x, y, 11);
  const variant = Math.floor(hash2(w.seedNum, x, y, 12) * 4);
  if (ground === G_SAND) {
    if (nearWater && r < 0.22) return { kind: r < 0.1 ? 'stone' : 'pebbles', variant };
    return r < 0.04 ? { kind: 'pebbles', variant } : null;
  }
  if (ground === G_GRASS) {
    // цветы растут полянками, а не равномерным шумом
    const meadow = (w.n.flowers(x / 18, y / 18) + 1) / 2;
    if (r < Math.max(0, meadow - 0.55) * 0.9) return { kind: 'flower', variant };
    if (r > 0.94) return { kind: 'tuft', variant };
    if (r > 0.925 && nearWater) return { kind: 'stone', variant };
  }
  if (ground === G_DIRT && r < 0.06) return { kind: 'pebbles', variant };
  return null;
}

function smoothstep(a: number, b: number, t: number) {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Ищем сушу рядом с (0,0), где помещается стартовый пятачок 7×7. */
function findSpawn(w: World) {
  for (let r = 0; r < 400; r += 3) {
    const steps = r === 0 ? 1 : 16;
    for (let a = 0; a < steps; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = Math.round(Math.cos(ang) * r), y = Math.round(Math.sin(ang) * r);
      let ok = true;
      for (let j = -3; j <= 3 && ok; j++)
        for (let i = -3; i <= 3 && ok; i++)
          if (sampleTile(w, x + i, y + j).ground !== G_GRASS) ok = false;
      if (ok) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}
