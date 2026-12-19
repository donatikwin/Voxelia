'use client';

import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function InstallAppButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    if (!window.isSecureContext) return;
    const standalone = window.matchMedia('(display-mode: standalone)');
    const iosNavigator = navigator as Navigator & { standalone?: boolean };
    const syncDisplayMode = () => setInstalled(standalone.matches || iosNavigator.standalone === true);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };

    syncDisplayMode();
    setIos(/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    standalone.addEventListener('change', syncDisplayMode);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      standalone.removeEventListener('change', syncDisplayMode);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed || (!prompt && !ios && !showHint)) return null;

  async function install() {
    if (!prompt) {
      setShowHint((visible) => !visible);
      return;
    }
    setPrompt(null);
    try {
      const result = await prompt.prompt();
      if (result.outcome === 'accepted') setInstalled(true);
    } catch {
      setShowHint(true);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn"
        aria-label="Установить Voxelia"
        title="Установить Voxelia"
        aria-expanded={prompt ? undefined : showHint}
        onClick={install}
      >↓</button>
      {showHint && (
        <div className="install-hint" role="status">
          {ios ? 'В Safari откройте «Поделиться», выберите «На экран “Домой”» и нажмите «Добавить».' : 'Откройте меню браузера и выберите «Установить Voxelia».'}
        </div>
      )}
    </>
  );
}
