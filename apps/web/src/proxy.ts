import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Обновляет истёкший access token Supabase ДО серверной страницы /editor и записывает новые cookie в ответ.
 * Без этого серверная страница обновляла токен сама, но cookie записать не могла: новый refresh token
 * терялся, а старый в браузере уже израсходован — сессия ломалась.
 */
export async function proxy(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let res = NextResponse.next({ request: req });
  if (!url || !key) return res;
  const db = createServerClient(url, key, {
    cookieOptions: { sameSite: 'strict', secure: req.nextUrl.protocol === 'https:' }, // как в supabaseBrowser.ts
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of list) res.cookies.set(name, value, options);
      },
    },
  });
  await db.auth.getClaims(); // при истёкшем токене обновляет его и вызывает setAll
  return res;
}

export const config = { matcher: ['/editor'] };
