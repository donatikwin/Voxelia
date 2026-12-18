import { CanvasSource, Container, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import {
  CHUNK, G_WATER, HALF_H, HALF_W, PX, TILE_H, TILE_W, chunkScreenBounds, hash2, tileKey, tileToScreen,
  type ChunkData, type World,
} from '@voxelia/world';
import { type TextureSet } from './textures';
import { GROUND_VARIANTS, type MixResult } from './mixPixels';
import { PixelCanvas } from './pixelart';

export interface LoadedChunk {
  data: ChunkData;
  groundSprite: Sprite;
  /** Земля в половинном разрешении: дёшево (¼ памяти), есть у каждого загруженного чанка. Для общего плана и дальнего запаса. */
  lod: RenderTexture;
  /** Земля в полном разрешении: только у видимых чанков на зуме ≥ 1. */
  full: RenderTexture | null;
  /** Деревья чанка создаются только рядом с экраном (null — не созданы). Земля запаса готова всегда. */
  treeKeys: string[] | null;
  ripples: { sprite: Sprite; phase: number }[];
  /** Пиксели берегов из фонового потока — держим, пока чанк рядом с экраном (нужны для полного разрешения). */
  mix: MixResult | null;
}

/** Разрешение запасной (LOD) текстуры земли. */
export const LOD_SCALE = 0.5;

export interface TreeView { sprite: Sprite; shadow: Sprite; depth: number }

const MAX_RIPPLES = 40;

/**
 * Запечь землю чанка в текстуру с масштабом scale (1 — полное разрешение, 0.5 — LOD).
 * Обычные клетки — готовые тайлы (быстро, батчем на GPU). Клетки на стыке типов земли — попиксельно:
 * поля рельефа интерполируются от углов клетки, поэтому берега идут плавной кривой.
 * Для LOD исходные тайлы должны быть с линейной фильтрацией: тогда при масштабе ровно 0.5
 * каждые 2×2 пикселя честно усредняются (без «выпадающих» пикселей).
 */
export function bakeGround(renderer: Renderer, w: World, tex: TextureSet, data: ChunkData, mix: MixResult, scale: number) {
  const { cx, cy } = data;
  const x0 = cx * CHUNK, y0 = cy * CHUNK;
  const b = chunkScreenBounds(cx, cy);
  const tmp = new Container();

  for (let ly = 0; ly < CHUNK; ly++)
    for (let lx = 0; lx < CHUNK; lx++) {
      if (mix.mask[ly * CHUNK + lx]) continue; // нарисована попиксельно в фоновом потоке
      const g = data.ground[ly * CHUNK + lx];
      const x = x0 + lx, y = y0 + ly;
      const v = Math.floor(hash2(w.seedNum, x, y, 9) * GROUND_VARIANTS);
      const s = new Sprite(tex.ground[g][v]);
      const p = tileToScreen(x, y);
      s.position.set(p.sx - HALF_W - b.minX, p.sy - b.minY);
      tmp.addChild(s);
    }

  let mixTex: Texture | null = null;
  if (mix.pixels) {
    const pc = new PixelCanvas(mix.w, mix.h, new Uint8ClampedArray(mix.pixels.buffer as ArrayBuffer, mix.pixels.byteOffset, mix.pixels.length));
    mixTex = new Texture({ source: new CanvasSource({ resource: pc.toCanvas(), scaleMode: scale < 1 ? 'linear' : 'nearest' }) });
    const ms = new Sprite(mixTex);
    ms.position.set(mix.x, mix.y);
    tmp.addChild(ms);
  }

  // мелкий декор запекается прямо в землю
  for (const d of data.decor) {
    if (d.kind === 'flower' && !tex.palette.flowers.length) continue;
    const st = tex.decor[d.kind][d.variant];
    const p = tileToScreen(d.x, d.y);
    const jx = Math.round((hash2(w.seedNum, d.x, d.y, 13) - 0.5) * 12 * PX), jy = Math.round((hash2(w.seedNum, d.x, d.y, 14) - 0.5) * 5 * PX);
    const s = new Sprite(st.texture);
    s.position.set(p.sx + jx - st.ox - b.minX, p.sy + HALF_H + jy - st.oy - b.minY);
    tmp.addChild(s);
  }

  tmp.scale.set(scale);
  const rt = RenderTexture.create({ width: Math.ceil(b.width * scale), height: Math.ceil(b.height * scale), scaleMode: scale < 1 ? 'linear' : 'nearest' });
  renderer.render({ container: tmp, target: rt, clear: true });
  tmp.destroy({ children: true });
  mixTex?.destroy(true);
  return rt;
}

/** Рябь на воде чанка (детерминированно по сиду). */
export function chunkRipples(w: World, tex: TextureSet, data: ChunkData) {
  if (!tex.palette.ripples) return [];
  const x0 = data.cx * CHUNK, y0 = data.cy * CHUNK;
  const ripples: { lx: number; ly: number }[] = [];
  for (let ly = 0; ly < CHUNK && ripples.length < MAX_RIPPLES; ly++)
    for (let lx = 0; lx < CHUNK && ripples.length < MAX_RIPPLES; lx++)
      if (data.ground[ly * CHUNK + lx] === G_WATER && hash2(w.seedNum, x0 + lx, y0 + ly, 21) < 0.07) ripples.push({ lx, ly });
  return ripples.map(({ lx, ly }) => {
    const x = x0 + lx, y = y0 + ly;
    const p = tileToScreen(x, y);
    const s = new Sprite(tex.ripples[0]);
    s.anchor.set(0.5);
    s.position.set(p.sx + Math.round((hash2(w.seedNum, x, y, 22) - 0.5) * 14 * PX), p.sy + HALF_H + Math.round((hash2(w.seedNum, x, y, 23) - 0.5) * 4 * PX));
    return { sprite: s, phase: hash2(w.seedNum, x, y, 24) };
  });
}

export function makeTree(tex: TextureSet, t: ChunkData['trees'][number]): TreeView {
  const st = tex.trees[t.kind][t.variant];
  const sh = tex.treeShadows[t.kind][t.variant];
  const p = tileToScreen(t.x, t.y);
  const gx = p.sx + Math.round(t.ox * TILE_W), gy = p.sy + HALF_H + Math.round(t.oy * TILE_H);
  const sprite = new Sprite(st.texture);
  sprite.position.set(gx - st.ox, gy - st.oy);
  // глубина по центру клетки: S = x + y + 1 (см. buildingView.ts, как считается глубина зданий)
  const depth = (t.x + t.y + 1) * 10 + t.oy * 0.01;
  const shadow = new Sprite(sh.texture);
  shadow.position.set(gx - sh.ox, gy - sh.oy);
  return { sprite, shadow, depth };
}

export const treeKey = (t: { x: number; y: number }) => tileKey(t.x, t.y);
