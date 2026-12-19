import {
  BUILDING_TYPES, PX, STAGES, TILE_H, TILE_W, hash2,
  type BuildingTypeId, type StageId,
} from '@voxelia/world';
import type { Palette } from './palette';
import { PixelCanvas, mulberry32 } from './pixelart';
import { CITIZEN_KEYS, SPRITE_SPEC, defaultAnchor, type CitizenDir } from './spriteSpec';

const SPEC = new Map(SPRITE_SPEC.map((x) => [x.key, x]));

/**
 * ПРОЦЕДУРНЫЕ ЗАГЛУШКИ. Чистое рисование в PixelCanvas — без pixi.js и DOM,
 * поэтому тот же код работает в браузере (запасной вариант, пока нет PNG)
 * и в Node (генерация шаблонов для художника: pnpm sprites:templates).
 * Рисуются в БАЗОВОМ масштабе (клетка 32×16) и увеличиваются в PX раз в placeholderFor/scaled,
 * поэтому размеры и якоря на выходе совпадают со спецификацией spriteSpec.ts.
 */

/** Базовый ромб, в котором рисуются заглушки. */
const BW = 32, BH = 16;
/** Поля по бокам у заглушки здания в базовом масштабе. */
const BASE_MARGIN = 4;

export interface Drawn {
  pc: PixelCanvas;
  ox: number;
  oy: number;
  /** Точки дыма относительно якоря. */
  smoke?: { x: number; y: number }[];
}

export const HOUSE_RECT: Record<BuildingTypeId, { fx: number; fy: number; w: number; h: number }> = {
  cottage: { fx: 0, fy: 0, w: 2, h: 2 },
  panel5: { fx: 0, fy: 0, w: 2, h: 3 },
};

/** Локальные координаты пикселя внутри ромба w×h (по умолчанию — тайл игры): tx, ty ∈ [0,1] — внутри клетки. */
export function diamondUV(px: number, py: number, w = TILE_W, h = TILE_H) {
  const cx = px + 0.5 - w / 2, cy = py + 0.5;
  return { tx: cy / h + cx / w, ty: cy / h - cx / w };
}

/** Увеличение заглушки в k раз «ближайшим соседом» (пиксели остаются чёткими). */
export function scaled(d: Drawn, k = PX): Drawn {
  if (k === 1) return d;
  const out = new PixelCanvas(d.pc.w * k, d.pc.h * k);
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const i = (Math.floor(y / k) * d.pc.w + Math.floor(x / k)) * 4, o = (y * out.w + x) * 4;
      out.data[o] = d.pc.data[i]; out.data[o + 1] = d.pc.data[i + 1]; out.data[o + 2] = d.pc.data[i + 2]; out.data[o + 3] = d.pc.data[i + 3];
    }
  return { pc: out, ox: d.ox * k, oy: d.oy * k, smoke: d.smoke?.map((p) => ({ x: p.x * k, y: p.y * k })) };
}

const frac = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function crop(src: PixelCanvas, x0: number, y0: number, w: number, h: number) {
  const out = new PixelCanvas(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = x + x0, sy = y + y0;
      if (sx < 0 || sy < 0 || sx >= src.w || sy >= src.h) continue;
      const i = (sy * src.w + sx) * 4, o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) out.data[o + c] = src.data[i + c];
    }
  return out;
}

/* ---------------- земля ---------------- */

export function groundTilePx(p: Palette, cls: number, v: number): Drawn {
  const pc = new PixelCanvas(BW, BH);
  const seed = cls * 100 + v + 1;
  const rnd = mulberry32(seed);
  const shades = [p.grass, p.dirt, p.sand, p.water][cls];
  for (let py = 0; py < BH; py++)
    for (let px = 0; px < BW; px++) {
      const { tx, ty } = diamondUV(px, py, BW, BH);
      if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) continue;
      const r = rnd();
      let c = shades[0];
      if (cls === 0) c = r < 0.07 ? shades[2] : r < 0.15 ? shades[1] : r < 0.17 ? shades[3] : shades[0];
      else if (cls === 1) c = r < 0.06 ? shades[3] : r < 0.14 ? shades[1] : r < 0.18 ? shades[2] : shades[0];
      else if (cls === 2) c = r < 0.08 ? shades[2] : r < 0.13 ? shades[1] : shades[0];
      else c = (px + 2 * py + seed * 5) % 13 === 0 && r < 0.6 ? shades[2] : r < 0.1 ? shades[1] : shades[0];
      pc.set(px, py, c);
    }
  if (cls === 0)
    for (let i = 0; i < 3; i++) {
      const px = 8 + Math.floor(rnd() * 16), py = 4 + Math.floor(rnd() * 8);
      const { tx, ty } = diamondUV(px, py, BW, BH);
      if (tx > 0.1 && ty > 0.1 && tx < 0.9 && ty < 0.9) {
        pc.set(px, py, shades[3]); pc.set(px, py - 1, shades[1]); pc.set(px + 1, py, shades[2]);
      }
    }
  return { pc, ox: 16, oy: 0 };
}

