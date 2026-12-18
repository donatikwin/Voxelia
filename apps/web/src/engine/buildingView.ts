import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { DepthLayer } from './depthLayer';
import { BUILDING_TYPES, HALF_W, PX, lightHash, houseLightLevel, windowLevels, tileToScreen, type Building, type StageId } from '@voxelia/world';
import type { TextureSet } from './textures';

/**
 * Глубина в изометрии.
 * Точечный объект (дерево, житель) с центром (X, Y) в координатах клеток имеет S = X + Y, D = X − Y.
 * Относительно здания с footprint [bx, bx+w) × [by, by+h) точка стоит ВПЕРЕДИ,
 * если X > bx + w или Y > by + h, то есть S > T(D), где
 *   T(D) = min(2(bx + w) − D, 2(by + h) + D).
 * Порог зависит от экранного столбца D, поэтому одного zIndex на всё здание мало
 * (из-за этого раньше деревья у углов пятиэтажки рисовались не той стороной).
 * Решение: спрайт здания режется на вертикальные полосы шириной в полтайла (Δ D = 1),
 * у каждой своя глубина = 10 · среднее T по полосе (порядок держит DepthLayer).
 */
export function sliceDepth(b: { x: number; y: number; w: number; h: number }, d0: number, d1: number) {
  const T = (d: number) => Math.min(2 * (b.x + b.w) - d, 2 * (b.y + b.h) + d);
  return 5 * (T(d0) + T(d1));
}

interface Puff { sprite: Sprite; t: number }

export class BuildingView {
  slices: Sprite[] = [];
  shadow: Sprite | null = null;
  stage: StageId | null = null;
  private frames: Texture[] = [];
  /** Свет окон: на каждую полосу — по спрайту на группу окон. */
  private lights: Sprite[][] = [];
  /** Личный сдвиг расписания окон (0..1) — дома живут не синхронно. */
  readonly shift: number;
  private puffs: Puff[] = [];

  constructor(readonly b: Building, private objects: DepthLayer, private shadows: Container, private fx: Container) {
    this.shift = lightHash(b.x, b.y, 7);
  }

  /** 'whole' — один слой света на весь дом (маска), иначе группы окон. */
  private nightMode: 'groups' | 'whole' = 'groups';

  /** Свет окон для визуального часа и темноты: группы — по windowLevels, маска целиком — по houseLightLevel. */
  setWindows(hour: number, dark: number) {
    const levels = this.nightMode === 'whole' ? [houseLightLevel(dark)] : windowLevels(hour, dark, this.shift);
    for (const row of this.lights)
      for (let g = 0; g < row.length; g++) {
        const a = levels[g] ?? 0;
        row[g].alpha = a;
        row[g].visible = a > 0.01;
      }
  }

  setStage(tex: TextureSet, stage: StageId) {
    // у каждого дома свой рисунок горящих окон
    const variant = ((Math.imul(this.b.x, 73856093) ^ Math.imul(this.b.y, 19349663)) >>> 0) % 1000 / 1000;
    this.clear();
    this.stage = stage;
    const t = BUILDING_TYPES[this.b.type];
    const bt = tex.buildings[this.b.type][stage];
    this.nightMode = bt.nightMode ?? 'groups';
    const src = bt.texture.source;
    // спрайт может лежать в атласе: режем внутри его frame
    const fr = bt.texture.frame;
    const O = tileToScreen(this.b.x, this.b.y);
    const D0 = this.b.x - this.b.y;
    const rect = { x: this.b.x, y: this.b.y, w: t.w, h: t.h };

    for (let k = -t.h; k < t.w; k++) {
      const px0 = Math.max(0, k === -t.h ? 0 : bt.ox + k * HALF_W);
      const px1 = Math.min(fr.width, k === t.w - 1 ? fr.width : bt.ox + (k + 1) * HALF_W);
      if (px1 <= px0) continue;
      const frame = new Texture({ source: src, frame: new Rectangle(fr.x + px0, fr.y, px1 - px0, fr.height) });
      this.frames.push(frame);
      const s = new Sprite(frame);
      s.position.set(O.sx - bt.ox + px0, O.sy - bt.oy);
      const depth = sliceDepth(rect, D0 + k, D0 + k + 1);
      this.objects.put(s, depth);
      this.slices.push(s);
      // свет окон — сразу поверх своей полосы (та же глубина + чуть-чуть), ночь его не затемняет
      const night = bt.night?.[Math.floor(variant * bt.night.length)];
      if (night) {
        const pair = night.map((nt, i) => {
          const f = new Texture({ source: nt.source, frame: new Rectangle(px0, 0, px1 - px0, fr.height) });
          this.frames.push(f);
          const l = new Sprite(f);
          l.position.copyFrom(s.position);
          l.alpha = 0;
          l.visible = false;
          DepthLayer.markLight(l);
          this.objects.put(l, depth + 0.001 * (i + 1));
          return l;
        });
        this.lights.push(pair);
      }
    }

    const sh = tex.buildingShadows[this.b.type][stage];
    if (sh) {
      this.shadow = new Sprite(sh.texture);
      this.shadow.position.set(O.sx - sh.ox, O.sy - sh.oy);
      this.shadows.addChild(this.shadow);
    }

    for (const e of bt.smoke)
      for (let i = 0; i < 5; i++) {
        const s = new Sprite(tex.smoke);
        s.anchor.set(0.5);
        s.position.set(O.sx + e.x, O.sy + e.y);
        this.fx.addChild(s);
        this.puffs.push({ sprite: s, t: i / 5 });
      }
  }

  /** Дымок из трубы: облачка поднимаются, растут и тают. */
  update(dt: number, tex: TextureSet) {
    if (!this.puffs.length) return;
    const bt = tex.buildings[this.b.type][this.stage!];
    const O = tileToScreen(this.b.x, this.b.y);
    const e = bt.smoke[0];
    for (const p of this.puffs) {
      p.t = (p.t + dt / 3.5) % 1;
      const k = p.t;
      p.sprite.position.set(Math.round(O.sx + e.x + (k * 6 + Math.sin(k * 6 + this.b.x) * 1.5) * PX), Math.round(O.sy + e.y - k * 22 * PX));
      p.sprite.scale.set(0.45 + k * 0.9);
      p.sprite.alpha = k < 0.1 ? k * 6 : 0.6 * (1 - k);
    }
  }

  clear() {
    for (const s of this.slices) s.destroy();
    for (const pair of this.lights) for (const l of pair) l.destroy();
    this.lights = [];
    for (const f of this.frames) f.destroy(false);
    for (const p of this.puffs) p.sprite.destroy();
    this.shadow?.destroy();
    this.slices = []; this.frames = []; this.puffs = []; this.shadow = null; this.stage = null;
  }
}
