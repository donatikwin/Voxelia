export type StageId = 'site' | 'pit' | 'foundation' | 'walls' | 'done';
export const STAGES: StageId[] = ['site', 'pit', 'foundation', 'walls', 'done'];

export const STAGE_LABEL: Record<StageId, string> = {
  site: 'Огороженная площадка',
  pit: 'Котлован',
  foundation: 'Фундамент',
  walls: 'Стены',
  done: 'Готово',
};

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

export const BUILDING_TYPES = {
  /** Домик 2×2 с двориком: footprint 3×3, дом стоит в дальнем углу. */
  cottage: {
    id: 'cottage', name: 'Домик', w: 3, h: 3, heightPx: 14, roofPx: 10, floors: 1, cost: 15_000,
    stageSeconds: { site: 3600, pit: 3600, foundation: 7200, walls: 14400 },
  },
  panel5: {
    id: 'panel5', name: 'Панельная пятиэтажка', w: 2, h: 3, heightPx: 58, roofPx: 0, floors: 5, cost: 50_000,
    stageSeconds: { site: 6 * 3600, pit: 12 * 3600, foundation: 24 * 3600, walls: 48 * 3600 },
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