export function decorPx(p: Palette, kind: string, v: number): Drawn {
  const rnd = mulberry32(500 + v * 13 + kind.length * 7);
  if (kind === 'flower') {
    const pc = new PixelCanvas(7, 5);
    const cols = p.flowers.length ? p.flowers : ['#ffffff'];
    const spots: [number, number][] = [[1, 1], [4, 0], [5, 2], [2, 3]];
    for (const [x, y] of spots.slice(0, 2 + (v % 3))) {
      pc.set(x, y + 1, p.tuft[0]);
      pc.set(x, y, cols[(v + x) % cols.length]);
    }
    return { pc, ox: 3, oy: 4 };
  }
  if (kind === 'tuft') {
    const pc = new PixelCanvas(7, 5);
    const blades: [number, number][] = [[1, 2], [2, 1], [3, 0], [4, 1], [5, 2]];
    for (const [x, top] of blades.slice(v % 2, 5 - ((v >> 1) % 2)))
      for (let y = top; y < 4; y++) pc.set(x, y, y === top ? p.tuft[1] : p.tuft[0]);
    pc.set(2, 4, '#000000', 0.18); pc.set(3, 4, '#000000', 0.18); pc.set(4, 4, '#000000', 0.18);
    return { pc, ox: 3, oy: 4 };
  }
  if (kind === 'stone') {
    const pc = new PixelCanvas(6, 4);
    const w = 3 + (v % 2);
    for (let x = 0; x < w + 1; x++) for (let y = 0; y < 3; y++) {
      if ((x === 0 || x === w) && y === 0) continue;
      pc.set(x + 1, y, y === 0 ? p.stone[2] : x === w ? p.stone[1] : p.stone[0]);
    }
    pc.set(2, 3, '#000000', 0.25); pc.set(3, 3, '#000000', 0.25); pc.set(4, 3, '#000000', 0.15);
    return { pc, ox: 3, oy: 3 };
  }
  const pc = new PixelCanvas(8, 4);
  for (let i = 0; i < 4; i++) pc.set(Math.floor(rnd() * 8), Math.floor(rnd() * 3), rnd() < 0.5 ? p.stone[0] : p.stone[1]);
  return { pc, ox: 4, oy: 3 };
}

export function pathPx(p: Palette, mask: number): Drawn {
  const pc = new PixelCanvas(BW, BH);
  const rnd = mulberry32(900 + mask);
  const arms: [number, number][] = [];
  if (mask & 1) arms.push([0, 0.5]);
  if (mask & 2) arms.push([0.5, 0]);
  if (mask & 4) arms.push([1, 0.5]);
  if (mask & 8) arms.push([0.5, 1]);
  const segDist = (u: number, v: number, ex: number, ey: number) => {
    const dx = ex - 0.5, dy = ey - 0.5;
    const t = clamp01(((u - 0.5) * dx + (v - 0.5) * dy) / (dx * dx + dy * dy));
    return Math.hypot(u - 0.5 - dx * t, v - 0.5 - dy * t);
  };
  for (let py = 0; py < BH; py++)
    for (let px = 0; px < BW; px++) {
      const { tx, ty } = diamondUV(px, py, BW, BH);
      if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) continue;
      let d = Math.hypot(tx - 0.5, ty - 0.5) - 0.04;
      for (const [ex, ey] of arms) d = Math.min(d, segDist(tx, ty, ex, ey));
      const width = 0.2 + (rnd() - 0.5) * 0.05;
      if (d > width) continue;
      const r = rnd();
      const c = d > width - 0.06 ? p.path[1] : r < 0.12 ? p.path[2] : r < 0.2 ? p.path[1] : p.path[0];
      pc.set(px, py, c, d > width - 0.03 ? 0.6 : 1);
    }
  return { pc, ox: 16, oy: 0 };
}

/**
 * Дорога: асфальт в центре и рукава к граням с соседней дорогой, по остальным краям — поребрик и тротуар.
 * Прямой участок (маска 5 или 10) — с пунктирной разметкой. Зимой по краям асфальта снег.
 */
export function roadPx(p: Palette, mask: number): Drawn {
  const pc = new PixelCanvas(BW, BH);
  const rnd = mulberry32(1300 + mask);
  const A = 0.31; // полуширина асфальта
  const arm = [mask & 1, mask & 2, mask & 4, mask & 8].map(Boolean); // к tx=0, ty=0, tx=1, ty=1
  for (let py = 0; py < BH; py++)
    for (let px = 0; px < BW; px++) {
      const { tx, ty } = diamondUV(px, py, BW, BH);
      if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) continue;
      const cx = Math.abs(tx - 0.5), cy = Math.abs(ty - 0.5);
      // расстояние «внутрь асфальта»: >0 — асфальт
      let inside = Math.min(A - cx, A - cy);
      if (arm[0] && tx < 0.5) inside = Math.max(inside, A - cy);
      if (arm[2] && tx >= 0.5) inside = Math.max(inside, A - cy);
      if (arm[1] && ty < 0.5) inside = Math.max(inside, A - cx);
      if (arm[3] && ty >= 0.5) inside = Math.max(inside, A - cx);
      if (inside > 0) {
        let c = rnd() < 0.1 ? p.road[1] : p.road[0];
        if (p.snow && inside < 0.06 && rnd() < 0.7) c = p.snow;
        const dashX = mask === 5 && cy < 0.045 && frac(tx * 2 + 0.25) < 0.5;
        const dashY = mask === 10 && cx < 0.045 && frac(ty * 2 + 0.25) < 0.5;
        if (dashX || dashY) c = p.road[2];
        pc.set(px, py, c);
      } else if (inside > -0.06) {
        pc.set(px, py, p.sidewalk[2]); // поребрик
      } else {
        // плитка: швы по сетке в координатах клетки
        const seam = frac(tx * 4) < 0.12 || frac(ty * 4) < 0.12;
        pc.set(px, py, seam ? p.sidewalk[1] : p.sidewalk[0]);
      }
    }
  return { pc, ox: 16, oy: 0 };
}

/** Мост: прямой настил из досок поперёк хода, перила по бокам; вне настила — прозрачно (видна вода). */
/** Ось моста по маске спрайта: 5|… — вдоль x, 10|… — вдоль y (у широкого моста поперёк — соседние полосы). */
export const bridgeAlongY = (mask: number) => ((mask & 10) === 10 ? (mask & 5) !== 5 : (mask & 10) !== 0 && (mask & 5) === 0);

/** Угол клетки широкой дороги (q: 0 верх, 1 право, 2 низ, 3 лево), залитый асфальтом. */
export function roadCornerPx(p: Palette, q: number): Drawn {
  const pc = new PixelCanvas(BW, BH);
  const rnd = mulberry32(1700 + q);
  q %= 4; // 4–7 — те же углы (у арта там повёрнута текстура)
  for (let py = 0; py < BH; py++)
    for (let px = 0; px < BW; px++) {
      const { tx, ty } = diamondUV(px, py, BW, BH);
      if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) continue;
      const right = tx >= 0.5, low = ty >= 0.5;
      const inQ = q === 0 ? !right && !low : q === 1 ? right && !low : q === 2 ? right && low : !right && low;
      if (inQ) pc.set(px, py, rnd() < 0.1 ? p.road[1] : p.road[0]);
    }
  return { pc, ox: 16, oy: 0 };
}

