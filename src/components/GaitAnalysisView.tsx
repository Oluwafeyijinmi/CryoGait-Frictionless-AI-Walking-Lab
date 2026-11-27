import React from 'react';
import { ACTUATOR_LABELS, ACTUATOR_NAMES, GaitType, GenerationSummary, Genome } from '../sim/types';
import { getGaitDescription } from '../sim/gaitClassifier';
import { FitnessChart } from './FitnessChart';

interface GaitAnalysisViewProps {
  history: readonly GenerationSummary[];
  activeGenome: Genome | null;
  activeGait: GaitType;
  selectedGen: number | null;
  onSelectGen: (gen: number) => void;
  onWatchGenOnIce: (gen: number) => void;
}

const SENSOR_NAMES = [
  'Torso Lean',
  'Angular Vel',
  'Pelvis Height',
  'Forward Speed',
  'Foot Contact',
  'Torso on Ice',
] as const;

export const GaitAnalysisView: React.FC<GaitAnalysisViewProps> = ({
  history,
  activeGenome,
  activeGait,
  selectedGen,
  onSelectGen,
  onWatchGenOnIce,
}) => {
  const latest = history[history.length - 1] ?? null;
  const inspected =
    (selectedGen ? history.find((h) => h.generation === selectedGen) : null) ?? latest;

  const genomeToPlot = inspected?.championGenome ?? activeGenome;
  const gaitToShow = inspected?.championGait ?? activeGait;

  // Build normalized CPG waveform curves for the 4 leg joints over 1 full cycle
  const legIndices = [0, 1, 2, 3]; // lHip, lKnee, rHip, rKnee
  const legColors = ['#0284C7', '#38BDF8', '#E11D48', '#FB7185'];

  const gaitTotals: Record<string, number> = {};
  const recentWindow = history.slice(-5);
  for (const h of recentWindow) {
    for (const [k, v] of Object.entries(h.gaitCounts)) {
      gaitTotals[k] = (gaitTotals[k] ?? 0) + (v ?? 0);
    }
  }
  const totalSamples = Math.max(
    1,
    Object.values(gaitTotals).reduce((a, b) => a + b, 0)
  );
  const sortedGaits = Object.entries(gaitTotals).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex-1 overflow-y-auto bg-[#F6F9FC] p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Gait & Exploit Analysis
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Empirical progression from chaotic early torque patterns to friction-exploiting locomotion cycles.
            </p>
          </div>
          {inspected && (
            <button
              type="button"
              onClick={() => onWatchGenOnIce(inspected.generation)}
              className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              Watch Gen {inspected.generation} on Ice
            </button>
          )}
        </div>

        {/* Full-Width Evolution Curve */}
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Distance Across Generations
            </h2>
            {inspected && (
              <div className="text-xs font-mono tabular-nums text-slate-500">
                Gen {inspected.generation} · Best {inspected.bestDistance.toFixed(2)}m · Mean{' '}
                {inspected.meanDistance.toFixed(2)}m · Peak {inspected.peakSpeed.toFixed(2)} m/s
              </div>
            )}
          </div>
          <FitnessChart
            history={history}
            selectedGen={inspected?.generation ?? null}
            onSelectGen={onSelectGen}
            height={230}
          />
        </section>

        {/* Bottom 2-Column Split: CPG Oscillator Waves + Proprioceptive Weights */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Leg Oscillator Phase Graph */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Leg Central Pattern Generator (1 Cycle)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Synchronized left/right hip waves indicate dolphin-diving; opposite phases indicate alternating strides.
                </p>
              </div>
              {genomeToPlot && (
                <span className="text-xs font-mono tabular-nums text-sky-700 whitespace-nowrap">
                  f = {genomeToPlot.frequency.toFixed(2)} Hz
                </span>
              )}
            </div>

            {genomeToPlot ? (
              <>
                <div className="flex flex-wrap gap-4 text-[11px] text-slate-600 mb-2">
                  {legIndices.map((jIdx, idx) => (
                    <span key={jIdx} className="inline-flex items-center gap-1.5">
                      <span
                        className="inline-block w-3 h-0.5"
                        style={{ backgroundColor: legColors[idx] }}
                      />
                      <span>{ACTUATOR_LABELS[ACTUATOR_NAMES[jIdx]]}</span>
                    </span>
                  ))}
                </div>
                <svg
                  viewBox="0 0 540 190"
                  className="w-full h-auto border border-slate-100 rounded bg-slate-50/50"
                  role="img"
                  aria-label="Leg joint oscillator phase waveforms"
                >
                  <line x1={32} x2={524} y1={95} y2={95} stroke="#CBD5E1" strokeDasharray="3 3" />
                  <text x={26} y={32} textAnchor="end" className="fill-slate-400 font-mono" style={{ fontSize: 9 }}>
                    +90°
                  </text>
                  <text x={26} y={98} textAnchor="end" className="fill-slate-400 font-mono" style={{ fontSize: 9 }}>
                    0°
                  </text>
                  <text x={26} y={166} textAnchor="end" className="fill-slate-400 font-mono" style={{ fontSize: 9 }}>
                    -90°
                  </text>

                  {legIndices.map((jIdx, cIdx) => {
                    const gene = genomeToPlot.joints[jIdx];
                    const pts: string[] = [];
                    const steps = 64;
                    for (let s = 0; s <= steps; s++) {
                      const phase = (s / steps) * Math.PI * 2;
                      const val =
                        gene.bias +
                        gene.amp1 * Math.sin(phase + gene.phase1) +
                        gene.amp2 * Math.sin(2 * phase + gene.phase2);
                      const clamped = Math.max(-1.8, Math.min(1.8, val));
                      const x = 32 + (s / steps) * 492;
                      const y = 95 - (clamped / 1.8) * 72;
                      pts.push(`${s === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
                    }
                    return (
                      <path
                        key={jIdx}
                        d={pts.join(' ')}
                        fill="none"
                        stroke={legColors[cIdx]}
                        strokeWidth={2}
                      />
                    );
                  })}
                </svg>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-10">
                No active genome data yet.
              </div>
            )}

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-start justify-between gap-4">
              <div>
                <div className="text-[11px] text-slate-400">Dominant Strategy</div>
                <div className="text-sm font-semibold text-slate-900">{gaitToShow}</div>
                <p className="text-xs text-slate-500 mt-0.5">{getGaitDescription(gaitToShow)}</p>
              </div>
            </div>
          </section>

          {/* Proprioceptive Feedback & Recent Swarm Distribution */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Recent Population Strategies
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribution across the last {Math.max(1, recentWindow.length)} evaluated generations.
              </p>

              {sortedGaits.length === 0 ? (
                <p className="text-xs text-slate-400 mt-4">
                  Complete Generation 1 or run Fast-Forward to observe population strategy shifts.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {sortedGaits.map(([gait, count]) => {
                    const pct = (count / totalSamples) * 100;
                    return (
                      <div key={gait} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700">{gait}</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-sky-600 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {genomeToPlot && (
              <div className="pt-4 border-t border-slate-100">
                <h3 className="text-xs font-semibold text-slate-800 mb-2">
                  Champion Proprioceptive Sensitivity (Hips)
                </h3>
                <div className="space-y-2">
                  {SENSOR_NAMES.map((name, sIdx) => {
                    const avgWeight =
                      (genomeToPlot.joints[0].sensorWeights[sIdx] +
                        genomeToPlot.joints[2].sensorWeights[sIdx]) *
                      0.5;
                    const mag = Math.min(100, (Math.abs(avgWeight) / 1.5) * 100);
                    return (
                      <div key={name} className="grid grid-cols-[100px_1fr_42px] items-center gap-2 text-[11px]">
                        <span className="text-slate-600 truncate">{name}</span>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={avgWeight >= 0 ? 'h-full bg-sky-600' : 'h-full bg-rose-500'}
                            style={{ width: `${mag}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-right text-slate-500">
                          {avgWeight >= 0 ? '+' : ''}
                          {avgWeight.toFixed(2)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
