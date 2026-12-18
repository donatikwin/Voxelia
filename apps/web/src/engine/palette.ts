export type Season = 'summer' | 'winter';

/** 4 оттенка: базовый, тёмный, светлый, самый тёмный. */
export type Shades = [string, string, string, string];

export interface Palette {
  grass: Shades; dirt: Shades; sand: Shades; water: Shades;
  foam: string; wetSand: string;
  pine: [string, string, string]; pineSnow: string | null; trunk: string;
  birch: [string, string, string] | null; birchTrunk: string; birchMark: string; bareBranch: string;
  bush: [string, string, string];
  flowers: string[]; tuft: [string, string]; stone: [string, string, string];
  path: [string, string, string];
  /** Асфальт: базовый, тёмный, разметка. */
  road: [string, string, string];
  /** Тротуар: плитка, шов плитки, поребрик. */
  sidewalk: [string, string, string];
  /** Фонарь: столб, тень столба, плафон. */
  lamp: [string, string, string];
  /** Мост: настил, тёмная доска, перила. */
  bridge: [string, string, string];
  roofFlat: string; roofPitched: [string, string]; snow: string | null;
  ripples: boolean;
}

export const PALETTES: Record<Season, Palette> = {
  summer: {
    grass: ['#5e9e3e', '#548f37', '#6fae4a', '#467a2e'],
    dirt: ['#8c6b45', '#7a5c3a', '#9e7c53', '#664a2e'],
    sand: ['#d9c58f', '#cbb67f', '#e7d6a4', '#b9a36c'],
    water: ['#3d7cc0', '#356fae', '#5b98d3', '#2c5f96'],
    foam: '#d6ecf8', wetSand: '#b8a372',
    pine: ['#2f6b34', '#245629', '#3f8443'], pineSnow: null, trunk: '#5a3b22',
    birch: ['#7fb24a', '#68983b', '#98c65e'], birchTrunk: '#ece8dd', birchMark: '#2b2b2b', bareBranch: '#7a6a5c',
    bush: ['#4f8a3a', '#3f7230', '#64a24a'],
    flowers: ['#f4f1e6', '#f2d14b', '#e46a8c', '#9b7fe0'], tuft: ['#3f6f28', '#79b752'], stone: ['#8d8b86', '#6c6a66', '#b4b2ac'],
    path: ['#a88a5c', '#94784e', '#b99b6b'],
    road: ['#55585c', '#4a4d51', '#e8e0c4'],
    sidewalk: ['#b8b2a6', '#a39d92', '#7d7a74'],
    bridge: ['#9a7448', '#7c5a36', '#5a3f26'],
    lamp: ['#4a4f57', '#33373d', '#f1ead0'],
    roofFlat: '#6d7378', roofPitched: ['#9a4632', '#7a3426'], snow: null,
    ripples: true,
  },
  winter: {
    grass: ['#e9eff3', '#dbe3ea', '#f7fafc', '#c7d2dc'],
    dirt: ['#cfc9c2', '#bdb6ae', '#ddd8d2', '#a79f96'],
    sand: ['#e3e6e8', '#d4d9dc', '#eef0f2', '#c3c9ce'],
    water: ['#a9cbe2', '#9abfd9', '#c2dcee', '#84abc9'],
    foam: '#eef6fb', wetSand: '#cdd5da',
    pine: ['#2d5a3a', '#22472d', '#3a6d48'], pineSnow: '#f4f8fb', trunk: '#4e3521',
    birch: null, birchTrunk: '#ece8dd', birchMark: '#2b2b2b', bareBranch: '#6d5f54',
    bush: ['#7d8f7c', '#6a7b69', '#93a491'],
    flowers: [], tuft: ['#b9c4cc', '#ffffff'], stone: ['#8d8b86', '#6c6a66', '#f4f8fb'],
    path: ['#b9b0a6', '#a49a8f', '#cbc4bb'],
    road: ['#6d7176', '#62666b', '#dfe3e6'],
    sidewalk: ['#e6ebef', '#d3dae0', '#9aa1a8'],
    bridge: ['#8a6b4a', '#6f5539', '#f2f6f9'],
    lamp: ['#4a4f57', '#33373d', '#f1ead0'],
    roofFlat: '#eef3f6', roofPitched: ['#f3f7fa', '#d5dee6'], snow: '#f4f8fb',
    ripples: false,
  },
};