export function bridgePx(p: Palette, mask: number): Drawn {
  const pc = new PixelCanvas(BW, BH);
  const alongY = bridgeAlongY(mask);
  const D = 0.36, R = 0.44; // полуширина настила и перил
  for (let py = 0; py < BH; py++)
    for (let px = 0; px < BW; px++) {
      const { tx, ty } = diamondUV(px, py, BW, BH);
      if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) continue;
      const along = alongY ? ty : tx, across = Math.abs((alongY ? tx : ty) - 0.5);
      if (across < D) {
        const plank = frac(along * 5);
        pc.set(px, py, plank < 0.18 ? p.bridge[1] : p.bridge[0]);
      } else if (across < R) {
        const post = frac(along * 2 + 0.25) < 0.22;
        pc.set(px, py, post ? p.bridge[1] : p.bridge[2]);
      }
    }
  return { pc, ox: 16, oy: 0 };
}

export function ripplePx(frame: number): Drawn {
  const pc = new PixelCanvas(9, 3);
  const c = '#e4f3fc';
  if (frame === 0) pc.set(4, 1, c, 0.9);
  if (frame === 1) for (let x = 3; x <= 5; x++) pc.set(x, 1, c, 0.85);
  if (frame === 2) { for (let x = 1; x <= 7; x++) if (x !== 4) pc.set(x, 1, c, 0.7); pc.set(4, 0, c, 0.5); }
  if (frame === 3) { pc.set(0, 1, c, 0.4); pc.set(1, 2, c, 0.4); pc.set(7, 2, c, 0.4); pc.set(8, 1, c, 0.4); }
  return { pc, ox: 4, oy: 1 };
}

/* ---------------- тени ---------------- */

export function softEllipse(pc: PixelCanvas, cx: number, cy: number, rx: number, ry: number, alpha: number) {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      const d = dx * dx + dy * dy;
      if (d < 1) pc.set(x, y, '#0b1408', alpha * (1 - d) ** 1.3);
    }
}

/** Мягкая тень дерева по размеру спрайта дерева (подходит и для нарисованных художником деревьев). */
export function treeShadowPx(treeW: number, treeH: number): Drawn {
  const rx = Math.max(5, treeW * 0.42), ry = Math.max(2, Math.min(4, treeH * 0.13));
  const W = Math.ceil(rx * 2 + 8), H = Math.ceil(ry * 2 + 2);
  const pc = new PixelCanvas(W, H);
  softEllipse(pc, W / 2 + 3, H / 2, rx, ry, 0.34);
  return { pc, ox: Math.round(W / 2), oy: Math.round(H / 2) };
}

export function citizenShadowPx(): Drawn {
  const pc = new PixelCanvas(10, 4);
  softEllipse(pc, 5.5, 2, 4, 1.6, 0.35);
  return { pc, ox: 5, oy: 2 };
}

/* ---------------- деревья ---------------- */

export function treePx(p: Palette, kind: string, size: number): Drawn {
  if (kind === 'pine') return pine(p, size, 10 + size);
  if (kind === 'birch') return birch(p, size, 20 + size);
  return bush(p, size, 30 + size);
}

function pine(p: Palette, size: number, seed: number): Drawn {
  const H = 20 + size * 4, W = 18, cx = 9;
  const pc = new PixelCanvas(W, H + 1);
  const rnd = mulberry32(seed);
  for (let y = H - 4; y <= H; y++) { pc.set(cx - 1, y, p.trunk); pc.set(cx, y, '#3e2816'); }
  const Hf = H - 3;
  for (let k = 2; k >= 0; k--) {
    const apex = Math.round(k * Hf * 0.27), base = Math.round(apex + Hf * 0.46);
    const half = 3 + k * 2 + size * 0.5;
    for (let y = apex; y <= base; y++) {
      const hw = Math.max(0.5, (half * (y - apex)) / (base - apex));
      for (let x = Math.floor(cx - hw); x < Math.ceil(cx + hw); x++) {
        let c = p.pine[0];
        if (x < cx - hw * 0.35) c = p.pine[2];
        else if (x >= cx + hw * 0.3) c = p.pine[1];
        if (y === base) c = p.pine[1];
        if (rnd() < 0.08) c = p.pine[1];
        if (p.pineSnow && (y - apex < (base - apex) * 0.5 || rnd() < 0.15) && x < cx + 1 && rnd() < 0.9) c = p.pineSnow;
        pc.set(x, y, c);
      }
    }
  }
  return { pc, ox: cx, oy: H };
}

function birch(p: Palette, size: number, seed: number): Drawn {
  const H = 22 + size * 2, W = 18, cx = 9;
  const pc = new PixelCanvas(W, H + 1);
  const rnd = mulberry32(seed);
  const trunkTop = Math.round(H * 0.3);
  for (let y = trunkTop; y <= H; y++) {
    pc.set(cx - 1, y, p.birchTrunk); pc.set(cx, y, '#c9c4b8');
    if (rnd() < 0.18) pc.set(cx - 1 + (rnd() < 0.5 ? 0 : 1), y, p.birchMark);
  }
  if (p.birch) {
    const ccx = cx - 0.5, ccy = H * 0.33, rx = 6 + size * 0.5, ry = 7 + size * 0.5;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const dx = (x + 0.5 - ccx) / rx, dy = (y + 0.5 - ccy) / ry;
        if (dx * dx + dy * dy > 1 - rnd() * 0.25) continue;
        let c = p.birch[0];
        if (dx + dy < -0.55) c = p.birch[2];
        else if (dx + dy > 0.45) c = p.birch[1];
        if (rnd() < 0.1) c = rnd() < 0.5 ? p.birch[2] : p.birch[1];
        pc.set(x, y, c);
      }
  } else {
    for (let i = 0; i < 6; i++) {
      let x = cx - 0.5, y = trunkTop + 2 + i * 1.5;
      const dir = i % 2 ? 1 : -1;
      for (let s = 0; s < 4 + size; s++) { x += dir * 0.8; y -= 1; pc.set(x, y, p.bareBranch); }
    }
  }
  return { pc, ox: cx, oy: H };
}

