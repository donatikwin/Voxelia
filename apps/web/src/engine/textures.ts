import { Assets, CanvasSource, Rectangle, Texture, type TextureSource } from 'pixi.js';
import { BUILDING_TYPES, PX, STAGES, WINDOW_GROUPS, type BuildingTypeId, type GroundDecor, type StageId, type TreeKind } from '@voxelia/world';
import { PALETTES, type Palette, type Season } from './palette';
import { nightDiffPx, panelWindowTextures, wholeLightPx, windowGroupsPx, windowOverlayPx, type SpriteWindow } from './nightLights';

/** Здания, у которых свет окон — одна маска целиком (все окна вместе), без поиска стёкол по цвету. */
const WHOLE_MASK = new Set<BuildingTypeId>(['cottage']);
import { PixelCanvas, rgb } from './pixelart';
import {
  buildingShadowPx, citizenShadowPx, cursorPx, diamondUV, lightBlobPx, placeholderFor, scaled, treeShadowPx, type Drawn,
} from './placeholders';
import { CITIZEN_DIRS, CITIZEN_FRAMES } from './spriteSpec';
import type { TileInput } from './mixPixels';

/**
 * Набор текстур движка.
 * Источник для каждого спрайта по порядку:
 *   1) атлас сезона  public/sprites/atlas-<season>.png + .json  (собирается из PNG командой pnpm sprites)
 *   2) летний атлас  (если для зимы спрайт не нарисован; кроме деревьев — см. SEASON_STRICT)
 *   3) процедурная заглушка (placeholders.ts)
 * Поэтому арт можно добавлять постепенно: что нарисовано — то и видно.
 */

/**
 * Группы, где летний арт зимой хуже заглушки: зелёная берёза с листвой посреди снега.
 * Для них без зимнего PNG берётся зимняя заглушка, а не летний арт.
 */
const SEASON_STRICT = ['trees/'];

export interface SpriteTex { texture: Texture; ox: number; oy: number }
export interface BuildingTex extends SpriteTex {
  /** Точки выхода дыма относительно якоря. */
  smoke: { x: number; y: number }[];
  /** Свет окон ночью: варианты рисунка → картинки групп окон (тот же размер и якорь, что у спрайта). */
  night?: Texture[][];
  /** 'whole' — один слой света по маске, все окна вместе (houseLightLevel); иначе группы по windowLevels. */
  nightMode?: 'groups' | 'whole';
}

export interface TextureSet {
  palette: Palette;
  ground: Texture[][];
  /** Пиксели тайлов земли (RGBA TILE_W×TILE_H) — для попиксельного смешивания на берегах. */
  groundPx: Uint8ClampedArray[][];
  /** То же + цвета пены/песка — для фонового потока генерации (chunkWorker). */
  tileInput: TileInput;
  decor: Record<GroundDecor, SpriteTex[]>;
  paths: Texture[];
  /** Дороги и мосты по маске соседей (16 вариантов). */
  roads: Texture[];
  /** Асфальт в угол клетки между двумя соседними дорогами (широкая дорога): 0 верх, 1 право, 2 низ, 3 лево; 4–7 — то же для тайла «вдоль x». */
  roadCorners: Texture[];
  /** Мосты выше клетки (перила), поэтому со своим якорем. */
  bridges: SpriteTex[];
  ripples: Texture[];
  trees: Record<TreeKind, SpriteTex[]>;
  treeShadows: Record<TreeKind, SpriteTex[]>;
  buildings: Record<BuildingTypeId, Record<StageId, BuildingTex>>;
  buildingShadows: Record<BuildingTypeId, Record<StageId, SpriteTex | null>>;
  /** Персонажи жителей (женщина, мужчина, …) — см. art/personas и scripts/personas.ts. */
  personas: Persona[];
  citizenShadow: SpriteTex;
  bubble: SpriteTex;
  smoke: Texture;
  /** Фонарь, свечение плафона и пятно света на земле (якорь — центр). */
  lamp: SpriteTex;
  lampGlow: SpriteTex;
  lampPool: SpriteTex;
  cursorOk: Texture;
  cursorBad: Texture;
  /** Сколько спрайтов взято из арта, а сколько — заглушки. */
  stats: { art: number; placeholder: number };
  /**
   * Сглаживание текстур: false — чёткие пиксели (зум ≥ 1), true — линейная фильтрация для зума 0.5:
   * видеокарта усредняет ровно 2×2 пикселя мира в один пиксель экрана, без мерцания и «дырявых» тонких линий.
   */
  setSmooth(on: boolean): void;
  /** То же только для тайлов земли и декора — на время запекания LOD-текстур чанков. */
  setGroundSmooth(on: boolean): void;
  destroy(): void;
}

