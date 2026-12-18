import { BUILDING_SETTINGS, STAGE_NAMES } from './buildingConfig';
export type StageId = 'site' | 'pit' | 'foundation' | 'walls' | 'done';
export const STAGES: StageId[] = ['site', 'pit', 'foundation', 'walls', 'done'];

/** Названия стадий — из buildingConfig.ts. */
export const STAGE_LABEL: Record<StageId, string> = STAGE_NAMES;

export interface BuildingType {
  id: string;
  name: string;
  /** Footprint в клетках: w по оси x, h по оси y. */
  w: number;
  h: number;
  /** Высота стен в пикселях (без крыши). */
  heightPx: number;
  /** Высота конька скатной крыши, 0 — плоская. */
  roofPx: number;
  floors: number;
  cost: number;
  /** Длительность каждой стадии до 'done' в секундах. */
  stageSeconds: Record<Exclude<StageId, 'done'>, number>;
}

/** Цена, название и время стадий (минуты → секунды) из buildingConfig.ts. */
function settings(id: keyof typeof BUILDING_SETTINGS) {
  const c = BUILDING_SETTINGS[id], m = c.minutes;
  return {
    name: c.name, cost: c.cost,
    stageSeconds: { site: m.site * 60, pit: m.pit * 60, foundation: m.foundation * 60, walls: m.walls * 60 },
  };
}

/** Геометрия зданий (связана со спрайтами). Цены и время стройки — в buildingConfig.ts. */
export const BUILDING_TYPES = {
  /** Домик 2×2 с двориком: footprint 3×3, дом стоит в дальнем углу. */
  cottage: {
    id: 'cottage', w: 3, h: 3, heightPx: 14, roofPx: 10, floors: 1, ...settings('cottage'),
  },
  panel5: {
    id: 'panel5', w: 2, h: 3, heightPx: 58, roofPx: 0, floors: 5, ...settings('panel5'),
  },
} satisfies Record<string, BuildingType>;

export type BuildingTypeId = keyof typeof BUILDING_TYPES;

export interface Building {
  id: string;
  type: BuildingTypeId;
  x: number;
  y: number;
  /** Unix-время начала стройки, мс. */
  startedAt: number;
}

/**
 * Клетка перед входом: снаружи передней левой грани (сторона y+),
 * посередине по x. Отсюда начинаются тропинки, сюда приходят жители.
 */
export function doorTile(b: { type: BuildingTypeId; x: number; y: number }) {
  const t = BUILDING_TYPES[b.type];
  return { x: b.x + Math.floor(t.w / 2), y: b.y + t.h };
}

/**
 * Текущая стадия по времени. Сервер не «тикает» стройку —
 * любой клиент вычисляет стадию сам из startedAt.
 * timeScale > 1 ускоряет время (для отладки).
 */
export function getStage(b: Building, now: number, timeScale = 1) {
  const t = BUILDING_TYPES[b.type];
  let elapsed = ((now - b.startedAt) / 1000) * timeScale;
  for (let i = 0; i < STAGES.length - 1; i++) {
    const id = STAGES[i] as Exclude<StageId, 'done'>;
    const dur = t.stageSeconds[id];
    if (elapsed < dur) return { stage: id, index: i, progress: elapsed / dur };
    elapsed -= dur;
  }
  return { stage: 'done' as StageId, index: STAGES.length - 1, progress: 1 };
}