function bush(p: Palette, size: number, seed: number): Drawn {
  const W = 14, H = 10, cx = 7;
  const pc = new PixelCanvas(W, H);
  const rnd = mulberry32(seed);
  const rx = 5 + size * 0.5, ry = 3.5, ccy = 6;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - ccy) / ry;
      if (dx * dx + dy * dy > 1 - rnd() * 0.2) continue;
      let c = dy < -0.3 ? p.bush[2] : dy > 0.4 ? p.bush[1] : p.bush[0];
      if (rnd() < 0.12) c = p.bush[1];
      if (p.snow && dy < -0.2) c = p.snow;
      pc.set(x, y, c);
    }
  return { pc, ox: cx, oy: 9 };
}

/* ---------------- здания ---------------- */

type Pt = [number, number];
type FaceFn = (s: number, t: number, x: number, y: number) => string | null;
interface BoxColors { left: FaceFn; right: FaceFn; top: FaceFn }

/** Проекция точки footprint (fx, fy) на высоте z в пиксели холста. */
class Iso {
  constructor(readonly ox: number, readonly oy: number) {}
  p(fx: number, fy: number, z = 0): Pt { return [this.ox + (fx - fy) * 16, this.oy + (fx + fy) * 8 - z]; }
}

/**
 * Изометрическая коробка: footprint (fx, fy, bw × bh) клеток, низ на высоте z, высота H px.
 * Левая грань (сторона y+) освещена, правая (сторона x+) в тени.
 */
function box(pc: PixelCanvas, iso: Iso, fx: number, fy: number, bw: number, bh: number, z: number, H: number, col: BoxColors) {
  const T = iso.p(fx, fy, z), R = iso.p(fx + bw, fy, z), B = iso.p(fx + bw, fy + bh, z), L = iso.p(fx, fy + bh, z);
  const up = (q: Pt): Pt => [q[0], q[1] - H];
  if (H > 0) {
    pc.poly([L, B, up(B), up(L)], (x, y) => {
      const s = (x + 0.5 - L[0]) / (B[0] - L[0]);
      const gy = L[1] + s * (B[1] - L[1]);
      return col.left(s, (gy - (y + 0.5)) / H, x, y);
    });
    pc.poly([B, R, up(R), up(B)], (x, y) => {
      const s = (x + 0.5 - B[0]) / (R[0] - B[0]);
      const gy = B[1] + s * (R[1] - B[1]);
      return col.right(s, (gy - (y + 0.5)) / H, x, y);
    });
  }
  const tT = up(T);
  pc.poly([tT, up(R), up(B), up(L)], (x, y) => {
    const cx = x + 0.5 - tT[0], cy = y + 0.5 - tT[1];
    return col.top(cy / 16 + cx / 32, cy / 16 - cx / 32, x, y);
  });
}

const flat = (l: string, r: string, t: string): BoxColors => ({ left: () => l, right: () => r, top: () => t });

function footprintFill(pc: PixelCanvas, iso: Iso, fx: number, fy: number, w: number, h: number, color: (u: number, v: number) => string | null) {
  pc.poly([iso.p(fx, fy), iso.p(fx + w, fy), iso.p(fx + w, fy + h), iso.p(fx, fy + h)], (x, y) => {
    const cx = x + 0.5 - iso.ox, cy = y + 0.5 - iso.oy;
    return color(cy / 16 + cx / 32 - fx, cy / 16 - cx / 32 - fy);
  });
}

/** Забор вдоль отрезка footprint от (ax, ay) до (bx, by): столбики + две жерди. */
function fenceLine(pc: PixelCanvas, iso: Iso, a: Pt, b: Pt, style: 'site' | 'picket', snow: string | null, gap?: [number, number]) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.ceil(len * 40);
  const post = style === 'site' ? '#5c4520' : '#a5774a', postTop = style === 'site' ? '#5c4520' : '#c99a66';
  const rail = style === 'site' ? '#c9a04f' : '#8a6238', rail2 = style === 'site' ? '#e4c27a' : '#8a6238';
  const H = style === 'site' ? 4 : 5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (gap && t > gap[0] && t < gap[1]) continue;
    const fx = a[0] + (b[0] - a[0]) * t, fy = a[1] + (b[1] - a[1]) * t;
    const [x, y] = iso.p(fx, fy);
    const isPost = Math.round(t * len * 4) !== Math.round((t - 1 / steps) * len * 4) || i === 0 || i === steps;
    if (isPost) {
      for (let z = 0; z < H; z++) pc.set(x, y - z, post);
      pc.set(x, y - H, snow ?? postTop);
    } else if (style === 'site') {
      pc.set(x, y - 1, rail); pc.set(x, y - 2, rail2); pc.set(x, y - 3, rail2);
    } else {
      pc.set(x, y - 2, rail); pc.set(x, y - 4, rail);
    }
  }
}

function constructionFence(pc: PixelCanvas, iso: Iso, w: number, h: number, snow: string | null) {
  const m = 0.08;
  const A: Pt = [m, m], Bp: Pt = [w - m, m], C: Pt = [w - m, h - m], D: Pt = [m, h - m];
  fenceLine(pc, iso, D, A, 'site', snow); fenceLine(pc, iso, A, Bp, 'site', snow);
  fenceLine(pc, iso, Bp, C, 'site', snow); fenceLine(pc, iso, C, D, 'site', snow);
}

function canvasFor(typeId: BuildingTypeId) {
  const t = BUILDING_TYPES[typeId];
  const top = t.heightPx + t.roofPx + 20; // запас сверху под антенны и дым
  const W = (t.w + t.h) * 16 + 16, H = (t.w + t.h) * 8 + top + 4;
  return { pc: new PixelCanvas(W, H), iso: new Iso(t.h * 16 + 8, top) };
}