export const GROUND_VARIANTS = 4;

/** Внешность жителей: одежда × волосы. */
const CLOTHES: [string, string][] = [
  ['#c0392b', '#8e2a20'], ['#2e86c1', '#1f5f8b'], ['#d4ac0d', '#9c7f0a'], ['#8e44ad', '#65307b'],
  ['#1e8449', '#145c33'], ['#e67e22', '#a85c19'], ['#5d6d7e', '#414c58'], ['#ecf0f1', '#b8c2c5'],
];
const HAIR: [string, string][] = [['#4a3020', '#33210f'], ['#d8b35a', '#a8862f'], ['#1d1d1d', '#000000'], ['#9a4a2a', '#6e321b']];
export const CITIZEN_VARIANTS = CLOTHES.length * HAIR.length;

/**
 * 8 направлений по экрану, по часовой от «вправо». Индекс = направление взгляда (heading).
 * Совпадают с именами ракурсов PixelLab.
 */
export const DIR_NAMES = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;
/** Зеркальное направление: восток ↔ запад, юго-восток ↔ юго-запад, северо-восток ↔ северо-запад. */
export const mirrorDir = (h: number) => (12 - h) % 8;

export type PersonaAnim = 'idle' | 'walk';
export interface PersonaFrames {
  frames: SpriteTex[];
  /** Отразить по горизонтали (нарисовано только зеркальное направление). */
  flip: boolean;
  /** false — для этого направления нет анимации ходьбы, показывается стойка. */
  animated: boolean;
}
export interface Persona {
  id: string;
  name: string;
  weight: number;
  frameMs: number;
  /** Сколько вариантов внешности (перекраска одежды и волос); 1 — без перекраски. */
  variants: number;
  get(variant: number, heading: number, anim: PersonaAnim): PersonaFrames;
}

interface PersonaManifest {
  id: string; name: string; weight: number; recolor: boolean; frameMs: number;
  seasons: Record<string, { idle: string[]; walk: Record<string, number> }>;
}

/** Ближайшее доступное направление: само → зеркальное → ближайшее по кругу (с учётом зеркал). */
function pickDir<T>(have: Map<number, T>, h: number): { d: number; flip: boolean } | null {
  if (have.has(h)) return { d: h, flip: false };
  if (have.has(mirrorDir(h))) return { d: mirrorDir(h), flip: true };
  let best: { d: number; flip: boolean } | null = null, bd = 9;
  const dist = (a: number, b: number) => Math.min((a - b + 8) % 8, (b - a + 8) % 8);
  for (const d of have.keys()) {
    if (dist(d, h) < bd) { bd = dist(d, h); best = { d, flip: false }; }
    if (dist(mirrorDir(d), h) < bd) { bd = dist(mirrorDir(d), h); best = { d, flip: true }; }
  }
  return best;
}

interface AtlasFrame {
  x: number; y: number; w: number; h: number; ox: number; oy: number;
  smoke?: [number, number][]; windows?: SpriteWindow[];
}
interface AtlasJson { meta: { image: string | null; version: string }; frames: Record<string, AtlasFrame> }
interface Atlas { json: AtlasJson; source: TextureSource; pixels: CanvasRenderingContext2D | null }

const atlasCache = new Map<Season, Promise<Atlas | null>>();

function loadAtlas(season: Season): Promise<Atlas | null> {
  let p = atlasCache.get(season);
  if (!p) {
    p = (async () => {
      try {
        const r = await fetch(`/sprites/atlas-${season}.json`, { cache: 'no-cache' });
        if (!r.ok) return null;
        const json = (await r.json()) as AtlasJson;
        if (!json.meta.image || !Object.keys(json.frames).length) return null;
        const tex = await Assets.load<Texture>(`/sprites/${json.meta.image}?v=${json.meta.version}`);
        tex.source.scaleMode = 'nearest';
        return { json, source: tex.source, pixels: null };
      } catch {
        return null;
      }
    })();
    atlasCache.set(season, p);
  }
  return p;
}

