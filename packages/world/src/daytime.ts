import { CITY } from './config';

/**
 * Время суток и солнечный свет Voxelia. Чистый детерминированный код: всё считается из UTC-времени (мс)
 * и конфигурации города, ничего не хранится — у всех зрителей в один момент одинаковый свет.
 *
 * Важно: это ВИЗУАЛЬНОЕ время. Стройка, экономика и симуляция берут время только из Date.now(),
 * ручной ползунок и таймлапс редактора на них не влияют.
 */

const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;

/** Местное время города в часах [0, 24). */
export function localHour(now: number, offsetMin: number = CITY.utcOffsetMin): number {
  const m = (((now / 60_000 + offsetMin) % 1440) + 1440) % 1440;
  return m / 60;
}

/** День года по местной дате города (1..366). */
export function dayOfYear(now: number, offsetMin: number = CITY.utcOffsetMin): number {
  const d = new Date(now + offsetMin * 60_000);
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY_MS) + 1;
}

/** Склонение солнца (градусы) для дня года. */
const declination = (doy: number) => 23.44 * Math.sin((2 * Math.PI * (284 + doy)) / 365);

/** Высота солнца над горизонтом (градусы) в местный час hour дня doy. */
export function sunElevation(hour: number, doy: number, lat: number = CITY.latitude): number {
  const d = declination(doy) * RAD, l = lat * RAD, ha = 15 * (hour - CITY.solarNoon) * RAD;
  return Math.asin(Math.sin(l) * Math.sin(d) + Math.cos(l) * Math.cos(d) * Math.cos(ha)) / RAD;
}

/** Восход и закат (местные часы) — для подсказок. null — полярный день/ночь. */
export function sunTimes(doy: number, lat: number = CITY.latitude): { rise: number; set: number } | null {
  const d = declination(doy) * RAD, l = lat * RAD;
  const c = (Math.sin(-0.833 * RAD) - Math.sin(l) * Math.sin(d)) / (Math.cos(l) * Math.cos(d));
  if (c < -1 || c > 1) return null;
  const h = Math.acos(c) / RAD / 15;
  return { rise: CITY.solarNoon - h, set: CITY.solarNoon + h };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Погода поверх солнца (задел): облачность гасит яркость и цвет, позже — дождь, туман, снег. */
export interface WeatherLight {
  /** 0 — ясно, 1 — сплошная облачность. */
  overcast: number;
}

export interface Ambient {
  /** Множитель цвета окружения (0..1 по каналам): белый днём, тёплый на закате, синий ночью. */
  r: number; g: number; b: number;
  /** 0 — светло, 1 — ночь: по нему загораются окна и фонари. */
  dark: number;
  /** Высота солнца (градусы). */
  elevation: number;
}

const NIGHT = [0.27, 0.32, 0.55];
const DAWN = [1.0, 0.84, 0.8];   // утро — розоватое
const DUSK = [1.0, 0.78, 0.58];  // вечер — золотой час
const NOON = [1, 1, 1];

/**
 * Цветовое освещение окружения по высоте солнца: плавно ночь → сумерки (−6°…0°) → золотой час (0°…8°) → день.
 * weather — поправка погоды (пока не используется миром, но учитывается).
 */
export function ambientLight(hour: number, doy: number, weather?: WeatherLight): Ambient {
  const el = sunElevation(hour, doy);
  const morning = hour < CITY.solarNoon;
  const warm = morning ? DAWN : DUSK;
  const light = smooth(-7, 1, el);          // ночь → светло
  const golden = 1 - smooth(1, 12, el);     // тёплый оттенок у горизонта
  const c = [0, 1, 2].map((i) => mix(NIGHT[i], mix(NOON[i], warm[i], golden), light));
  let dark = 1 - smooth(-5, 3, el);
  if (weather && weather.overcast > 0) {
    const o = Math.min(1, Math.max(0, weather.overcast));
    const grey = (c[0] + c[1] + c[2]) / 3;
    for (let i = 0; i < 3; i++) c[i] = mix(c[i], grey * 0.82, o * 0.6);
    dark = Math.min(1, dark + o * 0.25 * (1 - dark));
  }
  return { r: c[0], g: c[1], b: c[2], dark, elevation: el };
}

/** Простой детерминированный хэш 0..1 (для расписаний окон и фонарей). */
export function lightHash(a: number, b: number, c = 0): number {
  let x = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** На сколько групп делятся окна дома: группы загораются и гаснут в разное время. */
export const WINDOW_GROUPS = 4;

/**
 * Яркость каждой группы окон дома (0..1) — одинаковая у всех зрителей.
 * Вечером группы зажигаются по мере темноты, ночью гаснут в разное время (одна горит до утра),
 * утром до рассвета часть снова загорается. shift — личный сдвиг дома (0..1), чтобы дома жили не синхронно.
 */
export function windowLevels(hour: number, dark: number, shift: number): number[] {
  const t = hour < 12 ? hour + 24 : hour;
  const OFF = [22.5, 23.75, 25, 99];
  const out: number[] = [];
  for (let g = 0; g < WINDOW_GROUPS; g++) {
    const th = 0.2 + 0.15 * g + 0.12 * shift;
    let on = smooth(th, th + 0.08, dark);
    const off = OFF[g] + shift * 0.75;
    on *= 1 - smooth(off, off + 0.1, t);
    if (g < 2 && hour < 12) {
      const wake = 5.75 + shift * 0.75 + g * 0.3;
      on = Math.max(on, smooth(wake, wake + 0.1, hour) * smooth(0.15, 0.3, dark));
    }
    out.push(on);
  }
  return out;
}

/**
 * Свет всего дома одной маской (домики): все окна вместе плавно загораются в сумерках,
 * горят всю ночь и плавно гаснут к рассвету. dark — темнота из ambientLight.
 */
export function houseLightLevel(dark: number): number {
  return smooth(0.2, 0.45, dark);
}

/** Яркость фонаря (0..1): включаются по темноте, каждый со своим небольшим разбросом. */
export function lampLevel(dark: number, seed: number): number {
  const th = 0.3 + seed * 0.2;
  return smooth(th, th + 0.04, dark);
}

/** «ЧЧ:ММ» для часа. */
export function formatHour(hour: number): string {
  const m = Math.floor(hour * 60 + 1e-6) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