function windowColor(seed: number) {
  const r = hash2(seed, 7, 3);
  if (r < 0.16) return ['#f6d77d', '#fff0b0'];   // тёплый свет
  if (r < 0.24) return ['#a9d6ea', '#e4f4fb'];   // холодный свет (телевизор)
  if (r < 0.32) return ['#8a5a66', '#a8737f'];   // шторы
  return ['#36557a', '#6f93bd'];                  // тёмное стекло с бликом
}

function panelDone(p: Palette, pc: PixelCanvas, iso: Iso) {
  const t = BUILDING_TYPES.panel5;
  const { w, h, heightPx: H, floors } = t;
  const fh = H / floors;
  const wallL = '#e6dfcf', wallR = '#c4bcab', seamL = '#d3cbb9', seamR = '#b1a998', parapet = '#9f978a';
  const colsL = w * 2, colsR = h * 2;
  const doorS = [0.25, 0.75];

  const face = (wall: string, seam: string, cols: number, faceId: number, doors: boolean): FaceFn => (s, tt, x, y) => {
    if (tt > 0.965) return parapet;
    const fl = Math.floor(tt * floors), fy = frac(tt * floors), col = Math.floor(s * cols), fx = frac(s * cols);
    if (doors) {
      for (const ds of doorS) {
        if (Math.abs(s - ds) < 0.055) {
          if (fl === 0 && fy < 0.62) return fy > 0.56 ? '#6b5444' : '#4a3527';
          if (fl > 0 && fy > 0.35 && fy < 0.6) return (fl + x) % 5 === 0 ? '#fff0b0' : '#7fa3b8'; // окна лестничных клеток
          return Math.abs(s - ds) < 0.045 ? seam : wall;
        }
      }
    }
    if (fy < 0.045) return seam;
    if (fx < 0.03) return seam;
    if (fx > 0.22 && fx < 0.78 && fy > 0.3 && fy < 0.74) {
      const [c, hl] = windowColor(faceId * 1000 + col * 31 + fl * 7);
      return fx < 0.36 && fy > 0.6 ? hl : (x + y) % 7 === 0 && c === '#36557a' ? '#41628a' : c;
    }
    if (fl === 0 && tt < 0.02) return '#8f887b'; // цоколь
    return wall;
  };
  box(pc, iso, 0, 0, w, h, 0, H, {
    left: face(wallL, seamL, colsL, 1, true),
    right: face(wallR, seamR, colsR, 2, false),
    top: (u, v, x, y) => (u < 0.07 || v < 0.07 || u > w - 0.07 || v > h - 0.07 ? parapet
      : p.snow ?? ((x * 7 + y * 3) % 11 === 0 ? '#62686c' : p.roofFlat)),
  });

  // козырьки над подъездами
  for (const ds of doorS) {
    const c = ds * w;
    box(pc, iso, c - 0.2, h, 0.4, 0.28, fh * 0.66, 2, flat('#cfcabf', '#a8a296', p.snow ?? '#b9b3a7'));
  }
  // балконы: передняя грань — колонки 0 и 2, правая — 1 и 4; этажи 2..5
  const railing: FaceFn = (_s, tt, x) => (tt > 0.7 ? '#efe9dc' : x % 2 ? '#c8c0b0' : '#9e978a');
  const glazed: FaceFn = (_s, tt, x) => (tt > 0.8 ? '#efe9dc' : x % 3 === 0 ? '#d9d3c5' : '#7fa9c9');
  for (let fl = 1; fl < floors; fl++) {
    for (const col of [0, 2]) {
      const g = hash2(77, col, fl) < 0.3;
      box(pc, iso, ((col + 0.12) / colsL) * w, h, (0.76 / colsL) * w, 0.22, fl * fh + 0.5, 5,
        { left: g ? glazed : railing, right: () => '#9b9384', top: () => p.snow ?? '#b7b0a1' });
    }
  }
  for (let fl = 1; fl < floors; fl++)
    for (const col of [4, 1]) {
      const g = hash2(91, col, fl) < 0.3;
      box(pc, iso, w, ((col + 0.12) / colsR) * h, 0.22, (0.76 / colsR) * h, fl * fh + 0.5, 5,
        { left: () => '#bdb5a6', right: g ? glazed : railing, top: () => p.snow ?? '#b7b0a1' });
    }

  // крыша: машинное отделение лифта, вентшахты, люк, антенны (сзади вперёд)
  const vent = flat('#9a5b4a', '#7c4638', '#3a2a22');
  const roofItems: [number, number, () => void][] = [
    [0.35, 0.45, () => box(pc, iso, 0.3, 0.4, 0.22, 0.22, H, 5, vent)],
    [1.4, 0.4, () => box(pc, iso, 1.35, 0.35, 0.32, 0.32, H, 1, flat('#55595c', '#45494c', '#3d4144'))],
    [0.8, 1.4, () => box(pc, iso, 0.65, 1.15, 0.6, 0.55, H, 7, flat('#b3aca0', '#948d81', p.snow ?? '#7c8084'))],
    [1.5, 2.4, () => box(pc, iso, 1.45, 2.35, 0.22, 0.22, H, 5, vent)],
    [0.4, 2.5, () => box(pc, iso, 0.35, 2.45, 0.22, 0.22, H, 5, vent)],
  ];
  roofItems.sort((a, b) => a[0] + a[1] - (b[0] + b[1])).forEach((r) => r[2]());
  for (const [afx, afy, ah] of [[0.5, 1.9, 13], [1.6, 1.1, 10]] as [number, number, number][]) {
    const [x, y] = iso.p(afx, afy, H);
    for (let z = 0; z < ah; z++) pc.set(x, y - z, '#4a4a4a');
    for (let dx = -2; dx <= 2; dx++) pc.set(x + dx, y - Math.round(ah * 0.7), '#4a4a4a');
    for (let dx = -1; dx <= 1; dx++) pc.set(x + dx, y - ah + 1, '#4a4a4a');
  }
}

