'use client';

import { useEffect, useRef, useState } from 'react';
import type { Engine, EngineOptions, HoverInfo, Stats } from '@/engine/engine';
import DebugPanel, { infoText, viewText } from './DebugPanel';

const DEFAULT_OPTIONS: EngineOptions = {
  seed: 'voxelia',
  season: 'summer',
  grid: false,
  chunkBorders: false,
  timeScale: 1,
  buildMode: null,
  tool: null,
  timeOfDay: null,
  timelapse: 0,
};

/**
 * view   — главная: город только для просмотра (клик по клетке — карточка с информацией);
 * editor — редактор: все инструменты стройки и отладки. Позже — только после входа админа.
 */
export default function GameView({ mode = 'view' }: { mode?: 'view' | 'editor' }) {
  const editor = mode === 'editor';
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [opts, setOpts] = useState<EngineOptions>(DEFAULT_OPTIONS);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [selected, setSelected] = useState<HoverInfo | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [ready, setReady] = useState(false);
  /** Режим съёмки (редактор): весь интерфейс скрыт, на экране только город. */
  const [filming, setFilming] = useState(false);
  // телефон: панель отладки свёрнута, выбор клетки — карточкой снизу
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 500px)');
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    let disposed = false;
    let engine: Engine | null = null;
    (async () => {
      // pixi.js работает только в браузере — грузим движок динамически
      const { Engine } = await import('@/engine/engine');
      if (disposed) return;
      engine = new Engine(DEFAULT_OPTIONS);
      engine.onHover = setHover;
      engine.onStats = setStats;
      engine.onSelect = setSelected;
      await engine.init(hostRef.current!);
      if (disposed) { engine.destroy(); return; }
      engineRef.current = engine;
      setReady(true);
      (window as unknown as { voxelia: Engine }).voxelia = engine; // для отладки из консоли
    })();
    return () => {
      disposed = true;
      engine?.destroy();
      engineRef.current = null;
    };
  }, []);

  // В разработке: при пересборке спрайтов (pnpm sprites:watch / persona:add) движок сам перечитывает их —
  // без перезагрузки страницы и без кнопки.
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development' || !ready) return;
    let last = '';
    const id = setInterval(async () => {
      try {
        const parts = await Promise.all(['atlas-summer.json', 'atlas-winter.json', 'personas.json'].map((f) =>
          fetch(`/sprites/${f}`, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : ''))));
        const sig = parts.map((t) => t.length + ':' + (t.match(/"version":\s*"([^"]+)"/)?.[1] ?? t.slice(0, 64))).join('|');
        if (last && sig !== last) engineRef.current?.reloadSprites();
        last = sig;
      } catch { /* сервер перезапускается */ }
    }, 1500);
    return () => clearInterval(id);
  }, [ready]);

  const update = (patch: Partial<EngineOptions>) => {
    setOpts((o) => ({ ...o, ...patch }));
    engineRef.current?.setOptions(patch);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || !editor) return;
      if (filming) { if (e.key === 'Escape' || e.key === 'h' || e.key === 'р') setFilming(false); return; }
      if (e.key === 'h' || e.key === 'р') { setFilming(true); return; }
      if (e.key === 'Escape' && !engineRef.current?.cancelRoad()) update({ buildMode: null, tool: null });
      if (e.key === 'g') update({ grid: !opts.grid });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <>
      <div ref={hostRef} className="game" />
      {!ready && <div className="loading">Строим мир…</div>}
      {filming && <button className="btn film-exit" aria-label="Показать интерфейс" onClick={() => setFilming(false)}>👁</button>}
      {!filming && <>
      {stats && (
        <div className="hud">
          <div className="hud-card"><small>Дома</small><b>{stats.houses}</b></div>
          <div className="hud-card"><small>Жильцы</small><b>{stats.citizens}</b></div>
          <div className="hud-card"><small>Казна</small><b>{stats.treasury.toLocaleString('ru-RU')}</b></div>
          <div className="hud-card"><small>Время</small><b>{stats.clock}</b></div>
        </div>
      )}
      {ready && (
        <div className="zoom">
          <button className="btn" aria-label="Приблизить" disabled={!!stats && stats.zoom >= 4} onClick={() => engineRef.current?.zoomStep(1)}>+</button>
          <div className="level">×{stats?.zoom === undefined ? '' : +stats.zoom.toFixed(2)}</div>
          <button className="btn" aria-label="Отдалить" disabled={!!stats && stats.zoom <= 0.5} onClick={() => engineRef.current?.zoomStep(-1)}>−</button>
          <button className="btn" aria-label="К дому" onClick={() => engineRef.current?.centerOnSpawn()}>⌂</button>
        </div>
      )}
      {!editor && selected && (
        <div className="pick view">
          {viewText(selected)}
          <button className="btn close" aria-label="Закрыть" onClick={() => { engineRef.current?.clearSelection(); setSelected(null); }}>✕</button>
        </div>
      )}
      {editor && mobile && (hover ?? selected) && (
        <div className="pick">
          {infoText(hover ?? selected, opts.buildMode)}
          {(opts.buildMode || opts.tool) && !(hover ?? selected)?.placeError && <><br /><b>Тапните ещё раз, чтобы {opts.buildMode ? 'построить' : 'применить'}</b></>}
          <button className="btn close" aria-label="Закрыть" onClick={() => { engineRef.current?.clearSelection(); setSelected(null); setHover(null); if (opts.buildMode || opts.tool) update({ buildMode: null, tool: null }); }}>✕</button>
        </div>
      )}
      {ready && editor && <DebugPanel
        defaultOpen={!mobile}
        opts={opts}
        stats={stats}
        hover={hover ?? selected}
        onChange={update}
        onAddCitizen={(id?: string) => engineRef.current?.addCitizen(id)}
        onAddFunds={() => engineRef.current?.addFunds(50_000)}
        onHome={() => engineRef.current?.centerOnSpawn()}
        onReloadSprites={() => engineRef.current?.reloadSprites()}
        onFilm={() => setFilming(true)}
      />}
      </>}
    </>
  );
}
