'use client';

import { useEffect, useRef, useState } from 'react';
import { drawScene, makeScene, SCENE_H } from './loadingScene';

const TIPS = [
  'Чистим снег с крыш…',
  'Растапливаем печки…',
  'Зажигаем фонари…',
  'Посыпаем дороги песком…',
  'Будим жителей…',
  'Строим мир…',
];

/** Заставка, пока грузятся спрайты и мир: зимний пиксельный город ночью. После загрузки плавно гаснет. */
export default function LoadingScreen({ done }: { done: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gone, setGone] = useState(false);
  const [tip, setTip] = useState(0);

  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setGone(true), 700);
    return () => clearTimeout(id);
  }, [done]);

  useEffect(() => {
    if (gone) return;
    const id = setInterval(() => setTip((i) => (i + 1) % TIPS.length), 1800);
    return () => clearInterval(id);
  }, [gone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (gone || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let scene = makeScene(1), img = ctx.createImageData(1, SCENE_H);
    const fit = () => {
      const w = Math.max(48, Math.min(420, Math.ceil((SCENE_H * innerWidth) / Math.max(1, innerHeight))));
      canvas.width = w; canvas.height = SCENE_H;
      scene = makeScene(w);
      img = ctx.createImageData(w, SCENE_H);
    };
    fit();
    const t0 = performance.now();
    let raf = 0, last = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return; // ~30 кадров в секунду хватает пиксель-арту
      last = now;
      drawScene(scene, img.data, (now - t0) / 1000);
      ctx.putImageData(img, 0, 0);
    };
    if (still) { drawScene(scene, img.data, 3); ctx.putImageData(img, 0, 0); }
    else raf = requestAnimationFrame(frame);
    const onResize = () => { fit(); if (still) { drawScene(scene, img.data, 3); ctx.putImageData(img, 0, 0); } };
    window.addEventListener('resize', onResize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };
  }, [gone]);

  if (gone) return null;
  return (
    <div className={`loading${done ? ' loading-out' : ''}`} role="status" aria-live="polite">
      <canvas ref={canvasRef} className="loading-scene" aria-hidden />
      <div className="loading-card">
        <h1 className="loading-title">VOXELIA</h1>
        <p className="loading-sub">город, который строят подписчики</p>
        <div className="loading-bar" aria-hidden>
          {Array.from({ length: 12 }, (_, i) => <span key={i} style={{ animationDelay: `${i * 0.12}s` }} />)}
        </div>
        <p className="loading-tip">{TIPS[tip]}</p>
      </div>
    </div>
  );
}
