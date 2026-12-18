import { G_WATER } from './constants';
import { tileKey } from './iso';
import { groundOf, isOccupied, type WorldEdits } from './placement';
import type { World } from './world';

/** Уличное освещение. Фонарь стоит на клетке у дороги и светит в её сторону. */

export const LAMP_COST = 400;

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Направление к соседней дороге (куда наклонён фонарь) или null — дороги рядом нет. */
export function lampFacing(edits: WorldEdits, x: number, y: number): { dx: number; dy: number } | null {
  for (const [dx, dy] of N4) if (edits.roads.has(tileKey(x + dx, y + dy))) return { dx, dy };
  return null;
}

export type LampCheck = { ok: true; cost: number } | { ok: false; reason: string };

/** Фонарь — на суше рядом с дорогой, не на здании, не на самой дороге и не вплотную к другому фонарю. */
export function canPlaceLamp(w: World, edits: WorldEdits, x: number, y: number): LampCheck {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, reason: 'Некорректные координаты' };
  const k = tileKey(x, y);
  if (edits.lamps.has(k)) return { ok: false, reason: 'Здесь уже фонарь' };
  if (edits.roads.has(k)) return { ok: false, reason: 'Ставьте у дороги, а не на неё' };
  if (isOccupied(edits, x, y)) return { ok: false, reason: 'Здесь здание' };
  if (groundOf(w, edits, x, y) === G_WATER) return { ok: false, reason: 'Вода' };
  if (!lampFacing(edits, x, y)) return { ok: false, reason: 'Фонарь ставится рядом с дорогой' };
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++)
      if ((i || j) && edits.lamps.has(tileKey(x + i, y + j))) return { ok: false, reason: 'Слишком близко к другому фонарю' };
  return { ok: true, cost: LAMP_COST };
}

export function placeLamp(w: World, edits: WorldEdits, x: number, y: number): boolean {
  if (!canPlaceLamp(w, edits, x, y).ok) return false;
  const k = tileKey(x, y);
  edits.lamps.add(k);
  edits.removedTrees.add(k);
  return true;
}
