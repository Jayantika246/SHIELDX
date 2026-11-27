import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PATTERN_COLORS, PATTERN_LABELS } from '../services/api';
import type {
  PredictionComparisonResult,
  SimulatedObjectSummary,
  SimulationSummary,
  TrackingStateRecord,
  TrajectoryPointRecord,
} from '../types/shieldx';

interface RadarViewportProps {
  simulation: SimulationSummary | null;
  objects: SimulatedObjectSummary[];
  points: TrajectoryPointRecord[];
  tracking: TrackingStateRecord[];
  predictions: PredictionComparisonResult[];
  selectedObjectId: string | null;
  onSelectObject: (objectId: string) => void;
  onPlay: (speed?: number) => void;
  onPause: () => void;
  onReset: () => void;
  onReplay: () => void;
  onSeekStep: (step: number) => void;
  heightClass?: string;
}

export const RadarViewport: React.FC<RadarViewportProps> = ({
  simulation,
  objects,
  points,
  tracking,
  predictions,
  selectedObjectId,
  onSelectObject,
  onPlay,
  onPause,
  onReset,
  onReplay,
  onSeekStep,
  heightClass = 'h-[470px]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0, moved: false });
  const [cursorKm, setCursorKm] = useState<{ x: number; y: number } | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  const [layers, setLayers] = useState({
    trails: true,
    observations: true,
    forecast: true,
    uncertainty: true,
    labels: true,
    sweep: true,
  });

  const sweepAngleRef = useRef(0);
  const screenCoordsRef = useRef<Array<{ objectId: string; sx: number; sy: number }>>([]);

  const groupedPoints = useMemo(() => {
    const map = new Map<string, TrajectoryPointRecord[]>();
    for (const p of points) {
      const list = map.get(p.objectId) ?? [];
      list.push(p);
      map.set(p.objectId, list);
    }
    return map;
  }, [points]);

  const groupedTracking = useMemo(() => {
    const map = new Map<string, TrackingStateRecord[]>();
    for (const t of tracking) {
      const list = map.get(t.objectId) ?? [];
      list.push(t);
      map.set(t.objectId, list);
    }
    return map;
  }, [tracking]);

  const predictionByObj = useMemo(() => {
    const map = new Map<string, PredictionComparisonResult>();
    for (const p of predictions) {
      map.set(p.objectId, p);
    }
    return map;
  }, [predictions]);

  useEffect(() => {
    let animId = 0;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const renderFrame = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep radar canvas background
      const bgGrad = ctx.createRadialGradient(
        width / 2 + pan.x,
        height / 2 + pan.y,
        20,
        width / 2 + pan.x,
        height / 2 + pan.y,
        Math.max(width, height) * 0.72,
      );
      bgGrad.addColorStop(0, '#0B1936');
      bgGrad.addColorStop(1, '#040914');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const cx = width / 2 + pan.x;
      const cy = height / 2 + pan.y;
      const baseScale = (Math.min(width, height) * 0.44) / 100; // 100 km radius fits viewport
      const scale = baseScale * zoom;

      const toScreen = (kx: number, ky: number) => ({
        sx: cx + kx * scale,
        sy: cy - ky * scale,
      });

      // Coordinate Grid Lines (every 25 km)
      ctx.strokeStyle = 'rgba(30, 58, 108, 0.25)';
      ctx.lineWidth = 1;
      for (let g = -100; g <= 100; g += 25) {
        const vx = cx + g * scale;
        const hy = cy - g * scale;
        ctx.beginPath();
        ctx.moveTo(vx, 0);
        ctx.lineTo(vx, height);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, hy);
        ctx.lineTo(width, hy);
        ctx.stroke();
      }

      // Range Rings (25, 50, 75, 100 km)
      const rings = [25, 50, 75, 100];
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      for (const r of rings) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
        ctx.strokeStyle = r === 100 ? 'rgba(34, 211, 238, 0.28)' : 'rgba(56, 189, 248, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillText(`${r} km`, cx + 4, cy - r * scale + 11);
      }

      // Azimuth radials every 45 deg
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.11)';
      for (let deg = 0; deg < 360; deg += 45) {
        const rad = (deg * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(rad) * 105 * scale, cy - Math.sin(rad) * 105 * scale);
        ctx.stroke();
      }

      // Rotating radar sweep beam when running or enabled
      if (layers.sweep && !reducedMotion) {
        const isRunning = simulation?.status === 'running';
        sweepAngleRef.current = (sweepAngleRef.current + (isRunning ? 0.025 : 0.008)) % (Math.PI * 2);
        const angle = sweepAngleRef.current;
        const radius = 100 * scale;

        const sweepSlices = 18;
        for (let i = 0; i < sweepSlices; i++) {
          const a0 = angle - (i * 0.032);
          const a1 = angle - ((i + 1) * 0.032);
          const alpha = (1 - i / sweepSlices) * (isRunning ? 0.14 : 0.07);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, radius, -a0, -a1, false);
          ctx.closePath();
          ctx.fillStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(angle) * radius, cy - Math.sin(angle) * radius);
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // Draw each tracked object
      const hitTargets: Array<{ objectId: string; sx: number; sy: number }> = [];

      for (const obj of objects) {
        const pts = groupedPoints.get(obj.id) ?? [];
        const trks = groupedTracking.get(obj.id) ?? [];
        const clsPattern = obj.classification?.predictedClass ?? obj.truePattern;
        const color = PATTERN_COLORS[clsPattern] ?? '#22D3EE';
        const isSelected = obj.id === selectedObjectId;

        // Raw noisy sensor observations
        if (layers.observations && pts.length > 0) {
          ctx.fillStyle = isSelected ? 'rgba(226, 232, 240, 0.48)' : 'rgba(148, 163, 184, 0.28)';
          for (let i = 0; i < pts.length; i++) {
            const p = toScreen(pts[i].observedX, pts[i].observedY);
            ctx.fillRect(p.sx - 1.2, p.sy - 1.2, 2.4, 2.4);
          }
        }

        // Kalman filtered historical trail
        if (layers.trails && trks.length > 1) {
          ctx.beginPath();
          const first = toScreen(trks[0].estX, trks[0].estY);
          ctx.moveTo(first.sx, first.sy);
          for (let i = 1; i < trks.length; i++) {
            const pt = toScreen(trks[i].estX, trks[i].estY);
            ctx.lineTo(pt.sx, pt.sy);
          }
          ctx.strokeStyle = color;
          ctx.globalAlpha = isSelected ? 0.95 : 0.68;
          ctx.lineWidth = isSelected ? 2.4 : 1.6;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Current estimated state marker + velocity vector
        const latestTrk = trks[trks.length - 1] ?? obj.latestTracking;
        const latestPt = pts[pts.length - 1] ?? obj.latestPoint;
        const curX = latestTrk?.estX ?? latestPt?.trueX ?? obj.initialX;
        const curY = latestTrk?.estY ?? latestPt?.trueY ?? obj.initialY;
        const curVx = latestTrk?.estVx ?? latestPt?.trueVx ?? 0;
        const curVy = latestTrk?.estVy ?? latestPt?.trueVy ?? 0;
        const curScreen = toScreen(curX, curY);

        hitTargets.push({ objectId: obj.id, sx: curScreen.sx, sy: curScreen.sy });

        // Forecasted trajectory & uncertainty intervals
        if (layers.forecast) {
          const pred = predictionByObj.get(obj.id);
          if (pred && pred.mlForecast.length > 0) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(curScreen.sx, curScreen.sy);
            for (const fp of pred.mlForecast) {
              const s = toScreen(fp.x, fp.y);
              ctx.lineTo(s.sx, s.sy);
            }
            ctx.strokeStyle = isSelected ? '#F8FAFC' : color;
            ctx.globalAlpha = isSelected ? 0.85 : 0.45;
            ctx.lineWidth = 1.4;
            ctx.stroke();
            ctx.restore();

            if (layers.uncertainty && isSelected) {
              for (let i = 0; i < pred.mlForecast.length; i += 2) {
                const fp = pred.mlForecast[i];
                const s = toScreen(fp.x, fp.y);
                ctx.beginPath();
                ctx.arc(s.sx, s.sy, Math.max(3, fp.uncertaintyRadiusKm * scale), 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(34, 211, 238, 0.06)';
                ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
                ctx.lineWidth = 1;
                ctx.fill();
                ctx.stroke();
              }
            }
          }
        }

        // Heading vector line
        const vMag = Math.hypot(curVx, curVy);
        if (vMag > 0.05) {
          const vxNorm = (curVx / vMag) * 18;
          const vyNorm = (curVy / vMag) * 18;
          ctx.beginPath();
          ctx.moveTo(curScreen.sx, curScreen.sy);
          ctx.lineTo(curScreen.sx + vxNorm, curScreen.sy - vyNorm);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // Selection ring
        if (isSelected) {
          ctx.beginPath();
          ctx.arc(curScreen.sx, curScreen.sy, 11, 0, Math.PI * 2);
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.25;
          ctx.stroke();
        }

        // Target blip
        ctx.beginPath();
        ctx.arc(curScreen.sx, curScreen.sy, isSelected ? 5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#050B18';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Callsign & classification label
        if (layers.labels) {
          ctx.font = '600 10.5px "JetBrains Mono", monospace';
          const tag = `${obj.callsign} · ${PATTERN_LABELS[clsPattern].toUpperCase()}`;
          const textX = curScreen.sx + 9;
          const textY = curScreen.sy - 6;
          ctx.fillStyle = 'rgba(5, 11, 24, 0.8)';
          const w = ctx.measureText(tag).width;
          ctx.fillRect(textX - 3, textY - 10, w + 6, 13);
          ctx.fillStyle = isSelected ? '#FFFFFF' : '#CBD5E1';
          ctx.fillText(tag, textX, textY);
        }
      }

      screenCoordsRef.current = hitTargets;
      ctx.restore();

      if (!reducedMotion && layers.sweep) {
        animId = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame();
    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [objects, groupedPoints, groupedTracking, predictionByObj, selectedObjectId, zoom, pan, layers, simulation?.status]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
      moved: false,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const cx = rect.width / 2 + pan.x;
      const cy = rect.height / 2 + pan.y;
      const scale = ((Math.min(rect.width, rect.height) * 0.44) / 100) * zoom;
      setCursorKm({
        x: Number(((sx - cx) / scale).toFixed(1)),
        y: Number(((cy - sy) / scale).toFixed(1)),
      });
    }

    if (!dragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.hypot(dx, dy) > 4) {
      dragStartRef.current.moved = true;
    }
    setPan({
      x: dragStartRef.current.panX + dx,
      y: dragStartRef.current.panY + dy,
    });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setDragging(false);
    if (!dragStartRef.current.moved && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      let closestId: string | null = null;
      let closestDist = 22;
      for (const hit of screenCoordsRef.current) {
        const d = Math.hypot(hit.sx - sx, hit.sy - sy);
        if (d < closestDist) {
          closestDist = d;
          closestId = hit.objectId;
        }
      }
      if (closestId) {
        onSelectObject(closestId);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.55, Math.min(4.5, Number((z * factor).toFixed(2)))));
  };

  const isRunning = simulation?.status === 'running';
  const totalSteps = Math.max(1, (simulation?.totalSteps ?? 1) - 1);
  const currentStep = simulation?.currentStep ?? 0;

  return (
    <div className="bg-[#0B1530] border border-[#1A294B] rounded-lg overflow-hidden flex flex-col">
      {/* Toolbar header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#1A294B] bg-[#081024]">
        <div className="flex items-center gap-3 min-w-0">
          <h3 className="text-sm font-semibold text-slate-100 whitespace-nowrap">
            Airspace Tracking Sector
          </h3>
          {simulation && (
            <span className="text-xs font-mono text-slate-400 truncate">
              {simulation.name} · Step {currentStep}/{totalSteps}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['trails', 'observations', 'forecast', 'uncertainty', 'labels', 'sweep'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
              className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layers[key]
                  ? 'bg-[#168BFF]/15 border-[#168BFF]/50 text-[#22D3EE]'
                  : 'bg-[#050B18] border-[#1A294B] text-slate-400 hover:text-slate-200'
              }`}
            >
              {key === 'trails'
                ? 'Trails'
                : key === 'observations'
                  ? 'Raw Obs'
                  : key === 'forecast'
                    ? 'Forecast'
                    : key === 'uncertainty'
                      ? '95% Bounds'
                      : key === 'labels'
                        ? 'Labels'
                        : 'Sweep'}
            </button>
          ))}
        </div>
      </div>

      {/* Main Canvas Stage */}
      <div ref={containerRef} className={`relative w-full ${heightClass} select-none`}>
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            setDragging(false);
            setCursorKm(null);
          }}
          onWheel={handleWheel}
          className={`w-full h-full block ${dragging ? 'cursor-grabbing' : 'cursor-crosshair'}`}
        />

        {/* Top-left coordinate & zoom overlay */}
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-3 bg-[#050B18]/85 border border-[#1A294B] rounded px-2.5 py-1.5 text-[11px] font-mono text-slate-300">
          <span>RANGE: ±100 km</span>
          <span aria-hidden="true">·</span>
          <span>ZOOM: {zoom.toFixed(2)}x</span>
          {cursorKm && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#22D3EE]">
                X:{cursorKm.x.toFixed(1)} Y:{cursorKm.y.toFixed(1)} km
              </span>
            </>
          )}
        </div>

        {/* Top-right zoom & pan controls */}
        <div className="absolute top-3 right-3 flex items-center gap-1 bg-[#050B18]/90 border border-[#1A294B] rounded p-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4.5, Number((z * 1.2).toFixed(2))))}
            title="Zoom in"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-[#1A294B] rounded transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.55, Number((z * 0.85).toFixed(2))))}
            title="Zoom out"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-[#1A294B] rounded transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset radar view"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-[#1A294B] rounded transition-colors cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Bottom-left Legend */}
        <div className="pointer-events-none absolute bottom-3 left-3 hidden sm:flex flex-wrap items-center gap-3 bg-[#050B18]/88 border border-[#1A294B] rounded px-3 py-1.5 text-[11px] text-slate-300">
          {(['straight', 'curved', 'zigzag', 'irregular', 'random'] as const).map((pat) => (
            <span key={pat} className="flex items-center gap-1.5">
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm"
                style={{ backgroundColor: PATTERN_COLORS[pat] }}
              />
              {PATTERN_LABELS[pat]}
            </span>
          ))}
        </div>

        {objects.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 text-sm">
            <Eye className="w-6 h-6 mb-2 text-slate-500" />
            <p>No active simulation tracks loaded.</p>
          </div>
        )}
      </div>

      {/* Simulation Playback Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 border-t border-[#1A294B] bg-[#081024]">
        <div className="flex items-center gap-2">
          {!isRunning ? (
            <button
              type="button"
              onClick={() => onPlay(playbackSpeed)}
              disabled={!simulation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#168BFF] hover:bg-[#168BFF]/90 text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5" />
              {currentStep > 0 && currentStep < totalSteps ? 'Resume' : 'Start Simulation'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500/20 border border-amber-500/50 text-amber-300 hover:bg-amber-500/30 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              Pause
            </button>
          )}
          <button
            type="button"
            onClick={onReplay}
            disabled={!simulation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#050B18] border border-[#1A294B] text-slate-200 hover:border-slate-500 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            <SkipBack className="w-3.5 h-3.5" />
            Replay
          </button>
          <button
            type="button"
            onClick={onReset}
            disabled={!simulation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#050B18] border border-[#1A294B] text-slate-300 hover:text-white rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>

        {/* Scrubber */}
        <div className="flex items-center gap-3 flex-1 min-w-[180px] max-w-md">
          <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
            T+{((currentStep / Math.max(0.5, simulation?.samplingHz ?? 1))).toFixed(0)}s
          </span>
          <input
            type="range"
            min={0}
            max={totalSteps}
            value={currentStep}
            onChange={(e) => onSeekStep(Number(e.target.value))}
            disabled={!simulation}
            aria-label="Simulation timeline scrubber"
            className="w-full accent-[#168BFF] cursor-pointer"
          />
          <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
            {simulation?.durationSec ?? 0}s
          </span>
        </div>

        {/* Playback speed */}
        <div className="flex items-center gap-1 bg-[#050B18] border border-[#1A294B] rounded p-0.5">
          {[0.5, 1, 2, 4].map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => {
                setPlaybackSpeed(spd);
                if (isRunning) onPlay(spd);
              }}
              className={`px-2 py-1 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                playbackSpeed === spd
                  ? 'bg-[#168BFF]/25 text-[#22D3EE]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
