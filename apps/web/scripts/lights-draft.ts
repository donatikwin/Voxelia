/**
 * Черновики масок ночного света окон: pnpm lights:draft
 * Для каждого готового здания (public/sprites/<сезон>/buildings/<тип>/done.png), у которого ещё нет done_lights.png,
 * пишет в art/lights-drafts/:
 *   <сезон>-<тип>-done_lights.png  — найденные по цвету стёкла (белым), это черновик маски;
 *   <сезон>-<тип>-preview.png      — тот же черновик поверх затемнённого здания, чтобы видеть промахи.
 * Как доделать: открыть done.png в редакторе (Aseprite, Photoshop, Krita, Piskel), положить черновик слоем сверху,
 * дорисовать/стереть белое так, чтобы закрашены были ровно стёкла окон, скрыть done.png и сохранить слой как
 * public/sprites/<сезон>/buildings/<тип>/done_lights.png (размер тот же, фон прозрачный).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { findWindows, solidWindows } from '../src/engine/nightLights';
import { PixelCanvas } from '../src/engine/pixelart';

const SPRITES = path.resolve(__dirname, '../public/sprites');
const OUT = path.resolve(__dirname, '../../../art/lights-drafts');
fs.mkdirSync(OUT, { recursive: true });
let n = 0;
for (const season of fs.readdirSync(SPRITES)) {
  const dir = path.join(SPRITES, season, 'buildings');
  if (!fs.existsSync(dir)) continue;
  for (const type of fs.readdirSync(dir)) {
    const done = path.join(dir, type, 'done.png');
    if (!fs.existsSync(done)) continue;
    if (fs.existsSync(path.join(dir, type, 'done_lights.png'))) { console.log(`  ${season}/${type}: маска уже есть — пропуск`); continue; }
    const png = PNG.sync.read(fs.readFileSync(done));
    const pc = new PixelCanvas(png.width, png.height, new Uint8ClampedArray(png.data));
    const { label, count } = findWindows(pc);
    const ok = solidWindows(pc, label, count);
    const mask = new PNG({ width: pc.w, height: pc.h });
    const prev = new PNG({ width: pc.w, height: pc.h });
    for (let i = 0; i < pc.w * pc.h; i++) {
      const o = i * 4, lit = label[i] >= 0 && ok[label[i]];
      if (lit) { mask.data[o] = mask.data[o + 1] = mask.data[o + 2] = 255; mask.data[o + 3] = 255; }
      prev.data[o] = lit ? 255 : png.data[o] * 0.35;
      prev.data[o + 1] = lit ? 210 : png.data[o + 1] * 0.35;
      prev.data[o + 2] = lit ? 110 : png.data[o + 2] * 0.5;
      prev.data[o + 3] = lit ? 255 : png.data[o + 3];
    }
    fs.writeFileSync(path.join(OUT, `${season}-${type}-done_lights.png`), PNG.sync.write(mask));
    fs.writeFileSync(path.join(OUT, `${season}-${type}-preview.png`), PNG.sync.write(prev));
    console.log(`  ${season}/${type}: найдено окон ${[...ok].filter(Boolean).length} → art/lights-drafts`);
    n++;
  }
}
console.log(`[lights] черновиков: ${n}. Доделайте и положите как public/sprites/<сезон>/buildings/<тип>/done_lights.png`);
