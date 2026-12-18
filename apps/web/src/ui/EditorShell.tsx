'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabaseBrowser';
import GameView from './GameView';

/** Редактор (страница уже проверена сервером) + кнопка выхода: сессия отзывается везде. */
export default function EditorShell() {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    await supabaseBrowser()?.auth.signOut();
    location.replace('/login');
  };
  return (
    <>
      <GameView mode="editor" />
      <button className="signout" onClick={signOut} disabled={busy} title="Выйти из редактора">⏻</button>
    </>
  );
}
