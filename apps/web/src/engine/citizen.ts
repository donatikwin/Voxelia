import { Container, Sprite } from 'pixi.js';
import {
  BUILDING_TYPES, G_SAND, G_WATER, HALF_H, HALF_W, PX, doorTile, findPath, getStage, tileKey,
  type Building, type P, type World, type WorldEdits, type tileCache,
} from '@voxelia/world';
import type { Persona, TextureSet } from './textures';
import type { DepthLayer } from './depthLayer';
import { mulberry32 } from './pixelart';

export interface CrowdContext {
  world: World;
  edits: WorldEdits;
  tile: ReturnType<typeof tileCache>;
  cost: (x: number, y: number) => number;
  citizens: Citizen[];
  now: number;
  timeScale: number;
  /** Сколько поисков пути ещё можно сделать в этом кадре (защита FPS). */
  budget: { paths: number };
}

type State = 'think' | 'walk' | 'idle' | 'inside';
type Goal = 'home' | 'visit' | 'river' | 'site' | 'chat' | 'stroll';

const SPEED = 0.95;      // клеток в секунду — спокойный шаг
const PATH_SPEED = 1.15; // по тропинке чуть быстрее
const STEP_TIME = 0.15;

export const GOAL_LABEL: Record<Goal, string> = {
  home: 'идёт домой', visit: 'идёт в гости', river: 'идёт к реке',
  site: 'смотрит на стройку', chat: 'идёт поболтать', stroll: 'гуляет',
};

/**
 * Житель со стейт-машиной:
 *   think  → выбирает цель (чужой дом, берег, стройка, другой житель, прогулка) и строит путь A*
 *   walk   → идёт по клеткам пути (трава, земля, тропинки; тропинки сильно предпочитает)
 *   idle   → 2–4 с стоит, смотрит на цель или болтает, потом снова think
 *   inside → зашёл в готовый дом (свой или в гости), 6–18 с его не видно, потом выходит из двери
 * Направление взгляда — одно из 8 (east … north-east); недостающие ракурсы персонажа
 * берутся зеркалом или ближайшие (textures.ts → pickDir).
 * Случайность — из собственного сидированного ГПСЧ, поведение воспроизводимо.
 */
export class Citizen {
  sprite: Sprite;
  shadow: Sprite;
  bubble: Sprite;
  fx: number; fy: number;
  state: State = 'think';
  goal: Goal = 'stroll';
  private path: P[] = [];
  private step = 0;
  private timer = 0;
  private anim = 0;
  private animIdx = 0;
  /** Направление взгляда: 0 восток, 1 юго-восток, 2 юг, … 7 северо-восток (индекс DIR_NAMES). */
  heading = 2;
  private animT = 0;
  private door: P | null = null;
  private persona!: Persona;
  private lookAt: P | null = null;
  private rnd: () => number;
  partner: Citizen | null = null;

  constructor(
    readonly id: number, readonly personaId: string, readonly variant: number, public home: Building | null,
    x: number, y: number, private tex: TextureSet,
    private objects: DepthLayer, shadows: Container, fx: Container,
  ) {
    this.fx = x + 0.5; this.fy = y + 0.5;
    this.rnd = mulberry32(0x5eed + id * 7919);
    this.persona = Citizen.findPersona(tex, personaId);
    this.sprite = new Sprite(this.persona.get(variant, this.heading, 'idle').frames[0].texture);
    this.shadow = new Sprite(tex.citizenShadow.texture);
    this.bubble = new Sprite(tex.bubble.texture);
    this.bubble.visible = false;
    objects.put(this.sprite, (this.fx + this.fy) * 10 + 1);
    shadows.addChild(this.shadow);
    fx.addChild(this.bubble);
    this.timer = this.rnd() * 1.5;
    this.state = 'idle';
  }

  get tileX() { return Math.floor(this.fx); }
  get tileY() { return Math.floor(this.fy); }

  /** Персонаж по id; если его нет в этом наборе текстур — первый доступный. */
  static findPersona(tex: TextureSet, id: string) {
    return tex.personas.find((p) => p.id === id) ?? tex.personas[0];
  }

  get personaName() { return this.persona.name; }

  setTextures(tex: TextureSet) {
    this.tex = tex;
    this.persona = Citizen.findPersona(tex, this.personaId);
    this.shadow.texture = tex.citizenShadow.texture;
    this.bubble.texture = tex.bubble.texture;
    this.sprite.texture = this.persona.get(this.variant, this.heading, 'idle').frames[0].texture;
  }

  destroy() { this.sprite.destroy(); this.shadow.destroy(); this.bubble.destroy(); }

  /** Здание снесли: житель теряет дом, бросает поход туда, а если был внутри — выходит. */
  forgetBuilding(b: Building) {
    if (this.home === b) this.home = null;
    if (this.target === b) {
      this.target = null;
      if (this.state === 'walk') this.state = 'think';
    }
    if (this.state === 'inside' && this.door && this.door.x === doorTile(b).x && this.door.y === doorTile(b).y) this.timer = 0;
  }

