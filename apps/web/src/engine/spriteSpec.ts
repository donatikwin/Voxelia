import { BUILDING_TYPES, HALF_H, HALF_W, PX, STAGES, TILE_H, TILE_W, type BuildingTypeId } from '@voxelia/world';

/**
 * ЕДИНЫЙ ИСТОЧНИК ПРАВДЫ о спрайтах.
 * Отсюда берут данные: загрузчик в движке, сборщик атласа (scripts/sprites.ts),
 * генератор шаблонов для художника и ТЗ (docs/ART_SPEC.md).
 *
 * Ключ спрайта = путь к PNG внутри public/sprites/<сезон>/ без расширения,
 * например 'ground/grass_0' → public/sprites/summer/ground/grass_0.png.
 */

export type AnchorRule =
  | 'tile'           // ромб TILE_W×TILE_H, якорь — верхний угол ромба (TILE_W/2, 0)
  | 'bottom-center'  // якорь — нижний центральный пиксель (основание ствола, ноги)
  | 'center'         // якорь — центр картинки
  | 'building';      // якорь — верхний угол ромба основания (см. buildingAnchor)

export interface SpriteSpec {
  key: string;
  group: 'ground' | 'paths' | 'roads' | 'props' | 'decor' | 'water' | 'trees' | 'buildings' | 'citizens' | 'fx';
  anchor: AnchorRule;
  /** Точный размер, если он обязателен (тайлы, ширина зданий). */
  exact?: { w?: number; h?: number };
  /** Рекомендуемый размер для ТЗ. */
  suggest?: string;
  /** Необязательный спрайт: если файла нет, движок рисует его сам (тени, рябь, дым). */
  optional?: boolean;
  note: string;
}

export const GROUND_KINDS = ['grass', 'dirt', 'sand', 'water'] as const;
export const DECOR_KINDS = ['flower', 'tuft', 'stone', 'pebbles'] as const;
export const TREE_KINDS_SPEC = ['pine', 'birch', 'bush'] as const;
export const CITIZEN_DIRS = ['front', 'back'] as const;
export type CitizenDir = (typeof CITIZEN_DIRS)[number];
/** Кадры жителя: 0 — стоит, 1..4 — цикл шага. */
export const CITIZEN_FRAMES = 5;

