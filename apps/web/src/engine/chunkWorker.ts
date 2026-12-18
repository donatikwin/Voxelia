/// <reference lib="webworker" />
/**
 * Фоновый поток генерации чанков: шум рельефа, деревья, декор и попиксельные берега.
 * Основному потоку остаётся только загрузить готовые пиксели на видеокарту.
 */
import { createWorld, generateChunk, type World } from '@voxelia/world';
import { composeMixed, type TileInput } from './mixPixels';

let world: World | null = null;
let tiles: TileInput | null = null;

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'seed') world = createWorld(m.seed);
  else if (m.type === 'tiles') tiles = m.tiles;
  else if (m.type === 'chunk' && world && tiles) {
    const data = generateChunk(world, m.cx, m.cy, new Set<string>(m.cleared ?? []));
    const mix = composeMixed(data, world.seedNum, tiles);
    const transfer: Transferable[] = [data.ground.buffer, data.corners.water.buffer, data.corners.sand.buffer, data.corners.dirt.buffer, mix.mask.buffer];
    if (mix.pixels) transfer.push(mix.pixels.buffer);
    (self as unknown as Worker).postMessage({ type: 'chunk', gen: m.gen, ver: m.ver, cx: m.cx, cy: m.cy, data, mix }, transfer);
  }
};
