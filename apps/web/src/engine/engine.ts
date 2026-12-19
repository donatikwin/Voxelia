import 'pixi.js/unsafe-eval'; // CSP без 'unsafe-eval': Pixi собирает шейдеры/униформы без eval
import { Application, Container, CullerPlugin, Graphics, Sprite, TextureSource, extensions } from 'pixi.js';
import {
  BUILDING_TYPES, CHUNK, ambientLight, canPlaceLamp, dayOfYear, LAMP_COST, formatHour, localHour, placeLamp, GROUND, HALF_W, STAGE_LABEL, buildingAt, canClear, canPlace, chunkKey, chunkScreenBounds,
  bridgeAxis, buildRoad, clearTile, clearedForChunk, clearedGrass, isBridge, planRoad, removeRoad, roadLine, type RoadPlan, type EditAction, type WorldSnapshot, editsFromSnapshot, buildPath, planPath, type PathPlan, createWorld, demolishBuilding, emptyEdits, generateChunk, getStage, groundOf, hash2,
  neighborMask, placeBuilding, screenToTileF, tileCache, tileKey, tileToScreen, treeOn, walkCost,
  type BuildingTypeId, type World, type WorldEdits,
} from '@voxelia/world';
import { composeMixed } from './mixPixels';
import { LampViews } from './lampView';
import type { Tool } from './tools';
import { createTextures, resetAtlasCache, type TextureSet } from './textures';
import { LOD_SCALE, bakeGround, chunkRipples, makeTree, type LoadedChunk, type TreeView } from './chunks';
import { ChunkSource, type ChunkResult } from './chunkSource';
import { PALETTES } from './palette';

// не рисовать то, что за краем экрана (деревья и земля дальнего запаса)
extensions.add(CullerPlugin);
import { BuildingView } from './buildingView';
import { DepthLayer } from './depthLayer';
import { Citizen, GOAL_LABEL, type CrowdContext } from './citizen';
import type { Season } from './palette';

export interface EngineOptions {
  seed: string;
  season: Season;
  grid: boolean;
  chunkBorders: boolean;
  /** Ускорение времени для отладки стадий стройки. */
  timeScale: number;
  /** Тип здания в режиме стройки или null. */
  buildMode: BuildingTypeId | null;
  /** Инструмент правки карты или null (одновременно со стройкой не включается). */
  tool: Tool | null;
  /**
   * ВИЗУАЛЬНОЕ время суток вручную (часы 0..24) — для проверки освещения в редакторе; null — официальное время города.
   * Только свет: стройка, экономика и симуляция всегда берут настоящее время.
   */
  timeOfDay: number | null;
  /** Таймлапс для съёмки: во сколько раз быстрее идут визуальные сутки (0 — выкл). */
  timelapse: number;
}


type ToolCheck = { ok: true; label: string; cost: number } | { ok: false; reason: string };

export interface HoverInfo {
  x: number; y: number;
  ground: string;
  chunk: string;
  tree: string | null;
  path: boolean;
  building: { name: string; stage: string; progress: number } | null;
  citizen: string | null;
  placeError: string | null;
  /** Что сделает клик инструментом (с ценой), если можно. */
  action: string | null;
}

export interface Stats {
  fps: number; zoom: number; chunks: number; trees: number;
  houses: number; citizens: number; treasury: number; day: number;
  /** Визуальное время «ЧЧ:ММ» (в редакторе может отличаться от официального). */
  clock: string;
  /** Официальное время города «ЧЧ:ММ». */
  realClock: string;
  /** Визуальное время в часах (для ползунка). */
  hour: number;
  /** Сколько спрайтов из арта (PNG) и сколько процедурных заглушек. */
  sprites: { art: number; placeholder: number };
  /** Доступные персонажи жителей. */
  personas: { id: string; name: string }[];
}

/**
 * Уровни зума. Целые — пиксель-арт без искажений (×2 — основной, ×3–4 — крупный план).
 * 0.5 — общий план: текстуры переключаются на линейную фильтрацию, и каждые 2×2 пикселя мира
 * честно усредняются в один пиксель экрана (без мерцания). Мельче 0.5 нужен отдельный режим — см. README.
 */
const ZOOM_LEVELS = [0.5, 1, 2, 3, 4];
const ZOOM_ANIM_S = 0.18;
const clampZoom = (z: number) => Math.min(ZOOM_LEVELS[ZOOM_LEVELS.length - 1], Math.max(ZOOM_LEVELS[0], z));
/** Ближайший чёткий уровень (по логарифму: между ×1 и ×2 граница ≈ ×1.41). */
const snapZoom = (z: number) => ZOOM_LEVELS.reduce((best, l) => (Math.abs(Math.log(l / z)) < Math.abs(Math.log(best / z)) ? l : best));
const DEFAULT_ZOOM = 2;
/**
 * Бюджет кадра на запекание чанков, мс: больше — когда на экране дыра (её важно закрыть сразу),
 * меньше — для фоновой подгрузки запаса вокруг экрана.
 */
const BUDGET = { urgent: 12, background: 3 };
/** Слабое устройство (телефон, мало ядер) — меньше работы за кадр. */
const BUDGET_LOW = { urgent: 6, background: 2 };
/** Запас вокруг экрана, который держится в памяти (доля большей стороны экрана). */
const RING = { overview: 0.35 };
/** Деревья создаются у чанков ближе TREES_IN px экрана и убираются дальше TREES_OUT. */
const TREES_IN = 320, TREES_OUT = 640;
const START_TREASURY = 150_000;
/** Сколько поисков пути жителей за кадр. */
const PATHS_PER_FRAME = 3;

export class Engine {
  private app = new Application();
  private root = new Container();
  private groundLayer = new Container();
  private pathLayer = new Container();
  private rippleLayer = new Container();
  /** Дороги и мосты — над рябью, под тенями и объектами. */
  private roadLayer = new Container();
  private roadSprites: Sprite[] = [];
  /** Пятна света фонарей на земле: над землёй и тенями, под объектами; ночь их не затемняет. */
  private poolLayer = new Container();
  private lamps!: LampViews;
  /** Начало прокладываемой дороги (первый клик) и, на телефоне, выбранный конец до подтверждения. */
  private lineStart: { x: number; y: number } | null = null;
  private lineEnd: { x: number; y: number } | null = null;
  /** Предпросмотр линии дороги: рамки по клеткам. */
  private roadPreview = new Container();
  private linePlanCache: { key: string; plan: RoadPlan | PathPlan | null } = { key: '', plan: null };
  private shadowLayer = new Container();
  private overlayLayer = new Container();
  private objectLayer = new DepthLayer();
  private fxLayer = new Container();
  private chunkBorderG = new Graphics();
  private cursor = new Sprite();
  private ghost = new Sprite();

  private tex!: TextureSet;
  private world!: World;
  private edits!: WorldEdits;
  private tile!: ReturnType<typeof tileCache>;
  private paths = new Set<string>();
  private pathSprites: Sprite[] = [];
  private editsVersion = 0;
  private pathsVersion = -1;

  private chunks = new Map<string, LoadedChunk>();
  private trees = new Map<string, TreeView>();
  private buildings = new Map<string, BuildingView>();
  private citizens: Citizen[] = [];
  private treasury = START_TREASURY;
  private worldStart = Date.now();
  private time = 0;

  private cam = { x: 0, y: 0, zoom: DEFAULT_ZOOM };
  /** Генерация чанков в фоновых потоках. */
  private source!: ChunkSource;
  private preloadGen = 0;
  /** Обещание стартовой подготовки карты (init ждёт его, чтобы показать готовый мир). */
  private preloading: Promise<void> = Promise.resolve();
  private lastCamKey = '';
  private chunkWork = true;
  private rippleTick = -1;
  private budget = BUDGET;
  private smooth = false;
  private pointer: { x: number; y: number } | null = null;
  private drag: { sx: number; sy: number; cx: number; cy: number; moved: boolean } | null = null;
  private hoverTile: { x: number; y: number } | null = null;
  private lastHoverKey = '';
  private statsTimer = 0;
  private bordersDirty = true;
  private destroyed = false;
  private cleanup: (() => void)[] = [];

