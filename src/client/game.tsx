import './index.css';

import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  CompleteResponse,
  InitResponse,
  LeaderboardEntry,
  ShareResponse
} from '../shared/api';
import {
  addDaysToDateKey,
  buildShareCard,
  cellKey,
  computeScore,
  generateDailyChamber,
  getUtcDateKey,
  traceBeams,
  type BeamColor,
  type Chamber,
  type PieceType,
  type Placement,
  type TraceResult
} from '../shared/prismEngine';
import { prismAudio } from './audio';

const COLOR_HEX: Record<BeamColor, string> = {
  white: '#F8FAFC',
  cyan: '#22D3EE',
  gold: '#FFC83D',
  magenta: '#F43FD6'
};

interface InitialDemoState {
  chamber: Chamber;
  placements: Placement[];
  secondsElapsed: number;
  leaderboard: LeaderboardEntry[];
  victory: CompleteResponse | null;
}

function buildInitialState(todayUtc: string, demoMode: string | null): InitialDemoState {
  const c = generateDailyChamber(todayUtc);
  if (demoMode === 'midgame') {
    return {
      chamber: c,
      placements: c.verifiedSolution.slice(0, Math.max(1, c.verifiedSolution.length - 1)),
      secondsElapsed: 18,
      leaderboard: [],
      victory: null
    };
  }
  if (demoMode === 'victory') {
    const t = traceBeams(c, c.verifiedSolution);
    const { score, tier } = computeScore({
      par: c.par,
      piecesUsed: c.verifiedSolution.length,
      motesCollected: t.collectedMotes.length,
      secondsElapsed: 24,
      hintsUsed: 0
    });
    const shareText = buildShareCard(c, t, {
      score,
      piecesUsed: c.verifiedSolution.length,
      secondsElapsed: 24,
      streak: 5,
      tier
    });
    const sampleLb: LeaderboardEntry[] = [
      { username: 'rizkyrakhman', score, rank: 1 },
      { username: 'optics_wizard', score: Math.max(100, score - 140), rank: 2 },
      { username: 'snoo_photon', score: Math.max(100, score - 290), rank: 3 }
    ];
    return {
      chamber: c,
      placements: c.verifiedSolution,
      secondsElapsed: 24,
      leaderboard: sampleLb,
      victory: {
        score,
        tier,
        rank: 1,
        totalSolvers: 42,
        underParCount: 6,
        streak: 5,
        bestStreak: 5,
        leaderboard: sampleLb,
        shareText
      }
    };
  }
  return {
    chamber: c,
    placements: [],
    secondsElapsed: 0,
    leaderboard: [],
    victory: null
  };
}