function cottageDone(p: Palette, pc: PixelCanvas, iso: Iso): { x: number; y: number }[] {
  const t = BUILDING_TYPES.cottage;
  const H = t.heightPx, R = t.roofPx;
  const rnd = mulberry32(4242);
  // двор: дорожка от двери к калитке, грядки, клумба
  footprintFill(pc, iso, 1.0, 2.0, 0.55, 1.0, () => (rnd() < 0.2 ? p.path[1] : p.path[0]));
  footprintFill(pc, iso, 2.2, 0.35, 0.6, 2.3, (u, v) => {
    if (p.snow) return rnd() < 0.3 ? '#dfe5ea' : null;
    return frac(u * 3) < 0.55 ? (rnd() < 0.3 && frac(v * 5) < 0.4 ? '#6fae4a' : '#6b4f31') : null;
  });
  if (!p.snow)
    footprintFill(pc, iso, 0.15, 2.25, 0.65, 0.5, () => (rnd() < 0.35 ? p.flowers[Math.floor(rnd() * p.flowers.length)] : rnd() < 0.5 ? '#467a2e' : null));

  // задний забор — до дома
  fenceLine(pc, iso, [0.02, 2.98], [0.02, 0.02], 'picket', p.snow);
  fenceLine(pc, iso, [0.02, 0.02], [2.98, 0.02], 'picket', p.snow);

  // дом 2×2
  const wallL = '#e7cf9f', wallR = '#c7ab78', base = '#8a6a4a', shutter = '#3f6fa8';
  const win = (s: number, tt: number, x: number, centers: number[]) => {
    for (const c of centers) {
      const d = Math.abs(s - c);
      if (d < 0.11 && tt > 0.35 && tt < 0.8) {
        if (d > 0.075) return shutter;
        return tt > 0.62 && (x & 1) ? '#fff0b0' : '#f6d77d';
      }
    }
    return null;
  };
  box(pc, iso, 0, 0, 2, 2, 0, H, {
    left: (s, tt, x) => {
      if (tt < 0.12) return base;
      if (Math.abs(s - 0.58) < 0.07 && tt < 0.72) return tt > 0.66 ? '#4a3020' : '#6b4226'; // дверь
      return win(s, tt, x, [0.24, 0.84]) ?? ((Math.floor(tt * 7) & 1) ? '#e1c793' : wallL);
    },
    right: (s, tt, x) => (tt < 0.12 ? '#6f5539' : win(s, tt, x, [0.5]) ?? ((Math.floor(tt * 7) & 1) ? '#bfa271' : wallR)),
    top: () => wallR,
  });
  // крыльцо
  box(pc, iso, 1.0, 2.0, 0.4, 0.22, 0, 2, flat('#a07a52', '#7f5f3e', p.snow ?? '#b48c60'));

  // двускатная крыша, конёк вдоль оси x
  const o = 0.12;
  const T1 = iso.p(-o, -o, H), R1 = iso.p(2 + o, -o, H), B1 = iso.p(2 + o, 2 + o, H), L1 = iso.p(-o, 2 + o, H);
  const P0 = iso.p(-o, 1, H + R), P1 = iso.p(2 + o, 1, H + R);
  const [roofA, roofB] = p.roofPitched;
  pc.poly([T1, R1, P1, P0], () => roofB);
  pc.poly([iso.p(2, 0, H), iso.p(2, 2, H), iso.p(2, 1, H + R - 1)], (x) => ((x & 1) ? '#bfa271' : wallR)); // фронтон
  // труба на заднем скате, выходит выше конька
  const ch = { fx: 1.4, fy: 0.42, s: 0.26 };
  box(pc, iso, ch.fx, ch.fy, ch.s, ch.s, H, R + 5, flat('#9a4b3a', '#7a3a2c', '#2e221c'));
  pc.poly([L1, B1, P1, P0], (x, y) => {
    if (p.snow) return (y + (x >> 2)) % 4 === 0 ? '#d5dee6' : p.snow;
    return (y + (x >> 2)) % 3 === 0 ? roofB : roofA;
  });
  // передний забор с калиткой — поверх дома
  fenceLine(pc, iso, [2.98, 0.02], [2.98, 2.98], 'picket', p.snow);
  fenceLine(pc, iso, [2.98, 2.98], [0.02, 2.98], 'picket', p.snow, [0.47, 0.67]);

  const top = iso.p(ch.fx + ch.s / 2, ch.fy + ch.s / 2, H + R + 5);
  return [{ x: top[0] - iso.ox, y: top[1] - iso.oy - 1 }];
}

