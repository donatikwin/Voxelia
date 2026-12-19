'use client';

import { useState, type FormEvent } from 'react';
import { BUILDING_TYPES, type BuildingTypeId } from '@voxelia/world';
import type { EngineOptions, HoverInfo, Stats } from '@/engine/engine';
import { TOOL_LABEL, type Tool } from '@/engine/tools';

interface Props {
  opts: EngineOptions;
  stats: Stats | null;
  hover: HoverInfo | null;
  onChange: (p: Partial<EngineOptions>) => void;
  onAddCitizen: (personaId?: string) => void;
  /** Добавить (n > 0) или убрать (n < 0) монеты. Возвращает текст ошибки или null. */
  onFunds: (n: number) => Promise<string | null>;
  onHome: () => void;
  onReloadSprites: () => void;
  /** Режим съёмки: спрятать весь интерфейс. */
  onFilm: () => void;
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
    hover.placeError ? `⛔ ${hover.placeError}` : hover.action ? `✅ ${hover.action}` : buildMode ? '✅ Можно строить' : '',
  ].filter(Boolean).join('\n');
}

const GROUND_RU: Record<string, string> = { grass: 'Трава', dirt: 'Земля', sand: 'Песок', water: 'Вода' };

/** Текст карточки на главной (просмотр): без координат и отладочных подробностей. */
export function viewText(hover: HoverInfo | null) {
  if (!hover) return '';
  if (hover.building) {
    const b = hover.building;
    return `🏠 ${b.name}\n${b.progress < 1 ? `Строится: ${b.stage}, ${Math.floor(b.progress * 100)}%` : b.stage}`;
  }
  if (hover.citizen) return `🙂 ${hover.citizen}`;
  const [g, ...rest] = hover.ground.split(' ');
  const extra = rest.join(' ').replace('(расчищено)', '').trim();
  return [`${GROUND_RU[g] ?? g}${extra ? ' ' + extra : ''}`, hover.tree ? `Дерево: ${hover.tree}` : '', hover.path ? 'Тропинка' : '']
    .filter(Boolean).join('\n');
}

