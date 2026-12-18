import { PixelCanvas } from './pixelart';

/**
 * Свет в окнах ночью — без разметки окон вручную: стекло находится по цвету в самом спрайте
 * (голубоватые насыщенные пиксели), каждое окно — связная область. Чистый код без pixi.js.
 */

/** Голубое/синее стекло: оттенок 180–260°, заметная насыщенность, не чёрное. */
function isGlass(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 40 || max - min < 0.18 * max) return false;
  let h: number;
  if (max === r) h = ((g - b) / (max - min)) % 6;
  else if (max === g) h = (b - r) / (max - min) + 2;
  else h = (r - g) / (max - min) + 4;
  h = (h * 60 + 360) % 360;
  return h >= 180 && h <= 262;
}

/** Окна спрайта: метка окна для каждого пикселя (−1 — не стекло) и число окон. */
export function findWindows(pc: PixelCanvas): { label: Int32Array; count: number } {
  const { w, h, data } = pc;
  const label = new Int32Array(w * h).fill(-1);
  const glass = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] > 200 && isGlass(data[o], data[o + 1], data[o + 2])) glass[i] = 1;
  }
  let count = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!glass[i] || label[i] >= 0) continue;
    label[i] = count;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!, x = j % w, y = (j / w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (glass[k] && label[k] < 0) { label[k] = count; stack.push(k); }
      }
    }
    count++;
  }
  return { label, count };
}

/**
 * Окна, похожие на окна: сплошное пятно стекла. Тонкие рамки (остекление балконов, блики)
 * заполняют свой прямоугольник плохо — их не зажигаем, иначе светится «контур».
 */
function solidWindows(pc: PixelCanvas, label: Int32Array, count: number): Uint8Array {
  const n = new Int32Array(count), x0 = new Int32Array(count).fill(1e9), y0 = new Int32Array(count).fill(1e9);
  const x1 = new Int32Array(count).fill(-1), y1 = new Int32Array(count).fill(-1);
  for (let i = 0; i < label.length; i++) {
    const c = label[i];
    if (c < 0) continue;
    const x = i % pc.w, y = (i / pc.w) | 0;
    n[c]++;
    if (x < x0[c]) x0[c] = x; if (x > x1[c]) x1[c] = x;
    if (y < y0[c]) y0[c] = y; if (y > y1[c]) y1[c] = y;
  }
  const ok = new Uint8Array(count);
  for (let c = 0; c < count; c++) {
    const bw = x1[c] - x0[c] + 1, bh = y1[c] - y0[c] + 1;
    // окно — пятно хотя бы 3×3 и заполненное; полоски в 1–2 пикселя — рамы и блики
    ok[c] = bw >= 3 && bh >= 3 && n[c] / (bw * bh) >= 0.5 ? 1 : 0;
  }
  return ok;
}

/** Детерминированный хэш окна 0..1. */
function winHash(win: number, seed: number, salt: number) {
  let x = (Math.imul(win, 374761393) ^ Math.imul(seed, 668265263) ^ Math.imul(salt, 1442695041)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/**
 * Свет окон по группам: groups картинок того же размера, что спрайт; в каждой — тёплый свет
 * только окон своей группы (рисунок рамы сохраняется: яркость стекла → яркость света).
 * Часть окон (~12%) не загорается никогда — пустые квартиры. seed — вариант рисунка (у домов разный).
 * Группы зажигаются и гаснут в разное время (windowLevels в @voxelia/world) — свет включается постепенно,
 * а не всем домом сразу, и без отдельного источника света на каждое окно.
 */
export function windowGroupsPx(pc: PixelCanvas, groups: number, seed: number): PixelCanvas[] | null {
  const { label, count } = findWindows(pc);
  if (!count) return null;
  const solid = solidWindows(pc, label, count);
  const groupOf = new Int8Array(count);
  for (let w = 0; w < count; w++)
    groupOf[w] = !solid[w] || winHash(w, seed, 1) < 0.12 ? -1 : Math.floor(winHash(w, seed, 2) * groups);
  const out = Array.from({ length: groups }, () => new PixelCanvas(pc.w, pc.h));
  let any = false;
  for (let i = 0; i < label.length; i++) {
    const win = label[i];
    if (win < 0 || groupOf[win] < 0) continue;
    const o = i * 4, d = out[groupOf[win]].data;
    const v = Math.max(pc.data[o], pc.data[o + 1], pc.data[o + 2]) / 255;
    const k = 0.75 + 0.25 * v;
    d[o] = 255 * k; d[o + 1] = 205 * k; d[o + 2] = 110 * k; d[o + 3] = 255;
    any = true;
  }
  return any ? out : null;
}