/** Заглушка здания (в базовом масштабе), обрезанная под спецификацию: ширина (w+h)·16 + 8, низ — нижний угол основания. */
export function buildingPx(p: Palette, typeId: BuildingTypeId, stage: StageId): Drawn {
  const t = BUILDING_TYPES[typeId];
  const hr = HOUSE_RECT[typeId];
  const { pc, iso } = canvasFor(typeId);
  const rnd = mulberry32(typeId.length * 99 + STAGES.indexOf(stage));
  const dirt = p.snow ? ['#b8aea3', '#a39a8f', '#cfc6bc'] : ['#8c6b45', '#7a5c3a', '#9e7c53'];
  const concrete = { l: '#b3b1a9', r: '#93918a', top: '#c4c2ba', seam: '#85837c' };
  let smoke: { x: number; y: number }[] = [];

  if (stage === 'site' || stage === 'pit') {
    footprintFill(pc, iso, 0, 0, t.w, t.h, () => { const r = rnd(); return r < 0.1 ? dirt[1] : r < 0.18 ? dirt[2] : dirt[0]; });
    if (stage === 'pit')
      footprintFill(pc, iso, hr.fx + 0.3, hr.fy + 0.3, hr.w - 0.6, hr.h - 0.6, (u, v) =>
        u < 0.25 || v < 0.25 ? '#2e2016' : rnd() < 0.1 ? '#55402b' : '#46321f');
    constructionFence(pc, iso, t.w, t.h, p.snow);
  } else if (stage === 'foundation') {
    footprintFill(pc, iso, 0, 0, t.w, t.h, () => (rnd() < 0.15 ? dirt[1] : dirt[0]));
    box(pc, iso, hr.fx, hr.fy, hr.w, hr.h, 0, 4, flat(concrete.l, concrete.r, p.snow ?? concrete.top));
  } else if (stage === 'walls') {
    const H = Math.round(t.heightPx * 0.6), floors = Math.max(1, Math.round(t.floors * 0.6));
    const face = (c: string, cols: number): FaceFn => (s, tt) => {
      const fy = frac(tt * floors), fx = frac(s * cols);
      if (fy < 0.08) return concrete.seam;
      if (fx > 0.25 && fx < 0.75 && fy > 0.3 && fy < 0.75) return '#3b3a37';
      return c;
    };
    box(pc, iso, hr.fx, hr.fy, hr.w, hr.h, 0, H, {
      left: face(concrete.l, hr.w * 2), right: face(concrete.r, hr.h * 2),
      top: (u, v, x, y) => (p.snow ? p.snow : (x + y) % 4 === 0 ? '#6d6b65' : (Math.floor(u * 4) + Math.floor(v * 4)) % 2 ? '#7f7d76' : '#8f8d86'),
    });
    for (let i = 0; i < 6; i++) {
      const [x, y] = iso.p(hr.fx + 0.15 + rnd() * (hr.w - 0.3), hr.fy + 0.15 + rnd() * (hr.h - 0.3), H);
      pc.set(x, y - 1, '#6b3d2a'); pc.set(x, y - 2, '#6b3d2a');
    }
  } else if (typeId === 'panel5') {
    panelDone(p, pc, iso);
  } else {
    smoke = cottageDone(p, pc, iso);
  }
  const x0 = iso.ox - t.h * 16 - BASE_MARGIN;
  const W = (t.w + t.h) * 16 + BASE_MARGIN * 2, H = iso.oy + (t.w + t.h) * 8;
  return { pc: crop(pc, x0, 0, W, H), ox: iso.ox - x0, oy: iso.oy, smoke };
}

/**
 * Мягкая тень здания: контактное затемнение по контуру + падающая тень вдоль оси x
 * (свет сверху-слева). Длина зависит от высоты стадии. Всегда процедурная.
 */
export function buildingShadowPx(typeId: BuildingTypeId, stage: StageId): Drawn | null {
  const t = BUILDING_TYPES[typeId];
  const hr = HOUSE_RECT[typeId];
  const height = stage === 'done' ? t.heightPx + t.roofPx * 0.6 : stage === 'walls' ? t.heightPx * 0.6 : stage === 'foundation' ? 4 : 0;
  if (height === 0) return null;
  const L = height / 20, m = 0.35;
  const W = Math.ceil((t.w + L + t.h) * 16 + 28), Hh = Math.ceil((t.w + L + t.h) * 8 + 24);
  const spc = new PixelCanvas(W, Hh);
  const so = new Iso(t.h * 16 + 14, 12);
  for (let y = 0; y < Hh; y++)
    for (let x = 0; x < W; x++) {
      const cx = x + 0.5 - so.ox, cy = y + 0.5 - so.oy;
      const u = cy / 16 + cx / 32 - hr.fx, v = cy / 16 - cx / 32 - hr.fy;
      const du = Math.max(0, -u, u - hr.w), dv = Math.max(0, -v, v - hr.h);
      const d = Math.hypot(du, dv);
      let a = d < m ? 0.2 * (1 - d / m) ** 1.5 : 0;
      if (u > hr.w && u < hr.w + L && v > -0.05 && v < hr.h + 0.05) {
        const k = 1 - (u - hr.w) / L;
        const edge = clamp01(Math.min(v + 0.05, hr.h + 0.05 - v) / 0.3);
        a = Math.max(a, 0.3 * k ** 1.1 * edge);
      }
      if (u >= 0 && v >= 0 && u <= hr.w && v <= hr.h) a = 0.3;
      if (a > 0.01) spc.set(x, y, '#0b1408', a);
    }
  return { pc: spc, ox: so.ox, oy: so.oy };
}

/* ---------------- жители ---------------- */

/**
 * Житель-заглушка в ключевых цветах (одежда #FF00FF, волосы #00FFFF) — движок перекрашивает.
 * front — идёт к зрителю (вниз-вправо на экране), back — от зрителя (вверх-вправо).
 * Кадры: 0 стоит, 1 шаг правой, 2 проход, 3 шаг левой, 4 проход.
 */
export function citizenPx(dir: CitizenDir, frame: number): Drawn {
  const pc = new PixelCanvas(7, 14);
  const K = CITIZEN_KEYS;
  const skin = '#f0c9a0', skinShade = '#d9ab82', pants = '#2c3e50', pantsBack = '#22303d', shoe = '#1b1b1b';
  const bob = frame === 2 || frame === 4 ? -1 : 0;
  const Y = (y: number) => y + bob + 1;
  // голова
  for (let x = 2; x <= 4; x++) pc.set(x, Y(0), K.hair);
  for (let y = 1; y <= 3; y++) for (let x = 2; x <= 4; x++) pc.set(x, Y(y), skin);
  if (dir === 'front') {
    pc.set(2, Y(1), K.hairShade); pc.set(4, Y(2), '#2b1d14'); pc.set(3, Y(2), '#2b1d14');
    pc.set(4, Y(3), skinShade);
  } else {
    for (let y = 1; y <= 3; y++) for (let x = 2; x <= 4; x++) pc.set(x, Y(y), y < 3 ? K.hair : K.hairShade);
  }
  // туловище
  for (let y = 4; y <= 8; y++) for (let x = 2; x <= 4; x++) pc.set(x, Y(y), x === 4 ? K.clothShade : K.cloth);
  // руки
  const swing = frame === 1 ? 1 : frame === 3 ? -1 : 0;
  if (swing === 0) { pc.set(1, Y(5), K.clothShade); pc.set(1, Y(6), skin); pc.set(5, Y(5), K.clothShade); pc.set(5, Y(6), skinShade); }
  else {
    pc.set(swing > 0 ? 5 : 1, Y(5), K.cloth); pc.set(swing > 0 ? 6 : 0, Y(6), skin);
    pc.set(swing > 0 ? 1 : 5, Y(5), K.clothShade); pc.set(swing > 0 ? 1 : 5, Y(6), skinShade);
  }
  // ноги
  if (frame === 0 || frame === 2 || frame === 4) {
    for (let y = 9; y <= 10; y++) { pc.set(2, Y(y), pantsBack); pc.set(3, Y(y), pants); pc.set(4, Y(y), pants); }
    pc.set(2, Y(11), shoe); pc.set(4, Y(11), shoe);
  } else {
    const a = frame === 1 ? 1 : -1;
    pc.set(3, Y(9), pants); pc.set(2, Y(9), pantsBack); pc.set(4, Y(9), pants);
    pc.set(3 + a, Y(10), pants); pc.set(3 + 2 * a, Y(11), shoe);
    pc.set(3 - a, Y(10), pantsBack); pc.set(3 - 2 * a, Y(11), shoe);
  }
  return { pc, ox: 3, oy: 13 };
}

