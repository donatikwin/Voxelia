/**
 * ПЕРСОНАЖИ (жители разных типов: женщина, мужчина, …).
 *
 * Структура исходников:
 *   art/personas/personas.json          — конфиг: имя, вес появления, перекраска, скорость кадров, масштаб
 *   art/personas/<id>/summer/           — экспорт PixelLab (metadata.json + Idle/rotations + Idle/animations/Walking)
 *   art/personas/<id>/winter/           — то же для зимы (необязательно: без него берётся летний)
 *
 * Достаточно трёх направлений: south, south-east, north-east. Остальные движок получает зеркалом
 * (south-west ← south-east, north-west ← north-east) или берёт ближайшее имеющееся.
 * Если нарисованы east/west/north — движок подхватит и их.
 *
 * Результат: кадры в атласе сезона под ключами personas/<id>/<idle|walk>/<направление>[/<кадр>]
 * и манифест public/sprites/personas.json для движка.
 */
import fs from 'node:fs';
import path from 'node:path';
import { bbox, crop, downscale, feet, readImg, removeShadow, toPng, type Img } from './lib/pixels';
import type { PNG } from 'pngjs';

export const PERSONA_ROOT = path.resolve(__dirname, '..', '..', '..', 'art', 'personas');
export const DIRECTIONS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;
type Direction = (typeof DIRECTIONS)[number];

export interface PersonaConfig {
  name: string;
  /** Относительная частота появления. */
  weight?: number;
  /** Перекрашивать одежду (#FF00FF) и волосы (#00FFFF) — из одного спрайта получается много людей. */
  recolor?: boolean;
  /** Длительность кадра ходьбы, мс. */
  frameMs?: number;
  /** Рост в игре, px. Не задан — спрайт берётся как есть (рекомендуется: генерируйте сразу 32×32). */
  height?: number | null;
  /** Убирать нарисованную генератором тень под ногами. */
  removeShadow?: boolean;
}

interface ConfigFile { defaults?: Partial<PersonaConfig>; personas: Record<string, PersonaConfig> }

export interface PersonaItem { key: string; png: PNG; ox: number; oy: number }
export interface SeasonFrames { idle: Direction[]; walk: Partial<Record<Direction, number>> }
export interface PersonaManifest {
  id: string; name: string; weight: number; recolor: boolean; frameMs: number;
  seasons: Record<string, SeasonFrames>;
}

