'use client';

import { useState } from 'react';
import { BUILDING_TYPES, type BuildingTypeId } from '@voxelia/world';
import type { EngineOptions, HoverInfo, Stats } from '@/engine/engine';

interface Props {
  opts: EngineOptions;
  stats: Stats | null;
  hover: HoverInfo | null;
  onChange: (p: Partial<EngineOptions>) => void;
  onAddCitizen: (personaId?: string) => void;
  onAddFunds: () => void;
  onHome: () => void;
  onReloadSprites: () => void;
  /** Открыта ли панель при загрузке (на телефоне — свёрнута). */
  defaultOpen: boolean;
}

/** Текст о клетке — общий для панели отладки и карточки выбора на телефоне. */
export function infoText(hover: HoverInfo | null, buildMode: EngineOptions['buildMode']) {
  if (!hover) return '';
  return [
    `Клетка: ${hover.x}, ${hover.y}  (чанк ${hover.chunk})`,
    `Земля: ${hover.ground}${hover.tree ? `, дерево: ${hover.tree}` : ''}${hover.path ? ', тропинка' : ''}`,
    hover.citizen ?? '',
    hover.building ? `${hover.building.name}: ${hover.building.stage}${hover.building.progress < 1 ? ` ${Math.floor(hover.building.progress * 100)}%` : ''}` : '',
    hover.placeError ? `⛔ ${hover.placeError}` : buildMode ? '✅ Можно строить' : '',
  ].filter(Boolean).join('\n');
}

export default function DebugPanel({ opts, stats, hover, onChange, onAddCitizen, onAddFunds, onHome, onReloadSprites, defaultOpen }: Props) {
  const [seed, setSeed] = useState(opts.seed);
  const [open, setOpen] = useState(defaultOpen);

  if (!open) return <button className="btn debug-toggle" title="Отладка" onClick={() => setOpen(true)}>⚙</button>;

  const info = infoText(hover, opts.buildMode) || 'Наведите на клетку';

  return (
    <div className="debug">
      <h3>
        Voxelia debug <button style={{ float: 'right' }} onClick={() => setOpen(false)}>✕</button>
      </h3>

      <label>
        Сид
        <input type="text" value={seed} onChange={(e) => setSeed(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onChange({ seed })} />
        <button onClick={() => onChange({ seed })}>OK</button>
      </label>
      <div className="row">
        <button onClick={() => { const s = Math.random().toString(36).slice(2, 8); setSeed(s); onChange({ seed: s }); }}>Случайный мир</button>
        <button onClick={onHome}>К дому</button>
      </div>

      <div className="row">
        <button className={opts.season === 'winter' ? 'on' : ''}
          onClick={() => onChange({ season: opts.season === 'winter' ? 'summer' : 'winter' })}>
          {opts.season === 'winter' ? '❄ Зима' : '☀ Лето'}
        </button>
        <button className={opts.grid ? 'on' : ''} onClick={() => onChange({ grid: !opts.grid })}>Сетка (G)</button>
        <button className={opts.chunkBorders ? 'on' : ''} onClick={() => onChange({ chunkBorders: !opts.chunkBorders })}>Чанки</button>
      </div>

      <label>
        Время
        <select value={opts.timeScale} onChange={(e) => onChange({ timeScale: Number(e.target.value) })}>
          <option value={1}>×1 (реальное)</option>
          <option value={60}>×60</option>
          <option value={3600}>×3600 (час = сек)</option>
        </select>
      </label>

      <div className="row">
        {(Object.keys(BUILDING_TYPES) as BuildingTypeId[]).map((id) => (
          <button key={id} className={opts.buildMode === id ? 'on' : ''}
            onClick={() => onChange({ buildMode: opts.buildMode === id ? null : id })}>
            🏗 {BUILDING_TYPES[id].name} ({BUILDING_TYPES[id].cost.toLocaleString('ru-RU')})
          </button>
        ))}
      </div>
      <div className="row">
        <button onClick={() => onAddCitizen()}>+ Житель</button>
        {stats?.personas.map((p) => (
          <button key={p.id} onClick={() => onAddCitizen(p.id)}>+ {p.name}</button>
        ))}
        <button onClick={onAddFunds}>+50 000 в казну</button>
      </div>
      <div className="row">
        <button onClick={onReloadSprites} title="После pnpm sprites (или при запущенном pnpm sprites:watch)">Перечитать спрайты</button>
        {stats && <span style={{ alignSelf: 'center' }}>арт {stats.sprites.art} · заглушки {stats.sprites.placeholder}</span>}
      </div>

      <div className="info hover">{info}</div>
      {stats && (
        <div className="info">
          {`FPS ${stats.fps} · зум ×${stats.zoom} · чанков ${stats.chunks} · деревьев ${stats.trees}`}
        </div>
      )}
      <div className="hint hint-mouse">Тянуть — двигать карту · колесо — зум · клик — инфо / стройка · Esc — выйти из стройки</div>
      <div className="hint hint-touch">Палец — двигать карту · два пальца — зум · двойной тап — ближе · тап — инфо · в стройке: тап — примерить, ещё тап — построить</div>
    </div>
  );
}
