import { BUILDING_TYPES, type Building, type BuildingTypeId } from './buildings';
import { canClear, clearTile } from './clearing';
import { tileKey } from './iso';
import { buildPath, planPath, type P } from './paths';
import { buildingAt, canPlace, demolishBuilding, emptyEdits, footprintTiles, placeBuilding, type WorldEdits } from './placement';
import { buildRoad, planRoad, removeRoad, roadLine } from './roads';
import { LAMP_COST, canPlaceLamp, placeLamp } from './street';
import type { World } from './world';

/**
 * Действия редактора и их хранение. Одна и та же проверка на клиенте (подсказка)
 * и на сервере (закон): сервер применяет действие к своей копии правок и сохраняет разницу.
 */

/** Слой правки клетки — как в таблице tile_edits. */
export type TileLayer = 'road' | 'path' | 'lamp' | 'cleared' | 'tree_removed';
export const TILE_LAYERS: TileLayer[] = ['road', 'path', 'lamp', 'cleared', 'tree_removed'];

const layerSet = (e: WorldEdits, l: TileLayer): Set<string> =>
  l === 'road' ? e.roads : l === 'path' ? e.paths : l === 'lamp' ? e.lamps : l === 'cleared' ? e.cleared : e.removedTrees;

/** Мир в базе: сид, казна, здания, правки клеток. Все времена — UTC, мс. */
export interface WorldSnapshot {
  /** Номер версии мира: растёт на каждой правке (защита от одновременных правок). */
  version: number;
  seed: string;
  treasury: number;
  buildings: Building[];
  tiles: { x: number; y: number; layer: TileLayer }[];
}

/** Правки мира из снимка базы (с индексом занятости). */
export function editsFromSnapshot(s: Pick<WorldSnapshot, 'buildings' | 'tiles'>): WorldEdits {
  const e = emptyEdits();
  for (const b of [...s.buildings].sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))) {
    if (!BUILDING_TYPES[b.type]) continue;
    e.buildings.push({ ...b });
    for (const p of footprintTiles(b.type, b.x, b.y)) e.occupied.set(tileKey(p.x, p.y), b.id);
  }
  for (const t of s.tiles) layerSet(e, t.layer)?.add(tileKey(t.x, t.y));
  return e;
}

export function cloneEdits(e: WorldEdits): WorldEdits {
  return {
    buildings: e.buildings.map((b) => ({ ...b })),
    removedTrees: new Set(e.removedTrees), occupied: new Map(e.occupied), cleared: new Set(e.cleared),
    paths: new Set(e.paths), roads: new Set(e.roads), lamps: new Set(e.lamps),
  };
}

export type EditAction =
  | { type: 'build'; building: BuildingTypeId; x: number; y: number }
  | { type: 'road' | 'path'; from: P; to: P }
  | { type: 'lamp' | 'clear' | 'demolish'; x: number; y: number };

export interface EditDiff {
  addBuildings: Building[];
  removeBuildings: string[];
  addTiles: { x: number; y: number; layer: TileLayer }[];
  removeTiles: { x: number; y: number; layer: TileLayer }[];
}

export type ActionResult =
  | { ok: true; cost: number; label: string; diff: EditDiff }
  | { ok: false; reason: string };

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 1_000_000;
/** Длинная линия за раз — признак ошибки или атаки, а не стройки. */
const MAX_LINE = 200;

/** Проверить форму действия (данные пришли из сети — им нельзя доверять). */
export function parseAction(v: unknown): EditAction | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Record<string, unknown>;
  const pt = (p: unknown): P | null => {
    const q = p as Record<string, unknown> | null;
    return q && isInt(q.x) && isInt(q.y) ? { x: q.x, y: q.y } : null;
  };
  switch (a.type) {
    case 'build':
      return typeof a.building === 'string' && a.building in BUILDING_TYPES && isInt(a.x) && isInt(a.y)
        ? { type: 'build', building: a.building as BuildingTypeId, x: a.x, y: a.y } : null;
    case 'road': case 'path': {
      const from = pt(a.from), to = pt(a.to);
      if (!from || !to || Math.abs(from.x - to.x) + Math.abs(from.y - to.y) > MAX_LINE) return null;
      return { type: a.type, from, to };
    }
    case 'lamp': case 'clear': case 'demolish':
      return isInt(a.x) && isInt(a.y) ? { type: a.type, x: a.x, y: a.y } : null;
  }
  return null;
}

