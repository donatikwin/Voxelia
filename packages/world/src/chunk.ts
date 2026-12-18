import { CHUNK, G_GRASS, G_WATER } from './constants';
import { tileKey } from './iso';
import { clearedGrass, cornerCleared } from './cleared';
import { decorAt, sampleTile, terrainFields, treeAt, type GroundDecor, type Tree, type World } from './world';

export interface ChunkData {
  cx: number;
  cy: number;
  /** Индексы GROUND, row-major: [ly * CHUNK + lx]. */
  ground: Uint8Array;
  trees: Tree[];
  decor: { x: number; y: number; kind: GroundDecor; variant: number }[];
  /**
   * Поля рельефа в УГЛАХ клеток, (CHUNK+1)² точек, row-major.
   * Нужны рендеру для плавных переходов вода/песок/трава/земля внутри клетки.
   */
  corners: { water: Float32Array; sand: Float32Array; dirt: Float32Array };
}

export const CORNERS = CHUNK + 1;

/**
 * Поля в углу расчищенной клетки: заведомо «трава» с запасом больше порогов берега,
 * чтобы клетка рисовалась обычным тайлом, а соседние — плавно переходили в неё.
 */
const CLEARED_FIELD = { water: 0.006, sand: 0.003, dirt: 0.08 };

/** Клетки, чья расчистка влияет на чанк (сам чанк + кайма в 2 клетки: общие углы и соседи соседей). */
export function clearedForChunk(cleared: Iterable<string>, cx: number, cy: number): string[] {
  const x0 = cx * CHUNK - 2, y0 = cy * CHUNK - 2, x1 = cx * CHUNK + CHUNK + 1, y1 = cy * CHUNK + CHUNK + 1;
  const out: string[] = [];
  for (const k of cleared) {
    const i = k.indexOf(',');
    const x = +k.slice(0, i), y = +k.slice(i + 1);
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) out.push(k);
  }
  return out;
}

/** cleared — расчищенные клетки (tileKey): на них трава, без деревьев, берег вокруг перерисовывается. */
export function generateChunk(w: World, cx: number, cy: number, cleared: ReadonlySet<string> = EMPTY): ChunkData {
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const isCleared = (x: number, y: number) => cleared.size > 0 && cleared.has(tileKey(x, y));
  const isGrass = (x: number, y: number) => clearedGrass(cleared, x, y);
  const ground = new Uint8Array(CHUNK * CHUNK);
  /** Земля без правок — деревья растут по ней (расчистка не сажает новых деревьев). */
  const natural = new Uint8Array(CHUNK * CHUNK);
  for (let ly = 0; ly < CHUNK; ly++)
    for (let lx = 0; lx < CHUNK; lx++) {
      const i = ly * CHUNK + lx;
      natural[i] = sampleTile(w, x0 + lx, y0 + ly).ground;
      ground[i] = isGrass(x0 + lx, y0 + ly) ? G_GRASS : natural[i];
    }

  const g = (x: number, y: number) =>
    x >= x0 && y >= y0 && x < x0 + CHUNK && y < y0 + CHUNK ? ground[(y - y0) * CHUNK + (x - x0)]
      : isGrass(x, y) ? G_GRASS : sampleTile(w, x, y).ground;

  const trees: Tree[] = [];
  const decor: ChunkData['decor'] = [];
  for (let ly = 0; ly < CHUNK; ly++)
    for (let lx = 0; lx < CHUNK; lx++) {
      const x = x0 + lx, y = y0 + ly, gr = ground[ly * CHUNK + lx];
      const t = isCleared(x, y) ? null : treeAt(w, x, y, natural[ly * CHUNK + lx]);
      if (t) { trees.push(t); continue; }
      if (gr === G_WATER) continue;
      const nearWater = g(x - 1, y) === G_WATER || g(x + 1, y) === G_WATER || g(x, y - 1) === G_WATER || g(x, y + 1) === G_WATER;
      const d = decorAt(w, x, y, gr, nearWater);
      if (d) decor.push({ x, y, ...d });
    }

  const water = new Float32Array(CORNERS * CORNERS);
  const sand = new Float32Array(CORNERS * CORNERS);
  const dirt = new Float32Array(CORNERS * CORNERS);
  for (let j = 0; j < CORNERS; j++)
    for (let i = 0; i < CORNERS; i++) {
      const f = terrainFields(w, x0 + i, y0 + j);
      const k = j * CORNERS + i;
      water[k] = f.water; sand[k] = f.sand; dirt[k] = f.dirt;
      // угол касается расчищенной клетки — в нём трава
      const X = x0 + i, Y = y0 + j;
      if (cleared.size && cornerCleared(cleared, X, Y)) {
        water[k] = Math.max(water[k], CLEARED_FIELD.water);
        sand[k] = Math.max(sand[k], CLEARED_FIELD.sand);
        dirt[k] = Math.max(dirt[k], CLEARED_FIELD.dirt);
      }
    }

  return { cx, cy, ground, trees, decor, corners: { water, sand, dirt } };
}

const EMPTY: ReadonlySet<string> = new Set();
