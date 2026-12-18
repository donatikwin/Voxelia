import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { checkAdminToken, type AdminCheck } from './supabaseAdmin';

/** Проверка админа по cookie сессии — для серверной страницы /editor (до отдачи страницы). */
export async function adminFromCookies(): Promise<AdminCheck> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return { ok: false, status: 401, error: 'База не настроена' };
  const jar = await cookies();
  const db = createServerClient(url, key, {
    cookies: { getAll: () => jar.getAll(), setAll: () => { /* обновляет токен браузер (страница входа) */ } },
  });
  const token = (await db.auth.getSession()).data.session?.access_token;
  return checkAdminToken(token);
}
