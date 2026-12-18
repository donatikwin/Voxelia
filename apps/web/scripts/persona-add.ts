/**
 * Добавить персонажа (или его зимний набор) из экспорта PixelLab одной командой:
 *
 *   pnpm persona:add <папка-экспорта> --id woman --name "Женщина"
 *   pnpm persona:add <папка-экспорта> --id woman --season winter
 *   pnpm persona:add <папка-экспорта> --id man --name "Мужчина" --height 30 --no-recolor
 *
 * Копирует экспорт в art/personas/<id>/<season>/ и добавляет/обновляет запись в art/personas/personas.json.
 * Файлы экспорта не изменяются — всё (обрезка, якоря, масштаб) делает сборщик pnpm sprites.
 */
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { PERSONA_ROOT, readConfig, type PersonaConfig } from './personas';

const args = process.argv.slice(2);
const src = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--no-recolor'].includes(args[i - 1])));
const opt = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const id = opt('id');
const season = opt('season') ?? 'summer';
if (!src || !id || !/^[a-z0-9_-]+$/.test(id)) {
  console.error('Использование: pnpm persona:add <папка-экспорта> --id <латиницей> [--name "Имя"] [--season summer|winter] [--height 30] [--no-recolor] [--weight 1]');
  process.exit(1);
}
const from = path.resolve(process.env.INIT_CWD ?? process.cwd(), src);
if (!fs.existsSync(from)) { console.error(`Нет папки ${from}`); process.exit(1); }

const to = path.join(PERSONA_ROOT, id, season);
// защита: не затереть исходник, если экспорт уже лежит внутри art/personas/<id>/<season>
const rel = path.relative(to, from);
if (rel === '' || !rel.startsWith('..')) { console.error(`Экспорт уже лежит в ${to} — копировать не нужно, просто запустите pnpm sprites.`); process.exit(1); }
const hasPng = (d: string): boolean => fs.readdirSync(d, { withFileTypes: true }).some((e) => (e.isDirectory() ? hasPng(path.join(d, e.name)) : e.name.toLowerCase().endsWith('.png')));
if (!hasPng(from)) { console.error(`В ${from} нет PNG — это точно экспорт персонажа?`); process.exit(1); }
fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(path.dirname(to), { recursive: true });
fs.cpSync(from, to, { recursive: true });

const cfg = readConfig() ?? { defaults: { recolor: true, frameMs: 110, removeShadow: true }, personas: {} };
const prev: PersonaConfig = cfg.personas[id] ?? { name: id };
const next: PersonaConfig = { ...prev };
if (opt('name')) next.name = opt('name')!;
if (opt('weight')) next.weight = Number(opt('weight'));
// рост: без --height спрайт берётся как есть (старое значение не наследуем — новый экспорт обычно уже в размер)
if (opt('height')) next.height = Number(opt('height')); else delete next.height;
if (opt('frame-ms')) next.frameMs = Number(opt('frame-ms'));
if (args.includes('--no-recolor')) next.recolor = false;
cfg.personas[id] = next;
fs.writeFileSync(path.join(PERSONA_ROOT, 'personas.json'), JSON.stringify(cfg, null, 2) + '\n');

console.log(`Персонаж «${next.name}» (${id}), сезон ${season}: ${path.relative(process.cwd(), to)}`);
// сразу собрать атлас: при запущенном pnpm dev игра подхватит персонажа сама
execSync('pnpm sprites', { stdio: 'inherit', cwd: path.resolve(__dirname, '..') });