/** Сбросить кэш атласов (после пересборки спрайтов без перезагрузки страницы). */
export function resetAtlasCache() { atlasCache.clear(); }

function pixelsOf(a: Atlas) {
  if (!a.pixels) {
    const res = a.source.resource as CanvasImageSource & { width: number; height: number };
    const c = document.createElement('canvas');
    c.width = res.width; c.height = res.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(res, 0, 0);
    a.pixels = ctx;
  }
  return a.pixels;
}

const canvasTex = (pc: PixelCanvas) =>
  new Texture({ source: new CanvasSource({ resource: pc.toCanvas(), scaleMode: 'nearest' }) });

export async function createTextures(season: Season, grid: boolean): Promise<TextureSet> {
  const p = PALETTES[season];
  const seasonAtlas = await loadAtlas(season);
  const atlases = [seasonAtlas, season === 'summer' ? null : await loadAtlas('summer')].filter(Boolean) as Atlas[];
  const owned: Texture[] = [];
  const stats = { art: 0, placeholder: 0 };
  let smooth = false;

  interface Resolved {
    tex: Texture; ox: number; oy: number; w: number; h: number;
    smoke?: { x: number; y: number }[]; windows?: SpriteWindow[];
    px: () => PixelCanvas; art: boolean; atlas?: number;
  }

  const resolve = (key: string): Resolved | null => {
    const strict = SEASON_STRICT.some((g) => key.startsWith(g));
    for (const a of atlases) {
      if (strict && a !== seasonAtlas) break; // чужой (летний) атлас для таких групп не берём
      const f = a.json.frames[key];
      if (!f) continue;
      const tex = new Texture({ source: a.source, frame: new Rectangle(f.x, f.y, f.w, f.h) });
      owned.push(tex);
      stats.art++;
      return {
        tex, ox: f.ox, oy: f.oy, w: f.w, h: f.h, art: true, atlas: atlases.indexOf(a),
        smoke: f.smoke?.map(([x, y]) => ({ x: x - f.ox, y: y - f.oy })),
        windows: f.windows,
        px: () => {
          const d = pixelsOf(a).getImageData(f.x, f.y, f.w, f.h).data;
          return new PixelCanvas(f.w, f.h, new Uint8ClampedArray(d));
        },
      };
    }
    const d: Drawn | null = placeholderFor(p, key);
    if (!d) return null;
    stats.placeholder++;
    let tex: Texture | null = null;
    return {
      get tex() { if (!tex) { tex = canvasTex(d.pc); owned.push(tex); } return tex; },
      ox: d.ox, oy: d.oy, w: d.pc.w, h: d.pc.h, smoke: d.smoke, art: false,
      px: () => d.pc.clone(),
    } as Resolved;
  };
  const sprite = (key: string): SpriteTex => {
    const r = resolve(key)!;
    return { texture: r.tex, ox: r.ox, oy: r.oy };
  };
  const own = (pc: PixelCanvas) => {
    const t = canvasTex(pc);
    if (smooth) t.source.scaleMode = 'linear';
    owned.push(t);
    return t;
  };

  // земля: всегда через пиксели — нужна сетка и попиксельные берега
  const groundPx: Uint8ClampedArray[][] = [];
  const ground = ['grass', 'dirt', 'sand', 'water'].map((g, cls) => {
    groundPx[cls] = [];
    return Array.from({ length: GROUND_VARIANTS }, (_, v) => {
      const pc = resolve(`ground/${g}_${v}`)!.px();
      if (grid)
        for (let py = 0; py < pc.h; py++)
          for (let px = 0; px < pc.w; px++) {
            const { tx, ty } = diamondUV(px, py);
            if (tx >= 0 && ty >= 0 && tx < 1 && ty < 1 && (tx < 1.4 / pc.h || ty < 1.4 / pc.h) && pc.data[(py * pc.w + px) * 4 + 3]) pc.set(px, py, '#000000', 0.16);
          }
      groundPx[cls][v] = pc.data;
      return own(pc);
    });
  });

  const decor = {} as TextureSet['decor'];
  for (const k of ['flower', 'tuft', 'stone', 'pebbles'] as GroundDecor[]) decor[k] = [0, 1, 2, 3].map((v) => sprite(`decor/${k}_${v}`));

  const trees = {} as TextureSet['trees'];
  const treeShadows = {} as TextureSet['treeShadows'];
  for (const k of ['pine', 'birch', 'bush'] as TreeKind[]) {
    trees[k] = []; treeShadows[k] = [];
    for (let v = 0; v < 3; v++) {
      const t = resolve(`trees/${k}_${v}`)!;
      trees[k].push({ texture: t.tex, ox: t.ox, oy: t.oy });
      const shArt = atlases.some((a) => a.json.frames[`trees/${k}_${v}_shadow`]);
      if (shArt) treeShadows[k].push(sprite(`trees/${k}_${v}_shadow`));
      else { const d = scaled(treeShadowPx(t.w / PX, t.h / PX)); treeShadows[k].push({ texture: own(d.pc), ox: d.ox, oy: d.oy }); }
    }
  }

  const buildings = {} as TextureSet['buildings'];
  const buildingShadows = {} as TextureSet['buildingShadows'];
  for (const id of Object.keys(BUILDING_TYPES) as BuildingTypeId[]) {
    buildings[id] = {} as Record<StageId, BuildingTex>;
    buildingShadows[id] = {} as Record<StageId, SpriteTex | null>;
    for (const st of STAGES) {
      const r = resolve(`buildings/${id}/${st}`)!;
      // нет своих точек дыма у арта — берём из заглушки (положение трубы относительно якоря)
      const smoke = r.smoke ?? (r.art ? placeholderFor(p, `buildings/${id}/${st}`)?.smoke : undefined) ?? [];
      buildings[id][st] = { texture: r.tex, ox: r.ox, oy: r.oy, smoke };
      if (st === 'done') {
        const pc = r.px();
        // маска окон, если нарисована (только настоящий арт того же размера — к заглушке не подходит)
        const lights = r.art ? resolve(`buildings/${id}/done_lights`) : null;
        const same = (x: Resolved | null): x is Resolved => !!x?.art && x.atlas === r.atlas && x.w === r.w && x.h === r.h;
        const nightArt = r.art ? resolve(`buildings/${id}/done_night`) : null;
        if (nightArt?.art && !same(nightArt)) console.warn(`[sprites] buildings/${id}/done_night: не того сезона или размера — не используется`);
        const painted = same(nightArt) ? nightArt : undefined;
        const windows = painted?.windows?.length ? painted.windows : r.windows;
        if (id === 'panel5' && windows?.length) {
          const panel = panelWindowTextures(pc, windows, WINDOW_GROUPS, painted?.px());
          buildings[id][st].texture = own(panel.day);
          buildings[id][st].night = panel.variants.map((layers) => layers.map(own));
        } else if (WHOLE_MASK.has(id)) {
          // домик: свет одним слоем, только из файлов того же сезона и размера, что и спрайт
          const mask = same(lights) ? lights.px() : undefined;
          let layer: PixelCanvas | null = null;
          if (painted?.windows?.length) {
            layer = windowOverlayPx(painted.px(), painted.windows);
          } else if (painted) {
            // ночной спрайт: берём изменённые пиксели стёкол с их готовыми цветами
            const d = nightDiffPx(pc, painted.px(), mask);
            if (d.outside > 0) console.warn(`[sprites] buildings/${id}/done_night: ${d.outside} изменённых пикселей вне окон${mask ? ' — отброшены маской done_lights' : ''}`);
            if (d.lit) layer = d.pc;
          } else if (mask) layer = wholeLightPx(mask);
          if (layer) {
            buildings[id][st].night = [[own(layer)]];
            buildings[id][st].nightMode = 'whole';
          }
        } else {
          const mask = same(lights) ? lights.px() : undefined;
          // Для пятиэтажки принимаем только явно размеченные окна.
          if (id !== 'panel5' || mask) {
            const night: Texture[][] = [];
            for (let seed = 1; seed <= 3; seed++) {
              const g = windowGroupsPx(pc, WINDOW_GROUPS, seed, mask);
              if (g) night.push(g.map(own));
            }
            if (night.length) buildings[id][st].night = night;
          }
        }
      }
      const shBase = buildingShadowPx(id, st);
      const sh = shBase && scaled(shBase);
      buildingShadows[id][st] = sh ? { texture: own(sh.pc), ox: sh.ox, oy: sh.oy } : null;
    }
  }

  // персонажи: кадры из атласа (сезон → лето) по манифесту public/sprites/personas.json
  const personas = await loadPersonas(season, resolve, own);

  const cs = scaled(citizenShadowPx());
  const set: TextureSet = {
    palette: p,
    ground, groundPx, decor,
    tileInput: { groundPx: groundPx.map((r) => r.map((a) => new Uint8ClampedArray(a))), foam: rgb(p.foam), wet: rgb(p.wetSand), shallow: rgb(p.water[2]) }, trees, treeShadows, buildings, buildingShadows, personas,
    paths: Array.from({ length: 16 }, (_, m) => sprite(`paths/path_${String(m).padStart(2, '0')}`).texture),
    roads: Array.from({ length: 16 }, (_, m) => sprite(`roads/road_${String(m).padStart(2, '0')}`).texture),
    roadCorners: Array.from({ length: 8 }, (_, q) => sprite(`roads/corner_${q}`).texture),
    bridges: Array.from({ length: 16 }, (_, m) => sprite(`roads/bridge_${String(m).padStart(2, '0')}`)),
    ripples: [0, 1, 2, 3].map((f) => sprite(`water/ripple_${f}`).texture),
    citizenShadow: { texture: own(cs.pc), ox: cs.ox, oy: cs.oy },
    bubble: sprite('fx/bubble'),
    smoke: sprite('fx/smoke').texture,
    lamp: sprite('props/lamp'),
    lampGlow: (() => { const d = scaled(lightBlobPx(7, 7, 0.9)); return { texture: own(d.pc), ox: d.ox, oy: d.oy }; })(),
    lampPool: (() => { const d = scaled(lightBlobPx(26, 13, 0.55)); return { texture: own(d.pc), ox: d.ox, oy: d.oy }; })(),
    cursorOk: own(cursorPx('#ffffff')),
    cursorBad: own(cursorPx('#ff4040')),
    stats,
    setGroundSmooth(on) {
      const mode = on || smooth ? 'linear' : 'nearest';
      for (const row of ground) for (const t of row) t.source.scaleMode = mode;
      for (const list of Object.values(decor)) for (const d of list) d.texture.source.scaleMode = mode;
    },
    setSmooth(on) {
      smooth = on;
      const sources = new Set<TextureSource>(owned.map((t) => t.source));
      for (const a of atlases) sources.add(a.source);
      for (const src of sources) src.scaleMode = on ? 'linear' : 'nearest';
    },
    destroy() { for (const t of owned) t.destroy(t.source instanceof CanvasSource); },
  };
  return set;
}