function diffEdits(a: WorldEdits, b: WorldEdits): EditDiff {
  const ids = new Set(a.buildings.map((x) => x.id));
  const idsB = new Set(b.buildings.map((x) => x.id));
  const d: EditDiff = {
    addBuildings: b.buildings.filter((x) => !ids.has(x.id)),
    removeBuildings: a.buildings.filter((x) => !idsB.has(x.id)).map((x) => x.id),
    addTiles: [], removeTiles: [],
  };
  const xy = (k: string) => { const i = k.indexOf(','); return { x: +k.slice(0, i), y: +k.slice(i + 1) }; };
  for (const layer of TILE_LAYERS) {
    const sa = layerSet(a, layer), sb = layerSet(b, layer);
    for (const k of sb) if (!sa.has(k)) d.addTiles.push({ ...xy(k), layer });
    for (const k of sa) if (!sb.has(k)) d.removeTiles.push({ ...xy(k), layer });
  }
  return d;
}

/**
 * Применить действие к правкам (на месте) при казне treasury. Возвращает цену и разницу для базы.
 * Ничего не меняет, если действие нельзя выполнить.
 */
export function applyAction(w: World, edits: WorldEdits, treasury: number, a: EditAction, now: number): ActionResult {
  const before = cloneEdits(edits);
  const fail = (reason: string): ActionResult => ({ ok: false, reason });
  const money = (cost: number) => treasury >= cost;
  let cost = 0, label = '';

  switch (a.type) {
    case 'build': {
      const t = BUILDING_TYPES[a.building];
      const c = canPlace(w, edits, a.building, a.x, a.y);
      if (!c.ok) return fail(c.reason);
      if (!money(t.cost)) return fail('Не хватает денег в казне');
      if (!placeBuilding(w, edits, a.building, a.x, a.y, now)) return fail('Нельзя построить');
      cost = t.cost; label = `Построить: ${t.name}`;
      break;
    }
    case 'road': case 'path': {
      const line = roadLine(a.from, a.to);
      const plan = a.type === 'road' ? planRoad(w, edits, line) : planPath(w, edits, line);
      if (!plan.ok) return fail(plan.reason);
      if (!money(plan.cost)) return fail('Не хватает денег в казне');
      const done = a.type === 'road' ? buildRoad(w, edits, line) : buildPath(w, edits, line);
      if (!done.ok) return fail(done.reason);
      cost = done.cost; label = a.type === 'road' ? 'Дорога' : 'Тропинка';
      break;
    }
    case 'lamp': {
      const c = canPlaceLamp(w, edits, a.x, a.y);
      if (!c.ok) return fail(c.reason);
      if (!money(LAMP_COST)) return fail('Не хватает денег в казне');
      placeLamp(w, edits, a.x, a.y);
      cost = LAMP_COST; label = 'Фонарь';
      break;
    }
    case 'clear': {
      const c = canClear(w, edits, a.x, a.y, edits.paths);
      if (!c.ok) return fail(c.reason);
      if (!money(c.cost)) return fail('Не хватает денег в казне');
      clearTile(w, edits, a.x, a.y, edits.paths);
      cost = c.cost; label = c.label;
      break;
    }
    case 'demolish': {
      const k = tileKey(a.x, a.y);
      const b = buildingAt(edits, a.x, a.y);
      if (b) { demolishBuilding(edits, b.id); label = `Снести: ${BUILDING_TYPES[b.type].name}`; }
      else if (edits.lamps.has(k)) { edits.lamps.delete(k); label = 'Убрать фонарь'; }
      else if (edits.roads.has(k)) { removeRoad(w, edits, a.x, a.y); label = 'Убрать дорогу'; }
      else if (edits.paths.has(k)) { edits.paths.delete(k); label = 'Убрать тропинку'; }
      else return fail('Здесь нечего сносить');
      break;
    }
  }
  return { ok: true, cost, label, diff: diffEdits(before, edits) };
}
