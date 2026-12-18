/**
 * Проверки безопасности (pnpm security:test, при запущенном pnpm dev):
 * 1) логика допуска админа на подменённых ответах Auth; 2) атаки на базу напрямую публичным ключом;
 * 3) атаки на /api/world/action; 4) утечка секретного ключа в собранные файлы сайта.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { checkAdminToken } from '../src/server/supabaseAdmin';

const env: Record<string, string> = {};
for (const line of readFileSync(resolve(__dirname, '../.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const SITE = process.env.SITE ?? 'http://localhost:3000';
let fails = 0;
const ok = (cond: boolean, name: string, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✓' : '✗ ПРОВАЛ'}  ${name}${extra ? ` (${extra})` : ''}`); };

/** Подменённый клиент: что вернут getClaims/getUser/admins. */
function fake(o: { claims?: Record<string, unknown> | null; userId?: string | null; admin?: boolean; userError?: boolean }): SupabaseClient {
  return {
    auth: {
      getClaims: async () => (o.claims ? { data: { claims: o.claims }, error: null } : { data: null, error: new Error('bad jwt') }),
      getUser: async () => (o.userError ? { data: { user: null }, error: new Error('session_not_found') } : { data: { user: o.userId ? { id: o.userId } : null }, error: null }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: o.admin ? { user_id: 'u1' } : null, error: null }) }) }) }),
  } as unknown as SupabaseClient;
}

async function logic() {
  console.log('\n— Допуск админа (логика сервера)');
  const now = Math.floor(Date.now() / 1000);
  const good = { sub: 'u1', aal: 'aal2', amr: [{ method: 'password', timestamp: now - 60 }, { method: 'totp', timestamp: now - 30 }] };
  const t = async (name: string, f: Parameters<typeof fake>[0], want: number | 'ok') => {
    const r = await checkAdminToken('tok', fake(f));
    ok(want === 'ok' ? r.ok : !r.ok && r.status === want, name, r.ok ? 'пустили' : `${r.status} ${r.error}`);
  };
  ok(!(await checkAdminToken(null, fake({}))).ok, 'без токена — отказ');
  await t('поддельный токен — отказ', { claims: null }, 401);
  await t('сессия отозвана (выход) — отказ', { claims: good, userError: true }, 401);
  await t('только пароль, без кода (aal1) — отказ', { claims: { ...good, aal: 'aal1', amr: [good.amr[0]] }, userId: 'u1', admin: true }, 401);
  await t('код вводился > 12 ч назад — отказ', { claims: { ...good, amr: [{ method: 'totp', timestamp: now - 13 * 3600 }] }, userId: 'u1', admin: true }, 401);
  await t('токен одного, пользователь другой — отказ', { claims: good, userId: 'u2', admin: true }, 401);
  await t('вошёл с кодом, но не админ — отказ', { claims: good, userId: 'u1', admin: false }, 403);
  await t('админ с кодом — пускаем', { claims: good, userId: 'u1', admin: true }, 'ok');
}

