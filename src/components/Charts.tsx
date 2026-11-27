import React, { useState } from 'react';
import type { MovementPattern } from '../types/shieldx';
import { PATTERN_COLORS, PATTERN_LABELS } from '../services/api';

interface SeriesDef {
  label: string;
  color: string;
  dashed?: boolean;
  values: Array<{ x: number; y: number }>;
}

export const LineSeriesChart: React.FC<{
  title?: string;
  xLabel?: string;
  yLabel?: string;
  series: SeriesDef[];
  height?: number;
}> = ({ title, xLabel, yLabel, series, height = 210 }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 560;
  const h = height;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 28;

  const allPts = series.flatMap((s) => s.values);
  if (allPts.length === 0) {
    return (
      <div className="h-[180px] flex items-center justify-center text-xs text-slate-500">
        No time-series telemetry available.
      </div>
    );
  }

  const minX = Math.min(...allPts.map((p) => p.x));
  const maxX = Math.max(...allPts.map((p) => p.x));
  const minY = Math.min(0, ...allPts.map((p) => p.y));
  const maxY = Math.max(0.01, ...allPts.map((p) => p.y)) * 1.1;

  const spanX = Math.max(1e-5, maxX - minX);
  const spanY = Math.max(1e-5, maxY - minY);

  const sx = (x: number) => padL + ((x - minX) / spanX) * (w - padL - padR);
  const sy = (y: number) => h - padB - ((y - minY) / spanY) * (h - padT - padB);

  const primary = series[0]?.values ?? [];
  const activePoint = hoverIdx !== null && primary[hoverIdx] ? primary[hoverIdx] : null;

  return (
    <div className="w-full">
      {title && (
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-slate-300">{title}</span>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            {series.map((s) => (
              <span key={s.label} className="flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        </div>
      )}
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const yy = padT + t * (h - padT - padB);
          const val = maxY - t * spanY;
          return (
            <g key={t}>
              <line x1={padL} y1={yy} x2={w - padR} y2={yy} stroke="#1A294B" strokeWidth={1} />
              <text
                x={padL - 6}
                y={yy + 3}
                textAnchor="end"
                className="fill-slate-500 text-[9px] font-mono"
              >
                {val.toFixed(1)}
              </text>
            </g>
          );
        })}

        {series.map((s) => {
          if (s.values.length < 2) return null;
          const path = s.values
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`)
            .join(' ');
          return (
            <path
              key={s.label}
              d={path}
              fill="none"
              stroke={s.color}
              strokeWidth={1.8}
              strokeDasharray={s.dashed ? '4 4' : undefined}
            />
          );
        })}

        {primary.map((pt, idx) => (
          <rect
            key={idx}
            x={sx(pt.x) - 6}
            y={padT}
            width={12}
            height={h - padT - padB}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(idx)}
          />
        ))}

        {activePoint && (
          <g>
            <line
              x1={sx(activePoint.x)}
              y1={padT}
              x2={sx(activePoint.x)}
              y2={h - padB}
              stroke="#475569"
              strokeDasharray="3 3"
            />
            {series.map((s) => {
              const p = s.values[hoverIdx!];
              if (!p) return null;
              return (
                <circle
                  key={s.label}
                  cx={sx(p.x)}
                  cy={sy(p.y)}
                  r={3.5}
                  fill={s.color}
                  stroke="#050B18"
                  strokeWidth={1.5}
                />
              );
            })}
            <text
              x={Math.min(w - 110, sx(activePoint.x) + 6)}
              y={padT + 12}
              className="fill-slate-200 text-[10px] font-mono"
            >
              {xLabel ?? 'x'}: {activePoint.x.toFixed(1)} · {yLabel ?? 'y'}: {activePoint.y.toFixed(2)}
            </text>
          </g>
        )}

        <text x={w / 2} y={h - 4} textAnchor="middle" className="fill-slate-500 text-[9.5px] font-mono">
          {xLabel ?? 'Time / Step'}
        </text>
      </svg>
    </div>
  );
};

export const BarComparisonChart: React.FC<{
  items: Array<{ label: string; value: number; secondaryValue?: number; color?: string }>;
  primaryLabel?: string;
  secondaryLabel?: string;
  maxOverride?: number;
  unit?: string;
}> = ({ items, primaryLabel, secondaryLabel, maxOverride, unit = '' }) => {
  const maxVal = maxOverride ?? Math.max(1, ...items.flatMap((i) => [i.value, i.secondaryValue ?? 0]));
  return (
    <div className="space-y-2.5">
      {(primaryLabel || secondaryLabel) && (
        <div className="flex items-center gap-4 text-[11px] text-slate-400">
          {primaryLabel && (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#22D3EE]" />
              {primaryLabel}
            </span>
          )}
          {secondaryLabel && (
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
              {secondaryLabel}
            </span>
          )}
        </div>
      )}
      {items.map((item) => (
        <div key={item.label} className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 truncate">{item.label}</span>
            <span className="font-mono text-slate-200 tabular-nums">
              {item.value}
              {unit}
              {item.secondaryValue !== undefined ? ` / ${item.secondaryValue}${unit}` : ''}
            </span>
          </div>
          <div className="h-2 bg-[#050B18] border border-[#1A294B] rounded overflow-hidden flex flex-col gap-0.5">
            <div
              className="h-full rounded-sm transition-all duration-300"
              style={{
                width: `${Math.min(100, (item.value / maxVal) * 100)}%`,
                backgroundColor: item.color ?? '#22D3EE',
              }}
            />
          </div>
          {item.secondaryValue !== undefined && (
            <div className="h-1.5 bg-[#050B18] rounded overflow-hidden">
              <div
                className="h-full bg-[#F59E0B] rounded-sm transition-all duration-300"
                style={{ width: `${Math.min(100, (item.secondaryValue / maxVal) * 100)}%` }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export const ConfusionMatrixHeatmap: React.FC<{
  classes: MovementPattern[];
  matrix: number[][];
}> = ({ classes, matrix }) => {
  const maxCell = Math.max(1, ...matrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs font-mono border-collapse">
        <thead>
          <tr>
            <th className="p-2 text-left text-slate-400 font-normal">True \ Pred</th>
            {classes.map((c) => (
              <th key={c} className="p-2 text-center text-slate-300 font-medium capitalize">
                {PATTERN_LABELS[c]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {classes.map((rowCls, r) => (
            <tr key={rowCls} className="border-t border-[#1A294B]">
              <td className="p-2 font-medium text-slate-300 capitalize flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-sm inline-block"
                  style={{ backgroundColor: PATTERN_COLORS[rowCls] }}
                />
                {PATTERN_LABELS[rowCls]}
              </td>
              {classes.map((colCls, c) => {
                const val = matrix[r]?.[c] ?? 0;
                const intensity = val / maxCell;
                const isDiag = r === c;
                const bg = isDiag
                  ? `rgba(32, 214, 176, ${(0.12 + intensity * 0.45).toFixed(2)})`
                  : val > 0
                    ? `rgba(245, 158, 11, ${(0.1 + intensity * 0.35).toFixed(2)})`
                    : 'rgba(5, 11, 24, 0.6)';
                return (
                  <td
                    key={colCls}
                    className="p-2.5 text-center border border-[#1A294B] tabular-nums"
                    style={{ backgroundColor: bg }}
                  >
                    <span className={isDiag ? 'text-white font-semibold' : val > 0 ? 'text-amber-200' : 'text-slate-600'}>
                      {val}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const TrajectoryComparisonPlot: React.FC<{
  observed: Array<{ x: number; y: number }>;
  kalman: Array<{ x: number; y: number }>;
  kalmanForecast?: Array<{ x: number; y: number; uncertaintyRadiusKm: number }>;
  mlForecast?: Array<{ x: number; y: number; uncertaintyRadiusKm: number }>;
  actualFuture?: Array<{ x: number; y: number }>;
  inflectionIndices?: number[];
  height?: number;
}> = ({
  observed,
  kalman,
  kalmanForecast = [],
  mlForecast = [],
  actualFuture = [],
  inflectionIndices = [],
  height = 300,
}) => {
  const w = 620;
  const h = height;
  const pad = 28;

  const allPts = [
    ...observed,
    ...kalman,
    ...kalmanForecast,
    ...mlForecast,
    ...actualFuture,
  ];
  if (allPts.length === 0) {
    return (
      <div className="h-[240px] flex items-center justify-center text-xs text-slate-500">
        Select a simulated object to inspect trajectory coordinates.
      </div>
    );
  }

  let minX = Math.min(...allPts.map((p) => p.x));
  let maxX = Math.max(...allPts.map((p) => p.x));
  let minY = Math.min(...allPts.map((p) => p.y));
  let maxY = Math.max(...allPts.map((p) => p.y));
  const spanX = Math.max(8, maxX - minX);
  const spanY = Math.max(8, maxY - minY);
  const span = Math.max(spanX, spanY) * 1.15;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  minX = midX - span / 2;
  maxX = midX + span / 2;
  minY = midY - span / 2;
  maxY = midY + span / 2;

  const plotSize = Math.min(w - pad * 2, h - pad * 2);
  const offsetX = (w - plotSize) / 2;
  const offsetY = (h - plotSize) / 2;

  const sx = (x: number) => offsetX + ((x - minX) / span) * plotSize;
  const sy = (y: number) => offsetY + plotSize - ((y - minY) / span) * plotSize;

  const toPath = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join(' ');

  const anchorPt = kalman[kalman.length - 1] ?? observed[observed.length - 1];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto bg-[#050B18] border border-[#1A294B] rounded">
      {/* Subtle coordinate grid */}
      {[0.25, 0.5, 0.75].map((t) => (
        <g key={t}>
          <line
            x1={offsetX}
            y1={offsetY + t * plotSize}
            x2={offsetX + plotSize}
            y2={offsetY + t * plotSize}
            stroke="#132242"
            strokeWidth={1}
          />
          <line
            x1={offsetX + t * plotSize}
            y1={offsetY}
            x2={offsetX + t * plotSize}
            y2={offsetY + plotSize}
            stroke="#132242"
            strokeWidth={1}
          />
        </g>
      ))}

      {/* Uncertainty bounds for ML forecast */}
      {mlForecast.map((fp, idx) =>
        idx % 2 === 1 ? (
          <circle
            key={`unc-${idx}`}
            cx={sx(fp.x)}
            cy={sy(fp.y)}
            r={Math.max(4, (fp.uncertaintyRadiusKm / span) * plotSize)}
            fill="rgba(34, 211, 238, 0.08)"
            stroke="rgba(34, 211, 238, 0.28)"
            strokeWidth={1}
          />
        ) : null,
      )}

      {/* Raw noisy sensor dots */}
      {observed.map((p, idx) => (
        <circle key={`obs-${idx}`} cx={sx(p.x)} cy={sy(p.y)} r={1.8} fill="rgba(148, 163, 184, 0.45)" />
      ))}

      {/* Kalman smoothed trajectory */}
      {kalman.length > 1 && (
        <path d={toPath(kalman)} fill="none" stroke="#168BFF" strokeWidth={2.2} />
      )}

      {/* Inflection / direction-change points */}
      {inflectionIndices.map((idx) => {
        const pt = kalman[idx] ?? observed[idx];
        if (!pt) return null;
        return (
          <rect
            key={`inf-${idx}`}
            x={sx(pt.x) - 4}
            y={sy(pt.y) - 4}
            width={8}
            height={8}
            transform={`rotate(45 ${sx(pt.x)} ${sy(pt.y)})`}
            fill="#F59E0B"
            stroke="#050B18"
            strokeWidth={1}
          />
        );
      })}

      {/* Actual future (ground truth verification) */}
      {actualFuture.length > 0 && anchorPt && (
        <path
          d={toPath([anchorPt, ...actualFuture])}
          fill="none"
          stroke="#20D6B0"
          strokeWidth={1.8}
        />
      )}

      {/* Kalman forecast */}
      {kalmanForecast.length > 0 && anchorPt && (
        <path
          d={toPath([anchorPt, ...kalmanForecast])}
          fill="none"
          stroke="#9470FF"
          strokeWidth={1.8}
          strokeDasharray="5 4"
        />
      )}

      {/* ML Sequence forecast */}
      {mlForecast.length > 0 && anchorPt && (
        <path
          d={toPath([anchorPt, ...mlForecast])}
          fill="none"
          stroke="#22D3EE"
          strokeWidth={2}
          strokeDasharray="3 3"
        />
      )}

      {/* Current anchor point */}
      {anchorPt && (
        <circle
          cx={sx(anchorPt.x)}
          cy={sy(anchorPt.y)}
          r={5}
          fill="#FFFFFF"
          stroke="#168BFF"
          strokeWidth={2}
        />
      )}
    </svg>
  );
};