export default function DebugPanel({ opts, stats, hover, onChange, onAddCitizen, onFunds, onHome, onReloadSprites, onFilm, defaultOpen }: Props) {
  const [seed, setSeed] = useState(opts.seed);
  const [open, setOpen] = useState(defaultOpen);
  /** Поле ввода суммы: добавить или убрать монеты. */
  const [funds, setFunds] = useState<{ sign: 1 | -1; value: string; error: string; busy: boolean } | null>(null);

  const submitFunds = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!funds || funds.busy) return;
    const n = Number(funds.value.replace(/[\s_]/g, ''));
    if (!Number.isSafeInteger(n) || n <= 0) { setFunds({ ...funds, error: 'Введите целое число больше нуля' }); return; }
    if (n > 1_000_000_000) { setFunds({ ...funds, error: 'Не больше 1 000 000 000 за раз' }); return; }
    if (funds.sign < 0 && stats && n > stats.treasury) { setFunds({ ...funds, error: `В казне только ${stats.treasury.toLocaleString('ru-RU')}` }); return; }
    setFunds({ ...funds, busy: true, error: '' });
    const err = await onFunds(funds.sign * n);
    setFunds(err ? { ...funds, busy: false, error: err } : null);
  };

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

      <label className="time">
        Время суток: <b>{stats?.clock}</b>{opts.timeOfDay === null && !opts.timelapse ? ' (официальное, UTC+5)' : ` · официальное ${stats?.realClock ?? ''}`}
        <input type="range" min={0} max={1439} step={1}
          value={Math.round((opts.timelapse ? stats?.hour ?? 12 : opts.timeOfDay ?? stats?.hour ?? 12) * 60) % 1440}
          onChange={(e) => onChange({ timeOfDay: Number(e.target.value) / 60 })} />
      </label>
      <div className="row">
        <select value={opts.timelapse} onChange={(e) => onChange({ timelapse: Number(e.target.value) })} title="Таймлапс: только свет, стройка и симуляция идут как обычно">
          <option value={0}>Таймлапс: выкл</option>
          <option value={60}>Сутки за 24 мин</option>
          <option value={360}>Сутки за 4 мин</option>
          <option value={1440}>Сутки за 1 мин</option>
        </select>
        {(opts.timeOfDay !== null || opts.timelapse > 0) && <button onClick={() => onChange({ timeOfDay: null, timelapse: 0 })}>⟲ Реальное время</button>}
        <button onClick={onFilm} title="Скрыть интерфейс для съёмки (H или Esc — вернуть)">🎬 Съёмка</button>
      </div>

      <label>
        Стройка
        <select value={opts.timeScale} onChange={(e) => onChange({ timeScale: Number(e.target.value) })}>
          <option value={1}>×1 (реальное)</option>
          <option value={60}>×60</option>
          <option value={3600}>×3600 (час = сек)</option>
        </select>
      </label>

      <div className="row">
        {(Object.keys(BUILDING_TYPES) as BuildingTypeId[]).map((id) => (
          <button key={id} className={opts.buildMode === id ? 'on' : ''}
            onClick={() => onChange({ buildMode: opts.buildMode === id ? null : id, tool: null })}>
            🏗 {BUILDING_TYPES[id].name} ({BUILDING_TYPES[id].cost.toLocaleString('ru-RU')})
          </button>
        ))}
      </div>
      <div className="row">
        {(Object.keys(TOOL_LABEL) as Tool[]).map((t) => (
          <button key={t} className={opts.tool === t ? 'on' : ''}
            onClick={() => onChange({ tool: opts.tool === t ? null : t, buildMode: null })}>
            {TOOL_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="row">
        <button onClick={() => onAddCitizen()}>+ Житель</button>
        {stats?.personas.map((p) => (
          <button key={p.id} onClick={() => onAddCitizen(p.id)}>+ {p.name}</button>
        ))}
      </div>
      <div className="row">
        <span style={{ alignSelf: 'center' }}>Казна: <b>{stats?.treasury.toLocaleString('ru-RU') ?? '…'}</b></span>
        <button className={funds?.sign === 1 ? 'on' : ''} onClick={() => setFunds(funds?.sign === 1 ? null : { sign: 1, value: '', error: '', busy: false })}>+ Добавить</button>
        <button className={funds?.sign === -1 ? 'on' : ''} onClick={() => setFunds(funds?.sign === -1 ? null : { sign: -1, value: '', error: '', busy: false })}>− Убрать</button>
      </div>
      {funds && (
        <form className="funds" onSubmit={submitFunds}>
          <label>
            {funds.sign > 0 ? 'Добавить в казну' : 'Убрать из казны'}
            <input type="text" inputMode="numeric" placeholder="сумма" autoFocus value={funds.value} disabled={funds.busy}
              onChange={(e) => setFunds({ ...funds, value: e.target.value.replace(/[^\d\s_]/g, ''), error: '' })}
              onKeyDown={(e) => { if (e.key === 'Escape') setFunds(null); }} />
            <button disabled={funds.busy || !funds.value.trim()}>{funds.busy ? '…' : 'OK'}</button>
            <button type="button" onClick={() => setFunds(null)} aria-label="Отмена">✕</button>
          </label>
          {funds.error && <div className="funds-error">⛔ {funds.error}</div>}
        </form>
      )}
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
      <div className="hint hint-mouse">Тянуть — двигать карту · колесо — зум · клик — инфо / стройка · Esc — выйти из стройки и инструментов</div>
      <div className="hint hint-touch">Палец — двигать карту · два пальца — зум · двойной тап — ближе · тап — инфо · в стройке: тап — примерить, ещё тап — построить</div>
    </div>
  );
}