async function database() {
  console.log('\n— База напрямую, публичным ключом (как любой посетитель)');
  const anon = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const denied = (r: { error: unknown; data?: unknown; count?: number | null }) => !!r.error || (Array.isArray(r.data) && r.data.length === 0);
  ok((await anon.from('world').select('seed')).data?.length === 1, 'чтение города разрешено');
  ok(!!(await anon.from('buildings').insert({ id: 'hack', type: 'cottage', x: 0, y: 0 })).error, 'вставить здание — запрещено');
  ok(!!(await anon.from('tile_edits').insert({ x: 0, y: 0, layer: 'road' })).error, 'вставить дорогу — запрещено');
  ok(denied(await anon.from('world').update({ treasury: 999999999 }).eq('id', 1).select()), 'изменить казну — запрещено');
  ok(denied(await anon.from('buildings').delete().neq('id', '').select()), 'удалить здания — запрещено');
  ok(!!(await anon.rpc('treasury_change', { p_amount: 1000000, p_reason: 'hack' })).error, 'вызвать treasury_change — запрещено');
  ok(!!(await anon.rpc('apply_world_edit', { p_expected_version: 0, p_amount: 1, p_reason: 'x', p_ref: null, p_actor: null })).error, 'вызвать apply_world_edit — запрещено');
  ok(!!(await anon.rpc('rls_auto_enable')).error, 'вызвать rls_auto_enable — запрещено');
  ok(denied(await anon.from('admins').select('user_id')), 'список админов скрыт');
  ok(!!(await anon.from('citizens').select('telegram_id')).error, 'telegram_id жителей скрыт');
  ok(!!(await anon.from('treasury_log').select('actor')).error, 'кто тратил деньги (actor) скрыт');
  const log = await anon.from('treasury_log').select('ref');
  ok(!JSON.stringify(log.data ?? []).match(/[0-9a-f]{8}-[0-9a-f]{4}-/), 'в публичном журнале казны нет id пользователей');
  const signup = await anon.auth.signUp({ email: `probe-${Date.now()}@example.com`, password: 'Probe-' + Date.now() + '-x!' });
  ok(!!signup.error, 'регистрация посторонних закрыта', signup.error?.message);
}

async function api() {
  console.log(`\n— Атаки на ${SITE}/api/world/action`);
  const post = (headers: Record<string, string>, body: string) =>
    fetch(`${SITE}/api/world/action`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
  const action = JSON.stringify({ action: { type: 'lamp', x: 0, y: 0 } });
  ok((await post({}, action)).status === 401, 'без входа — 401');
  ok((await post({ authorization: 'Bearer abc.def.ghi' }, action)).status === 401, 'поддельный токен — 401');
  const forged = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ sub: '00000000-0000-0000-0000-000000000000', aal: 'aal2', role: 'authenticated', exp: 9999999999 })).toString('base64url'), 'AAAA'].join('.');
  ok((await post({ authorization: `Bearer ${forged}` }, action)).status === 401, 'самодельный токен «aal2» без подписи — 401');
  ok((await post({ authorization: `Bearer ${env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}` }, action)).status === 401, 'публичный ключ вместо входа — 401');
  ok((await post({ origin: 'https://evil.example' }, action)).status === 403, 'запрос с чужого сайта — 403');
  const ed = await fetch(`${SITE}/editor`, { redirect: 'manual' });
  ok(ed.status >= 300 && ed.status < 400 && (ed.headers.get('location') ?? '').includes('/login'), '/editor без входа — перенаправление на /login', `${ed.status}`);
  const html = await (await fetch(`${SITE}/login`)).text();
  ok(!html.includes(env.SUPABASE_SECRET_KEY), 'на странице входа нет секретного ключа');
  const h = (await fetch(`${SITE}/`)).headers;
  ok((h.get('content-security-policy') ?? '').includes("frame-ancestors 'none'") && h.get('x-frame-options') === 'DENY', 'защита от встраивания в чужую рамку');
}

function bundle() {
  console.log('\n— Собранный сайт (.next)');
  const dir = resolve(__dirname, '../.next/static');
  if (!existsSync(dir)) { console.log('  (нет сборки — пропуск; запустите pnpm build)'); return; }
  const secret = env.SUPABASE_SECRET_KEY, pwd = env.SUPABASE_DB_URL ? new URL(env.SUPABASE_DB_URL).password : '';
  let found = '';
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else { const s = readFileSync(p, 'utf8'); if (s.includes(secret) || (pwd && s.includes(pwd))) found = p; } } };
  walk(dir);
  ok(!found, 'секретный ключ и пароль базы не попали в файлы для браузера', found);
}

(async () => {
  await logic();
  await database();
  try { await api(); } catch (e) { fails++; console.log(`✗ сайт недоступен (${SITE}): ${(e as Error).message}`); }
  bundle();
  console.log(fails ? `\n✗ Провалов: ${fails}` : '\n✓ Все проверки пройдены');
  process.exit(fails ? 1 : 0);
})();
