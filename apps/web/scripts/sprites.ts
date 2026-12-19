/**
 * Сборка спрайтов Voxelia.
 *
 *   pnpm sprites            — собрать атласы из PNG в public/sprites/<season>/ → public/sprites/atlas-<season>.png/.json
 *   pnpm sprites:watch      — то же, но пересобирать при каждом изменении PNG
 *   pnpm sprites:templates  — выгрузить шаблоны и гайды для художника в docs/art/
 *
 * Персонажи (женщина, мужчина, …) собираются из art/personas — см. scripts/personas.ts.
 *
 * Спецификация (ключи, размеры, якоря) — src/engine/spriteSpec.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';
import { SPRITE_SPEC, defaultAnchor, type SpriteSpec } from '../src/engine/spriteSpec';
import { placeholderFor } from '../src/engine/placeholders';
import { PALETTES, type Season } from '../src/engine/palette';
import { PixelCanvas } from '../src/engine/pixelart';
import type { SpriteWindow } from '../src/engine/nightLights';
import { HALF_H, HALF_W } from '@voxelia/world';
import { PERSONA_ROOT, buildPersonas, writeManifest, type SeasonFrames } from './personas';

const ROOT = path.resolve(__dirname, '..');
const SPRITES = path.join(ROOT, 'public', 'sprites');
const DOCS = path.resolve(ROOT, '..', '..', 'docs', 'art');
const SEASONS: Season[] = ['summer', 'winter'];
const SPEC = new Map(SPRITE_SPEC.map((s) => [s.key, s]));
const PADDING = 2;

interface Item {
  key: string; png: PNG; ox: number; oy: number;
  smoke?: [number, number][]; windows?: SpriteWindow[];
  x?: number; y?: number;
}

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.toLowerCase().endsWith('.png') ? [p] : [];
  });
}

function validate(spec: SpriteSpec, png: PNG): string | null {
  const ex = spec.exact;
  if (ex?.w && png.width !== ex.w) return `ширина ${png.width}, нужно ровно ${ex.w}`;
  if (ex?.h && png.height !== ex.h) return `высота ${png.height}, нужно ровно ${ex.h}`;
  if (spec.anchor === 'building') {
    const a = defaultAnchor(spec, png.width, png.height);
    if (a.oy < 0) return `картинка ниже ромба основания (высота ${png.height})`;
  }
  return null;
}

function pack(items: Item[]) {
  items.sort((a, b) => b.png.height - a.png.height || b.png.width - a.png.width);
  const maxW = Math.max(...items.map((i) => i.png.width + PADDING));
  const width = Math.max(256, Math.min(2048, 2 ** Math.ceil(Math.log2(Math.max(maxW, Math.sqrt(items.reduce((s, i) => s + (i.png.width + PADDING) * (i.png.height + PADDING), 0)) * 1.15)))));
  let x = PADDING, y = PADDING, rowH = 0;
  for (const it of items) {
    if (x + it.png.width + PADDING > width) { x = PADDING; y += rowH + PADDING; rowH = 0; }
    it.x = x; it.y = y;
    x += it.png.width + PADDING;
    rowH = Math.max(rowH, it.png.height);
  }
  return { width, height: y + rowH + PADDING };
}

function buildSeason(season: Season) {
  const dir = path.join(SPRITES, season);
  const files = walk(dir);
  const items: Item[] = [];
  const problems: string[] = [];
  for (const f of files) {
    const key = path.relative(dir, f).replace(/\\/g, '/').replace(/\.png$/i, '');
    const spec = SPEC.get(key);
    if (!spec) { problems.push(`  ? ${season}/${key}.png — нет в спецификации, пропущен`); continue; }
    const png = PNG.sync.read(fs.readFileSync(f));
    const err = validate(spec, png);
    if (err) { problems.push(`  ✗ ${season}/${key}.png — ${err} (вместо него будет заглушка)`); continue; }
    let { ox, oy } = defaultAnchor(spec, png.width, png.height);
    let smoke: [number, number][] | undefined;
    let windows: SpriteWindow[] | undefined;
    const side = f.replace(/\.png$/i, '.json');
    if (fs.existsSync(side)) {
      const j = JSON.parse(fs.readFileSync(side, 'utf8'));
      if (Array.isArray(j.anchor)) [ox, oy] = j.anchor;
      if (Array.isArray(j.smoke)) smoke = j.smoke;
      if (Array.isArray(j.windows)) windows = j.windows;
    }
    items.push({ key, png, ox, oy, smoke, windows });
  }

  // персонажи из art/personas/<id>/<season>
  const persona = buildPersonas(season, (m) => problems.push(m));
  items.push(...persona.items);

  const out = path.join(SPRITES, `atlas-${season}`);
  if (!items.length) {
    // пустой манифест: движок поймёт, что арта нет, без 404 в консоли
    if (fs.existsSync(out + '.png')) fs.unlinkSync(out + '.png');
    fs.writeFileSync(out + '.json', JSON.stringify({ meta: { image: null, version: '0' }, frames: {} }));
    return { season, count: 0, problems, keys: new Set<string>(), personas: persona.seasonData };
  }
  const { width, height } = pack(items);
  const atlas = new PNG({ width, height });
  for (const it of items) PNG.bitblt(it.png, atlas, 0, 0, it.png.width, it.png.height, it.x!, it.y!);
  const buf = PNG.sync.write(atlas);
  fs.writeFileSync(out + '.png', buf);
  const frames: Record<string, unknown> = {};
  for (const it of items.sort((a, b) => a.key.localeCompare(b.key)))
    frames[it.key] = {
      x: it.x, y: it.y, w: it.png.width, h: it.png.height, ox: it.ox, oy: it.oy,
      ...(it.smoke ? { smoke: it.smoke } : {}),
      ...(it.windows ? { windows: it.windows } : {}),
    };
  const version = crypto.createHash('md5').update(buf).update(JSON.stringify(frames)).digest('hex').slice(0, 10);
  fs.writeFileSync(out + '.json', JSON.stringify({ meta: { image: `atlas-${season}.png`, version, size: { w: width, h: height } }, frames }, null, 1));
  return { season, count: items.length, problems, size: `${width}×${height}`, keys: new Set(items.map((i) => i.key)), personas: persona.seasonData };
}

function build() {
  fs.mkdirSync(SPRITES, { recursive: true });
  const required = SPRITE_SPEC.filter((s) => !s.optional);
  const personas: Record<string, Record<string, SeasonFrames>> = {};
  for (const season of SEASONS) {
    const r = buildSeason(season);
    personas[season] = r.personas;
    const missing = required.filter((s) => !r.keys.has(s.key));
    const groups = [...new Set(missing.map((s) => s.group))].map((g) => `${g} ${missing.filter((s) => s.group === g).length}`);
    console.log(`[sprites] ${season}: ${r.count} спрайтов${r.size ? ` → atlas-${season}.png ${r.size}` : ''}` +
      (missing.length ? `; не нарисовано ${missing.length}/${required.length} (${groups.join(', ')})${season === 'winter' ? ' — возьмётся летний арт или заглушка' : ' — будут заглушки'}` : '; все обязательные спрайты на месте'));
    for (const p of r.problems) console.log(p);
  }
  writeManifest(path.join(SPRITES, 'personas.json'), personas);
}

function writePng(file: string, pc: PixelCanvas) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const png = new PNG({ width: pc.w, height: pc.h });
  png.data = Buffer.from(pc.data);
  fs.writeFileSync(file, PNG.sync.write(png));
}

/** Увеличенная копия с отметкой якоря (красный крест) и контуром ромба основания (для тайлов и зданий). */
function guide(spec: SpriteSpec, pc: PixelCanvas, ox: number, oy: number, scale = 3) {
  const m = 4;
  const g = new PixelCanvas((pc.w + m * 2) * scale, (pc.h + m * 2) * scale);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const sx = Math.floor(x / scale) - m, sy = Math.floor(y / scale) - m;
    const inside = sx >= 0 && sy >= 0 && sx < pc.w && sy < pc.h;
    g.set(x, y, inside ? (((sx + sy) & 1) ? '#d9d9d9' : '#efefef') : '#ffffff');
    if (inside) {
      const i = (sy * pc.w + sx) * 4;
      if (pc.data[i + 3]) g.set(x, y, `#${[0, 1, 2].map((c) => pc.data[i + c].toString(16).padStart(2, '0')).join('')}`, pc.data[i + 3] / 255);
    }
    if (inside && (x % scale === 0 || y % scale === 0)) g.set(x, y, '#000000', 0.06);
  }
  const P = (px: number, py: number) => [(px + m) * scale, (py + m) * scale] as const;
  const line = (a: readonly [number, number], b: readonly [number, number], color: string) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let i = 0; i <= n; i++) g.set(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, color, 0.9);
  };
  if (spec.anchor === 'tile' || spec.anchor === 'building') {
    let w = 1, h = 1;
    if (spec.anchor === 'building') {
      const t = spec.key.split('/')[1];
      [w, h] = t === 'cottage' ? [3, 3] : [2, 3];
    }
    const T = P(ox, oy), R = P(ox + w * HALF_W, oy + w * HALF_H), B = P(ox + (w - h) * HALF_W, oy + (w + h) * HALF_H), L = P(ox - h * HALF_W, oy + h * HALF_H);
    line(T, R, '#1e88e5'); line(R, B, '#1e88e5'); line(B, L, '#1e88e5'); line(L, T, '#1e88e5');
  }
  const [ax, ay] = P(ox + 0.5, oy + 0.5);
  for (let d = -scale * 2; d <= scale * 2; d++) { g.set(ax + d, ay, '#e53935'); g.set(ax, ay + d, '#e53935'); g.set(ax + d, ay + 1, '#e53935'); g.set(ax + 1, ay + d, '#e53935'); }
  return g;
}

