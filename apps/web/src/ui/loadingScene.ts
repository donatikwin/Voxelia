/**
 * Заставка загрузки: зимний пиксельный город ночью.
 * Рисуется в маленький буфер (высота SCENE_H пикселей) и растягивается без сглаживания —
 * получается настоящий пиксель-арт при любом размере экрана. Никаких спрайтов: сцена видна сразу,
 * пока атлас и мир ещё грузятся.
 */

export const SCENE_H = 120;

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const C = {
  sky: ['#0a0f24', '#111a3a', '#1a2650', '#26366a', '#34497f', '#465c92'].map(hex),
  star: hex('#dfe8ff'), starDim: hex('#8796c2'),
  moon: hex('#f3efd6'), moonShade: hex('#d6d0b0'), moonHalo: hex('#2d3f73'),
  far: hex('#1c2a4e'), farEdge: hex('#25365f'), farSnow: hex('#aebfd8'), farWin: hex('#f2c25b'), farWinOff: hex('#28385f'),
  beacon: hex('#ff4a4a'),
  snow: hex('#e9eff3'), snow2: hex('#dbe3ea'), snow3: hex('#c7d2dc'), snowShadow: hex('#a9b8cb'),
  road: hex('#8a97a8'), roadTrack: hex('#76849a'), roadLine: hex('#c9d3df'),
  roof: hex('#f2f6fa'), roofShade: hex('#d2dce7'), eave: hex('#8796ab'),
  win: hex('#ffd27a'), winHot: hex('#fff1c4'), frame: hex('#3a2a20'), door: hex('#4a3324'),
  chimney: hex('#6b4a3a'), smoke: hex('#c3cfdf'),
  pine: ['#15382c', '#1f4a3a', '#2b5e48'].map(hex), trunk: hex('#4a3324'),
  pole: hex('#2b3145'), lamp: hex('#ffe9a8'), glow: hex('#ffcf6e'),
  flake: hex('#ffffff'), flakeFar: hex('#b9c7dc'),
};
const WALLS = ['#8a5a3c', '#6e7f96', '#a0574a', '#7d6a52', '#5f7a6a'].map(hex);

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

interface Flake { x: number; y: number; v: number; ph: number; near: boolean }
interface Chimney { x: number; y: number; ph: number }
interface Lamp { x: number; y: number }
interface Win { x: number; y: number; w: number; h: number; ph: number }

export interface Scene {
  W: number; H: number;
  base: Uint8ClampedArray;
  stars: { x: number; y: number; ph: number; bright: boolean }[];
  beacons: { x: number; y: number; ph: number }[];
  chimneys: Chimney[];
  lamps: Lamp[];
  wins: Win[];
  flakes: Flake[];
}

