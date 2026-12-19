import { Container, Sprite } from 'pixi.js';
import { lampFacing, lampLevel, lightHash, tileToScreen, type WorldEdits } from '@voxelia/world';
import { DepthLayer } from './depthLayer';
import type { TextureSet } from './textures';

/**
 * Фонари: столб (в слое объектов, затемняется ночью), свечение плафона (над столбом, не затемняется)
 * и пятно света на земле (отдельный слой без затемнения, аддитивно). Свет — обычные спрайты,
 * общих на всех текстур, без динамических источников: дёшево и на телефоне.
 */
interface Lamp { pole: Sprite; glow: Sprite; pool: Sprite; seed: number }

export class LampViews {
  private lamps = new Map<string, Lamp>();

  constructor(private objects: DepthLayer, private pools: Container) {}

  /** Привести фонари к правкам мира (после любой правки). */
  sync(edits: WorldEdits, tex: TextureSet, dark: number) {
    for (const [k, l] of this.lamps)
      if (!edits.lamps.has(k)) { this.destroyLamp(l); this.lamps.delete(k); }
    for (const k of edits.lamps) {
      if (this.lamps.has(k)) continue;
      const [x, y] = k.split(',').map(Number);
      const f = lampFacing(edits, x, y) ?? { dx: 0, dy: 0 };
      // столб ближе к дороге, свет — на дорогу
      const X = x + 0.5 + f.dx * 0.32, Y = y + 0.5 + f.dy * 0.32;
      const base = tileToScreen(X, Y);
      const pole = new Sprite(tex.lamp.texture);
      pole.position.set(Math.round(base.sx - tex.lamp.ox), Math.round(base.sy - tex.lamp.oy));
      this.objects.put(pole, 10 * (X + Y));

      // плафон — в верхней части спрайта (~13% высоты от верха), как у арта и у заглушки
      const head = { x: Math.round(base.sx), y: Math.round(base.sy - tex.lamp.oy + tex.lamp.texture.height * 0.13) };
      const glow = new Sprite(tex.lampGlow.texture);
      glow.position.set(head.x - tex.lampGlow.ox, head.y - tex.lampGlow.oy);
      glow.blendMode = 'add';
      DepthLayer.markLight(glow);
      this.objects.put(glow, 10 * (X + Y) + 0.002);

      const P = tileToScreen(x + 0.5 + f.dx * 0.9, y + 0.5 + f.dy * 0.9);
      const pool = new Sprite(tex.lampPool.texture);
      pool.position.set(Math.round(P.sx - tex.lampPool.ox), Math.round(P.sy - tex.lampPool.oy));
      pool.blendMode = 'add';
      this.pools.addChild(pool);

      const l = { pole, glow, pool, seed: lightHash(x, y, 11) };
      this.lamps.set(k, l);
      this.setOne(l, dark);
    }
  }

  private setOne(l: Lamp, dark: number) {
    const a = lampLevel(dark, l.seed);
    l.glow.alpha = l.pool.alpha = a;
    l.glow.visible = l.pool.visible = a > 0.01;
  }

  /** Яркость всех фонарей по темноте (0..1). */
  setDark(dark: number) { for (const l of this.lamps.values()) this.setOne(l, dark); }

  /** Пересоздать (смена текстур — сезон, перечитка спрайтов). */
  reset() { for (const l of this.lamps.values()) this.destroyLamp(l); this.lamps.clear(); }

  private destroyLamp(l: Lamp) { l.pole.destroy(); l.glow.destroy(); l.pool.destroy(); }
}
