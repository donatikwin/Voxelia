import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Клиент Supabase с СЕКРЕТНЫМ ключом — только на сервере (route handlers, серверные страницы).
 * Обходит RLS, поэтому всё, что через него пишется, сначала проверяется правилами packages/world.
 * 'server-only' не даст собрать сайт, если этот файл случайно импортируют в клиентский код.
 */
export function supabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Supabase не настроен: NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SECRET_KEY в .env.local');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** После стольких часов с ввода кода из приложения вход в редактор надо подтвердить заново. */
export const ADMIN_SESSION_HOURS = 12;

/** Почему не пустили: по коду страница входа решает, что показать (форму входа, ввод кода или «нет прав»). */
export type AdminDenyCode = 'no_db' | 'no_session' | 'invalid' | 'need_totp' | 'stale_totp' | 'forbidden';
export type AdminCheck = { ok: true; userId: string } | { ok: false; status: 401 | 403; code: AdminDenyCode; error: string };

/**
 * Можно ли этому токену менять мир. Проверяется на КАЖДОМ запросе:
 * подпись и срок токена, что сессия не отозвана (выход), вход подтверждён кодом (aal2)
 * не раньше ADMIN_SESSION_HOURS назад, и пользователь есть в таблице admins.
 */
export async function checkAdminToken(token: string | null | undefined, db: SupabaseClient = supabaseAdmin()): Promise<AdminCheck> {
  if (!token) return { ok: false, status: 401, code: 'no_session', error: 'Нужен вход админа' };
  const [claimsRes, userRes] = await Promise.all([db.auth.getClaims(token), db.auth.getUser(token)]);
  const claims = claimsRes.data?.claims;
  if (claimsRes.error || userRes.error || !claims?.sub || userRes.data.user?.id !== claims.sub)
    return { ok: false, status: 401, code: 'invalid', error: 'Сессия недействительна — войдите заново' };
  if (claims.aal !== 'aal2') return { ok: false, status: 401, code: 'need_totp', error: 'Подтвердите вход кодом из приложения' };
  const amr = (claims.amr ?? []) as { method: string; timestamp: number }[];
  const totpAt = Math.max(0, ...amr.filter((m) => m.method === 'totp' || m.method === 'mfa/totp').map((m) => m.timestamp));
  if (Date.now() / 1000 - totpAt > ADMIN_SESSION_HOURS * 3600)
    return { ok: false, status: 401, code: 'stale_totp', error: 'Вход устарел — подтвердите кодом заново' };
  const admin = await db.from('admins').select('user_id').eq('user_id', claims.sub).maybeSingle();
  if (admin.error) return { ok: false, status: 403, code: 'forbidden', error: 'Не удалось проверить права' };
  if (!admin.data) return { ok: false, status: 403, code: 'forbidden', error: 'Нет прав админа' };
  return { ok: true, userId: claims.sub };
}

/** Токен из заголовка Authorization: Bearer … (запись идёт только так — cookie для записи не используются, CSRF не страшен). */
export function requireAdmin(req: Request): Promise<AdminCheck> {
  return checkAdminToken(req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]);
}