export const Game = () => {
  const todayUtc = useMemo(() => getUtcDateKey(), []);
  const demoMode = useMemo(
    () =>
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('demo')
        : null,
    []
  );
  const initialState = useMemo(() => buildInitialState(todayUtc, demoMode), [todayUtc, demoMode]);

  const [initData, setInitData] = useState<InitResponse | null>(null);
  const [mode, setMode] = useState<'daily' | 'practice'>('daily');
  const [practiceOffset, setPracticeOffset] = useState<number>(1);
  const [chamber, setChamber] = useState<Chamber>(initialState.chamber);

  const [placements, setPlacements] = useState<Placement[]>(initialState.placements);
  const [activeTool, setActiveTool] = useState<PieceType>('mirror_slash');
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null);
  const [hintCell, setHintCell] = useState<{ x: number; y: number; type: PieceType } | null>(null);

  const [secondsElapsed, setSecondsElapsed] = useState<number>(initialState.secondsElapsed);
  const [hintsUsed, setHintsUsed] = useState<number>(0);
  const [muted, setMuted] = useState<boolean>(false);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(initialState.leaderboard);
  const [showLeaderboard, setShowLeaderboard] = useState<boolean>(false);
  const [victory, setVictory] = useState<CompleteResponse | null>(initialState.victory);
  const [shareStatus, setShareStatus] = useState<string>('');
  const [copyStatus, setCopyStatus] = useState<string>('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevLitCountRef = useRef<number>(0);
  const shockwavesRef = useRef<Array<{ x: number; y: number; color: string; r: number; alpha: number }>>([]);
  const victorySubmittedRef = useRef<boolean>(Boolean(initialState.victory));

  // Load initial server state (with graceful local fallback outside Reddit)
  useEffect(() => {
    let active = true;
    fetch('/api/init')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: InitResponse | null) => {
        if (!active || !data || data.type !== 'init') return;
        setInitData(data);
        setLeaderboard(data.leaderboard);
        if (!demoMode) {
          setChamber(data.chamber);
          if (data.savedRun) {
            setPlacements(data.savedRun.placements);
            setSecondsElapsed(data.savedRun.secondsElapsed);
            victorySubmittedRef.current = true;
            setVictory({
              score: data.savedRun.score,
              tier: data.savedRun.tier,
              rank: 1,
              totalSolvers: data.totalSolversToday || 1,
              underParCount: data.underParToday || 0,
              streak: data.streak || 1,
              bestStreak: data.bestStreak || 1,
              leaderboard: data.leaderboard,
              shareText: data.savedRun.shareText
            });
          }
        }
      })
      .catch(() => {
        // Standalone local preview mode
      });
    return () => {
      active = false;
    };
  }, [demoMode]);

  const trace = useMemo(() => traceBeams(chamber, placements), [chamber, placements]);

  const splittersUsed = useMemo(
    () => placements.filter((p) => p.type === 'splitter').length,
    [placements]
  );

  // Timer tick while unsolved
  useEffect(() => {
    if (victory || trace.solved) return;
    const id = setInterval(() => setSecondsElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [victory, trace.solved]);

  // Trigger audio + shockwave when new crystals ignite
  useEffect(() => {
    if (trace.litTargets.length > prevLitCountRef.current) {
      prismAudio.playCrystalLit(trace.litTargets.length - 1);
      for (const tk of trace.litTargets) {
        const [tx, ty] = tk.split(',').map(Number);
        const tile = chamber.tiles.find((x) => x.x === tx && x.y === ty);
        shockwavesRef.current.push({
          x: tx ?? 0,
          y: ty ?? 0,
          color: COLOR_HEX[tile?.color ?? 'cyan'],
          r: 8,
          alpha: 0.95
        });
      }
    }
    prevLitCountRef.current = trace.litTargets.length;
  }, [trace.litTargets, chamber.tiles]);

  const submitVictory = useCallback(
    (solvedPlacements: Placement[], solvedTrace: TraceResult) => {
      if (victorySubmittedRef.current) return;
      victorySubmittedRef.current = true;
      prismAudio.playVictoryChord();

      const localCalc = computeScore({
        par: chamber.par,
        piecesUsed: solvedPlacements.length,
        motesCollected: solvedTrace.collectedMotes.length,
        secondsElapsed,
        hintsUsed
      });
      const localShare = buildShareCard(chamber, solvedTrace, {
        score: localCalc.score,
        piecesUsed: solvedPlacements.length,
        secondsElapsed,
        streak: Math.max(1, (initData?.streak ?? 0) + 1),
        tier: localCalc.tier
      });

      const fallbackVictory: CompleteResponse = {
        score: localCalc.score,
        tier: localCalc.tier,
        rank: 1,
        totalSolvers: 1,
        underParCount: 0,
        streak: Math.max(1, initData?.streak ?? 1),
        bestStreak: Math.max(1, initData?.bestStreak ?? 1),
        leaderboard,
        shareText: localShare
      };

      if (mode === 'practice') {
        setVictory(fallbackVictory);
        return;
      }

      fetch('/api/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: chamber.dateKey,
          placements: solvedPlacements,
          secondsElapsed,
          hintsUsed
        })
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: CompleteResponse | null) => {
          if (data && typeof data.score === 'number') {
            setLeaderboard(data.leaderboard);
            setVictory(data);
          } else {
            setVictory(fallbackVictory);
          }
        })
        .catch(() => {
          setVictory(fallbackVictory);
        });
    },
    [chamber, secondsElapsed, hintsUsed, mode, initData, leaderboard]
  );

  // 60fps Canvas Render Loop (Additive Lasers + Flowing Photons + Glowing Crystals)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let time = 0;

    const tileMap = new Map(chamber.tiles.map((t) => [cellKey(t.x, t.y), t]));
    const pieceMap = new Map(placements.map((p) => [cellKey(p.x, p.y), p]));
    const litSet = new Set(trace.litTargets);
    const collectedMotes = new Set(trace.collectedMotes);

    const render = () => {
      time += 0.032;
      const size = canvas.width;
      const pad = 14;
      const gridPx = size - pad * 2;
      const cellPx = gridPx / chamber.gridSize;

      ctx.clearRect(0, 0, size, size);

      for (let y = 0; y < chamber.gridSize; y++) {
        for (let x = 0; x < chamber.gridSize; x++) {
          const cx = pad + x * cellPx;
          const cy = pad + y * cellPx;
          const inset = 3;
          const rx = cx + inset;
          const ry = cy + inset;
          const rw = cellPx - inset * 2;

          const tile = tileMap.get(cellKey(x, y));
          const isHovered = hoverCell?.x === x && hoverCell?.y === y && !tile;

          ctx.fillStyle = tile?.kind === 'wall'
            ? '#1A223D'
            : isHovered
              ? 'rgba(34, 211, 238, 0.14)'
              : '#11162B';
          ctx.strokeStyle = tile?.kind === 'wall'
            ? '#334155'
            : isHovered
              ? '#22D3EE'
              : 'rgba(148, 163, 184, 0.16)';
          ctx.lineWidth = isHovered ? 2 : 1;

          ctx.beginPath();
          ctx.roundRect(rx, ry, rw, rw, 9);
          ctx.fill();
          ctx.stroke();

          if (tile?.kind === 'wall') {
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(rx + 8, ry + 8);
            ctx.lineTo(rx + rw - 8, ry + rw - 8);
            ctx.moveTo(rx + rw - 8, ry + 8);
            ctx.lineTo(rx + 8, ry + rw - 8);
            ctx.stroke();
          }
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const seg of trace.segments) {
        const x1 = pad + (seg.x1 + 0.5) * cellPx;
        const y1 = pad + (seg.y1 + 0.5) * cellPx;
        const x2 = pad + (seg.x2 + 0.5) * cellPx;
        const y2 = pad + (seg.y2 + 0.5) * cellPx;
        const hex = COLOR_HEX[seg.color];

        ctx.strokeStyle = hex;
        ctx.lineWidth = 8;
        ctx.globalAlpha = 0.26;
        ctx.shadowColor = hex;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.lineWidth = 3.5;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = 0.9;
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const p = (time * 1.4) % 1;
        const px = x1 + (x2 - x1) * p;
        const py = y1 + (y2 - y1) * p;
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      {
        const ex = pad + (chamber.emitter.x + 0.5) * cellPx;
        const ey = pad + (chamber.emitter.y + 0.5) * cellPx;
        const pulse = 1 + Math.sin(time * 3) * 0.1;
        ctx.save();
        ctx.fillStyle = '#F8FAFC';
        ctx.shadowColor = '#FFFFFF';
        ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.arc(ex, ey, cellPx * 0.24 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(ex, ey, cellPx * 0.34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (const tile of chamber.tiles) {
        const cx = pad + (tile.x + 0.5) * cellPx;
        const cy = pad + (tile.y + 0.5) * cellPx;

        if (tile.kind === 'filter') {
          const hex = COLOR_HEX[tile.color ?? 'magenta'];
          ctx.save();
          ctx.strokeStyle = hex;
          ctx.fillStyle = `${hex}33`;
          ctx.lineWidth = 2.5;
          ctx.shadowColor = hex;
          ctx.shadowBlur = 12;
          ctx.beginPath();
          ctx.arc(cx, cy, cellPx * 0.28, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 13px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText((tile.color ?? 'C')[0]!.toUpperCase(), cx, cy + 0.5);
          ctx.restore();
        } else if (tile.kind === 'mote') {
          const got = collectedMotes.has(cellKey(tile.x, tile.y));
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(time * 0.9);
          ctx.fillStyle = got ? '#FDE047' : 'rgba(253, 224, 71, 0.45)';
          ctx.shadowColor = '#FDE047';
          ctx.shadowBlur = got ? 18 : 6;
          const r = cellPx * (got ? 0.19 : 0.14);
          ctx.beginPath();
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.35, -r * 0.35);
          ctx.lineTo(r, 0);
          ctx.lineTo(r * 0.35, r * 0.35);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.35, r * 0.35);
          ctx.lineTo(-r, 0);
          ctx.lineTo(-r * 0.35, -r * 0.35);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (tile.kind === 'target') {
          const lit = litSet.has(cellKey(tile.x, tile.y));
          const hex = COLOR_HEX[tile.color ?? 'cyan'];
          const r = cellPx * 0.31;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.fillStyle = lit ? hex : `${hex}28`;
          ctx.strokeStyle = hex;
          ctx.lineWidth = lit ? 3 : 2;
          ctx.shadowColor = hex;
          ctx.shadowBlur = lit ? 26 : 8;
          ctx.beginPath();
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.85, 0);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.85, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          if (lit) {
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      const drawPiece = (px: number, py: number, type: PieceType, isGhost = false) => {
        const cx = pad + (px + 0.5) * cellPx;
        const cy = pad + (py + 0.5) * cellPx;
        const r = cellPx * 0.33;
        ctx.save();
        ctx.globalAlpha = isGhost ? 0.38 : 1;

        if (type === 'splitter') {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
          ctx.strokeStyle = '#67E8F9';
          ctx.lineWidth = 2.8;
          ctx.shadowColor = '#22D3EE';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.moveTo(cx, cy - r);
          ctx.lineTo(cx + r, cy);
          ctx.lineTo(cx, cy + r);
          ctx.lineTo(cx - r, cy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          const isSlash = type === 'mirror_slash';
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = 5.5;
          ctx.lineCap = 'round';
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 10;
          ctx.beginPath();
          if (isSlash) {
            ctx.moveTo(cx - r, cy + r);
            ctx.lineTo(cx + r, cy - r);
          } else {
            ctx.moveTo(cx - r, cy - r);
            ctx.lineTo(cx + r, cy + r);
          }
          ctx.stroke();

          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      };

      for (const p of placements) {
        drawPiece(p.x, p.y, p.type, false);
      }

      if (
        hoverCell &&
        !tileMap.has(cellKey(hoverCell.x, hoverCell.y)) &&
        !pieceMap.has(cellKey(hoverCell.x, hoverCell.y)) &&
        !(hoverCell.x === chamber.emitter.x && hoverCell.y === chamber.emitter.y)
      ) {
        drawPiece(hoverCell.x, hoverCell.y, activeTool, true);
      }

      if (hintCell) {
        const hx = pad + (hintCell.x + 0.5) * cellPx;
        const hy = pad + (hintCell.y + 0.5) * cellPx;
        ctx.save();
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(hx, hy, cellPx * (0.38 + Math.sin(time * 5) * 0.04), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      shockwavesRef.current = shockwavesRef.current.filter((sw) => {
        sw.r += 2.2;
        sw.alpha -= 0.035;
        if (sw.alpha <= 0) return false;
        const sx = pad + (sw.x + 0.5) * cellPx;
        const sy = pad + (sw.y + 0.5) * cellPx;
        ctx.save();
        ctx.strokeStyle = sw.color;
        ctx.globalAlpha = sw.alpha;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sx, sy, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        return true;
      });

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [chamber, placements, trace, hoverCell, activeTool, hintCell]);

  const getCellFromPointer = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const scale = canvas.width / rect.width;
      const px = (clientX - rect.left) * scale;
      const py = (clientY - rect.top) * scale;
      const pad = 14;
      const cellPx = (canvas.width - pad * 2) / chamber.gridSize;
      const gx = Math.floor((px - pad) / cellPx);
      const gy = Math.floor((py - pad) / cellPx);
      if (gx < 0 || gx >= chamber.gridSize || gy < 0 || gy >= chamber.gridSize) return null;
      return { x: gx, y: gy };
    },
    [chamber.gridSize]
  );

  const handleCanvasClick = (clientX: number, clientY: number) => {
    if (victory) return;
    const cell = getCellFromPointer(clientX, clientY);
    if (!cell) return;

    const isEmitter = cell.x === chamber.emitter.x && cell.y === chamber.emitter.y;
    const isFixed = chamber.tiles.some((t) => t.x === cell.x && t.y === cell.y);
    if (isEmitter || isFixed) return;

    setHintCell(null);
    let nextPlacements: Placement[];
    const idx = placements.findIndex((p) => p.x === cell.x && p.y === cell.y);
    if (idx >= 0) {
      const existing = placements[idx]!;
      if (existing.type === 'mirror_slash') {
        prismAudio.playRotate();
        nextPlacements = [...placements];
        nextPlacements[idx] = { ...existing, type: 'mirror_backslash' };
      } else {
        prismAudio.playClear();
        nextPlacements = placements.filter((_, i) => i !== idx);
      }
    } else if (activeTool === 'splitter' && splittersUsed >= chamber.maxSplitters) {
      prismAudio.playClear();
      return;
    } else {
      prismAudio.playPlace();
      nextPlacements = [...placements, { x: cell.x, y: cell.y, type: activeTool }];
    }

    setPlacements(nextPlacements);
    const nextTrace = traceBeams(chamber, nextPlacements);
    if (nextTrace.solved) {
      submitVictory(nextPlacements, nextTrace);
    }
  };

  const handleSmartHint = () => {
    const missing = chamber.verifiedSolution.find(
      (sol) => !placements.some((p) => p.x === sol.x && p.y === sol.y && p.type === sol.type)
    );
    if (!missing) return;
    setHintsUsed((h) => h + 1);
    setHintCell(missing);
    setActiveTool(missing.type);
    prismAudio.playRotate();
  };

  const loadChamber = (targetMode: 'daily' | 'practice', offsetDays = 1) => {
    const dKey = targetMode === 'daily' ? todayUtc : addDaysToDateKey(todayUtc, offsetDays);
    setMode(targetMode);
    setPracticeOffset(offsetDays);
    setChamber(generateDailyChamber(dKey));
    setPlacements([]);
    setSecondsElapsed(0);
    setHintsUsed(0);
    setHintCell(null);
    setVictory(null);
    setShareStatus('');
    setCopyStatus('');
    victorySubmittedRef.current = false;
    prevLitCountRef.current = 0;
  };

  const handleShareToComments = async () => {
    if (!victory) return;
    setShareStatus('Posting...');
    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dateKey: chamber.dateKey, shareText: victory.shareText })
      });
      const data = (await res.json()) as ShareResponse;
      if (res.ok && data.shared) {
        setShareStatus(data.alreadyShared ? 'Already shared today!' : 'Posted to Reddit comments!');
      } else {
        setShareStatus('Share works on live Reddit post');
      }
    } catch {
      setShareStatus('Share works on live Reddit post');
    }
  };

  const handleCopyGrid = async () => {
    if (!victory) return;
    try {
      await navigator.clipboard.writeText(victory.shareText);
      setCopyStatus('Copied!');
      setTimeout(() => setCopyStatus(''), 2000);
    } catch {
      setCopyStatus('Copy failed');
    }
  };

  const toggleMute = () => {
    prismAudio.muted = !muted;
    setMuted(!muted);
  };

  return (
    <div className="min-h-screen w-full bg-[#0B0D1A] text-slate-100 flex flex-col items-center justify-between p-2.5 sm:p-4 select-none">
      {/* Top HUD Bar */}
      <header className="w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-amber-400 to-cyan-400 text-slate-950 font-black text-xs tracking-wider">
            PRISMFLOW
          </span>
          <div className="text-xs sm:text-sm font-bold text-white">
            #{chamber.chamberNumber} <span className="text-slate-400 font-normal">• {chamber.title}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => loadChamber('daily')}
            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
              mode === 'daily'
                ? 'bg-cyan-500/20 border border-cyan-400 text-cyan-200'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            Daily
          </button>
          <button
            type="button"
            onClick={() => loadChamber('practice', practiceOffset + 1)}
            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
              mode === 'practice'
                ? 'bg-amber-500/20 border border-amber-400 text-amber-200'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            Bonus Chamber →
          </button>
          <button
            type="button"
            onClick={() => setShowLeaderboard(true)}
            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
          >
            🏆 Top 10
          </button>
          <button
            type="button"
            onClick={toggleMute}
            className="px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 cursor-pointer"
            title="Toggle Sound"
          >
            {muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      {/* Stats Strip */}
      <div className="w-full max-w-2xl grid grid-cols-4 gap-2 my-2 text-center">
        <div className="bg-slate-900/80 border border-slate-800 rounded-lg py-1.5 px-2">
          <div className="text-[10px] uppercase text-slate-400">Pieces / Par</div>
          <div className={`text-sm font-extrabold ${placements.length <= chamber.par ? 'text-cyan-300' : 'text-amber-300'}`}>
            {placements.length} / {chamber.par}
          </div>
        </div>
        <div className="bg-slate-900/80 border border-slate-800 rounded-lg py-1.5 px-2">
          <div className="text-[10px] uppercase text-slate-400">Crystals Lit</div>
          <div className={`text-sm font-extrabold ${trace.solved ? 'text-emerald-400' : 'text-white'}`}>
            {trace.litTargets.length} / {trace.totalTargets} 💎
          </div>
        </div>
        <div className="bg-slate-900/80 border border-slate-800 rounded-lg py-1.5 px-2">
          <div className="text-[10px] uppercase text-slate-400">Star Motes</div>
          <div className="text-sm font-extrabold text-amber-300">
            {trace.collectedMotes.length} / {trace.totalMotes} ✨
          </div>
        </div>
        <div className="bg-slate-900/80 border border-slate-800 rounded-lg py-1.5 px-2">
          <div className="text-[10px] uppercase text-slate-400">Time</div>
          <div className="text-sm font-extrabold text-slate-100">{secondsElapsed}s</div>
        </div>
      </div>

      {/* Main 7x7 Interactive Optics Canvas */}
      <div className="relative w-full max-w-[460px] aspect-square flex items-center justify-center">
        <canvas
          ref={canvasRef}
          width={560}
          height={560}
          onPointerMove={(e) => setHoverCell(getCellFromPointer(e.clientX, e.clientY))}
          onPointerLeave={() => setHoverCell(null)}
          onClick={(e) => handleCanvasClick(e.clientX, e.clientY)}
          className="w-full h-full rounded-2xl border border-cyan-500/25 shadow-[0_0_45px_rgba(34,211,238,0.12)] cursor-pointer touch-manipulation"
        />
      </div>

      {/* Bottom Tool Dock */}
      <footer className="w-full max-w-2xl mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTool('mirror_slash')}
            className={`px-3 py-2 rounded-lg font-bold text-xs sm:text-sm cursor-pointer border ${
              activeTool === 'mirror_slash'
                ? 'bg-cyan-500/25 border-cyan-400 text-white'
                : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            ╱ Mirror /
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('mirror_backslash')}
            className={`px-3 py-2 rounded-lg font-bold text-xs sm:text-sm cursor-pointer border ${
              activeTool === 'mirror_backslash'
                ? 'bg-cyan-500/25 border-cyan-400 text-white'
                : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            ╲ Mirror \
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('splitter')}
            className={`px-3 py-2 rounded-lg font-bold text-xs sm:text-sm cursor-pointer border ${
              activeTool === 'splitter'
                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            ◇ Splitter ({Math.max(0, chamber.maxSplitters - splittersUsed)})
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSmartHint}
            className="px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-400/50 text-amber-300 font-bold text-xs cursor-pointer"
          >
            💡 Hint
          </button>
          <button
            type="button"
            onClick={() => {
              prismAudio.playClear();
              setPlacements([]);
              setHintCell(null);
            }}
            className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
          >
            Clear
          </button>
        </div>
      </footer>

      {/* Victory Overlay Modal */}
      {victory && (
        <div className="fixed inset-0 z-30 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-md rounded-2xl p-5 flex flex-col gap-3 text-center">
            <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
              {victory.tier === 'GENIUS'
                ? '✦ UNDER PAR GENIUS!'
                : victory.tier === 'PAR'
                  ? '★ PAR ACHIEVED!'
                  : '✓ CHAMBER ILLUMINATED'}
            </div>
            <h2 className="text-2xl font-black text-white">
              Score: {victory.score}{' '}
              <span className="text-sm font-semibold text-cyan-300">• Rank #{victory.rank}</span>
            </h2>
            <div className="flex justify-center gap-3 text-xs text-slate-300">
              <span>🔥 Streak: {victory.streak}</span>
              <span>•</span>
              <span>💎 {victory.totalSolvers} Solved</span>
              <span>•</span>
              <span>⏱️ {secondsElapsed}s</span>
            </div>

            <pre className="bg-slate-950/90 border border-slate-800 rounded-xl p-3 text-xs leading-relaxed text-left overflow-x-auto whitespace-pre select-all">
              {victory.shareText}
            </pre>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShareToComments}
                className="glow-btn py-2.5 px-3 rounded-xl font-extrabold text-xs cursor-pointer"
              >
                {shareStatus || '💬 Share to Comments'}
              </button>
              <button
                type="button"
                onClick={handleCopyGrid}
                className="py-2.5 px-3 rounded-xl bg-slate-800 border border-slate-600 text-white font-bold text-xs cursor-pointer"
              >
                {copyStatus || '📋 Copy Grid'}
              </button>
            </div>

            {leaderboard.length > 0 && (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 text-left text-xs max-h-28 overflow-y-auto">
                <div className="font-bold text-cyan-300 mb-1">Today&apos;s Subreddit Top Solvers</div>
                {leaderboard.slice(0, 5).map((row) => (
                  <div key={row.username} className="flex justify-between py-0.5 text-slate-300">
                    <span>
                      #{row.rank} u/{row.username}
                    </span>
                    <span className="font-bold text-amber-300">{row.score}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => loadChamber('practice', practiceOffset + 1)}
                className="flex-1 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold text-xs cursor-pointer"
              >
                Play Bonus Chamber →
              </button>
              <button
                type="button"
                onClick={() => setVictory(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top 10 Leaderboard Modal */}
      {showLeaderboard && !victory && (
        <div className="fixed inset-0 z-30 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card w-full max-w-sm rounded-2xl p-5 flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-black text-white">🏆 Daily Top 10</h3>
              <button
                type="button"
                onClick={() => setShowLeaderboard(false)}
                className="text-slate-400 hover:text-white font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-slate-400">
                Be the first Redditor to solve Chamber #{chamber.chamberNumber} today!
              </p>
            ) : (
              <div className="flex flex-col gap-1.5 text-xs">
                {leaderboard.map((row) => (
                  <div
                    key={row.username}
                    className="flex justify-between items-center bg-slate-900/80 border border-slate-800 rounded-lg px-3 py-2"
                  >
                    <span className="font-semibold text-slate-200">
                      #{row.rank} u/{row.username}
                    </span>
                    <span className="font-extrabold text-amber-300">{row.score}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Game />
  </StrictMode>
);