function templates() {
  let n = 0;
  for (const season of SEASONS) {
    const p = PALETTES[season];
    for (const spec of SPRITE_SPEC) {
      const d = placeholderFor(p, spec.key);
      if (!d) continue;
      // для готового спрайта якорь считается по правилам spriteSpec — проверяем, что заглушка им соответствует
      const a = defaultAnchor(spec, d.pc.w, d.pc.h);
      const ok = spec.anchor === 'center' || (a.ox === d.ox && a.oy === d.oy);
      if (!ok) console.warn(`[templates] ${spec.key}: якорь заглушки (${d.ox},${d.oy}) ≠ правило (${a.ox},${a.oy})`);
      writePng(path.join(DOCS, 'templates', season, spec.key + '.png'), d.pc);
      if (season === 'summer') writePng(path.join(DOCS, 'guides', spec.key + '.png'), guide(spec, d.pc, d.ox, d.oy));
      n++;
    }
  }
  console.log(`[templates] ${n} шаблонов → docs/art/templates, гайды → docs/art/guides`);
}

const cmd = process.argv[2] ?? 'build';
if (cmd === 'templates') templates();
else if (cmd === 'watch') {
  build();
  let t: NodeJS.Timeout | undefined;
  fs.mkdirSync(SPRITES, { recursive: true });
  const rebuild = () => { clearTimeout(t); t = setTimeout(() => { console.log('[sprites] изменения → пересборка'); build(); }, 300); };
  fs.watch(SPRITES, { recursive: true }, (_e, f) => { if (f && !f.startsWith('atlas-') && f !== 'personas.json') rebuild(); });
  if (fs.existsSync(PERSONA_ROOT)) fs.watch(PERSONA_ROOT, { recursive: true }, rebuild);
  console.log('[sprites] слежу за public/sprites… (в игре: Debug → «Перечитать спрайты»)');
} else build();
