import { chunkKey, createWorld, generateChunk, type ChunkData, type World } from '@voxelia/world';
import { composeMixed, type MixResult, type TileInput } from './mixPixels';

export interface ChunkResult { data: ChunkData; mix: MixResult }

/** Сколько чанков в очереди на один фоновый поток. */
const MAX_IN_FLIGHT = 3;

/**
 * Источник данных чанков: генерация в фоновом потоке (Web Worker), с запасным синхронным путём.
 * request() ставит чанк в очередь, take() отдаёт готовый результат (или undefined, если ещё не готов).
 */
export class ChunkSource {
  private workers: Worker[] = [];
  private rr = 0;
  private gen = 0;
  private inFlight = new Set<string>();
  private ready = new Map<string, ChunkResult>();
  private world: World | null = null;
  private tiles: TileInput | null = null;
  /** Версия чанка: растёт при правке земли в нём, ответы со старой версией выбрасываются. */
  private ver = new Map<string, number>();
  /** Расчищенные клетки, влияющие на чанк (задаёт движок). */
  clearedFor: (cx: number, cy: number) => string[] = () => [];

  constructor() {
    // пул потоков: ядер обычно 4–8, одно оставляем основному потоку
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    try {
      for (let i = 0; i < n; i++) {
        // собирается отдельно (pnpm worker) — см. scripts/worker.ts
        const w = new Worker('/workers/chunk.js', { type: 'module' });
        w.onerror = () => this.fallback();
        w.onmessage = (e) => {
          const m = e.data;
          if (m.gen !== this.gen) return; // устаревший ответ (сменился мир или тайлы)
          const k = chunkKey(m.cx, m.cy);
          if ((m.ver ?? 0) !== (this.ver.get(k) ?? 0)) return; // землю в чанке поменяли, пока он считался
          this.inFlight.delete(k);
          this.ready.set(k, { data: m.data, mix: m.mix });
        };
        this.workers.push(w);
      }
    } catch {
      this.workers = []; // без воркеров — считаем в основном потоке
    }
  }

  /** Поток не загрузился или упал — дальше считаем в основном потоке, заказы перезапросятся. */
  private fallback() {
    if (!this.workers.length) return;
    console.warn('[voxelia] фоновый поток генерации недоступен — генерация в основном потоке');
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.inFlight.clear();
    if (this.seed) this.world = createWorld(this.seed);
  }

  private seed = '';

  /** Новый мир или новые тайлы (сезон/сетка) — сбросить очереди. */
  configure(seed: string, tiles: TileInput) {
    this.gen++;
    this.inFlight.clear();
    this.ready.clear();
    this.ver.clear();
    this.tiles = tiles;
    this.seed = seed;
    for (const w of this.workers) {
      w.postMessage({ type: 'seed', seed });
      w.postMessage({ type: 'tiles', tiles });
    }
    if (!this.workers.length) this.world = createWorld(seed);
  }

  has(cx: number, cy: number) { const k = chunkKey(cx, cy); return this.ready.has(k) || this.inFlight.has(k); }
  get busy() { return this.inFlight.size; }

  /** Поставить в очередь; false — очередь полна. */
  request(cx: number, cy: number): boolean {
    const k = chunkKey(cx, cy);
    if (this.ready.has(k) || this.inFlight.has(k)) return true;
    if (!this.workers.length) {
      const data = generateChunk(this.world!, cx, cy, new Set(this.clearedFor(cx, cy)));
      this.ready.set(k, { data, mix: composeMixed(data, this.world!.seedNum, this.tiles!) });
      return true;
    }
    if (this.inFlight.size >= MAX_IN_FLIGHT * this.workers.length) return false;
    this.inFlight.add(k);
    this.workers[this.rr++ % this.workers.length].postMessage({
      type: 'chunk', gen: this.gen, ver: this.ver.get(k) ?? 0, cx, cy, cleared: this.clearedFor(cx, cy),
    });
    return true;
  }

  /** Земля в чанке изменилась: забыть готовый и считающийся результат. */
  invalidate(cx: number, cy: number) {
    const k = chunkKey(cx, cy);
    this.ver.set(k, (this.ver.get(k) ?? 0) + 1);
    this.ready.delete(k);
    this.inFlight.delete(k);
  }

  take(cx: number, cy: number): ChunkResult | undefined {
    const k = chunkKey(cx, cy);
    const r = this.ready.get(k);
    if (r) this.ready.delete(k);
    return r;
  }

  /** Забыть заказы, которые больше не нужны (камера ушла). */
  prune(keep: (cx: number, cy: number) => boolean) {
    for (const k of this.ready.keys()) { const [x, y] = k.split(',').map(Number); if (!keep(x, y)) this.ready.delete(k); }
  }

  destroy() { for (const w of this.workers) w.terminate(); }
}