type Resolver = (key: string) => { tex: Texture; ox: number; oy: number; px: () => PixelCanvas } | null;

async function loadPersonas(season: Season, resolve: Resolver, own: (pc: PixelCanvas) => Texture): Promise<Persona[]> {
  let list: PersonaManifest[] = [];
  try {
    const r = await fetch('/sprites/personas.json', { cache: 'no-cache' });
    if (r.ok) list = ((await r.json()) as { personas: PersonaManifest[] }).personas ?? [];
  } catch { /* манифеста нет — будет запасной житель */ }

  const out: Persona[] = [];
  for (const m of list) {
    // набор сезона, иначе летний, иначе любой доступный
    const data = m.seasons[season] ?? m.seasons.summer ?? Object.values(m.seasons)[0];
    if (!data) continue;
    const idle = new Map<number, NonNullable<ReturnType<Resolver>>>();
    const walk = new Map<number, NonNullable<ReturnType<Resolver>>[]>();
    for (const d of data.idle) { const r = resolve(`personas/${m.id}/idle/${d}`); if (r) idle.set(DIR_NAMES.indexOf(d as never), r); }
    for (const [d, n] of Object.entries(data.walk)) {
      const fr = Array.from({ length: n }, (_, i) => resolve(`personas/${m.id}/walk/${d}/${i}`)).filter(Boolean) as NonNullable<ReturnType<Resolver>>[];
      if (fr.length) walk.set(DIR_NAMES.indexOf(d as never), fr);
    }
    if (!idle.size && !walk.size) continue;
    out.push(makePersona(m.id, m.name, m.weight, m.frameMs, m.recolor, idle, walk, own));
  }
  if (out.length) return out;

  // Запасной житель из заглушек (или старых citizens/*), пока персонажей нет
  const idle = new Map<number, NonNullable<ReturnType<Resolver>>>();
  const walk = new Map<number, NonNullable<ReturnType<Resolver>>[]>();
  CITIZEN_DIRS.forEach((dir, i) => {
    const h = i === 0 ? 1 : 7; // front → юго-восток, back → северо-восток
    idle.set(h, resolve(`citizens/citizen_${dir}_0`)!);
    walk.set(h, Array.from({ length: CITIZEN_FRAMES - 1 }, (_, f) => resolve(`citizens/citizen_${dir}_${f + 1}`)!));
  });
  return [makePersona('default', 'Житель', 1, 150, true, idle, walk, own)];
}