  onHover: (info: HoverInfo | null) => void = () => {};
  onStats: (s: Stats) => void = () => {};
  /** Правка применена локально — отправить на сервер (редактор). Сервер проверит её ещё раз. */
  onAction: (a: EditAction) => void = () => {};
  onSelect: (info: HoverInfo) => void = () => {};

  constructor(private opts: EngineOptions) {}

  async init(parent: HTMLElement) {
    TextureSource.defaultOptions.scaleMode = 'nearest';
    // фон цвета травы: если чанк всё же не успеет запечься, не будет тёмной «вспышки»
    await this.app.init({ resizeTo: parent, background: PALETTES[this.opts.season].grass[0], antialias: false, resolution: 1, roundPixels: true });
    if (this.destroyed) { this.app.destroy(true); return; }
    parent.appendChild(this.app.canvas);

    this.overlayLayer.addChild(this.roadPreview, this.cursor, this.chunkBorderG);
    this.lamps = new LampViews(this.objectLayer, this.poolLayer);
    this.root.addChild(this.groundLayer, this.pathLayer, this.rippleLayer, this.roadLayer, this.shadowLayer, this.poolLayer, this.overlayLayer, this.objectLayer, this.fxLayer);
    this.app.stage.addChild(this.root);
    this.ghost.alpha = 0.6;

    this.tex = await createTextures(this.opts.season, this.opts.grid);
    if (this.destroyed) return;
    const low = (navigator.hardwareConcurrency || 4) <= 4 || Math.min(this.app.screen.width, this.app.screen.height) < 600;
    this.budget = low ? BUDGET_LOW : BUDGET;
    this.source = new ChunkSource();
    this.source.clearedFor = (cx, cy) => clearedForChunk(this.edits.cleared, cx, cy);
    this.resetWorld();
    await this.preloading;
    if (this.destroyed) return;
    this.bindInput(this.app.canvas);
    this.app.ticker.add((t) => this.update(t.deltaMS / 1000));
  }

  destroy() {
    this.destroyed = true;
    for (const f of this.cleanup) f();
    try {
      this.source?.destroy();
      this.clearChunks();
      this.tex?.destroy();
      this.app.destroy(true, { children: true });
    } catch { /* приложение ещё не инициализировано */ }
  }

  /* ---------------- публичное API для UI ---------------- */

  setOptions(patch: Partial<EngineOptions>) {
    const prev = this.opts;
    this.opts = { ...prev, ...patch };
    if (patch.seed !== undefined && patch.seed !== prev.seed) this.resetWorld();
    if ((patch.season && patch.season !== prev.season) || (patch.grid !== undefined && patch.grid !== prev.grid)) void this.rebuildTextures();
    if (patch.chunkBorders !== undefined) this.bordersDirty = true;
    if (patch.timeOfDay !== undefined || patch.timelapse !== undefined) {
      // таймлапс идёт от текущего визуального времени (или от выставленного ползунком)
      const h = patch.timeOfDay !== undefined && patch.timeOfDay !== null ? patch.timeOfDay : this.hourNowWith(prev, Date.now());
      this.lapse = { h0: h, t0: performance.now() };
    }
    this.lightAt = 0;
    if (patch.buildMode !== undefined || patch.tool !== undefined) {
      this.lastHoverKey = '';
      this.lineStart = this.lineEnd = null;
    }
  }

  /** Добавить жителя; personaId не задан — персонаж выбирается по весам из конфига. */
  addCitizen(personaId?: string) {
    const homes = this.edits.buildings;
    const home = homes[this.citizens.length % Math.max(1, homes.length)] ?? null;
    const cost = walkCost(this.world, this.edits, this.paths, this.tile);
    const base = home ? { x: home.x + 1, y: home.y + BUILDING_TYPES[home.type].h } : this.world.spawn;
    for (let r = 0; r < 8; r++)
      for (let i = 0; i < 12; i++) {
        const x = base.x + Math.round((hash2(this.citizens.length, r, i) - 0.5) * 2 * r);
        const y = base.y + Math.round((hash2(this.citizens.length, i, r, 1) - 0.5) * 2 * r);
        if (Number.isFinite(cost(x, y))) { this.spawnCitizen(x, y, home, personaId); return; }
      }
  }

  addFunds(n: number) { this.treasury = Math.max(0, this.treasury + n); }

  /** Баланс казны из ответа сервера (до прихода свежего снимка). */
  setTreasury(n: number) { this.treasury = n; }

  centerOnSpawn() {
    const { sx, sy } = tileToScreen(this.world.spawn.x, this.world.spawn.y);
    this.cam.x = sx; this.cam.y = sy;
    this.fling = null; this.zoomAnim = null;
  }

  /** Мир загружен из базы: дальше правки приходят оттуда, стартовая сцена не нужна. */
  private online = false;

  /**
   * Применить снимок мира из базы (при загрузке и после каждой правки — своей или чужой).
   * Меняется только то, что отличается: деревья, земля вокруг расчистки, здания, дороги.
   */
  loadSnapshot(s: WorldSnapshot) {
    if (s.seed !== this.opts.seed) { this.opts = { ...this.opts, seed: s.seed }; this.online = true; this.resetWorld(); }
    this.online = true;
    const next = editsFromSnapshot(s);
    const prev = this.edits;
    // снесённые здания
    const ids = new Set(next.buildings.map((b) => b.id));
    for (const b of prev.buildings)
      if (!ids.has(b.id)) {
        this.buildings.get(b.id)?.clear();
        this.buildings.delete(b.id);
        for (const c of this.citizens) c.forgetBuilding(b);
      }
    // местные здания с тем же местом, но другим id (созданы до ответа сервера) — заменяются серверными
    for (const [id, v] of this.buildings) if (!ids.has(id)) { v.clear(); this.buildings.delete(id); }
    // вырубленные деревья и расчистка
    for (const k of next.removedTrees) if (!prev.removedTrees.has(k)) this.removeTree(k);
    for (const k of [...next.roads, ...next.paths, ...next.lamps]) this.removeTree(k);
    for (const k of next.cleared) this.removeTree(k);
    const changed = [...next.cleared].filter((k) => !prev.cleared.has(k)).concat([...prev.cleared].filter((k) => !next.cleared.has(k)));
    this.edits = next;
    this.tile = tileCache(this.world, this.edits);
    this.treasury = s.treasury;
    for (const c of this.citizens) if (c.home && !ids.has(c.home.id)) c.forgetBuilding(c.home);
    if (changed.length) {
      const seen = new Set<string>();
      for (const k of changed) {
        const [x, y] = k.split(',').map(Number);
        const ck = chunkKey(Math.floor(x / CHUNK), Math.floor(y / CHUNK));
        if (changed.length > 40 && seen.has(ck)) continue; // массово — по разу на чанк
        seen.add(ck);
        this.rebuildTerrainAround(x, y);
      }
    }
    this.editsVersion++;
    this.refreshPaths();
    this.lastHoverKey = '';
  }

  /** Снять выделение клетки (на телефоне выделение остаётся после тапа). */
  clearSelection() { this.touchPick = null; }

  /** Перечитать спрайты с диска (после pnpm sprites), не перезагружая страницу. */
  async reloadSprites() {
    resetAtlasCache();
    await this.rebuildTextures();
  }

  get spriteStats() { return this.tex?.stats; }

  /* ---------------- мир ---------------- */

