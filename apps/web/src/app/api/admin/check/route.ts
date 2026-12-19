import { NextResponse } from 'next/server';
import { requireAdmin } from '@/server/supabaseAdmin';

export const dynamic = 'force-dynamic';

/**
 * Пустит ли сервер в /editor с этим токеном. Страница входа спрашивает именно сервер (та же checkAdminToken,
 * что у /editor и /api/world/action), а не проверяет сама, — иначе их правила расходятся и /login ↔ /editor зацикливаются.
 */
export async function GET(req: Request) {
  const r = await requireAdmin(req);
  return NextResponse.json(r, { status: r.ok ? 200 : r.status, headers: { 'cache-control': 'no-store' } });
}