function makePersona(
  id: string, name: string, weight: number, frameMs: number, recolorOn: boolean,
  idle: Map<number, NonNullable<ReturnType<Resolver>>>, walk: Map<number, NonNullable<ReturnType<Resolver>>[]>,
  own: (pc: PixelCanvas) => Texture,
): Persona {
  // варианты внешности создаются лениво — только те, что реально появились в городе
  const cache = new Map<number, { idle: Map<number, SpriteTex>; walk: Map<number, SpriteTex[]> }>();
  const variants = recolorOn ? CITIZEN_VARIANTS : 1;
  const build = (v: number) => {
    const conv = (r: NonNullable<ReturnType<Resolver>>): SpriteTex => {
      if (!recolorOn) return { texture: r.tex, ox: r.ox, oy: r.oy };
      const pc = r.px();
      recolor(pc, CLOTHES[v % CLOTHES.length], HAIR[Math.floor(v / CLOTHES.length) % HAIR.length]);
      return { texture: own(pc), ox: r.ox, oy: r.oy };
    };
    const set = {
      idle: new Map([...idle].map(([d, r]) => [d, conv(r)])),
      walk: new Map([...walk].map(([d, fr]) => [d, fr.map(conv)])),
    };
    cache.set(v, set);
    return set;
  };
  return {
    id, name, weight, frameMs, variants,
    get(variant, heading, anim) {
      const set = cache.get(variant % variants) ?? build(variant % variants);
      if (anim === 'walk' && set.walk.size) {
        const p = pickDir(set.walk, heading)!;
        return { frames: set.walk.get(p.d)!, flip: p.flip, animated: true };
      }
      const src = set.idle.size ? set.idle : new Map([...set.walk].map(([d, f]) => [d, f[0]]));
      const p = pickDir(src, heading)!;
      return { frames: [src.get(p.d)!], flip: p.flip, animated: false };
    },
  };
}

