/** Попиксельные операции над PNG для сборщика спрайтов (Node, без DOM). */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

export interface Img { w: number; h: number; d: Uint8Array }
export interface Box { x0: number; y0: number; x1: number; y1: number }

export const readImg = (f: string): Img => {
  const p = PNG.sync.read(fs.readFileSync(f));
  return { w: p.width, h: p.height, d: new Uint8Array(p.data) };
};

export const toPng = (im: Img) => {
  const p = new PNG({ width: im.w, height: im.h });
  p.data = Buffer.from(im.d);
  return p;
};

export const writeImg = (f: string, im: Img) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, PNG.sync.write(toPng(im)));
};

export function bbox(im: Img): Box | null {
  let x0 = im.w, y0 = im.h, x1 = -1, y1 = -1;
  for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++)
    if (im.d[(y * im.w + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

export function crop(im: Img, b: Box): Img {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) d.set(im.d.subarray(((y + b.y0) * im.w + b.x0) * 4, ((y + b.y0) * im.w + b.x1 + 1) * 4), y * w * 4);
  return { w, h, d };
}

/** Убрать нарисованную генератором «тень»: самый частый серый (малонасыщенный) цвет в нижних строках силуэта. */
export function removeShadow(im: Img) {
  const b = bbox(im);
  if (!b) return;
  const count = new Map<number, number>();
  for (let y = Math.max(0, b.y1 - 3); y <= b.y1; y++)
    for (let x = 0; x < im.w; x++) {
      const i = (y * im.w + x) * 4;
      if (!im.d[i + 3]) continue;
      const r = im.d[i], g = im.d[i + 1], bl = im.d[i + 2];
      const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
      const L = 0.3 * r + 0.59 * g + 0.11 * bl;
      if (mx - mn < 12 && L > 35 && L < 150) { const k = (r << 16) | (g << 8) | bl; count.set(k, (count.get(k) ?? 0) + 1); }
    }
  const best = [...count.entries()].sort((a, c) => c[1] - a[1])[0];
  if (!best || best[1] < 4) return;
  for (let y = Math.floor(im.h * 0.75); y < im.h; y++)
    for (let x = 0; x < im.w; x++) {
      const i = (y * im.w + x) * 4;
      if (((im.d[i] << 16) | (im.d[i + 1] << 8) | im.d[i + 2]) === best[0]) im.d[i + 3] = 0;
    }
}

/** Середина опорных пикселей в двух нижних строках силуэта (точка между ступнями), в координатах холста. */
export function feet(im: Img): { x: number; y: number } | null {
  const b = bbox(im);
  if (!b) return null;
  let sum = 0, n = 0;
  for (let y = b.y1 - 1; y <= b.y1; y++) for (let x = 0; x < im.w; x++) if (im.d[(y * im.w + x) * 4 + 3]) { sum += x; n++; }
  return { x: n ? sum / n : (b.x0 + b.x1) / 2, y: b.y1 };
}

/**
 * Уменьшение пиксель-арта «ближайшим пикселем»: каждый пиксель результата берётся из центра
 * соответствующей области исходника. Контуры и блики остаются чёткими (усреднение давало «мыло»:
 * смешанные цвета и шум в волосах). Для дробного масштаба — лучший вариант среди проверенных.
 */
export function downscale(im: Img, outW: number, outH: number): Img {
  const out = new Uint8Array(outW * outH * 4);
  for (let oy = 0; oy < outH; oy++)
    for (let ox = 0; ox < outW; ox++) {
      const sx = Math.min(im.w - 1, Math.floor(((ox + 0.5) * im.w) / outW));
      const sy = Math.min(im.h - 1, Math.floor(((oy + 0.5) * im.h) / outH));
      const i = (sy * im.w + sx) * 4, o = (oy * outW + ox) * 4;
      out[o] = im.d[i]; out[o + 1] = im.d[i + 1]; out[o + 2] = im.d[i + 2]; out[o + 3] = im.d[i + 3] > 127 ? 255 : 0;
    }
  return { w: outW, h: outH, d: out };
}

/** Прежний вариант: усреднение по площади + привязка к палитре (мягче, но «мылит»). Оставлен для сравнения. */
export function downscaleSmooth(im: Img, outW: number, outH: number): Img {
  const pal: [number, number, number][] = [];
  const seen = new Set<number>();
  for (let i = 0; i < im.d.length; i += 4) if (im.d[i + 3]) {
    const k = (im.d[i] << 16) | (im.d[i + 1] << 8) | im.d[i + 2];
    if (!seen.has(k)) { seen.add(k); pal.push([im.d[i], im.d[i + 1], im.d[i + 2]]); }
  }
  const sx = im.w / outW, sy = im.h / outH, out = new Uint8Array(outW * outH * 4);
  for (let oy = 0; oy < outH; oy++)
    for (let ox = 0; ox < outW; ox++) {
      let r = 0, g = 0, b = 0, a = 0, area = 0;
      for (let y = Math.floor(oy * sy); y < Math.ceil((oy + 1) * sy); y++)
        for (let x = Math.floor(ox * sx); x < Math.ceil((ox + 1) * sx); x++) {
          const cw = Math.min(x + 1, (ox + 1) * sx) - Math.max(x, ox * sx);
          const ch = Math.min(y + 1, (oy + 1) * sy) - Math.max(y, oy * sy);
          const wgt = Math.max(0, cw) * Math.max(0, ch);
          const i = (y * im.w + x) * 4, al = im.d[i + 3] / 255;
          r += im.d[i] * al * wgt; g += im.d[i + 1] * al * wgt; b += im.d[i + 2] * al * wgt; a += al * wgt; area += wgt;
        }
      if (!area || a / area < 0.43) continue;
      const c = [r / a, g / a, b / a];
      let best = pal[0], bd = Infinity;
      for (const p of pal) {
        const d = (p[0] - c[0]) ** 2 * 0.3 + (p[1] - c[1]) ** 2 * 0.59 + (p[2] - c[2]) ** 2 * 0.11;
        if (d < bd) { bd = d; best = p; }
      }
      const o = (oy * outW + ox) * 4;
      out[o] = best[0]; out[o + 1] = best[1]; out[o + 2] = best[2]; out[o + 3] = 255;
    }
  return { w: outW, h: outH, d: out };
}
