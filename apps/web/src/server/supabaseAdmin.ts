import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Клиент Supabase с СЕКРЕТНЫМ ключом — только на сервере (route handlers).
 * Обходит RLS, поэтому всё, что через него пишется, сначала проверяется правилами packages/world.
 * Никогда не импортировать из клиентского кода.
 */
export function supabaseAdmin(): SupabaseClient {
  if (typeof window !== 'undefined') throw new Error('supabaseAdmin — только на сервере');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('Supabase не настроен: NEXT_PUBLIC_SUPABASE_URL и SUPABASE_SECRET_KEY в .env.local');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Можно ли писать в мир. Пока нет входа админа — только на локальном сервере разработки
 * (в собранном сайте запись закрыта). Следующий шаг — проверка сессии админа (таблица admins).
 */
export function editorAllowed(): boolean {
  return process.env.NODE_ENV === 'development';
}
