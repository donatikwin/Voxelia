import { NextResponse } from 'next/server';
import { applyAction, createWorld, editsFromSnapshot, parseAction, type EditDiff, type TileLayer } from '@voxelia/world';
import { loadSnapshot } from '@/lib/worldStore';
import { editorAllowed, supabaseAdmin } from '@/server/supabaseAdmin';

export const dynamic = 'force-dynamic';

/**
 * Правка мира из редактора. Сервер — закон: грузит мир из базы, проверяет действие теми же правилами,
 * что и клиент (applyAction из packages/world), списывает деньги атомарно (treasury_change) и сохраняет разницу.
 */
export async function POST(req: Request) {
  if (!editorAllowed()) return NextResponse.json({ error: 'Редактор закрыт' }, { status: 403 });
  let body: { action?: unknown; funds?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Плохой запрос' }, { status: 400 }); }
  const db = supabaseAdmin();

  // пополнение казны (кнопка отладки)
  if (body.funds !== undefined) {
    const n = Number(body.funds);
    if (!Number.isInteger(n) || n <= 0 || n > 1_000_000) return NextResponse.json({ error: 'Плохая сумма' }, { status: 400 });
    const r = await db.rpc('treasury_change', { p_amount: n, p_reason: 'Пополнение из редактора' });
    if (r.error) return NextResponse.json({ error: r.error.message }, { status: 500 });
    return NextResponse.json({ ok: true, treasury: Number(r.data) });
  }

  const action = parseAction(body.action);
  if (!action) return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });

  const snap = await loadSnapshot(db);
  const world = createWorld(snap.seed);
  const edits = editsFromSnapshot(snap);
  const res = applyAction(world, edits, snap.treasury, action, Date.now());
  if (!res.ok) return NextResponse.json({ error: res.reason }, { status: 409 });

  let treasury = snap.treasury;
  if (res.cost > 0) {
    const r = await db.rpc('treasury_change', { p_amount: -res.cost, p_reason: res.label, p_ref: JSON.stringify(action) });
    if (r.error) {
      const poor = r.error.message.includes('insufficient_funds');
      return NextResponse.json({ error: poor ? 'Не хватает денег в казне' : r.error.message }, { status: poor ? 409 : 500 });
    }
    treasury = Number(r.data);
  }
  try {
    await writeDiff(db, res.diff);
  } catch (e) {
    // не сохранилось — возвращаем деньги
    if (res.cost > 0) await db.rpc('treasury_change', { p_amount: res.cost, p_reason: `Возврат: ${res.label}`, p_ref: 'rollback' });
    return NextResponse.json({ error: `Не удалось сохранить: ${(e as Error).message}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, cost: res.cost, treasury });
}

async function writeDiff(db: ReturnType<typeof supabaseAdmin>, d: EditDiff) {
  const check = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };
  if (d.removeBuildings.length) check(await db.from('buildings').delete().in('id', d.removeBuildings));
  if (d.addBuildings.length)
    check(await db.from('buildings').insert(d.addBuildings.map((b) => ({
      id: b.id, type: b.type, x: b.x, y: b.y, started_at: new Date(b.startedAt).toISOString(),
    }))));
  // клетки удаляем пачками по слою: or(and(x.eq.1,y.eq.2),…)
  const byLayer = new Map<TileLayer, { x: number; y: number }[]>();
  for (const t of d.removeTiles) byLayer.set(t.layer, [...(byLayer.get(t.layer) ?? []), t]);
  for (const [layer, list] of byLayer)
    for (let i = 0; i < list.length; i += 100) {
      const or = list.slice(i, i + 100).map((p) => `and(x.eq.${p.x},y.eq.${p.y})`).join(',');
      check(await db.from('tile_edits').delete().eq('layer', layer).or(or));
    }
  for (let i = 0; i < d.addTiles.length; i += 500)
    check(await db.from('tile_edits').upsert(d.addTiles.slice(i, i + 500), { onConflict: 'x,y,layer', ignoreDuplicates: true }));
}
