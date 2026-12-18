/** Размер изометрического тайла (2:1) в пикселях. */
export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_W = TILE_W / 2;
export const HALF_H = TILE_H / 2;
/**
 * Во сколько раз пиксель-арт крупнее «базового» масштаба 32×16.
 * Процедурные заглушки рисуются в базовом масштабе и увеличиваются в PX раз.
 */
export const PX = TILE_W / 32;
/** Сторона чанка в клетках (в пикселях чанк ≈ 1024×512 — одна текстура земли). */
export const CHUNK = 16;

export const GROUND = ['grass', 'dirt', 'sand', 'water'] as const;
export type Ground = (typeof GROUND)[number];
export const G_GRASS = 0, G_DIRT = 1, G_SAND = 2, G_WATER = 3;