  private resetWorld() {
    this.clearChunks();
    for (const b of this.buildings.values()) b.clear();
    this.buildings.clear();
    for (const c of this.citizens) c.destroy();
    this.citizens = [];

    this.world = createWorld(this.opts.seed);
    this.edits = emptyEdits();
    this.tile = tileCache(this.world, this.edits);
    this.treasury = START_TREASURY;
    this.worldStart = Date.now();
    this.editsVersion++;

    // стартовая сцена: один скромный домик и первый житель
    const s = this.world.spawn;
    placeBuilding(this.world, this.edits, 'cottage', s.x - 2, s.y - 2, 0);
    this.refreshPaths();
    this.addCitizen();
    this.centerOnSpawn();
    this.cam.zoom = this.defaultZoom();
    this.source.configure(this.opts.seed, this.tex.tileInput);
    this.preloading = this.preload();
  }

  /** На узком экране (телефон) клетка 64 px слишком крупная для ×2 — начинаем с ×1. */
  private defaultZoom() {
    const { width, height } = this.app.screen;
    return Math.min(width, height) < 600 ? 1 : DEFAULT_ZOOM;
  }

  private spawnCitizen(x: number, y: number, home: CrowdHome, personaId?: string) {
    const id = this.citizens.length;
    const persona = (personaId && this.tex.personas.find((p) => p.id === personaId)) || this.pickPersona(id);
    const variant = Math.floor(hash2(id, x, y) * persona.variants);
    const c = new Citizen(id, persona.id, variant, home, x, y, this.tex,
      this.objectLayer, this.shadowLayer, this.fxLayer);
    this.citizens.push(c);
  }

  private texBuild = 0;

  /** Персонаж по весам из конфига, детерминированно по id жителя. */
  private pickPersona(id: number) {
    const list = this.tex.personas;
    const total = list.reduce((sum, p) => sum + p.weight, 0);
    let r = hash2(this.world.seedNum, id, 77) * total;
    for (const p of list) { r -= p.weight; if (r <= 0) return p; }
    return list[0];
  }

  private async rebuildTextures() {
    const ticket = ++this.texBuild;
    const next = await createTextures(this.opts.season, this.opts.grid);
    // за время загрузки могли переключить сезон ещё раз — берём только последний результат
    if (ticket !== this.texBuild || this.destroyed) { next.destroy(); return; }
    this.clearChunks();
    const old = this.tex;
    this.tex = next;
    this.tex.setSmooth(this.smooth);
    this.app.renderer.background.color = PALETTES[this.opts.season].grass[0];
    this.source.configure(this.opts.seed, this.tex.tileInput);
    this.preloading = this.preload();
    for (const v of this.buildings.values()) if (v.stage) { v.setStage(this.tex, v.stage); v.setWindows(this.hour, this.dark); }
    for (const c of this.citizens) c.setTextures(this.tex);
    this.lamps.reset();
    // всё, что ещё держит старые текстуры, перерисовываем сразу, а не «когда-нибудь»:
    // курсор обновлялся только при смене клетки — с уничтоженной текстурой рендер падал (alphaMode of null)
    this.drawPaths();
    for (const c of this.roadPreview.removeChildren()) c.destroy();
    this.cursor.texture = this.tex.cursorOk;
    if (this.ghost.parent) this.ghost.removeFromParent();
    this.lastHoverKey = '';
    // старый набор освобождаем с запасом: пусть пройдёт несколько кадров уже на новых текстурах
    setTimeout(() => old.destroy(), 1000);
  }

  /* ---------------- чанки ---------------- */

  /** LOD-текстура земли: на время запекания тайлы сглаживаются, чтобы уменьшение 2×2 → 1 было честным. */
  private bakeLod(r: ChunkResult) {
    if (!this.smooth) this.tex.setGroundSmooth(true);
    const rt = bakeGround(this.app.renderer, this.world, this.tex, r.data, r.mix, LOD_SCALE);
    if (!this.smooth) this.tex.setGroundSmooth(false);
    return rt;
  }

  /** Чанк из готовых данных фонового потока: на основном потоке только запекание на видеокарте. */
  private loadChunk(r: ChunkResult, full: boolean) {
    const { cx, cy } = r.data;
    const lod = this.bakeLod(r);
    const fullRt = full ? bakeGround(this.app.renderer, this.world, this.tex, r.data, r.mix, 1) : null;
    const b = chunkScreenBounds(cx, cy);
    const groundSprite = new Sprite();
    groundSprite.position.set(b.minX, b.minY);
    groundSprite.cullable = true;
    this.groundLayer.addChild(groundSprite);
    const c: LoadedChunk = { data: r.data, groundSprite, lod, full: fullRt, treeKeys: null, ripples: [], mix: r.mix };
    this.setChunkTexture(c);
    this.chunks.set(chunkKey(cx, cy), c);
    this.bordersDirty = true;
  }

  /**
   * «Ближнее» наполнение чанка — деревья, рябь, пиксели берегов — только рядом с экраном.
   * Деревья копятся в batch и вставляются в слой глубины одной пачкой (одно упорядочивание на кадр).
   */
  private buildNear(c: LoadedChunk, batch: [Container, number][]) {
    c.treeKeys = [];
    for (const t of c.data.trees) {
      const key = tileKey(t.x, t.y);
      if (this.edits.removedTrees.has(key)) continue;
      const v = makeTree(this.tex, t);
      v.sprite.visible = v.shadow.visible = !this.paths.has(key);
      v.sprite.cullable = v.shadow.cullable = true;
      batch.push([v.sprite, v.depth]);
      this.shadowLayer.addChild(v.shadow);
      this.trees.set(key, v);
      c.treeKeys.push(key);
    }
    c.ripples = chunkRipples(this.world, this.tex, c.data);
    for (const r of c.ripples) { r.sprite.cullable = true; this.rippleLayer.addChild(r.sprite); }
  }

  private dropNear(c: LoadedChunk) {
    for (const k of c.treeKeys ?? []) this.removeTree(k);
    c.treeKeys = null;
    for (const r of c.ripples) r.sprite.destroy();
    c.ripples = [];
    c.mix = null; // пиксели берегов больше не нужны; понадобятся — фоновый поток посчитает снова
  }

  /** Полная текстура, если есть, иначе LOD (растянутая в 2 раза — та же площадь мира). */
  private setChunkTexture(c: LoadedChunk) {
    c.groundSprite.texture = c.full ?? c.lod;
    c.groundSprite.scale.set(c.full ? 1 : 1 / LOD_SCALE);
  }

  private upgradeChunk(c: LoadedChunk) {
    c.full = bakeGround(this.app.renderer, this.world, this.tex, c.data, c.mix!, 1);
    this.setChunkTexture(c);
  }

  private downgradeChunk(c: LoadedChunk) {
    if (!c.full) return;
    const f = c.full;
    c.full = null;
    this.setChunkTexture(c);
    f.destroy(true);
  }

  private unloadChunk(key: string) {
    const c = this.chunks.get(key);
    if (!c) return;
    c.groundSprite.destroy();
    c.lod.destroy(true);
    c.full?.destroy(true);
    for (const r of c.ripples) r.sprite.destroy();
    this.dropNear(c);
    this.chunks.delete(key);
    this.bordersDirty = true;
  }

  private removeTree(k: string) {
    const v = this.trees.get(k);
    if (!v) return;
    v.sprite.destroy(); v.shadow.destroy();
    this.trees.delete(k);
  }

  private clearChunks() {
    for (const k of [...this.chunks.keys()]) this.unloadChunk(k);
  }