export function makeScene(W: number, H = SCENE_H, seed = 7): Scene {
  const R = rng(seed);
  const buf = new Uint8ClampedArray(W * H * 4);
  const set = (x: number, y: number, c: RGB) => {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  };
  const get = (x: number, y: number): RGB => { const i = (y * W + x) * 4; return [buf[i], buf[i + 1], buf[i + 2]]; };
  const rect = (x: number, y: number, w: number, h: number, c: RGB) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c); };
  const blend = (x: number, y: number, c: RGB, k: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    set(x, y, mix(get(x, y), c, k));
  };

  const horizon = Math.round(H * 0.7); // низ дальних домов
  const groundY = Math.round(H * 0.74); // земля под ближними домами
  const roadY = Math.round(H * 0.84);

  // небо: полосы с дизерингом Байера
  const bands = C.sky.length - 1;
  for (let y = 0; y < horizon; y++) {
    const f = (y / horizon) * bands;
    const b = Math.min(bands - 1, Math.floor(f)), k = f - b;
    for (let x = 0; x < W; x++) set(x, y, k * 16 > BAYER[(y & 3) * 4 + (x & 3)] ? C.sky[b + 1] : C.sky[b]);
  }

  // луна с ореолом
  const mx = Math.round(W * 0.8), my = Math.round(H * 0.17), mr = 7;
  for (let y = -mr - 6; y <= mr + 6; y++)
    for (let x = -mr - 6; x <= mr + 6; x++) {
      const d = Math.hypot(x, y);
      if (d <= mr) set(mx + x, my + y, x + y > 3 && d > mr - 3 ? C.moonShade : C.moon);
      else if (d <= mr + 6 && (d <= mr + 3 || BAYER[((my + y) & 3) * 4 + ((mx + x) & 3)] < 6)) blend(mx + x, my + y, C.moonHalo, 0.55);
    }
  for (const [cx, cy, r] of [[-2, -2, 1], [2, 1, 1], [-1, 3, 0]] as const)
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) set(mx + cx + x, my + cy + y, C.moonShade);

  const stars: Scene['stars'] = [];
  const nStars = Math.round((W * horizon) / 110);
  for (let i = 0; i < nStars; i++) {
    const x = Math.floor(R() * W), y = Math.floor(R() * horizon * 0.8);
    if (Math.hypot(x - mx, y - my) < mr + 8) continue;
    stars.push({ x, y, ph: R() * 6.28, bright: R() < 0.25 });
  }

  // дальний город: силуэты с окнами и шапками снега
  const beacons: Scene['beacons'] = [];
  for (let x = -4; x < W;) {
    const w = 5 + Math.floor(R() * 10), h = 8 + Math.floor(R() * (R() < 0.15 ? 30 : 18));
    const top = horizon - h;
    rect(x, top, w, h, C.far);
    rect(x, top, 1, h, C.farEdge);
    rect(x, top, w, 1, C.farSnow);
    if (R() < 0.5) rect(x + 1, top + 1, w - 2, 1, mix(C.farSnow, C.far, 0.5));
    for (let wy = top + 3; wy < horizon - 2; wy += 3)
      for (let wx = x + 2; wx < x + w - 1; wx += 2) set(wx, wy, R() < 0.28 ? C.farWin : C.farWinOff);
    if (h > 28) { rect(x + (w >> 1), top - 4, 1, 4, C.far); beacons.push({ x: x + (w >> 1), y: top - 5, ph: R() * 2 }); }
    x += w + (R() < 0.3 ? 1 + Math.floor(R() * 3) : 0);
  }

  // снег до самого низа: лёгкий дизеринг и голубая тень к переднему плану
  for (let y = horizon; y < H; y++)
    for (let x = 0; x < W; x++) {
      const b = BAYER[(y & 3) * 4 + (x & 3)];
      let c = C.snow;
      if (y < groundY + 2) c = b < 8 ? C.snow2 : C.snow3; // дальний край — в лёгкой тени
      else if (y > H - 10) c = b < (H - y) * 1.6 ? C.snow : C.snow2;
      else if (b === 0 && R() < 0.5) c = C.snow2;
      set(x, y, c);
    }

  // дорога с колеями и снежными бровками
  rect(0, roadY, W, 7, C.road);
  rect(0, roadY + 2, W, 1, C.roadTrack);
  rect(0, roadY + 5, W, 1, C.roadTrack);
  for (let x = 0; x < W; x += 6) rect(x, roadY + 3, 3, 1, C.roadLine);
  for (let x = 0; x < W; x++) {
    if (R() < 0.6) set(x, roadY, C.snow3);
    if (R() < 0.4) set(x, roadY + 6, C.snow3);
    set(x, roadY + 7, C.snowShadow);
  }

  const pine = (x: number, bottom: number, size: number) => {
    rect(x - 1, bottom - 2, 2, 3, C.trunk);
    let y = bottom - 2;
    for (let layer = 0; layer < size; layer++) {
      const lw = (size - layer) * 2 + 2, lh = 3 + ((size - layer) >> 1);
      for (let j = 0; j < lh; j++) {
        const half = Math.round(((j + 1) / lh) * (lw / 2));
        for (let i = -half; i < half; i++) set(x + i, y - lh + j, i < 0 ? C.pine[1] : C.pine[0]);
        // снег лежит на верхней кромке каждого яруса
        if (j === lh - 1) for (let i = -half; i < half; i += 2) set(x + i, y - lh + j - 1, C.snow);
        if (j === 0) set(x - 1, y - lh, C.snow);
      }
      y -= lh - 1;
    }
    set(x - 1, y - 1, C.snow); set(x, y - 1, C.snow3);
  };

  // ближние домики с огнями, трубами и ёлками между ними
  const chimneys: Chimney[] = [];
  const wins: Win[] = [];
  for (let x = 2 + Math.floor(R() * 6); x < W - 6;) {
    if (R() < 0.3) { pine(x + 4, groundY + 1, 3 + Math.floor(R() * 2)); x += 10; continue; }
    const w = 16 + 2 * Math.floor(R() * 5), wh = 9 + Math.floor(R() * 5);
    const wall = WALLS[Math.floor(R() * WALLS.length)];
    const top = groundY - wh;
    rect(x, top, w, wh, wall);
    rect(x + (w >> 1), top, w - (w >> 1), wh, shade(wall, 0.78)); // правая стена в тени луны
    // крыша: треугольник под снегом, свес на пиксель шире стен
    const rh = Math.ceil((w + 2) / 2 / 1.4);
    for (let j = 0; j < rh; j++) {
      const half = Math.round(((j + 1) / rh) * ((w + 2) / 2));
      for (let i = -half; i < half; i++) set(x + w / 2 + i, top - rh + j, i < 0 ? C.roof : C.roofShade);
    }
    rect(x - 1, top, w + 2, 1, C.eave);
    for (let i = 0; i < w + 2; i += 3) set(x - 1 + i, top + 1, C.roof); // сосульки/снежная бахрома
    // труба
    const chx = x + Math.floor(w * 0.68), chy = top - Math.floor(rh * 0.6) - 4;
    rect(chx, chy, 3, 5, C.chimney);
    rect(chx - 1, chy - 1, 5, 1, C.roof);
    chimneys.push({ x: chx + 1, y: chy - 2, ph: R() });
    // окна и дверь
    const door = x + 2 + Math.floor(R() * (w - 7));
    rect(door, groundY - 6, 3, 6, C.door);
    for (let wx = x + 2; wx < x + w - 3; wx += 5) {
      if (wx + 3 > door - 1 && wx < door + 4) continue;
      rect(wx - 1, top + 3, 5, 5, C.frame);
      rect(wx, top + 4, 3, 3, C.win);
      wins.push({ x: wx, y: top + 4, w: 3, h: 3, ph: R() * 6.28 });
      // тёплый отсвет окна на снегу
      for (let j = 0; j < 4; j++) for (let i = -1; i < 5; i++) if (BAYER[(j & 3) * 4 + ((wx + i) & 3)] < 9 - j * 2) blend(wx + i, groundY + j, C.glow, 0.25);
    }
    // сугроб у стены
    for (let i = -2; i < w + 2; i++) if (R() < 0.7) set(x + i, groundY, C.snow);
    x += w + 3 + Math.floor(R() * 6);
  }

  // фонари вдоль дороги
  const lamps: Lamp[] = [];
  for (let x = 8 + Math.floor(R() * 10); x < W; x += 34 + Math.floor(R() * 10)) {
    const base = roadY - 1;
    rect(x, base - 13, 1, 14, C.pole);
    rect(x - 1, base - 14, 3, 1, C.pole);
    set(x, base - 13, C.lamp);
    rect(x - 1, base, 3, 1, C.pole);
    lamps.push({ x, y: base - 13 });
    for (let j = -4; j <= 6; j++)
      for (let i = -7; i <= 7; i++) {
        const d = Math.hypot(i, j * 1.6);
        if (d < 7 && BAYER[((roadY + j) & 3) * 4 + ((x + i) & 3)] < 16 - d * 2) blend(x + i, roadY + j + 3, C.glow, 0.32);
      }
  }

  // ёлки на переднем плане по краям
  pine(Math.round(W * 0.06), H - 2, 5);
  pine(Math.round(W * 0.94), H - 1, 6);
  if (W > 200) pine(Math.round(W * 0.5) + 30, H - 3, 4);

  const flakes: Flake[] = [];
  const nFlakes = Math.round((W * H) / 70);
  for (let i = 0; i < nFlakes; i++) {
    const near = R() < 0.25;
    flakes.push({ x: R() * W, y: R() * H, v: near ? 14 + R() * 8 : 5 + R() * 6, ph: R() * 6.28, near });
  }

  return { W, H, base: buf, stars, beacons, chimneys, lamps, wins, flakes };
}

