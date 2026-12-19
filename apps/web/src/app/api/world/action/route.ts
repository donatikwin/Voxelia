import { NextResponse } from 'next/server';
import { applyAction, createWorld, editsFromSnapshot, parseAction, type EditDiff } from '@voxelia/world';
import { loadSnapshot } from '@/lib/worldStore';
import { clientIp, rateLimit } from '@/server/rateLimit';
import { requireAdmin, supabaseAdmin } from '@/server/supabaseAdmin';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
const MAX_BODY = 4096;
/** Сколько монет можно добавить или убрать за одну операцию. */
const MAX_FUNDS = 1_000_000_000;

/**
 * Запрос со страницы этого же сайта: хост из Origin совпадает с хостом, на который пришёл запрос.
 * Сравниваем с заголовком Host, а не с req.url: в dev сервер считает свой адрес localhost:3000,
 * и при входе по адресу в сети (192.168.x.x:3000, телефон) все правки отклонялись как «чужой сайт».
 */
function sameSite(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // не браузерный запрос; запись всё равно только с Bearer-токеном админа
  const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host');
  try { return !!host && new URL(origin).host === host; } catch { return false; }
}

/**
 * Правка мира из редактора. Сервер — закон:
 * 1) запрос с этого же сайта, не чаще лимита; 2) админ с подтверждённым кодом входом;
 * 3) мир из базы, проверка теми же правилами, что у клиента (applyAction);
 * 4) запись одной транзакцией apply_world_edit (деньги + здания + клетки) при неизменной версии мира.
 */
export async function POST(req: Request) {
  if (!sameSite(req)) return json({ error: 'Чужой сайт' }, 403);
  if (!rateLimit(`ip:${clientIp(req)}`, 5, 30)) return json({ error: 'Слишком часто — подождите' }, 429);

  const auth = await requireAdmin(req);
  if (!auth.ok) return json({ error: auth.error }, auth.status);
  if (!rateLimit(`user:${auth.userId}`, 5, 30)) return json({ error: 'Слишком часто — подождите' }, 429);

  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'Слишком большой запрос' }, 413);
  let body: { action?: unknown; funds?: unknown; season?: unknown };
  try { body = JSON.parse(text); } catch { return json({ error: 'Плохой запрос' }, 400); }
  const db = supabaseAdmin();

  // Время года: на правила мира не влияет, поэтому без apply_world_edit и без смены world.version.
  if (body.season !== undefined) {
    if (body.season !== 'summer' && body.season !== 'winter') return json({ error: 'Неизвестное время года' }, 400);
    const r = await db.from('world').update({ season: body.season, updated_at: new Date().toISOString() }).eq('id', 1);
    if (r.error) { console.error('[world/action] season', r.error.message); return json({ error: 'Не удалось сохранить время года' }, 500); }
    return json({ ok: true, season: body.season });
  }

  if (body.funds !== undefined) {
    const n = Number(body.funds);
    // плюс — добавить в казну, минус — убрать; уйти ниже нуля не даст apply_world_edit (insufficient_funds)
    if (!Number.isSafeInteger(n) || n === 0 || Math.abs(n) > MAX_FUNDS) return json({ error: 'Плохая сумма' }, 400);
  } else if (!parseAction(body.action)) return json({ error: 'Неизвестное действие' }, 400);
  const action = body.funds === undefined ? parseAction(body.action)! : null;

  // при одновременных правках версия мира успевает смениться — проверяем заново на свежем снимке
  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await loadSnapshot(db);
    let amount: number, reason: string, ref: string | null, diff: EditDiff | null = null;
    if (!action) {
      amount = Number(body.funds); reason = amount > 0 ? 'Пополнение из редактора' : 'Списание из редактора'; ref = null;
    } else {
      const res = applyAction(createWorld(snap.seed), editsFromSnapshot(snap), snap.treasury, action, Date.now());
      if (!res.ok) return json({ error: res.reason }, 409);
      amount = -res.cost; reason = res.label; ref = JSON.stringify(action); diff = res.diff;
    }
    const r = await db.rpc('apply_world_edit', {
      p_expected_version: snap.version,
      p_amount: amount, p_reason: reason, p_ref: ref, p_actor: auth.userId,
      p_add_buildings: (diff?.addBuildings ?? []).map((b) => ({ id: b.id, type: b.type, x: b.x, y: b.y, started_at: new Date(b.startedAt).toISOString() })),
      p_remove_buildings: diff?.removeBuildings ?? [],
      p_add_tiles: diff?.addTiles ?? [],
      p_remove_tiles: diff?.removeTiles ?? [],
    });
    if (!r.error) {
      const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { treasury: number } | null;
      return json({ ok: true, cost: Math.max(0, -amount), treasury: Number(row?.treasury) });
    }
    if (r.error.message.includes('version_conflict')) continue;
    if (r.error.message.includes('insufficient_funds')) return json({ error: 'Не хватает денег в казне' }, 409);
    console.error('[world/action]', r.error.message);
    return json({ error: 'Не удалось сохранить правку' }, 500);
  }
  return json({ error: 'Мир как раз меняется — попробуйте ещё раз' }, 409);
}
