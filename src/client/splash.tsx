import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InitResponse } from '../shared/api';
import { generateDailyChamber, getUtcDateKey } from '../shared/prismEngine';

function getDevvitUsername(): string | undefined {
  try {
    return context.username;
  } catch {
    return undefined;
  }
}

export const Splash = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [initData, setInitData] = useState<InitResponse | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/init')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: InitResponse | null) => {
        if (active && data?.type === 'init') {
          setInitData(data);
        }
      })
      .catch(() => {
        // Local static preview fallback
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let t = 0;

    const render = () => {
      t += 0.02;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(110, 231, 255, 0.05)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 36) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const cx = w * 0.5;
      const cy = h * 0.44;
      const pulse = 1 + Math.sin(t * 2.2) * 0.08;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Incoming white beam -> refracted Gold, Cyan, Magenta beams
      const drawBeam = (x1: number, y1: number, x2: number, y2: number, color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 6 * pulse;
        ctx.shadowColor = color;
        ctx.shadowBlur = 22;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };

      drawBeam(0, cy, cx, cy, 'rgba(240, 246, 255, 0.85)');
      drawBeam(cx, cy, w, cy - 110 + Math.sin(t) * 14, 'rgba(255, 200, 61, 0.95)');
      drawBeam(cx, cy, w, cy + 8 + Math.cos(t * 0.8) * 10, 'rgba(34, 211, 238, 0.95)');
      drawBeam(cx, cy, w, cy + 122 - Math.sin(t * 1.1) * 14, 'rgba(244, 63, 214, 0.9)');

      // Central rotating diamond prism
      ctx.translate(cx, cy);
      ctx.rotate(Math.sin(t * 0.4) * 0.08);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(34, 0);
      ctx.lineTo(0, 34);
      ctx.lineTo(-34, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const fallbackChamber = generateDailyChamber(getUtcDateKey());
  const chamber = initData?.chamber ?? fallbackChamber;
  const username = initData?.username ?? getDevvitUsername() ?? 'Redditor';
  const streak = initData?.streak ?? 0;
  const solversToday = initData?.totalSolversToday ?? 0;
  const solvedToday = Boolean(initData?.savedRun);

  return (
    <div className="relative flex flex-col items-center justify-center min-h-screen w-full overflow-hidden bg-[#0B0D1A] p-4 select-none">
      <canvas
        ref={canvasRef}
        width={760}
        height={420}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none opacity-85"
      />

      <div className="glass-card relative z-10 w-full max-w-md rounded-2xl p-6 text-center flex flex-col items-center gap-3.5">
        <div className="flex items-center gap-2 text-xs font-bold tracking-widest uppercase text-cyan-300">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
          Daily Chamber #{chamber.chamberNumber} • {chamber.dateKey}
        </div>

        <h1 className="text-4xl font-black tracking-tight bg-gradient-to-r from-amber-300 via-white to-cyan-300 bg-clip-text text-transparent">
          PRISMFLOW
        </h1>

        <p className="text-sm text-slate-300 max-w-xs leading-snug">
          <span className="font-semibold text-white">{chamber.title}</span> — Sculpt white light through
          mirrors, splitters &amp; filters to ignite all crystals in <span className="text-amber-300 font-semibold">Par {chamber.par}</span>.
        </p>

        <div className="flex flex-wrap justify-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-full bg-slate-900/80 border border-slate-700 text-slate-200">
            👤 u/{username}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 font-semibold">
            🔥 {streak} Day Streak
          </span>
          <span className="px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-200 font-semibold">
            💎 {solversToday} Solved Today
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            try {
              requestExpandedMode(e.nativeEvent, 'game');
            } catch {
              window.location.href = '/game.html';
            }
          }}
          className="glow-btn w-full py-3 px-6 rounded-xl font-extrabold text-base cursor-pointer mt-1"
        >
          {solvedToday ? "View Today's Score / Replay →" : "Play Today's Chamber →"}
        </button>

        <div className="text-[11px] text-slate-400">
          1-Tap Mirrors • Chromatic Splitters • Subreddit Leaderboard
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
