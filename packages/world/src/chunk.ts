import { CHUNK, G_WATER } from './constants';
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

export function generateChunk(w: World, cx: number, cy: number): ChunkData {
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const ground = new Uint8Array(CHUNK * CHUNK);
  for (let ly = 0; ly < CHUNK; ly++)
    for (let lx = 0; lx < CHUNK; lx++) ground[ly * CHUNK + lx] = sampleTile(w, x0 + lx, y0 + ly).ground;

  const g = (x: number, y: number) =>
    x >= x0 && y >= y0 && x < x0 + CHUNK && y < y0 + CHUNK ? ground[(y - y0) * CHUNK + (x - x0)] : sampleTile(w, x, y).ground;

  const trees: Tree[] = [];
  const decor: ChunkData['decor'] = [];
  for (let ly = 0; ly < CHUNK; ly++)
    for (let lx = 0; lx < CHUNK; lx++) {
      const x = x0 + lx, y = y0 + ly, gr = ground[ly * CHUNK + lx];
      const t = treeAt(w, x, y, gr);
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
    }

  return { cx, cy, ground, trees, decor, corners: { water, sand, dirt } };
}