/** Ключевые цвета жителя: движок перекрашивает их, и из одного спрайта получаются разные люди. */
export const CITIZEN_KEYS = {
  cloth: '#ff00ff', clothShade: '#b000b0',
  hair: '#00ffff', hairShade: '#00b0b0',
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Поля по бокам картинки здания: под балконы и свесы крыши, выступающие за ромб основания. */
export const BUILDING_MARGIN = 4 * PX;

export function buildingSize(type: BuildingTypeId) {
  const t = BUILDING_TYPES[type];
  return { w: (t.w + t.h) * HALF_W + BUILDING_MARGIN * 2, base: (t.w + t.h) * HALF_H };
}

/**
 * Якорь здания в картинке шириной ровно (w + h)·TILE_W/2 + 2·BUILDING_MARGIN:
 * x = h·TILE_W/2 + BUILDING_MARGIN — верхний угол ромба основания по горизонтали,
 * y = высота картинки − (w + h)·TILE_H/2 — нижний угол ромба касается нижнего края.
 */
export function buildingAnchor(type: BuildingTypeId, imgH: number) {
  const t = BUILDING_TYPES[type];
  return { ox: t.h * HALF_W + BUILDING_MARGIN, oy: imgH - (t.w + t.h) * HALF_H };
}

export function buildSpec(): SpriteSpec[] {
  const out: SpriteSpec[] = [];
  for (const g of GROUND_KINDS)
    for (let v = 0; v < 4; v++)
      out.push({
        key: `ground/${g}_${v}`, group: 'ground', anchor: 'tile', exact: { w: TILE_W, h: TILE_H },
        note: `Тайл «${g}», вариант ${v + 1} из 4. Варианты чередуются случайно, должны стыковаться друг с другом без швов.`,
      });
  for (let m = 0; m < 16; m++)
    out.push({
      key: `paths/path_${pad(m)}`, group: 'paths', anchor: 'tile', exact: { w: TILE_W, h: TILE_H },
      note: `Тропинка, маска соседей ${m} (биты: 1 — к верх-лево, 2 — к верх-право, 4 — к низ-право, 8 — к низ-лево). Прозрачный фон.`,
    });
  for (let m = 0; m < 16; m++)
    out.push({
      key: `roads/road_${pad(m)}`, group: 'roads', anchor: 'tile', exact: { w: TILE_W, h: TILE_H },
      note: `Дорога с тротуарами, маска соседей ${m} (биты как у тропинки). Асфальт тянется к граням с соседней дорогой, по остальным краям — поребрик и тротуар. Непрозрачный ромб.`,
    });
  for (let m = 0; m < 16; m++)
    out.push({
      key: `roads/bridge_${pad(m)}`, group: 'roads', anchor: 'tile', exact: { w: TILE_W }, suggest: `${TILE_W}×(${TILE_H} + перила сверху + балка снизу)`,
      note: `Мост над водой, маска ${m}. Мост прямой: биты 1|4 — вдоль x, 2|8 — вдоль y; биты поперёк оси — соседние полосы широкого моста (с той стороны нет перил и балки, настил продолжается). Вода вокруг настила прозрачная. Картинка может быть выше клетки (перила): тогда рядом bridge_${pad(m)}.json с {"anchor": [${TILE_W / 2}, высота_над_ромбом]}.`,
    });
  for (let q = 0; q < 8; q++)
    out.push({
      key: `roads/corner_${q}`, group: 'roads', anchor: 'tile', exact: { w: TILE_W, h: TILE_H }, optional: true,
      note: `Широкая дорога: асфальт в ${['верхний', 'правый', 'нижний', 'левый'][q % 4]} угол клетки поверх тайла дороги (между двумя соседями-дорогами, когда и по диагонали дорога). Остальное прозрачно.${q >= 4 ? ' Для тайла «вдоль x»: текстура асфальта повёрнута так же, как у такого тайла.' : ''}`,
    });
  for (const d of DECOR_KINDS)
    for (let v = 0; v < 4; v++)
      out.push({ key: `decor/${d}_${v}`, group: 'decor', anchor: 'bottom-center', suggest: `до ${12 * PX}×${8 * PX}`, note: `Мелкий декор «${d}», вариант ${v + 1}. Плоский, лежит на земле.` });
  for (let f = 0; f < 4; f++)
    out.push({ key: `water/ripple_${f}`, group: 'water', anchor: 'center', suggest: `${9 * PX}×${3 * PX}`, optional: true, note: `Кадр ряби ${f + 1} из 4, полупрозрачный.` });
  for (const k of TREE_KINDS_SPEC)
    for (let v = 0; v < 3; v++) {
      out.push({
        key: `trees/${k}_${v}`, group: 'trees', anchor: 'bottom-center',
        suggest: k === 'bush' ? `≈${14 * PX}×${10 * PX}` : `≈${18 * PX}×${(22 + v * 4) * PX}`,
        note: `Дерево «${k}», размер ${v + 1} из 3 (маленькое → большое). Якорь — основание ствола. Без тени.`,
      });
      out.push({ key: `trees/${k}_${v}_shadow`, group: 'trees', anchor: 'center', optional: true, suggest: `≈${20 * PX}×${8 * PX}`, note: 'Тень дерева (необязательно — иначе движок рисует мягкую тень сам).' });
    }
  for (const type of Object.keys(BUILDING_TYPES) as BuildingTypeId[]) {
    const t = BUILDING_TYPES[type];
    const s = buildingSize(type);
    for (const st of STAGES)
      out.push({
        key: `buildings/${type}/${st}`, group: 'buildings', anchor: 'building', exact: { w: s.w },
        suggest: `${s.w}×(${s.base} + высота)`,
        note: `${t.name}, стадия «${st}». Основание ${t.w}×${t.h} клеток. Ширина ровно ${s.w} px (ромб основания ${s.w - 2 * BUILDING_MARGIN} px + по ${BUILDING_MARGIN} px полей); нижний угол ромба — на нижней строке картинки.`,
      });
    out.push({
      key: `buildings/${type}/done_night`, group: 'buildings', anchor: 'building', exact: { w: s.w }, optional: true,
      suggest: 'ровно как done.png',
      note: `${t.name} ночью: перекрашенные стёкла на холсте done.png. В done_night.json можно указать windows — выпуклые контуры стёкол в пикселях спрайта. Без контуров слой строится по done_lights.png или по разнице с done.png.`,
    });
    out.push({
      key: `buildings/${type}/done_lights`, group: 'buildings', anchor: 'building', exact: { w: s.w }, optional: true,
      suggest: 'ровно как done.png',
      note: `${t.name}: маска окон для ночного света. Того же размера, что done.png: закрашены ТОЛЬКО стёкла окон (белым; темнее — свет слабее, так можно оставить переплёт), всё остальное прозрачно. Каждое отдельное пятно — одно окно, окна загораются вразнобой. Черновик: pnpm lights:draft. Нет файла — движок ищет стёкла по цвету сам (хуже).`,
    });
  }
  for (const dir of CITIZEN_DIRS)
    for (let f = 0; f < CITIZEN_FRAMES; f++)
      out.push({
        key: `citizens/citizen_${dir}_${f}`, group: 'citizens', anchor: 'bottom-center', suggest: `≈${7 * PX}×${14 * PX}`, optional: true,
        note: `ЗАПАСНОЙ житель (основной путь — персонажи в art/personas, см. ТЗ). ${dir === 'front' ? 'идёт к зрителю (вниз-вправо)' : 'идёт от зрителя (вверх-вправо)'}, ${f === 0 ? 'стоит' : `шаг, кадр ${f} из 4`}. Одежда и волосы — ключевыми цветами.`,
      });
  out.push({ key: 'fx/smoke', group: 'fx', anchor: 'center', optional: true, suggest: `${8 * PX}×${8 * PX}`, note: 'Облачко дыма, полупрозрачное.' });
  out.push({
    key: 'props/lamp', group: 'props', anchor: 'bottom-center', suggest: `≈${6 * PX}×${24 * PX}`,
    note: 'Уличный фонарь: столб с плафоном наверху. Якорь — основание столба. Плафон — по центру в верхних 3 базовых пикселях: ночью движок кладёт туда свечение и пятно света на землю сам.',
  });
  out.push({ key: 'fx/bubble', group: 'fx', anchor: 'bottom-center', optional: true, suggest: `${11 * PX}×${8 * PX}`, note: 'Облачко реплики «…» над головой жителя.' });
  return out;
}

export const SPRITE_SPEC = buildSpec();

/** Якорь по правилу для картинки w×h. Для зданий нужен тип. */
export function defaultAnchor(spec: SpriteSpec, w: number, h: number): { ox: number; oy: number } {
  switch (spec.anchor) {
    case 'tile': return { ox: TILE_W / 2, oy: 0 };
    case 'bottom-center': return { ox: Math.floor(w / 2), oy: h - 1 };
    case 'center': return { ox: Math.floor(w / 2), oy: Math.floor(h / 2) };
    case 'building': {
      const type = spec.key.split('/')[1] as BuildingTypeId;
      return buildingAnchor(type, h);
    }
  }
}
