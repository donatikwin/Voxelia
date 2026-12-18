import { G_WATER } from './constants';
import { BUILDING_TYPES, doorTile, type Building, type BuildingTypeId } from './buildings';
import { tileKey } from './iso';
import { sampleTile, type World } from './world';

/** Изменения мира поверх генерации. Позже — таблицы buildings и tile_edits в Supabase. */
export interface WorldEdits {
  buildings: Building[];
  /** Вырубленные деревья, ключи tileKey. */
  removedTrees: Set<string>;
  /** Индекс занятости: tileKey → id здания. O(1) вместо перебора всех зданий. */
  occupied: Map<string, string>;
}

export const emptyEdits = (): WorldEdits => ({ buildings: [], removedTrees: new Set(), occupied: new Map() });

/** Минимальный зазор между зданиями в клетках — место под тропинку и вход. */
export const BUILDING_GAP = 1;
/** Запас поля воды под зданием (≈ полклетки от кромки берега). */
export const WATER_MARGIN = 0.006;

export function footprintTiles(type: BuildingTypeId, x: number, y: number) {
  const t = BUILDING_TYPES[type];
  const out: { x: number; y: number }[] = [];
  for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) out.push({ x: x + i, y: y + j });
  return out;
}

export function buildingAt(edits: WorldEdits, x: number, y: number): Building | undefined {
  const id = edits.occupied.get(tileKey(x, y));
  return id ? edits.buildings.find((b) => b.id === id) : undefined;
}

export const isOccupied = (edits: WorldEdits, x: number, y: number) => edits.occupied.has(tileKey(x, y));

export type PlaceCheck = { ok: true } | { ok: false; reason: string };

/**
 * Можно ли поставить здание. Одна и та же проверка на клиенте (подсказка) и на сервере (закон):
 * целые координаты, вся площадка на суше, не пересекается с другими зданиями
 * и держит зазор BUILDING_GAP, перед входом — проходимая клетка.
 */
export function canPlace(w: World, edits: WorldEdits, type: BuildingTypeId, x: number, y: number): PlaceCheck {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, reason: 'Некорректные координаты' };
  const t = BUILDING_TYPES[type];
  if (!t) return { ok: false, reason: 'Неизвестный тип здания' };

  for (const p of footprintTiles(type, x, y)) {
    if (isOccupied(edits, p.x, p.y)) return { ok: false, reason: 'Пересекается с другим зданием' };
    const s = sampleTile(w, p.x, p.y);
    if (s.ground === G_WATER) return { ok: false, reason: 'Вода' };
    // берег рисуется плавной кривой, поэтому держим запас от кромки воды
    if (s.fields.water < WATER_MARGIN) return { ok: false, reason: 'Слишком близко к воде' };
  }
  for (let j = y - BUILDING_GAP; j < y + t.h + BUILDING_GAP; j++)
    for (let i = x - BUILDING_GAP; i < x + t.w + BUILDING_GAP; i++)
      if (isOccupied(edits, i, j)) return { ok: false, reason: 'Слишком близко к другому зданию' };

  const d = doorTile({ type, x, y });
  if (sampleTile(w, d.x, d.y).ground === G_WATER) return { ok: false, reason: 'Вход упирается в воду' };
  return { ok: true };
}

/** Ставит здание и вырубает деревья под ним. Возвращает новое здание или null. */
export function placeBuilding(w: World, edits: WorldEdits, type: BuildingTypeId, x: number, y: number, now: number): Building | null {
  if (!canPlace(w, edits, type, x, y).ok) return null;
  const b: Building = { id: `${type}-${x}-${y}-${now}`, type, x, y, startedAt: now };
  edits.buildings.push(b);
  for (const p of footprintTiles(type, x, y)) {
    const k = tileKey(p.x, p.y);
    edits.removedTrees.add(k);
    edits.occupied.set(k, b.id);
  }
  return b;
}