  update(dt: number, ctx: CrowdContext) {
    // если на клетку поставили здание — выходим к ближайшей свободной
    if (!Number.isFinite(ctx.cost(this.tileX, this.tileY)) && this.state !== 'walk') this.escape(ctx);

    if (this.state === 'idle') {
      this.timer -= dt;
      if (this.timer <= 0) { this.state = 'think'; this.setPartner(null); }
    } else if (this.state === 'inside') {
      this.timer -= dt;
      if (this.timer <= 0) {
        // выходим из двери, лицом к зрителю
        if (this.door) { this.fx = this.door.x + 0.5; this.fy = this.door.y + 0.5; }
        this.state = 'idle'; this.timer = 0.6; this.heading = 2; // лицом к зрителю
      }
    } else if (this.state === 'think') {
      if (ctx.budget.paths > 0) { ctx.budget.paths--; this.plan(ctx); }
    } else {
      this.walk(dt, ctx);
    }
    this.render();
  }

  private walk(dt: number, ctx: CrowdContext) {
    const next = this.path[this.step];
    if (!next) { this.arrive(ctx); return; }
    // путь мог устареть (построили дом) — перепланируем
    if (!Number.isFinite(ctx.cost(next.x, next.y))) { this.state = 'think'; return; }
    const gx = next.x + 0.5, gy = next.y + 0.5;
    const dx = gx - this.fx, dy = gy - this.fy, dist = Math.hypot(dx, dy);
    const speed = ctx.cost(next.x, next.y) < 1 ? PATH_SPEED : SPEED;
    const mv = speed * dt;
    if (dist <= mv) { this.fx = gx; this.fy = gy; this.step++; }
    else { this.fx += (dx / dist) * mv; this.fy += (dy / dist) * mv; }
    this.face(dx, dy);
    this.animT += dt;
    this.anim += dt;
    if (this.anim > STEP_TIME) { this.anim = 0; this.animIdx = (this.animIdx + 1) % 4; }
  }

