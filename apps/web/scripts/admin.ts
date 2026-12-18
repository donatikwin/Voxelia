/**
 * Управление админами редактора (секретный ключ из .env.local, только с этого компьютера):
 *   pnpm admin list               — пользователи Auth и кто из них админ
 *   pnpm admin add <почта>        — дать права админа (пользователь уже создан в Supabase → Authentication → Users)
 *   pnpm admin remove <почта>     — забрать права
 *   pnpm admin reset-2fa <почта>  — сбросить привязку приложения-аутентификатора (телефон потерян)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const env: Record<string, string> = {};
for (const line of readFileSync(resolve(__dirname, '../.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

async function findUser(email: string) {
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const u = data.users.find((x) => x.email?.toLowerCase() === email.toLowerCase());
  if (!u) throw new Error(`Нет пользователя ${email}. Создайте его: Supabase → Authentication → Users → Add user.`);
  return u;
}

async function main() {
  const [cmd, email] = process.argv.slice(2);
  if (cmd === 'list') {
    const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    const admins = new Set(((await db.from('admins').select('user_id')).data ?? []).map((a) => a.user_id));
    for (const u of data.users)
      console.log(`${admins.has(u.id) ? 'АДМИН' : '     '}  ${u.email}  2FA: ${(u.factors ?? []).some((f) => f.status === 'verified') ? 'да' : 'нет'}`);
    if (!data.users.length) console.log('Пользователей нет.');
    return;
  }
  if (!email) throw new Error('Укажите почту: pnpm admin add you@example.com');
  const u = await findUser(email);
  if (cmd === 'add') {
    const r = await db.from('admins').upsert({ user_id: u.id });
    if (r.error) throw r.error;
    console.log(`✓ ${email} — админ. Первый вход в /editor попросит привязать приложение-аутентификатор.`);
  } else if (cmd === 'remove') {
    const r = await db.from('admins').delete().eq('user_id', u.id);
    if (r.error) throw r.error;
    console.log(`✓ ${email} больше не админ.`);
  } else if (cmd === 'reset-2fa') {
    for (const f of u.factors ?? []) {
      const r = await db.auth.admin.mfa.deleteFactor({ userId: u.id, id: f.id });
      if (r.error) throw r.error;
    }
    console.log(`✓ 2FA сброшена у ${email}. При следующем входе — новый QR-код.`);
  } else throw new Error(`Неизвестная команда: ${cmd}`);
}

main().catch((e) => { console.error('⛔', e.message ?? e); process.exit(1); });
