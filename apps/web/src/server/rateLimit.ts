import 'server-only';

/**
 * Простой ограничитель частоты в памяти процесса (сайт — один процесс на VPS).
 * Ключ — пользователь или IP. Ведро на `burst` запросов, пополняется `perSecond` в секунду.
 */
const buckets = new Map<string, { tokens: number; at: number }>();

export function rateLimit(key: string, perSecond = 5, burst = 30): boolean {
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: burst, at: now };
  b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * perSecond);
  b.at = now;
  if (b.tokens < 1) { buckets.set(key, b); return false; }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 10_000) for (const [k, v] of buckets) if (now - v.at > 60_000) buckets.delete(k);
  return true;
}

export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
}
