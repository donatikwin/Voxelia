import { PixelCanvas } from './pixelart';

/**
 * Свет в окнах ночью — без разметки окон вручную: стекло находится по цвету в самом спрайте
 * (голубоватые насыщенные пиксели), кусочки одного окна склеиваются, окно светится целиком. Чистый код без pixi.js.
 */

/**
 * Похоже на стекло: голубое/синее/фиолетовое (отражение неба), тёмное серое (стекло в тени)
 * или уже горящее жёлтое окно. Стены, крыши и ставни сюда не попадают по цвету или по форме пятна.
 */
function isGlass(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const v = max / 255, s = max ? (max - min) / max : 0;
  let h = 0;
  if (max !== min) {
    if (max === r) h = ((g - b) / (max - min)) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
    h = (h * 60 + 360) % 360;
  }
  if (h >= 180 && h <= 300 && s > 0.15 && v > 0.15) return true;
  if (s < 0.22 && v > 0.08 && v < 0.42) return true;
  return h >= 35 && h <= 60 && s > 0.45 && v > 0.55;
}

/**
 * Окна спрайта: метка окна для каждого пикселя (−1 — не окно) и число окон.
 * Нарисованное стекло разбито переплётом, бликами и отражениями неба на мелкие кусочки, поэтому:
 * 1) стекло — голубые пиксели; 2) «закрытие» маской 3×3 (расширить и сузить) склеивает кусочки,
 * разделённые полосками до 2 px (рама, блик), в одно окно; 3) окно — связная область склеенной маски.
 */
export function findWindows(pc: PixelCanvas): { label: Int32Array; count: number } {
  const { w, h, data } = pc;
  const glass = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (data[o + 3] > 200 && isGlass(data[o], data[o + 1], data[o + 2])) glass[i] = 1;
  }
  const opaque = (i: number) => data[i * 4 + 3] > 200;
  const morph = (src: Uint8Array, grow: boolean) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = grow ? 0 : 1;
        for (let dy = -1; dy <= 1 && v === (grow ? 0 : 1); dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            const s = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : src[ny * w + nx];
            if (grow ? s : !s) { v = grow ? 1 : 0; break; }
          }
        out[y * w + x] = v;
      }
    return out;
  };
  const closed = morph(morph(glass, true), false);
  for (let i = 0; i < w * h; i++) if (closed[i] && !opaque(i)) closed[i] = 0;

  const label = new Int32Array(w * h).fill(-1);
  let count = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!closed[i] || label[i] >= 0) continue;
    label[i] = count;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!, x = j % w, y = (j / w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (closed[k] && label[k] < 0) { label[k] = count; stack.push(k); }
      }
    }
    count++;
  }
  return { label, count };
}

/**
 * Весь свет дома одним слоем по маске: непрозрачные пиксели маски → тёплый свет,
 * яркость — по яркости пикселя маски (белый — полный свет). Ничего, кроме маски, не светится.
 */
export function wholeLightPx(mask: PixelCanvas): PixelCanvas {
  const out = new PixelCanvas(mask.w, mask.h);
  for (let i = 0; i < mask.w * mask.h; i++) {
    const o = i * 4;
    if (mask.data[o + 3] < 128) continue;
    const k = Math.max(mask.data[o], mask.data[o + 1], mask.data[o + 2]) / 255;
    out.data[o] = 255 * k; out.data[o + 1] = 205 * k; out.data[o + 2] = 110 * k; out.data[o + 3] = 255;
  }
  return out;
}

/**
 * Слой горящих окон из ночного спрайта: пиксели, которые в night отличаются от day, с цветами night.
 * mask (done_lights) ограничивает слой окнами: всё, что изменено вне маски, отбрасывается и считается в outside.
 */
export function nightDiffPx(day: PixelCanvas, night: PixelCanvas, mask?: PixelCanvas): { pc: PixelCanvas; lit: number; outside: number } {
  const out = new PixelCanvas(day.w, day.h);
  let lit = 0, outside = 0;
  for (let i = 0; i < day.w * day.h; i++) {
    const o = i * 4;
    if (night.data[o + 3] < 128) continue;
    const d = Math.abs(night.data[o] - day.data[o]) + Math.abs(night.data[o + 1] - day.data[o + 1]) + Math.abs(night.data[o + 2] - day.data[o + 2]);
    const inMask = mask ? mask.data[o + 3] >= 128 : true;
    if (!inMask) { if (d > 48) outside++; continue; }
    if (!mask && d <= 48) continue;
    out.data[o] = night.data[o]; out.data[o + 1] = night.data[o + 1]; out.data[o + 2] = night.data[o + 2]; out.data[o + 3] = 255;
    lit++;
  }
  return { pc: out, lit, outside };
}

/** Окна из нарисованной маски: каждое связное пятно непрозрачных пикселей — одно окно. */
export function maskWindows(mask: PixelCanvas): { label: Int32Array; count: number } {
  const { w, h, data } = mask;
  const label = new Int32Array(w * h).fill(-1);
  let count = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 128 || label[i] >= 0) continue;
    label[i] = count;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!, x = j % w, y = (j / w) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (data[k * 4 + 3] >= 128 && label[k] < 0) { label[k] = count; stack.push(k); }
      }
    }
    count++;
  }
  return { label, count };
}

/**
 * Окна, похожие на окна: сплошное пятно. Тонкие рамки (остекление балконов) заполняют свой
 * прямоугольник плохо, а одиночные голубые пиксели (блики на крыше, вода) слишком малы — их не зажигаем.
 */
export function solidWindows(pc: PixelCanvas, label: Int32Array, count: number): Uint8Array {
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
    // окно — сплошное пятно от 3×4 до 16×22 px: меньше — блик, больше — крыша или тень
    ok[c] = bw >= 3 && bh >= 4 && bw <= 16 && bh <= 22 && n[c] >= 10 && n[c] / (bw * bh) >= 0.45 ? 1 : 0;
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
export function windowGroupsPx(pc: PixelCanvas, groups: number, seed: number, mask?: PixelCanvas): PixelCanvas[] | null {
  // нарисованная маска окон (done_lights.png) точнее поиска стёкол по цвету
  const src = mask ?? pc;
  const { label, count } = mask ? maskWindows(mask) : findWindows(pc);
  if (!count) return null;
  const solid = mask ? new Uint8Array(count).fill(1) : solidWindows(pc, label, count);
  const groupOf = new Int8Array(count);
  for (let w = 0; w < count; w++)
    groupOf[w] = !solid[w] || winHash(w, seed, 1) < 0.12 ? -1 : Math.floor(winHash(w, seed, 2) * groups);
  const out = Array.from({ length: groups }, () => new PixelCanvas(pc.w, pc.h));
  let any = false;
  for (let i = 0; i < label.length; i++) {
    const win = label[i];
    if (win < 0 || groupOf[win] < 0) continue;
    const o = i * 4, d = out[groupOf[win]].data;
    // переплёт и рама темнее стекла — в свете они остаются видны чуть более тёмными линиями
    const v = Math.max(src.data[o], src.data[o + 1], src.data[o + 2]) / 255;
    const k = 0.6 + 0.4 * v;
    d[o] = 255 * k; d[o + 1] = 205 * k; d[o + 2] = 110 * k; d[o + 3] = 255;
    any = true;
  }
  return any ? out : null;
}