export function readConfig(): ConfigFile | null {
  const f = path.join(PERSONA_ROOT, 'personas.json');
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/** Найти кадры в папке экспорта: по metadata.json PixelLab, иначе по структуре папок. */
function scanExport(dir: string) {
  const idle: Partial<Record<Direction, string>> = {};
  const walk: Partial<Record<Direction, string[]>> = {};
  const ignored: string[] = [];
  const metaFile = path.join(dir, 'metadata.json');
  if (fs.existsSync(metaFile)) {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    for (const st of meta.states ?? []) {
      for (const [d, f] of Object.entries<string>(st.frames?.rotations ?? {})) idle[d as Direction] ??= path.join(dir, f);
      for (const [name, byDir] of Object.entries<Record<string, string[]>>(st.frames?.animations ?? {}))
        if (/walk|run/i.test(name)) for (const [d, fs_] of Object.entries(byDir)) walk[d as Direction] ??= fs_.map((f) => path.join(dir, f));
        else ignored.push(name);
    }
  } else {
    // без metadata.json: <…>/rotations/<dir>.png и <…>/animations/<Walk…>/<dir>/*.png
    const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of all(dir).filter((f) => f.endsWith('.png'))) {
      const parts = f.split(path.sep);
      const name = path.basename(f, '.png');
      if (parts.at(-2) === 'rotations' && (DIRECTIONS as readonly string[]).includes(name)) idle[name as Direction] = f;
      const dname = parts.at(-2) as Direction;
      if ((DIRECTIONS as readonly string[]).includes(dname) && /walk|run/i.test(parts.at(-3) ?? '')) (walk[dname] ??= []).push(f);
    }
    for (const k of Object.keys(walk) as Direction[]) walk[k]!.sort();
  }
  return { idle, walk, ignored };
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Кадры всех персонажей для сезона + манифест. */
export function buildPersonas(season: string, log: (s: string) => void): { items: PersonaItem[]; seasonData: Record<string, SeasonFrames> } {
  const cfg = readConfig();
  const items: PersonaItem[] = [];
  const seasonData: Record<string, SeasonFrames> = {};
  if (!cfg) return { items, seasonData };

  for (const [id, pc] of Object.entries(cfg.personas)) {
    const c = { ...cfg.defaults, ...pc };
    const dir = path.join(PERSONA_ROOT, id, season);
    if (!fs.existsSync(dir)) continue;
    const { idle, walk, ignored } = scanExport(dir);
    if (ignored.length) log(`  · ${id}/${season}: анимации ${ignored.join(', ')} пока не используются движком (берётся только ходьба: walk/run)`);
    const load = (f: string) => { const im = readImg(f); if (c.removeShadow !== false) removeShadow(im); return im; };

    // единый масштаб по самому высокому силуэту, чтобы рост не прыгал между кадрами
    const frames: { key: string; im: Img; anchor: { x: number; y: number } }[] = [];
    for (const [d, f] of Object.entries(idle) as [Direction, string][]) {
      const im = load(f);
      const a = feet(im);
      if (a) frames.push({ key: `personas/${id}/idle/${d}`, im, anchor: a });
    }
    for (const [d, list] of Object.entries(walk) as [Direction, string[]][]) {
      const ims = list.map(load);
      // один якорь на всю анимацию направления — иначе фигура «дрожит» от кадра к кадру
      const fs_ = ims.map(feet).filter(Boolean) as { x: number; y: number }[];
      if (!fs_.length) continue;
      const anchor = { x: median(fs_.map((p) => p.x)), y: Math.max(...fs_.map((p) => p.y)) };
      ims.forEach((im, n) => frames.push({ key: `personas/${id}/walk/${d}/${n}`, im, anchor }));
    }
    if (!frames.length) continue;

    const heights = frames.map((f) => { const b = bbox(f.im)!; return b.y1 - b.y0 + 1; });
    const scale = c.height ? c.height / Math.max(...heights) : 1;
    for (const f of frames) {
      const b = bbox(f.im)!;
      let im = crop(f.im, b);
      let ox = f.anchor.x - b.x0, oy = f.anchor.y - b.y0;
      if (scale !== 1) {
        im = downscale(im, Math.max(1, Math.round(im.w * scale)), Math.max(1, Math.round(im.h * scale)));
        ox *= scale; oy = im.h - 1;
      }
      items.push({ key: f.key, png: toPng(im), ox: Math.round(ox - 0.01), oy: Math.round(oy) });
    }
    seasonData[id] = {
      idle: Object.keys(idle) as Direction[],
      walk: Object.fromEntries(Object.entries(walk).map(([d, l]) => [d, l!.length])),
    };
    log(`  ♦ персонаж «${c.name}» (${id}/${season}): стойка ${seasonData[id].idle.length} напр., ходьба ${Object.keys(seasonData[id].walk).length} напр.` +
      (scale !== 1 ? `, масштаб ×${scale.toFixed(2)}` : ', без изменений размера'));
  }
  return { items, seasonData };
}

export function writeManifest(outFile: string, perSeason: Record<string, Record<string, SeasonFrames>>) {
  const cfg = readConfig();
  const list: PersonaManifest[] = [];
  for (const [id, pc] of Object.entries(cfg?.personas ?? {})) {
    const c = { recolor: true, frameMs: 110, weight: 1, ...cfg?.defaults, ...pc };
    const seasons: Record<string, SeasonFrames> = {};
    for (const [s, data] of Object.entries(perSeason)) if (data[id]) seasons[s] = data[id];
    list.push({ id, name: c.name, weight: c.weight ?? 1, recolor: c.recolor ?? true, frameMs: c.frameMs ?? 110, seasons });
  }
  fs.writeFileSync(outFile, JSON.stringify({ personas: list }, null, 1));
}
