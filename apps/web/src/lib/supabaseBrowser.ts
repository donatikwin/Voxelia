import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null | undefined;

/**
 * Клиент Supabase для браузера (publishable key): чтение мира, живые обновления и вход админа.
 * Сессия хранится в cookie — так сервер видит её и не отдаёт страницу редактора без входа.
 * null — база не настроена.
 */
export function supabaseBrowser(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  client = url && key ? createBrowserClient(url, key, { cookieOptions: { sameSite: 'strict', secure: location.protocol === 'https:' } }) : null;
  return client;
}

/** Заголовок с токеном админа для запросов к /api/world (пусто — не вошёл). */
export async function authHeader(): Promise<Record<string, string>> {
  const db = supabaseBrowser();
  const token = db && (await db.auth.getSession()).data.session?.access_token;
  return token ? { authorization: `Bearer ${token}` } : {};
}
