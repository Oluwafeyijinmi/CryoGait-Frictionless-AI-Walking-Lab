import React, { useState } from 'react';
import { GenerationSummary } from '../sim/types';

interface FitnessChartProps {
  history: readonly GenerationSummary[];
  selectedGen: number | null;
  onSelectGen: (gen: number) => void;
  height?: number;
  compact?: boolean;
}

export const FitnessChart: React.FC<FitnessChartProps> = ({
  history,
  selectedGen,
  onSelectGen,
  height = 148,
  compact = false,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (history.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center border border-slate-200 bg-slate-50/70 rounded-md px-4 text-center"
        style={{ height }}
      >
        <p className="text-xs font-medium text-slate-600">Awaiting Generation 1 results</p>
        <p className="text-[11px] text-slate-400 mt-1">
          Complete the 12s trial or click Evolve +10 Gens to plot the learning curve.
        </p>
      </div>
    );
  }

  const width = compact ? 300 : 680;
  const padLeft = compact ? 34 : 44;
  const padRight = 14;
  const padTop = 14;
  const padBottom = compact ? 22 : 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allValues = history.flatMap((h) => [h.bestDistance, h.meanDistance, 0]);
  const rawMin = Math.min(...allValues, -1);
  const rawMax = Math.max(...allValues, 5);
  const yMin = Math.floor(rawMin);
  const yMax = Math.ceil(rawMax * 1.12);
  const ySpan = Math.max(1, yMax - yMin);

  const xAt = (idx: number) => {
    if (history.length === 1) return padLeft + plotW * 0.5;
    return padLeft + (idx / (history.length - 1)) * plotW;
  };
  const yAt = (val: number) => padTop + plotH - ((val - yMin) / ySpan) * plotH;

  const bestPath = history
    .map((h, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(h.bestDistance).toFixed(1)}`)
    .join(' ');
  const meanPath = history
    .map((h, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(h.meanDistance).toFixed(1)}`)
    .join(' ');

  const areaPath =
    history.length > 1
      ? `${bestPath} L ${xAt(history.length - 1).toFixed(1)} ${yAt(0).toFixed(1)} L ${xAt(0).toFixed(1)} ${yAt(0).toFixed(1)} Z`
      : '';

  const zeroY = yAt(0);
  const yTicks = [yMin, 0, Math.round(yMax * 0.5), yMax].filter(
    (v, i, arr) => arr.indexOf(v) === i && v >= yMin && v <= yMax
  );

  const activeIdx = hoveredIndex ?? (selectedGen ? history.findIndex((h) => h.generation === selectedGen) : -1);
  const activePoint = activeIdx >= 0 && activeIdx < history.length ? history[activeIdx] : null;

  return (
    <div className="relative select-none">
      <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-sky-600" />
            <span>Best</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 border-t border-dashed border-slate-400" />
            <span>Mean</span>
          </span>
        </div>
        {activePoint ? (
          <span className="font-mono tabular-nums text-slate-700">
            Gen {activePoint.generation} · {activePoint.bestDistance.toFixed(1)}m · {activePoint.championGait}
          </span>
        ) : (
          <span className="text-slate-400">Click point to replay</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto block border border-slate-200/90 rounded-md bg-white"
        role="img"
        aria-label="Evolutionary distance curve across generations"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        {/* Horizontal grid lines */}
        {yTicks.map((tick) => {
          const y = yAt(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke={tick === 0 ? '#94A3B8' : '#E2E8F0'}
                strokeWidth={tick === 0 ? 1 : 0.75}
                strokeDasharray={tick === 0 ? '3 3' : undefined}
              />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 font-mono"
                style={{ fontSize: compact ? 9 : 10 }}
              >
                {tick}m
              </text>
            </g>
          );
        })}

        {/* Zero line fill under Best curve */}
        {areaPath && <path d={areaPath} fill="rgba(2, 132, 199, 0.08)" />}

        {/* Mean curve */}
        <path
          d={meanPath}
          fill="none"
          stroke="#94A3B8"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />

        {/* Best curve */}
        <path
          d={bestPath}
          fill="none"
          stroke="#0284C7"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Baseline marker */}
        <line
          x1={padLeft}
          x2={padLeft}
          y1={padTop}
          y2={height - padBottom}
          stroke="#CBD5E1"
          strokeWidth={1}
        />

        {/* Data points (clickable to inspect any generation) */}
        {history.map((h, i) => {
          const cx = xAt(i);
          const cy = yAt(h.bestDistance);
          const isSelected = selectedGen === h.generation;
          const isHovered = hoveredIndex === i;
          return (
            <g key={h.generation}>
              {(isSelected || isHovered) && (
                <line
                  x1={cx}
                  x2={cx}
                  y1={padTop}
                  y2={height - padBottom}
                  stroke="#0284C7"
                  strokeOpacity={0.25}
                  strokeWidth={1}
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isSelected || isHovered ? 4.5 : history.length > 24 ? 2.2 : 3}
                className="cursor-pointer transition-transform"
                fill={isSelected ? '#D97706' : '#0284C7'}
                stroke="#FFFFFF"
                strokeWidth={1.5}
                onMouseEnter={() => setHoveredIndex(i)}
                onClick={() => onSelectGen(h.generation)}
              />
              {/* Larger invisible hit target */}
              <circle
                cx={cx}
                cy={cy}
                r={10}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIndex(i)}
                onClick={() => onSelectGen(h.generation)}
              />
            </g>
          );
        })}

        {/* X-axis labels */}
        <text
          x={padLeft}
          y={height - 6}
          textAnchor="start"
          className="fill-slate-400 font-mono"
          style={{ fontSize: compact ? 9 : 10 }}
        >
          Gen {history[0].generation}
        </text>
        {history.length > 1 && (
          <text
            x={width - padRight}
            y={height - 6}
            textAnchor="end"
            className="fill-slate-400 font-mono"
            style={{ fontSize: compact ? 9 : 10 }}
          >
            Gen {history[history.length - 1].generation}
          </text>
        )}
        {zeroY > padTop + 12 && zeroY < height - padBottom - 8 && null}
      </svg>
    </div>
  );
};