/**
 * Перекраска по ОТТЕНКУ, а не по точному цвету: генераторы (PixelLab и т. п.) рисуют ключевой
 * пурпурный/голубой набором оттенков. Пурпур (#FF00FF и его тени) → одежда, голубой (#00FFFF) → волосы.
 * Яркость пикселя переносится, поэтому свет и тени сохраняются.
 */
function recolor(pc: PixelCanvas, cloth: [string, string], hair: [string, string]) {
  const C = rgb(cloth[0]), H = rgb(hair[0]);
  const lum = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
  const LM = lum(255, 0, 255), LC = lum(0, 255, 255);
  const d = pc.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    // светлые блики (бледно-голубые/розовые) менее насыщены — для ярких пикселей порог ниже
    const sat = (mx - mn) / Math.max(1, mx);
    if (mx < 60 || sat < (mx > 200 ? 0.2 : 0.4)) continue;
    let h = 0;
    if (mx === r) h = ((g - b) / (mx - mn) + 6) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
    h *= 60;
    // волосы — голубые и синие оттенки, но яркие (тёмно-синие джинсы того же оттенка не трогаем)
    const target = h >= 285 && h <= 340 ? C : h >= 170 && h <= 215 && mx > 115 ? H : null;
    if (!target) continue;
    const k = Math.min(1.35, lum(r, g, b) / (target === C ? LM : LC));
    d[i] = Math.min(255, target[0] * k); d[i + 1] = Math.min(255, target[1] * k); d[i + 2] = Math.min(255, target[2] * k);
  }
}