/** Кадр сцены на момент t (секунды) в out (RGBA, W×H). */
export function drawScene(s: Scene, out: Uint8ClampedArray, t: number) {
  const { W, H } = s;
  out.set(s.base);
  const put = (x: number, y: number, c: RGB, k = 1) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    out[i] += (c[0] - out[i]) * k; out[i + 1] += (c[1] - out[i + 1]) * k; out[i + 2] += (c[2] - out[i + 2]) * k;
  };

  for (const st of s.stars) {
    const tw = Math.sin(t * 2.2 + st.ph);
    if (tw > -0.3) put(st.x, st.y, st.bright && tw > 0.6 ? C.star : C.starDim, st.bright ? 1 : 0.7);
    if (st.bright && tw > 0.85) { put(st.x - 1, st.y, C.starDim, 0.6); put(st.x + 1, st.y, C.starDim, 0.6); }
  }
  for (const b of s.beacons) if ((t + b.ph) % 1.6 < 0.25) put(b.x, b.y, C.beacon);

  // окна чуть «дышат»: кто-то ходит по комнате
  for (const w of s.wins) {
    const k = Math.sin(t * 1.3 + w.ph) * 0.5 + 0.5;
    if (k > 0.75) for (let j = 0; j < w.h; j++) for (let i = 0; i < w.w; i++) put(w.x + i, w.y + j, C.winHot, (k - 0.75) * 2.4);
  }
  for (const l of s.lamps) {
    const k = 0.85 + Math.sin(t * 9 + l.x) * 0.05;
    put(l.x, l.y, C.lamp); put(l.x, l.y + 1, C.lamp, 0.8);
    // ореол в морозном воздухе и падающий снег в свете фонаря
    for (let j = -4; j <= 5; j++)
      for (let i = -4; i <= 4; i++) {
        const d = Math.hypot(i, j * 0.9);
        if (d > 0 && d < 4.5) put(l.x + i, l.y + j, C.glow, (1 - d / 4.5) * 0.45 * k);
      }
  }

  // дым из труб: клубы поднимаются и тают
  for (const c of s.chimneys)
    for (let k = 0; k < 6; k++) {
      const age = (t * 0.35 + c.ph + k / 6) % 1;
      const x = c.x + Math.sin(age * 5 + k) * 1.5 + age * 6, y = c.y - age * 16;
      const a = (1 - age) * 0.75;
      put(x, y, C.smoke, a);
      if (age > 0.2) { put(x + 1, y, C.smoke, a * 0.8); put(x, y - 1, C.smoke, a * 0.7); put(x + 1, y - 1, C.smoke, a * 0.5); }
      if (age > 0.55) { put(x - 1, y, C.smoke, a * 0.5); put(x + 2, y - 1, C.smoke, a * 0.4); }
    }

  for (const f of s.flakes) {
    const y = (f.y + t * f.v) % (H + 4) - 2;
    const x = (((f.x + Math.sin(t * 0.9 + f.ph) * (f.near ? 3 : 1.5) + t * (f.near ? 4 : 2)) % W) + W) % W;
    if (f.near) { put(x, y, C.flake); put(x + 1, y, C.flake, 0.7); put(x, y + 1, C.flake, 0.7); }
    else put(x, y, C.flakeFar, 0.85);
  }
}
