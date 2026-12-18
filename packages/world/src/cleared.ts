import { tileKey } from './iso';

/**
 * Стала ли клетка травой из-за расчистки. Да, если её расчистили сами,
 * или если все 4 её угла касаются расчищенных клеток: тогда берег вокруг неё
 * рисуется травой целиком (см. CLEARED_FIELD в chunk.ts), и правила должны видеть то же, что игрок.
 * Например, лужа в одну клетку посреди засеянного песка исчезает и по картинке, и по правилам.
 */
export function clearedGrass(cleared: ReadonlySet<string>, x: number, y: number): boolean {
  if (!cleared.size) return false;
  if (cleared.has(tileKey(x, y))) return true;
  for (const [X, Y] of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]])
    if (!cornerCleared(cleared, X, Y)) return false;
  return true;
}

/** Угол (X, Y) касается расчищенной клетки — в нём поля рельефа «трава». */
export function cornerCleared(cleared: ReadonlySet<string>, X: number, Y: number) {
  return cleared.has(tileKey(X - 1, Y - 1)) || cleared.has(tileKey(X, Y - 1)) || cleared.has(tileKey(X - 1, Y)) || cleared.has(tileKey(X, Y));
}