  /** Рамка чанков (в координатах клеток), покрывающая вид при зуме zoom с запасом marginPx пикселей экрана. */
  private visibleChunkRange(zoom: number, marginPx: number) {
    const { width, height } = this.app.screen;
    const hw = (width / 2 + marginPx) / zoom, hh = (height / 2 + marginPx) / zoom;
    const corners = [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]].map(([dx, dy]) => screenToTileF(this.cam.x + dx, this.cam.y + dy));
    const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
    return {
      cx0: Math.floor(Math.min(...xs) / CHUNK) - 1, cx1: Math.floor(Math.max(...xs) / CHUNK) + 1,
      cy0: Math.floor(Math.min(...ys) / CHUNK) - 1, cy1: Math.floor(Math.max(...ys) / CHUNK) + 1,
    };
  }

  /**
   * Подгрузка карты:
   *  1) дыры на экране — сразу (большой бюджет), сразу в полном разрешении на зуме ≥ 1;
   *  2) видимые чанки без полной текстуры — дозапекаются (пока показывается LOD, дыры нет);
   *  3) запас вокруг экрана — в фоне, только LOD (¼ памяти): быстрая прокрутка не упирается в пустоту;
   *  4) полные текстуры ушедших с экрана чанков освобождаются, далёкие чанки выгружаются.
   */
  private updateChunks(force = false): number {
    const z = this.cam.zoom, { width, height } = this.app.screen;
    // камера не двигалась и работы нет — ничего не пересчитываем
    const camKey = `${Math.round(this.cam.x)},${Math.round(this.cam.y)},${z},${width},${height}`;
    if (!force && camKey === this.lastCamKey && !this.chunkWork) return 0;
    this.lastCamKey = camKey;

    const wantFull = z >= 1;
    // Дешёвый запас (LOD) всегда покрывает общий план — вид при минимальном зуме — плюс кольцо вокруг.
    const oz = ZOOM_LEVELS[0];
    const ring = Math.max(width, height) * RING.overview;
    const range = this.visibleChunkRange(oz, ring);
    const center = screenToTileF(this.cam.x, this.cam.y);
    const ccx = center.x / CHUNK, ccy = center.y / CHUNK;
    const dist = (cx: number, cy: number) => (cx + 0.5 - ccx) ** 2 + (cy + 0.5 - ccy) ** 2;

    const urgent: [number, number, number][] = [], background: [number, number, number][] = [];
    for (let cy = range.cy0; cy <= range.cy1; cy++)
      for (let cx = range.cx0; cx <= range.cx1; cx++) {
        if (this.chunks.has(chunkKey(cx, cy))) continue;
        if (this.chunkOnScreen(cx, cy, 0)) urgent.push([cx, cy, dist(cx, cy)]);
        else if (this.chunkInView(cx, cy, oz, ring)) background.push([cx, cy, dist(cx, cy)]);
      }
    const upgrades = wantFull ? [...this.chunks.values()].filter((c) => !c.full && this.chunkOnScreen(c.data.cx, c.data.cy, 0)) : [];
    urgent.sort((a, b) => a[2] - b[2]);
    background.sort((a, b) => a[2] - b[2]);

    const deadline = performance.now() + (force ? Infinity : urgent.length || upgrades.length ? this.budget.urgent : this.budget.background);
    const timeLeft = () => performance.now() < deadline;
    let pending = 0;
    // 1) дыры на экране: запекаем готовые, недостающие заказываем у фоновых потоков
    for (const [cx, cy] of urgent) {
      const r = timeLeft() ? this.source.take(cx, cy) : undefined;
      if (r) this.loadChunk(r, wantFull);
      else { pending++; this.source.request(cx, cy); }
    }
    // 2) видимые — до полного разрешения (нужны пиксели берегов; если их уже выбросили — заказываем снова)
    for (const c of upgrades) {
      if (!timeLeft()) { pending++; continue; }
      if (!c.mix) {
        const r = this.source.take(c.data.cx, c.data.cy);
        if (r) c.mix = r.mix; else { pending++; this.source.request(c.data.cx, c.data.cy); continue; }
      }
      this.upgradeChunk(c);
    }
    // 3) запас вокруг экрана — только LOD
    for (const [cx, cy] of background) {
      const r = timeLeft() ? this.source.take(cx, cy) : undefined;
      if (r) this.loadChunk(r, false);
      else { pending++; if (!this.source.request(cx, cy)) break; }
    }

    // 4) освобождение и ближнее наполнение
    const keep = ring + Math.max(width, height) * 0.25;
    const batch: [Container, number][] = [];
    for (const [key, c] of this.chunks) {
      if (!this.chunkInView(c.data.cx, c.data.cy, oz, keep)) { this.unloadChunk(key); continue; }
      if (c.full && (!wantFull || !this.chunkOnScreen(c.data.cx, c.data.cy, 128))) this.downgradeChunk(c);
      if (!c.treeKeys && this.chunkOnScreen(c.data.cx, c.data.cy, TREES_IN)) {
        if (timeLeft() || force) this.buildNear(c, batch); else pending++;
      } else if (c.treeKeys && !this.chunkOnScreen(c.data.cx, c.data.cy, TREES_OUT)) this.dropNear(c);
    }
    if (batch.length) this.objectLayer.putMany(batch);
    this.source.prune((cx, cy) => this.chunkInView(cx, cy, oz, keep));

    pending += this.source.busy;
    this.chunkWork = pending > 0;
    return pending;
  }

  /**
   * Заранее подготовить карту вокруг камеры: всё, что видно на общем плане (зум 0.5) с запасом, —
   * в LOD, видимое на текущем зуме — в полном разрешении. Генерация идёт в фоновых потоках параллельно;
   * при старте игра ждёт окончания (заставка «Строим мир…»), при смене мира/сезона — догружается на ходу.
   */
  private async preload() {
    const gen = ++this.preloadGen;
    for (let i = 0; i < 2000; i++) {
      if (this.destroyed || gen !== this.preloadGen) return;
      this.applyCamera();
      if (!this.updateChunks(true)) return;
      await new Promise((r) => setTimeout(r, 8));
    }
  }

  /** Пересекает ли чанк экран при текущем зуме (с запасом margin px экрана). */
  private chunkOnScreen(cx: number, cy: number, margin: number) {
    return this.chunkInView(cx, cy, this.cam.zoom, margin);
  }

  /**
   * Пересекает ли чанк вид камеры при зуме zoom (с запасом margin px экрана).
   * Точная проверка по экранному прямоугольнику чанка: рамка в координатах клеток в изометрии
   * почти вдвое больше видимой области.
   */
  private chunkInView(cx: number, cy: number, zoom: number, margin: number) {
    const b = chunkScreenBounds(cx, cy);
    const { width, height } = this.app.screen;
    const hw = (width / 2 + margin) / zoom, hh = (height / 2 + margin) / zoom;
    const top = b.minY - 64; // деревья и дома торчат над землёй чанка
    return b.minX < this.cam.x + hw && b.minX + b.width > this.cam.x - hw && top < this.cam.y + hh && b.minY + b.height > this.cam.y - hh;
  }

  private drawChunkBorders() {
    this.bordersDirty = false;
    const g = this.chunkBorderG;
    g.clear();
    if (!this.opts.chunkBorders) return;
    for (const c of this.chunks.values()) {
      const x0 = c.data.cx * CHUNK, y0 = c.data.cy * CHUNK;
      const pts = [tileToScreen(x0, y0), tileToScreen(x0 + CHUNK, y0), tileToScreen(x0 + CHUNK, y0 + CHUNK), tileToScreen(x0, y0 + CHUNK)];
      g.poly(pts.flatMap((p) => [p.sx, p.sy])).stroke({ width: 1, color: 0xffd27a, alpha: 0.8 });
    }
  }

  /* ---------------- здания и тропинки ---------------- */

  private syncBuildings(now: number, dt: number) {
    for (const b of this.edits.buildings) {
      const { stage } = getStage(b, now, this.opts.timeScale);
      let v = this.buildings.get(b.id);
      if (!v) {
        v = new BuildingView(b, this.objectLayer, this.shadowLayer, this.fxLayer);
        this.buildings.set(b.id, v);
      }
      if (v.stage !== stage) { v.setStage(this.tex, stage); v.setWindows(this.hour, this.dark); }
      v.update(dt, this.tex);
    }
  }

  /** Тропинки и дороги перерисовываются только после правок (не каждый кадр). */
  private refreshPaths() {
    this.paths = this.edits.paths;
    this.pathsVersion = -1;
  }

  private drawPaths() {
    this.pathsVersion = this.editsVersion;
    for (const s of this.pathSprites) s.destroy();
    this.pathSprites = [];
    const has = (x: number, y: number) => this.paths.has(tileKey(x, y));
    for (const k of this.paths) {
      const [x, y] = k.split(',').map(Number);
      const s = new Sprite(this.tex.paths[neighborMask(has, x, y)]);
      const p = tileToScreen(x, y);
      s.position.set(p.sx - HALF_W, p.sy);
      this.pathLayer.addChild(s);
      this.pathSprites.push(s);
    }
    for (const s of this.roadSprites) s.destroy();
    this.roadSprites = [];
    const road = (x: number, y: number) => this.edits.roads.has(tileKey(x, y));
    // от дальних клеток к ближним: перила моста ближней клетки ложатся поверх настила дальней
    const roadTiles = [...this.edits.roads].map((k) => k.split(',').map(Number)).sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (const [x, y] of roadTiles) {
      const m = neighborMask(road, x, y);
      const p = tileToScreen(x, y);
      let s: Sprite;
      if (isBridge(this.world, this.edits, x, y)) {
        // мост: вдоль оси — всегда соседи; поперёк — только соседние полосы моста (там нет перил)
        const br = (i: number, j: number) => isBridge(this.world, this.edits, i, j);
        const bm = bridgeAxis(this.world, this.edits, x, y) === 'x'
          ? 5 | (br(x, y - 1) ? 2 : 0) | (br(x, y + 1) ? 8 : 0)
          : 10 | (br(x - 1, y) ? 1 : 0) | (br(x + 1, y) ? 4 : 0);
        const b = this.tex.bridges[bm];
        s = new Sprite(b.texture);
        s.position.set(p.sx - b.ox, p.sy - b.oy);
      } else {
        s = new Sprite(this.tex.roads[m]);
        s.position.set(p.sx - HALF_W, p.sy);
      }
      this.roadLayer.addChild(s);
      this.roadSprites.push(s);
      // широкая дорога: угол между двумя соседями-дорогами заливается асфальтом, если и по диагонали дорога
      const CORNERS: [number, number, number][] = [[1 | 2, -1, -1], [2 | 4, 1, -1], [4 | 8, 1, 1], [8 | 1, -1, 1]];
      // тайл «вдоль x» (зимние колеи повёрнуты) — углы из второй четвёрки
      const xo = ((m & 5) === 5 && (m & 10) !== 10) || ((m & 5) !== 0 && (m & 10) === 0) ? 4 : 0;
      CORNERS.forEach(([bits, dx, dy], q) => {
        if ((m & bits) !== bits || !road(x + dx, y + dy)) return;
        const c = new Sprite(this.tex.roadCorners[q + xo]);
        c.position.set(p.sx - HALF_W, p.sy);
        this.roadLayer.addChild(c);
        this.roadSprites.push(c);
      });
    }
    this.lamps.sync(this.edits, this.tex, this.dark);
    // деревья на тропинках не рисуем (их «вытоптали»)
    for (const [k, v] of this.trees) v.sprite.visible = v.shadow.visible = !this.paths.has(k);
  }

  /** Клик/второй тап по клетке в режиме стройки или инструмента. */
  private applyAction(x: number, y: number) {
    if (this.opts.buildMode) this.tryBuild(x, y);
    else if (this.opts.tool) this.applyTool(this.opts.tool, x, y);
  }

  private tryBuild(x: number, y: number) {
    const type = this.opts.buildMode;
    if (!type) return;
    if (this.placeError(type, x, y)) return;
    const b = placeBuilding(this.world, this.edits, type, x, y, Date.now());
    if (!b) return;
    this.treasury -= BUILDING_TYPES[type].cost;
    this.onAction({ type: 'build', building: type, x, y });
    for (let j = 0; j < BUILDING_TYPES[type].h; j++)
      for (let i = 0; i < BUILDING_TYPES[type].w; i++) this.removeTree(tileKey(x + i, y + j));
    this.editsVersion++;
    this.refreshPaths();
    this.lastHoverKey = '';
  }

  /** Инструмент «линией» (дорога, тропинка) или null. */
  private lineTool(): 'road' | 'path' | null {
    const t = this.opts.tool;
    return !this.opts.buildMode && (t === 'road' || t === 'path') ? t : null;
  }

  /** План линии от начала до клетки (кэш по ключу — считается при смене клетки, не каждый кадр). */
  private linePlan(kind: 'road' | 'path', x: number, y: number): RoadPlan | PathPlan | null {
    const a = this.lineStart;
    if (!a) return null;
    const key = `${kind}:${a.x},${a.y}>${x},${y}@${this.editsVersion}`;
    if (this.linePlanCache.key !== key) {
      const line = roadLine(a, { x, y });
      this.linePlanCache = { key, plan: kind === 'road' ? planRoad(this.world, this.edits, line) : planPath(this.world, this.edits, line) };
    }
    return this.linePlanCache.plan;
  }

  private toolCheck(tool: Tool, x: number, y: number): ToolCheck {
    if (tool === 'road' || tool === 'path') {
      const name = tool === 'road' ? 'дороги' : 'тропинки';
      if (!this.lineStart) {
        const c = tool === 'road' ? planRoad(this.world, this.edits, [{ x, y }]) : planPath(this.world, this.edits, [{ x, y }]);
        if (!c.ok && !c.reason.startsWith('Здесь уже')) return c;
        return { ok: true, label: `Начало ${name} — кликните в конце`, cost: 0 };
      }
      const plan = this.linePlan(tool, x, y)!;
      if (!plan.ok) return plan;
      if (this.treasury < plan.cost) return { ok: false, reason: 'Не хватает денег в казне' };
      const n = plan.tiles.length;
      const br = 'bridges' in plan && plan.bridges ? `, из них мост ${plan.bridges}` : '';
      return { ok: true, label: `${tool === 'road' ? 'Дорога' : 'Тропинка'}: ${n} кл.${br}`, cost: plan.cost };
    }
    if (tool === 'lamp') {
      const c = canPlaceLamp(this.world, this.edits, x, y);
      if (!c.ok) return c;
      if (this.treasury < c.cost) return { ok: false, reason: 'Не хватает денег в казне' };
      return { ok: true, label: 'Поставить фонарь', cost: c.cost };
    }
    if (tool === 'clear') {
      const c = canClear(this.world, this.edits, x, y, this.paths);
      if (!c.ok) return c;
      if (this.treasury < c.cost) return { ok: false, reason: 'Не хватает денег в казне' };
      return { ok: true, label: c.label, cost: c.cost };
    }
    if (tool === 'demolish') {
      const b = buildingAt(this.edits, x, y);
      if (b) return { ok: true, label: `Снести: ${BUILDING_TYPES[b.type].name}`, cost: 0 };
      if (this.edits.roads.has(tileKey(x, y)))
        return { ok: true, label: isBridge(this.world, this.edits, x, y) ? 'Разобрать мост' : 'Убрать дорогу', cost: 0 };
      if (this.edits.paths.has(tileKey(x, y))) return { ok: true, label: 'Убрать тропинку', cost: 0 };
      if (this.edits.lamps.has(tileKey(x, y))) return { ok: true, label: 'Убрать фонарь', cost: 0 };
      return { ok: false, reason: 'Здесь нечего сносить' };
    }
    return { ok: false, reason: 'Неизвестный инструмент' };
  }

  private applyTool(tool: Tool, x: number, y: number) {
    if (tool === 'road' || tool === 'path') { this.lineClick(tool, x, y); return; }
    if (!this.toolCheck(tool, x, y).ok) return;
    this.onAction({ type: tool, x, y });
    const k = tileKey(x, y);
    if (tool === 'lamp') {
      const cost = LAMP_COST;
      if (!placeLamp(this.world, this.edits, x, y)) return;
      this.treasury -= cost;
      this.removeTree(k);
    } else if (tool === 'clear') {
      const c = clearTile(this.world, this.edits, x, y, this.paths);
      if (!c.ok) return;
      this.treasury -= c.cost;
      if (c.kind === 'tree') this.removeTree(k);
      else this.rebuildTerrainAround(x, y);
    } else if (tool === 'demolish') {
      const b = buildingAt(this.edits, x, y);
      if (!b) {
        if (this.edits.lamps.has(k)) this.edits.lamps.delete(k);
        else if (!removeRoad(this.world, this.edits, x, y).length) this.edits.paths.delete(k);
      }
      else if (!demolishBuilding(this.edits, b.id)) return;
      else {
      this.buildings.get(b.id)?.clear();
      this.buildings.delete(b.id);
      for (const c of this.citizens) c.forgetBuilding(b);
      }
    }
    this.editsVersion++;
    this.refreshPaths();
    this.lastHoverKey = '';
  }

  /**
   * Клик дорогой: первый — начало, второй — конец, строится линия «Г».
   * На телефоне (нет наведения) конец сначала показывается, строится третьим тапом по нему же.
   */
  private lineClick(kind: 'road' | 'path', x: number, y: number, touch = false) {
    if (!this.lineStart) {
      if (this.toolCheck(kind, x, y).ok) this.lineStart = { x, y };
      this.lastHoverKey = '';
      return;
    }
    if (touch && !(this.lineEnd && this.lineEnd.x === x && this.lineEnd.y === y)) {
      this.lineEnd = { x, y };
      this.lastHoverKey = '';
      return;
    }
    if (!this.toolCheck(kind, x, y).ok) return;
    const line = roadLine(this.lineStart, { x, y });
    const plan = kind === 'road' ? buildRoad(this.world, this.edits, line) : buildPath(this.world, this.edits, line);
    if (!plan.ok) return;
    this.onAction({ type: kind, from: { ...this.lineStart }, to: { x, y } });
    this.treasury -= plan.cost;
    for (const p of plan.tiles) this.removeTree(tileKey(p.x, p.y));
    this.lineStart = this.lineEnd = null;
    this.editsVersion++;
    this.refreshPaths();
    this.lastHoverKey = '';
  }

  /** Отменить начатую дорогу (Esc/правый клик). true — было что отменять. */
  cancelRoad() {
    if (!this.lineStart) return false;
    this.lineStart = this.lineEnd = null;
    this.lastHoverKey = '';
    return true;
  }

  /**
   * Земля в клетке изменилась: перегенерировать чанки, которых она касается
   * (клетка на краю чанка влияет и на соседний — у них общие углы берега).
   * Считаем сразу в основном потоке: это 1–4 чанка, и старая картинка не должна мелькнуть.
   */
  private rebuildTerrainAround(x: number, y: number) {
    const keys = new Set<string>();
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) keys.add(chunkKey(Math.floor((x + i) / CHUNK), Math.floor((y + j) / CHUNK)));
    for (const key of keys) {
      const [cx, cy] = key.split(',').map(Number);
      this.source.invalidate(cx, cy);
      const c = this.chunks.get(key);
      if (!c) continue;
      const full = !!c.full;
      this.unloadChunk(key);
      const data = generateChunk(this.world, cx, cy, new Set(clearedForChunk(this.edits.cleared, cx, cy)));
      this.loadChunk({ data, mix: composeMixed(data, this.world.seedNum, this.tex.tileInput) }, full);
    }
    // деревья и рябь пересозданных чанков — на следующем кадре
    this.chunkWork = true;
    this.lastCamKey = '';
  }

  private placeError(type: BuildingTypeId, x: number, y: number): string | null {
    const c = canPlace(this.world, this.edits, type, x, y);
    if (!c.ok) return c.reason;
    if (this.treasury < BUILDING_TYPES[type].cost) return 'Не хватает денег в казне';
    return null;
  }

  /* ---------------- камера и ввод ---------------- */

  private screenToWorld(px: number, py: number) {
    return { x: (px - this.root.x) / this.cam.zoom, y: (py - this.root.y) / this.cam.zoom };
  }

  private applyCamera() {
    const { width, height } = this.app.screen;
    const z = this.cam.zoom;
    const smooth = z < 1;
    if (smooth !== this.smooth) {
      this.smooth = smooth;
      this.tex.setSmooth(smooth);
      for (const c of this.chunks.values()) if (c.full) c.full.source.scaleMode = smooth ? 'linear' : 'nearest';
    }
    this.root.scale.set(z);
    this.root.position.set(Math.round(width / 2 - this.cam.x * z), Math.round(height / 2 - this.cam.y * z));
  }

  /**
   * Управление: мышь и палец через Pointer Events.
   *  - один палец / мышь — тянуть карту (на пальце — с инерцией);
   *  - два пальца — плавный зум вокруг середины, по отпусканию — к ближайшему чёткому уровню;
   *  - двойной тап — приблизить; колесо — шаг зума;
   *  - тап — инфо о клетке; в режиме стройки на пальце первый тап показывает «призрак», второй по той же клетке — строит.
   */
  private bindInput(el: HTMLCanvasElement) {
    const pts = new Map<number, { x: number; y: number; type: string }>();
    let pinch: { d0: number; z0: number; wx: number; wy: number } | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    let samples: { t: number; x: number; y: number }[] = [];
    const pos = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const mid = () => {
      const [a, b] = [...pts.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    const startDrag = (p: { x: number; y: number }) => {
      this.drag = { sx: p.x, sy: p.y, cx: this.cam.x, cy: this.cam.y, moved: false };
      samples = [{ t: performance.now(), x: p.x, y: p.y }];
    };

    const down = (e: PointerEvent) => {
      const p = pos(e);
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { ...p, type: e.pointerType });
      this.fling = null;
      this.zoomAnim = null;
      if (pts.size === 1) {
        if (e.pointerType === 'mouse') this.pointer = p;
        startDrag(p);
      } else if (pts.size === 2) {
        // второй палец: тап отменяется, начинается щипок
        this.drag = null;
        const m = mid(), w = this.screenToWorld(m.x, m.y);
        pinch = { d0: m.d, z0: this.cam.zoom, wx: w.x, wy: w.y };
      }
    };

    const move = (e: PointerEvent) => {
      const p = pos(e);
      if (e.pointerType === 'mouse') this.pointer = p;
      const pt = pts.get(e.pointerId);
      if (!pt) return;
      pt.x = p.x; pt.y = p.y;

      if (pinch && pts.size >= 2) {
        const m = mid();
        this.cam.zoom = clampZoom(pinch.z0 * (m.d / pinch.d0));
        // точка мира под серединой пальцев остаётся под ней же (щипок одновременно двигает карту)
        const { width, height } = this.app.screen;
        this.cam.x = pinch.wx - (m.x - width / 2) / this.cam.zoom;
        this.cam.y = pinch.wy - (m.y - height / 2) / this.cam.zoom;
        return;
      }
      if (!this.drag) return;
      const dx = p.x - this.drag.sx, dy = p.y - this.drag.sy;
      const threshold = e.pointerType === 'mouse' ? 4 : 10;
      if (!this.drag.moved && Math.hypot(dx, dy) > threshold) {
        this.drag.moved = true;
        this.touchPick = null;
      }
      if (this.drag.moved) {
        this.cam.x = this.drag.cx - dx / this.cam.zoom;
        this.cam.y = this.drag.cy - dy / this.cam.zoom;
        if (e.pointerType === 'mouse') el.style.cursor = 'grabbing';
        const now = performance.now();
        samples.push({ t: now, x: p.x, y: p.y });
        while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
      }
    };

    const up = (e: PointerEvent) => {
      const p = pos(e);
      const wasPinch = !!pinch;
      pts.delete(e.pointerId);
      el.style.cursor = '';

      if (pinch) {
        if (pts.size === 1) {
          // остался один палец — продолжаем тянуть им, без рывка
          const [rest] = [...pts.values()];
          startDrag(rest);
          this.drag!.moved = true;
        }
        if (pts.size < 2) {
          pinch = null;
          const m = { x: p.x, y: p.y };
          this.zoomTo(snapZoom(this.cam.zoom), m.x, m.y);
        }
        return;
      }
      if (pts.size > 0 || wasPinch) return;

      const d = this.drag;
      this.drag = null;
      if (!d) return;
      if (d.moved) {
        // инерция: скорость за последние ~100 мс
        if (e.pointerType !== 'mouse' && samples.length >= 2) {
          const a = samples[0], b = samples[samples.length - 1], dt = Math.max(16, b.t - a.t);
          const vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt; // px/мс экрана
          if (Math.hypot(vx, vy) > 0.25) this.fling = { vx: -vx * 1000, vy: -vy * 1000 };
        }
        return;
      }

      // тап / клик
      const now = performance.now();
      const tile = this.tileAt(p.x, p.y);
      if (e.pointerType !== 'mouse') {
        const dbl = now - lastTap.t < 300 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30;
        lastTap = { t: dbl ? 0 : now, x: p.x, y: p.y };
        const acting = !!(this.opts.buildMode || this.opts.tool);
        if (dbl && !acting) { this.zoomStep(1, p.x, p.y); return; }
        const lt = this.lineTool();
        if (lt) {
          this.touchPick = this.screenToWorld(p.x, p.y);
          this.lineClick(lt, tile.x, tile.y, true);
          return;
        }
        if (acting) {
          const same = this.touchPick && tileKey(...this.pickTile()) === tileKey(tile.x, tile.y);
          if (same) this.applyAction(tile.x, tile.y);
          else this.touchPick = this.screenToWorld(p.x, p.y);
          return;
        }
        this.touchPick = this.screenToWorld(p.x, p.y);
        this.onSelect(this.describe(tile.x, tile.y));
        return;
      }
      if (this.opts.buildMode || this.opts.tool) this.applyAction(tile.x, tile.y);
      else this.onSelect(this.describe(tile.x, tile.y));
    };

    const cancel = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!pts.size) this.drag = null;
    };
    const leave = (e: PointerEvent) => { if (e.pointerType === 'mouse') this.pointer = null; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // трекпад шлёт много мелких событий — копим, шаг зума на каждые ~100 единиц
      this.wheelAcc += e.deltaY;
      if (Math.abs(this.wheelAcc) < 50) return;
      const dir = this.wheelAcc < 0 ? 1 : -1;
      this.wheelAcc = 0;
      const p = pos(e);
      this.zoomStep(dir, p.x, p.y);
    };
    const noMenu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', noMenu);
    this.cleanup.push(() => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', noMenu);
    });
  }

  private wheelAcc = 0;
  /** Инерция после свайпа пальцем, px мира... в пикселях экрана в секунду. */
  private fling: { vx: number; vy: number } | null = null;
  /** Плавный переход к уровню зума с якорем (точка экрана, под которой мир не сдвигается). */
  private zoomAnim: { from: number; to: number; t: number; ax: number; ay: number; wx: number; wy: number } | null = null;
  /** Выбранная пальцем точка (в координатах мира — чтобы выделение ехало вместе с картой). */
  private touchPick: { x: number; y: number } | null = null;

  private tileAt(px: number, py: number) {
    const w = this.screenToWorld(px, py), f = screenToTileF(w.x, w.y);
    return { x: Math.floor(f.x), y: Math.floor(f.y) };
  }

  private pickTile(): [number, number] {
    const f = screenToTileF(this.touchPick!.x, this.touchPick!.y);
    return [Math.floor(f.x), Math.floor(f.y)];
  }

  /** Шаг зума (+1 ближе, −1 дальше) вокруг точки экрана; без точки — вокруг центра. */
  zoomStep(dir: 1 | -1, px?: number, py?: number) {
    const cur = this.zoomAnim?.to ?? this.cam.zoom;
    const i = ZOOM_LEVELS.indexOf(snapZoom(cur));
    const z = ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, Math.max(0, i + dir))];
    const { width, height } = this.app.screen;
    this.zoomTo(z, px ?? width / 2, py ?? height / 2);
  }

  get zoom() { return this.cam.zoom; }
  get zoomRange() { return { min: ZOOM_LEVELS[0], max: ZOOM_LEVELS[ZOOM_LEVELS.length - 1] }; }

  private zoomTo(z: number, ax: number, ay: number) {
    this.fling = null;
    if (z === this.cam.zoom) { this.zoomAnim = null; return; }
    const w = this.screenToWorld(ax, ay);
    this.zoomAnim = { from: this.cam.zoom, to: z, t: 0, ax, ay, wx: w.x, wy: w.y };
  }

  /** Анимации камеры: плавный зум и инерция. */
  private animateCamera(dt: number) {
    const a = this.zoomAnim;
    if (a) {
      a.t = Math.min(1, a.t + dt / ZOOM_ANIM_S);
      const k = 1 - (1 - a.t) ** 3; // ease-out
      // интерполяция в логарифме — ×0.5→×1 и ×2→×4 ощущаются одинаково
      this.cam.zoom = a.t >= 1 ? a.to : a.from * (a.to / a.from) ** k;
      const { width, height } = this.app.screen;
      this.cam.x = a.wx - (a.ax - width / 2) / this.cam.zoom;
      this.cam.y = a.wy - (a.ay - height / 2) / this.cam.zoom;
      if (a.t >= 1) this.zoomAnim = null;
    }
    const f = this.fling;
    if (f) {
      this.cam.x += (f.vx * dt) / this.cam.zoom;
      this.cam.y += (f.vy * dt) / this.cam.zoom;
      const decay = Math.exp(-dt * 4.5);
      f.vx *= decay; f.vy *= decay;
      if (Math.hypot(f.vx, f.vy) < 20) this.fling = null;
    }
  }

  /* ---------------- кадр ---------------- */

  private update(dtRaw: number) {
    const dt = Math.min(dtRaw, 0.1);
    const now = Date.now();
    this.time += dt;
    this.animateCamera(dt);
    this.applyCamera();
    this.updateChunks();
    if (this.bordersDirty) this.drawChunkBorders();
    if (this.pathsVersion !== this.editsVersion) this.drawPaths();
    this.syncBuildings(now, dt);

    const ctx: CrowdContext = {
      world: this.world, edits: this.edits, tile: this.tile,
      cost: walkCost(this.world, this.edits, this.paths, this.tile),
      citizens: this.citizens, now, timeScale: this.opts.timeScale,
      budget: { paths: PATHS_PER_FRAME },
    };
    for (const c of this.citizens) c.update(dt, ctx);
    this.animateRipples();
    this.updateLighting(now);
    this.updateCursor();

    this.statsTimer -= dt;
    if (this.statsTimer <= 0) {
      this.statsTimer = 0.25;
      this.onStats({
        fps: Math.round(this.app.ticker.FPS),
        zoom: this.cam.zoom,
        chunks: this.chunks.size,
        trees: this.trees.size,
        houses: this.edits.buildings.filter((b) => getStage(b, now, this.opts.timeScale).stage === 'done').length,
        citizens: this.citizens.length,
        treasury: this.treasury,
        day: 1 + Math.floor(((now - this.worldStart) * this.opts.timeScale) / 86_400_000),
        clock: formatHour(this.hourNow(now)),
        realClock: formatHour(localHour(now)),
        hour: this.hourNow(now),
        sprites: this.tex.stats,
        personas: this.tex.personas.map((p) => ({ id: p.id, name: p.name })),
      });
      if (this.hoverTile) this.lastHoverKey = '';
    }
  }

  /** Визуальное время в часах: таймлапс → ручное → официальное. */
  private hourNow(now: number) { return this.hourNowWith(this.opts, now); }
  private hourNowWith(o: EngineOptions, now: number) {
    if (o.timelapse > 0) return (((this.lapse.h0 + ((performance.now() - this.lapse.t0) / 3_600_000) * o.timelapse) % 24) + 24) % 24;
    return o.timeOfDay ?? localHour(now);
  }
  private lapse = { h0: 0, t0: 0 };

  /** Когда последний раз применялось освещение (performance.now, мс); 0 — применить сразу. */
  private lightAt = 0;
  private shadeKey = -1;
  /** Текущая темнота (0 день … 1 ночь) — для новых фонарей и домов. */
  private dark = 0;
  /** Текущие уровни групп окон по домам. */
  private hour = 12;

  /**
   * Освещение по времени суток (не чаще 10 раз в секунду — на телефоне перекраска тысяч деревьев не бесплатна):
   * цвет окружения из ambientLight (тинт слоёв и объектов, не чёрный оверлей),
   * окна — группами по расписанию windowLevels, фонари — по lampLevel.
   * Все расчёты детерминированы: у всех зрителей в один момент одинаково.
   */
  private updateLighting(now: number) {
    const t = performance.now();
    if (t - this.lightAt < 100) return;
    this.lightAt = t;
    const hour = this.hourNow(now);
    const amb = ambientLight(hour, dayOfYear(now));
    const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    const color = (ch(amb.r) << 16) | (ch(amb.g) << 8) | ch(amb.b);
    if (color !== this.shadeKey) {
      this.shadeKey = color;
      for (const l of [this.groundLayer, this.pathLayer, this.rippleLayer, this.roadLayer, this.shadowLayer, this.fxLayer]) l.tint = color;
      this.objectLayer.setShade(color);
      const bg = PALETTES[this.opts.season].grass[0];
      const bc = parseInt(bg.slice(1), 16);
      this.app.renderer.background.color = (ch(((bc >> 16) & 255) / 255 * amb.r) << 16) | (ch(((bc >> 8) & 255) / 255 * amb.g) << 8) | ch((bc & 255) / 255 * amb.b);
    }
    this.dark = amb.dark;
    this.hour = hour;
    for (const v of this.buildings.values()) v.setWindows(hour, amb.dark);
    this.lamps.setDark(amb.dark);
  }

  /** Рябь: короткий цикл из 4 кадров, потом пауза; фаза у каждой своя. */
  private animateRipples() {
    const tick = Math.floor(this.time * 10);
    if (tick === this.rippleTick) return; // рябь меняется 10 раз в секунду — чаще не нужно
    this.rippleTick = tick;
    const frames = this.tex.ripples;
    for (const c of this.chunks.values())
      for (const r of c.ripples) {
        const f = Math.floor(this.time * 3 + r.phase * 9) % 9;
        r.sprite.visible = f < 4;
        if (f < 4) r.sprite.texture = frames[f];
      }
  }

  private updateCursor() {
    const at = this.pointer ? this.screenToWorld(this.pointer.x, this.pointer.y) : this.touchPick;
    if (!at) {
      this.cursor.visible = false;
      if (this.ghost.parent) this.ghost.removeFromParent();
      if (this.hoverTile) { this.hoverTile = null; this.lastHoverKey = ''; this.onHover(null); }
      return;
    }
    const f = screenToTileF(at.x, at.y);
    const x = Math.floor(f.x), y = Math.floor(f.y);
    this.hoverTile = { x, y };
    const p = tileToScreen(x, y);
    const type = this.opts.buildMode;

    if (type) {
      const err = this.placeError(type, x, y);
      const st = this.tex.buildings[type].done;
      this.ghost.texture = st.texture;
      this.ghost.position.set(p.sx - st.ox, p.sy - st.oy);
      this.ghost.tint = err ? 0xff6060 : 0xffffff;
      if (!this.ghost.parent) this.objectLayer.put(this.ghost, Infinity);
      this.cursor.visible = false;
    } else {
      if (this.ghost.parent) this.ghost.removeFromParent();
      this.cursor.visible = true;
      this.cursor.position.set(p.sx - HALF_W, p.sy);
    }

    const key = `${x},${y},${type},${this.opts.tool},${this.editsVersion}`;
    if (key !== this.lastHoverKey) {
      this.lastHoverKey = key;
      this.drawRoadPreview(x, y);
      const info = this.describe(x, y);
      // красная рамка — инструмент здесь не сработает (проверка только при смене клетки, не каждый кадр)
      this.cursor.texture = this.opts.tool && info.placeError ? this.tex.cursorBad : this.tex.cursorOk;
      this.onHover(info);
    }
  }

  /** Рамки по клеткам будущей дороги: белые — можно, красная — первая клетка, где нельзя. */
  private drawRoadPreview(x: number, y: number) {
    const pv = this.roadPreview;
    for (const c of pv.removeChildren()) c.destroy();
    const kind = this.lineTool();
    if (!kind || !this.lineStart) return;
    const end = this.lineEnd ?? { x, y };
    const plan = this.linePlan(kind, end.x, end.y);
    const line = roadLine(this.lineStart, end);
    const bad = plan && !plan.ok ? plan.at : null;
    const poor = !!plan && plan.ok && this.treasury < plan.cost;
    for (const t of line) {
      const s = new Sprite(poor || (bad && bad.x === t.x && bad.y === t.y) ? this.tex.cursorBad : this.tex.cursorOk);
      const p = tileToScreen(t.x, t.y);
      s.position.set(p.sx - HALF_W, p.sy);
      s.alpha = bad && !(bad.x === t.x && bad.y === t.y) ? 0.45 : 1;
      pv.addChild(s);
    }
  }

  private describe(x: number, y: number): HoverInfo {
    const key = tileKey(x, y);
    const onPath = this.paths.has(key);
    const tree = onPath ? null : treeOn(this.world, this.edits, x, y);
    const b = buildingAt(this.edits, x, y);
    let building: HoverInfo['building'] = null;
    if (b) {
      const st = getStage(b, Date.now(), this.opts.timeScale);
      building = { name: BUILDING_TYPES[b.type].name, stage: STAGE_LABEL[st.stage], progress: st.progress };
    }
    const cit = this.citizens.find((c) => c.tileX === x && c.tileY === y);
    return {
      x, y,
      ground: GROUND[groundOf(this.world, this.edits, x, y)] + (clearedGrass(this.edits.cleared, x, y) ? ' (расчищено)' : '')
        + (this.edits.roads.has(key) ? (isBridge(this.world, this.edits, x, y) ? ' · мост' : ' · дорога') : ''),
      chunk: `${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)}`,
      tree: tree ? tree.kind : null,
      path: onPath,
      building,
      citizen: cit ? `${cit.personaName} #${cit.id}: ${cit.state === 'walk' ? GOAL_LABEL[cit.goal] : cit.partner ? 'болтает' : 'стоит'}` : null,
      ...this.actionInfo(x, y),
    };
  }

  private actionInfo(x: number, y: number): Pick<HoverInfo, 'placeError' | 'action'> {
    if (this.opts.buildMode) return { placeError: this.placeError(this.opts.buildMode, x, y), action: null };
    if (!this.opts.tool) return { placeError: null, action: null };
    const c = this.toolCheck(this.opts.tool, x, y);
    if (!c.ok) return { placeError: c.reason, action: null };
    return { placeError: null, action: c.cost ? `${c.label} — ${c.cost.toLocaleString('ru-RU')}` : c.label };
  }
}

type CrowdHome = WorldEdits['buildings'][number] | null;