export function bubblePx(): Drawn {
  const pc = new PixelCanvas(11, 8);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 11; x++) {
    if ((x === 0 || x === 10) && (y === 0 || y === 5)) continue;
    pc.set(x, y, x === 0 || x === 10 || y === 0 || y === 5 ? '#3a3a3a' : '#ffffff');
  }
  for (const x of [3, 5, 7]) pc.set(x, 3, '#3a3a3a');
  pc.set(5, 6, '#3a3a3a'); pc.set(6, 6, '#ffffff'); pc.set(5, 7, '#3a3a3a');
  return { pc, ox: 5, oy: 7 };
}

/** Фонарь: тонкий столб, перекладина, плафон; зимой — шапка снега. */
export function lampPx(p: Palette): Drawn {
  const W = 6, H = 24, pc = new PixelCanvas(W, H);
  for (let y = 4; y < H; y++) { pc.set(2, y, p.lamp[0]); pc.set(3, y, p.lamp[1]); }
  for (let x = 1; x <= 4; x++) pc.set(x, H - 1, p.lamp[1]); // основание
  for (let x = 0; x < W; x++) pc.set(x, 3, p.lamp[1]);      // крышка плафона
  for (let y = 0; y < 3; y++) for (let x = 1; x <= 4; x++) pc.set(x, y, y === 0 ? p.lamp[1] : p.lamp[2]);
  if (p.snow) for (let x = 1; x <= 4; x++) pc.set(x, 0, p.snow);
  return { pc, ox: 3, oy: H - 1 };
}

/**
 * Свет фонаря: мягкий тёплый круг (rx×ry базовых пикселей) с альфой ступеньками — в духе пиксель-арта.
 * Рисуется аддитивно поверх затемнённой сцены: один спрайт на фонарь, без дорогих источников света.
 */
export function lightBlobPx(rx: number, ry: number, peak: number): Drawn {
  const w = rx * 2, h = ry * 2, pc = new PixelCanvas(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot((x + 0.5 - rx) / rx, (y + 0.5 - ry) / ry);
      if (d >= 1) continue;
      const a = Math.round((1 - d) ** 1.6 * 5) / 5; // 5 ступенек яркости
      if (a > 0) pc.set(x, y, '#ffcf7a', a * peak);
    }
  return { pc, ox: rx, oy: ry };
}

export function smokePx(): Drawn {
  const pc = new PixelCanvas(8, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const d = Math.hypot(x + 0.5 - 4, y + 0.5 - 4) / 4;
    if (d < 1) pc.set(x, y, '#e8e8e8', 0.75 * (1 - d * d));
  }
  return { pc, ox: 4, oy: 4 };
}

export function cursorPx(color: string): PixelCanvas {
  const pc = new PixelCanvas(TILE_W, TILE_H);
  for (let py = 0; py < TILE_H; py++)
    for (let px = 0; px < TILE_W; px++) {
      const { tx, ty } = diamondUV(px, py);
      if (tx < 0 || ty < 0 || tx >= 1 || ty >= 1) continue;
      const edge = Math.min(tx, ty, 1 - tx, 1 - ty) < 1.6 / TILE_H;
      pc.set(px, py, color, edge ? 0.95 : 0.18);
    }
  return pc;
}

/** Заглушка по ключу спецификации (см. spriteSpec.ts), уже в масштабе игры. null — для ключа нет заглушки. */
export function placeholderFor(p: Palette, key: string): Drawn | null {
  const base = basePlaceholder(p, key);
  if (!base) return null;
  const d = scaled(base);
  // «нижний центр» при увеличении: снова по правилу, иначе якорь уезжает на пиксель внутри блока k×k
  const spec = SPEC.get(key);
  if (spec?.anchor === 'bottom-center') Object.assign(d, defaultAnchor(spec, d.pc.w, d.pc.h));
  return d;
}

function basePlaceholder(p: Palette, key: string): Drawn | null {
  const [group, name, sub] = key.split('/');
  const num = (s: string) => Number(s.split('_').pop());
  switch (group) {
    case 'ground': return groundTilePx(p, ['grass', 'dirt', 'sand', 'water'].indexOf(name.split('_')[0]), num(name));
    case 'paths': return pathPx(p, num(name));
    case 'roads': return name.startsWith('bridge') ? bridgePx(p, num(name)) : name.startsWith('corner') ? roadCornerPx(p, num(name)) : roadPx(p, num(name));
    case 'decor': return decorPx(p, name.split('_')[0], num(name));
    case 'water': return ripplePx(num(name));
    case 'trees': {
      const [kind, size, shadow] = name.split('_');
      const t = treePx(p, kind, Number(size));
      return shadow ? treeShadowPx(t.pc.w, t.pc.h) : t;
    }
    case 'buildings': return buildingPx(p, name as BuildingTypeId, sub as StageId);
    case 'citizens': {
      const [, dir, f] = name.split('_');
      return citizenPx(dir as CitizenDir, Number(f));
    }
    case 'fx': return name === 'smoke' ? smokePx() : bubblePx();
    case 'props': return lampPx(p);
  }
  return null;
}

