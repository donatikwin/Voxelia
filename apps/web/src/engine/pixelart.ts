/** Мини-холст для попиксельного рисования спрайтов-заглушек. */
export class PixelCanvas {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  constructor(readonly w: number, readonly h: number, data?: Uint8ClampedArray<ArrayBuffer>) {
    this.data = data ?? new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
  }

  clone() { return new PixelCanvas(this.w, this.h, new Uint8ClampedArray(this.data)); }

  set(x: number, y: number, color: string, alpha = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const [r, g, b] = rgb(color);
    const i = (y * this.w + x) * 4;
    if (alpha >= 1) {
      this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = 255;
      return;
    }
    // смешивание поверх существующего пикселя
    const da = this.data[i + 3] / 255;
    const oa = alpha + da * (1 - alpha);
    if (oa === 0) return;
    this.data[i] = (r * alpha + this.data[i] * da * (1 - alpha)) / oa;
    this.data[i + 1] = (g * alpha + this.data[i + 1] * da * (1 - alpha)) / oa;
    this.data[i + 2] = (b * alpha + this.data[i + 2] * da * (1 - alpha)) / oa;
    this.data[i + 3] = oa * 255;
  }

  /** Заливка выпуклого многоугольника по центрам пикселей. */
  poly(pts: [number, number][], color: (x: number, y: number) => string | null) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
    const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++)
        if (inConvex(pts, x + 0.5, y + 0.5)) {
          const c = color(x, y);
          if (c) this.set(x, y, c);
        }
  }

  toCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.w; c.height = this.h;
    c.getContext('2d')!.putImageData(new ImageData(this.data, this.w, this.h), 0, 0);
    return c;
  }
}

export function inConvex(pts: [number, number][], x: number, y: number) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross !== 0) {
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (s !== sign) return false;
    }
  }
  return true;
}

const cache = new Map<string, [number, number, number]>();
export function rgb(hex: string): [number, number, number] {
  let v = cache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    cache.set(hex, v);
  }
  return v;
}

/** Маленький детерминированный ГПСЧ для узоров на текстурах. */
export function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
