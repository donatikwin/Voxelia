'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { authHeader, supabaseBrowser } from '@/lib/supabaseBrowser';
import type { AdminCheck } from '@/server/supabaseAdmin';

/**
 * Вход в редактор: почта + пароль (Supabase Auth), затем код из приложения-аутентификатора (TOTP, 2FA).
 * Первый вход — привязка приложения по QR-коду. После входа — переход в /editor; страницу редактора
 * сервер отдаёт только админу с подтверждённым кодом входом и проверяет то же на каждой правке.
 */

type Step =
  | { s: 'loading' }
  | { s: 'off' }
  | { s: 'login' }
  | { s: 'enroll'; factorId: string; qr: string; secret: string }
  | { s: 'verify'; factorId: string }
  | { s: 'denied' }
  | { s: 'ok' };

const RU: [RegExp, string][] = [
  [/invalid login credentials/i, 'Неверная почта или пароль'],
  [/invalid totp code|invalid mfa|code.*(invalid|expired)/i, 'Неверный или устаревший код'],
  [/rate limit|too many/i, 'Слишком много попыток — подождите минуту'],
  [/email not confirmed/i, 'Почта не подтверждена'],
];
const ru = (m: string) => RU.find(([r]) => r.test(m))?.[1] ?? m;

export default function AdminLogin() {
  const [step, setStep] = useState<Step>({ s: 'loading' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /** Решить, какой шаг показать, по текущей сессии. */
  const route = useCallback(async () => {
    const db = supabaseBrowser();
    if (!db) { setStep({ s: 'off' }); return; }
    const { data: { session } } = await db.auth.getSession();
    if (!session) { setStep({ s: 'login' }); return; }
    const aal = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.error) { setError(ru(aal.error.message)); setStep({ s: 'login' }); return; }
    if (aal.data.currentLevel !== 'aal2') {
      const f = await db.auth.mfa.listFactors();
      const totp = f.data?.totp.find((x) => x.status === 'verified');
      if (totp) { setStep({ s: 'verify', factorId: totp.id }); return; }
      // приложение ещё не привязано: убрать недоделанные попытки и начать привязку
      for (const x of f.data?.all ?? []) if (x.status !== 'verified') await db.auth.mfa.unenroll({ factorId: x.id });
      const e = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Voxelia', issuer: 'Voxelia' });
      if (e.error) { setError(ru(e.error.message)); setStep({ s: 'login' }); return; }
      setStep({ s: 'enroll', factorId: e.data.id, qr: e.data.totp.qr_code, secret: e.data.totp.secret });
      return;
    }
    // Переходить в /editor только если пустит сервер: у него те же правила, что у страницы редактора
    // (в т.ч. «код вводился не позже ADMIN_SESSION_HOURS назад»). Иначе /login ↔ /editor зацикливаются.
    let check: AdminCheck;
    try {
      const r = await fetch('/api/admin/check', { headers: await authHeader(), cache: 'no-store' });
      check = await r.json();
    } catch {
      setError('Сервер не отвечает — обновите страницу'); setStep({ s: 'login' }); return;
    }
    if (check.ok) { setStep({ s: 'ok' }); location.replace('/editor'); return; }
    setError(check.error);
    if (check.code === 'forbidden') { setStep({ s: 'denied' }); return; }
    if (check.code === 'need_totp' || check.code === 'stale_totp') {
      const f = await db.auth.mfa.listFactors();
      const totp = f.data?.totp.find((x) => x.status === 'verified');
      if (totp) { setStep({ s: 'verify', factorId: totp.id }); return; }
    }
    // сессия недействительна (отозвана, испорчена) — забыть её локально и войти заново
    await db.auth.signOut({ scope: 'local' });
    setStep({ s: 'login' });
  }, []);

  useEffect(() => { void route(); }, [route]);

  const run = async (f: () => Promise<string | null>) => {
    setBusy(true); setError('');
    try {
      const err = await f();
      if (err) setError(ru(err)); else await route();
    } finally { setBusy(false); }
  };

  const signIn = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    void run(async () => {
      const r = await supabaseBrowser()!.auth.signInWithPassword({ email: String(fd.get('email')), password: String(fd.get('password')) });
      return r.error?.message ?? null;
    });
  };

  const verify = (factorId: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code')).replace(/\s/g, '');
    void run(async () => {
      const r = await supabaseBrowser()!.auth.mfa.challengeAndVerify({ factorId, code });
      return r.error?.message ?? null;
    });
  };

  const signOut = () => void run(async () => {
    await supabaseBrowser()!.auth.signOut();
    return null;
  });

  return (
    <div className="gate">
      <div className="gate-card">
        <h1>Voxelia • Редактор</h1>
        {(step.s === 'loading' || step.s === 'ok') && <p>{step.s === 'ok' ? 'Открываю редактор…' : 'Проверяю вход…'}</p>}
        {step.s === 'off' && <p>База не настроена: нет ключей Supabase в .env.local.</p>}

        {step.s === 'login' && (
          <form onSubmit={signIn}>
            <label>Почта<input name="email" type="email" autoComplete="username" required autoFocus /></label>
            <label>Пароль<input name="password" type="password" autoComplete="current-password" required /></label>
            <button disabled={busy}>Войти</button>
          </form>
        )}

        {step.s === 'enroll' && (
          <form onSubmit={verify(step.factorId)}>
            <p>Первый вход: привяжите приложение-аутентификатор (Google Authenticator, Яндекс Ключ, 1Password…). Отсканируйте QR-код:</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="qr" src={step.qr} alt="QR-код для приложения-аутентификатора" />
            <p className="small">Или введите ключ вручную: <code>{step.secret}</code></p>
            <CodeInput />
            <button disabled={busy}>Привязать и войти</button>
          </form>
        )}

        {step.s === 'verify' && (
          <form onSubmit={verify(step.factorId)}>
            <p>Введите 6-значный код из приложения-аутентификатора.</p>
            <CodeInput />
            <button disabled={busy}>Подтвердить</button>
          </form>
        )}

        {step.s === 'denied' && <p>У этой учётной записи нет прав админа.</p>}

        {error && <p className="gate-error">⛔ {error}</p>}
        {(step.s === 'enroll' || step.s === 'verify' || step.s === 'denied') && (
          <button className="link" onClick={signOut} disabled={busy}>Выйти</button>
        )}
      </div>
    </div>
  );
}

function CodeInput() {
  return (
    <label>Код
      <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus />
    </label>
  );
}
