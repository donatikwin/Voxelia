import { TILE_W, TILE_H, CHUNK } from './constants';

/**
 * Экранная точка ВЕРХНЕГО угла ромба клетки (x, y).
 * Ромб: верх (sx, sy), право (sx+W/2, sy+H/2), низ (sx, sy+H), лево (sx−W/2, sy+H/2), где W×H = TILE_W×TILE_H.
 */
export const tileToScreen = (x: number, y: number) => ({
  sx: (x - y) * (TILE_W / 2),
  sy: (x + y) * (TILE_H / 2),
});

/** Центр ромба клетки — сюда «встают» деревья и жители. */
export const tileCenter = (x: number, y: number) => {
  const { sx, sy } = tileToScreen(x, y);
  return { sx, sy: sy + TILE_H / 2 };
};

/** Дробные координаты клетки по экранной точке (обратное преобразование). */
export const screenToTileF = (sx: number, sy: number) => ({
  x: sy / TILE_H + sx / TILE_W,
  y: sy / TILE_H - sx / TILE_W,
});

/** Целая клетка под экранной точкой. */
export const screenToTile = (sx: number, sy: number) => {
  const f = screenToTileF(sx, sy);
  return { x: Math.floor(f.x), y: Math.floor(f.y) };
};

export const tileToChunk = (x: number, y: number) => ({
  cx: Math.floor(x / CHUNK),
  cy: Math.floor(y / CHUNK),
});

export const chunkKey = (cx: number, cy: number) => `${cx},${cy}`;
export const tileKey = (x: number, y: number) => `${x},${y}`;

/** Экранный прямоугольник, который занимает чанк. */
export function chunkScreenBounds(cx: number, cy: number) {
  const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = x0 + CHUNK - 1, y1 = y0 + CHUNK - 1;
  const minX = tileToScreen(x0, y1).sx - TILE_W / 2;
  const maxX = tileToScreen(x1, y0).sx + TILE_W / 2;
  const minY = tileToScreen(x0, y0).sy;
  const maxY = tileToScreen(x1, y1).sy + TILE_H;
  return { minX, minY, width: maxX - minX, height: maxY - minY };
}
