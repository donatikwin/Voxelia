import {
  CHUNK, CORNERS, G_SAND, G_WATER, HALF_W, TILE_H, TILE_W, chunkScreenBounds, classifyFields, hash2, tileToScreen,
  type ChunkData,
} from '@voxelia/world';

/**
 * Попиксельная отрисовка клеток на стыке типов земли (берега, края пятен).
 * ЧИСТАЯ функция без DOM и pixi.js — выполняется в фоновом потоке (chunkWorker.ts),
 * чтобы тяжёлый попиксельный цикл не отнимал время у кадра.
 */

export const GROUND_VARIANTS = 4;
/** Порог «почти берег»: клетки рядом с кромкой рисуются попиксельно, чтобы пена не обрывалась. */
const NEAR_WATER = 0.003, NEAR_SAND = 0.0015;
const FOAM = 0.0013, SHALLOW = 0.003, WET = 0.0012;

export interface TileInput {
  /** Пиксели тайлов земли [класс][вариант], RGBA TILE_W×TILE_H. */
  groundPx: Uint8ClampedArray[][];
  foam: [number, number, number];
  wet: [number, number, number];
  shallow: [number, number, number];
}

export interface MixResult {
  /** 1 — клетка нарисована попиксельно (обычный тайл для неё не нужен). */
  mask: Uint8Array;
  /** Пиксели смешанных клеток в координатах текстуры чанка (x, y — смещение bbox). */
  pixels: Uint8ClampedArray | null;
  x: number; y: number; w: number; h: number;
}

function uv(px: number, py: number) {
  const cx = px + 0.5 - TILE_W / 2, cy = py + 0.5;
  return { u: cy / TILE_H + cx / TILE_W, v: cy / TILE_H - cx / TILE_W };
}

export function composeMixed(data: ChunkData, seedNum: number, t: TileInput): MixResult {
  const { cx, cy } = data;
  const { water: cw, sand: cs, dirt: cd } = data.corners;
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const b = chunkScreenBounds(cx, cy);
  const mask = new Uint8Array(CHUNK * CHUNK);
  const mixed: [number, number][] = [];

  for (let ly = 0; ly < CHUNK; ly++)
    for (let lx = 0; lx < CHUNK; lx++) {
      const g = data.ground[ly * CHUNK + lx];
      for (const [i, j] of [[lx, ly], [lx + 1, ly], [lx, ly + 1], [lx + 1, ly + 1]]) {
        const k = j * CORNERS + i;
        const c = classifyFields({ water: cw[k], sand: cs[k], dirt: cd[k] });
        if (c !== g || Math.abs(cw[k]) < NEAR_WATER || (g !== G_WATER && Math.abs(cs[k]) < NEAR_SAND)) {
          mask[ly * CHUNK + lx] = 1;
          mixed.push([lx, ly]);
          break;
        }
      }
    }
  if (!mixed.length) return { mask, pixels: null, x: 0, y: 0, w: 0, h: 0 };

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [lx, ly] of mixed) {
    const p = tileToScreen(x0 + lx, y0 + ly);
    const px = p.sx - HALF_W - b.minX, py = p.sy - b.minY;
    minX = Math.min(minX, px); minY = Math.min(minY, py); maxX = Math.max(maxX, px + TILE_W); maxY = Math.max(maxY, py + TILE_H);
  }
  const W = maxX - minX, H = maxY - minY;
  const out = new Uint8ClampedArray(W * H * 4);
  for (const [lx, ly] of mixed) {
    const x = x0 + lx, y = y0 + ly;
    const p = tileToScreen(x, y);
    const ox = p.sx - HALF_W - b.minX - minX, oy = p.sy - b.minY - minY;
    const v = Math.floor(hash2(seedNum, x, y, 9) * GROUND_VARIANTS);
    const k00 = ly * CORNERS + lx, k10 = k00 + 1, k01 = k00 + CORNERS, k11 = k01 + 1;
    const shape = t.groundPx[0][v];
    for (let py = 0; py < TILE_H; py++)
      for (let px = 0; px < TILE_W; px++) {
        // форма клетки — из альфы самих тайлов: стыки с обычными тайлами совпадают пиксель в пиксель
        const i = (py * TILE_W + px) * 4;
        if (!shape[i + 3]) continue;
        const { u, v: vv } = uv(px, py);
        const a = (1 - u) * (1 - vv), bb = u * (1 - vv), c = (1 - u) * vv, d = u * vv;
        const jitter = hash2(seedNum, ox + px + minX + b.minX, oy + py + minY + b.minY, 31) - 0.5;
        const fw = cw[k00] * a + cw[k10] * bb + cw[k01] * c + cw[k11] * d + jitter * 0.0006;
        const fs = cs[k00] * a + cs[k10] * bb + cs[k01] * c + cs[k11] * d + jitter * 0.0012;
        const fd = cd[k00] * a + cd[k10] * bb + cd[k01] * c + cd[k11] * d + jitter * 0.05;
        const cls = classifyFields({ water: fw, sand: fs, dirt: fd });
        const src = t.groundPx[cls][v];
        let r = src[i], g = src[i + 1], bl = src[i + 2];
        if (cls === G_WATER) {
          if (fw > -FOAM) [r, g, bl] = t.foam;
          else if (fw > -SHALLOW && ((px + py) & 1)) [r, g, bl] = t.shallow;
        } else if (cls === G_SAND && fw < WET) [r, g, bl] = t.wet;
        const o = ((oy + py) * W + ox + px) * 4;
        out[o] = r; out[o + 1] = g; out[o + 2] = bl; out[o + 3] = 255;
      }
  }
  return { mask, pixels: out, x: minX, y: minY, w: W, h: H };
}