  /**
   * Направление взгляда по экранному вектору: экран x ∝ (dx − dy), экран y ∝ (dx + dy)/2.
   * Шаг по клетке +x даёт юго-восток, +y — юго-запад, −x — северо-запад, −y — северо-восток.
   */
  private face(dx: number, dy: number) {
    const sx = dx - dy, sy = (dx + dy) / 2;
    if (Math.abs(sx) + Math.abs(sy) < 0.01) return;
    this.heading = (Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) + 8) % 8;
  }

  private arrive(ctx: CrowdContext) {
    this.state = 'idle';
    this.timer = 2 + this.rnd() * 2;
    this.animIdx = 0;
    this.animT = 0;
    if (!this.lookAt) this.heading = 2; // без цели — стоит лицом к зрителю
    // дошёл до двери готового дома — иногда заходит внутрь
    if ((this.goal === 'home' || this.goal === 'visit') && this.target && this.rnd() < 0.7) {
      const b = this.target;
      if (getStage(b, ctx.now, ctx.timeScale).stage === 'done') {
        this.state = 'inside';
        this.timer = 6 + this.rnd() * 12;
        this.door = doorTile(b);
        return;
      }
    }
    if (this.goal === 'chat') {
      const other = ctx.citizens.find((c) => c !== this && !c.partner && c.state !== 'inside' && Math.abs(c.fx - this.fx) + Math.abs(c.fy - this.fy) < 2.2);
      if (other) {
        this.setPartner(other);
        other.setPartner(this);
        other.state = 'idle';
        other.path = [];
        other.timer = this.timer;
        other.lookAt = { x: this.fx, y: this.fy };
        this.lookAt = { x: other.fx, y: other.fy };
      }
    }
    if (this.lookAt) this.face(this.lookAt.x - this.fx, this.lookAt.y - this.fy);
  }

  private setPartner(c: Citizen | null) {
    this.partner = c;
  }

  private plan(ctx: CrowdContext) {
    const from = { x: this.tileX, y: this.tileY };
    const choice = this.pickGoal(ctx, from);
    if (!choice) { this.state = 'idle'; this.timer = 1 + this.rnd(); this.goal = 'stroll'; return; }
    const path = findPath(from, choice.target, ctx.cost, 2500, 0.5);
    if (!path || path.length < 2) { this.state = 'idle'; this.timer = 0.8 + this.rnd(); return; }
    this.goal = choice.goal;
    this.lookAt = choice.look;
    this.target = choice.building ?? null;
    this.path = path;
    this.step = 1;
    this.state = 'walk';
  }

  private target: Building | null = null;

  private pickGoal(ctx: CrowdContext, from: P): { goal: Goal; target: P; look: P | null; building?: Building } | null {
    const r = this.rnd();
    const blds = ctx.edits.buildings;
    const walkable = (p: P) => Number.isFinite(ctx.cost(p.x, p.y));

    if (r < 0.3 && blds.length) {
      const others = blds.filter((b) => b !== this.home);
      const pool = others.length && this.rnd() < 0.7 ? others : blds;
      const b = pool[Math.floor(this.rnd() * pool.length)];
      const d = doorTile(b);
      if (walkable(d)) return { goal: b === this.home ? 'home' : 'visit', target: d, look: centerOf(b), building: b };
    }
    if (r < 0.48) {
      const bank = this.findBank(ctx, from);
      if (bank) return { goal: 'river', target: bank.stand, look: bank.water };
    }
    if (r < 0.62) {
      const sites = blds.filter((b) => getStage(b, ctx.now, ctx.timeScale).stage !== 'done');
      if (sites.length) {
        const b = sites[Math.floor(this.rnd() * sites.length)];
        const d = doorTile(b);
        const near = [{ x: d.x, y: d.y + 1 }, { x: d.x - 1, y: d.y }, { x: d.x + 1, y: d.y }, d].find(walkable);
        if (near) return { goal: 'site', target: near, look: centerOf(b) };
      }
    }
    if (r < 0.8 && ctx.citizens.length > 1) {
      const others = ctx.citizens.filter((c) => c !== this && !c.partner && c.state !== 'inside' && Math.abs(c.fx - this.fx) + Math.abs(c.fy - this.fy) < 30);
      const o = others[Math.floor(this.rnd() * others.length)];
      if (o) {
        const spots = [{ x: o.tileX + 1, y: o.tileY }, { x: o.tileX - 1, y: o.tileY }, { x: o.tileX, y: o.tileY + 1 }, { x: o.tileX, y: o.tileY - 1 }];
        const s = spots.find(walkable);
        if (s) return { goal: 'chat', target: s, look: { x: o.fx, y: o.fy } };
      }
    }
    for (let i = 0; i < 12; i++) {
      const t = { x: from.x + Math.floor(this.rnd() * 17) - 8, y: from.y + Math.floor(this.rnd() * 17) - 8 };
      if (walkable(t)) return { goal: 'stroll', target: t, look: null };
    }
    return null;
  }

  /** Ищем проходимую клетку, рядом с которой (до 2 клеток) песок или вода. */
  private findBank(ctx: CrowdContext, from: P) {
    for (let i = 0; i < 40; i++) {
      const x = from.x + Math.floor(this.rnd() * 41) - 20, y = from.y + Math.floor(this.rnd() * 41) - 20;
      if (!Number.isFinite(ctx.cost(x, y))) continue;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const g = ctx.tile(x + dx, y + dy).ground;
          if (g === G_WATER || g === G_SAND) return { stand: { x, y }, water: { x: x + dx + 0.5, y: y + dy + 0.5 } };
        }
    }
    return null;
  }

  private escape(ctx: CrowdContext) {
    for (let r = 1; r < 6; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++)
          if (Number.isFinite(ctx.cost(this.tileX + dx, this.tileY + dy))) {
            this.fx = this.tileX + dx + 0.5; this.fy = this.tileY + dy + 0.5;
            this.state = 'think';
            return;
          }
  }

  private render() {
    const hidden = this.state === 'inside';
    this.sprite.visible = this.shadow.visible = !hidden;
    if (hidden) { this.bubble.visible = false; return; }
    const walking = this.state === 'walk';
    const pf = this.persona.get(this.variant, this.heading, walking ? 'walk' : 'idle');
    const frame = walking && pf.animated ? Math.floor((this.animT * 1000) / this.persona.frameMs) % pf.frames.length : 0;
    // нет кадров ходьбы для этого направления — изображаем шаг покачиванием стойки
    const bob = walking && !pf.animated && this.animIdx % 2 === 1 ? -PX : 0;
    const t = pf.frames[frame];
    const sx = Math.round((this.fx - this.fy) * HALF_W), sy = Math.round((this.fx + this.fy) * HALF_H);
    this.sprite.texture = t.texture;
    // якорь в пикселе ног; зеркалим вокруг него
    this.sprite.anchor.set((t.ox + 0.5) / t.texture.width, (t.oy + 1) / t.texture.height);
    this.sprite.scale.x = pf.flip ? -1 : 1;
    this.sprite.position.set(sx, sy + bob);
    this.objects.move(this.sprite, (this.fx + this.fy) * 10 + 1);
    this.shadow.position.set(sx - this.tex.citizenShadow.ox, sy - this.tex.citizenShadow.oy);
    if (this.partner) {
      const talking = Math.floor(this.timer * 2) % 2 === (this.id % 2);
      this.bubble.visible = talking;
      this.bubble.position.set(sx - this.tex.bubble.ox + 2 * PX, sy - t.oy - 4 * PX - this.tex.bubble.oy);
    } else this.bubble.visible = false;
  }
}

function centerOf(b: Building): P {
  const t = BUILDING_TYPES[b.type];
  return { x: b.x + t.w / 2, y: b.y + t.h / 2 };
}

export const citizenKey = (c: Citizen) => tileKey(c.tileX, c.tileY);
