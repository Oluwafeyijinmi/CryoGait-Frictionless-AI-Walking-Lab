import React from 'react';
import { Play, GitCompare } from 'lucide-react';
import { GenerationSummary } from '../sim/types';
import { getGaitDescription } from '../sim/gaitClassifier';

interface HallOfFameViewProps {
  history: readonly GenerationSummary[];
  onWatchGen: (gen: number) => void;
  onCompareWithGen1: (gen: number) => void;
  onFastForward: () => void;
  isFastForwarding: boolean;
}

export const HallOfFameView: React.FC<HallOfFameViewProps> = ({
  history,
  onWatchGen,
  onCompareWithGen1,
  onFastForward,
  isFastForwarding,
}) => {
  // Always include Gen 1 baseline + every new distance record + latest generation
  const milestones: GenerationSummary[] = [];
  let runningBest = -Infinity;

  for (let i = 0; i < history.length; i++) {
    const h = history[i];
    const isFirst = i === 0;
    const isLatest = i === history.length - 1;
    const isRecord = h.bestDistance > runningBest + 0.35;
    if (isRecord) runningBest = h.bestDistance;
    const alreadyHasGenome = milestones.some((m) => m.championGenome.id === h.championGenome.id);
    if (isFirst || isRecord || (isLatest && !alreadyHasGenome)) {
      if (!milestones.some((m) => m.generation === h.generation)) {
        milestones.push(h);
      }
    }
  }

  // Show newest breakthroughs first, keeping Gen 1 visible as reference
  const ordered = [...milestones].reverse();

  return (
    <div className="flex-1 overflow-y-auto bg-[#F6F9FC] p-6 lg:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Evolutionary Hall of Fame
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Saved milestone genomes from early chaotic flailers to later ice-sliding and dolphin-diving breakthroughs.
            </p>
          </div>
          <button
            type="button"
            onClick={onFastForward}
            disabled={isFastForwarding}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isFastForwarding ? 'Evolving...' : 'Evolve +10 Generations'}
          </button>
        </div>

        {ordered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
            <h2 className="text-base font-semibold text-slate-900">No generations archived yet</h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Let Generation 1 finish its 12-second ice trial, or click Evolve +10 Generations to discover early sliding and diving exploits immediately.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ordered.map((entry) => {
              const isBaseline = entry.generation === 1;
              return (
                <article
                  key={entry.generation}
                  className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                      <span>
                        Gen {entry.generation} · μ {entry.frictionAtEval.toFixed(3)} ·{' '}
                        {entry.championGenome.frequency.toFixed(2)} Hz
                      </span>
                      {isBaseline && (
                        <span className="text-rose-600 font-medium">Baseline</span>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-lg font-semibold text-slate-900">
                        {entry.championGait}
                      </h2>
                      <div className="text-xl font-mono font-semibold tabular-nums text-sky-700">
                        {entry.bestDistance.toFixed(2)}
                        <span className="text-xs font-normal text-slate-400 ml-0.5">m</span>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-500">
                      {getGaitDescription(entry.championGait)}
                    </p>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <span className="text-slate-400 block">Swarm Mean</span>
                        <span className="font-mono tabular-nums text-slate-700 font-medium">
                          {entry.meanDistance.toFixed(2)} m
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Peak Glide Speed</span>
                        <span className="font-mono tabular-nums text-slate-700 font-medium">
                          {entry.peakSpeed.toFixed(2)} m/s
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onWatchGen(entry.generation)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Replay on Ice</span>
                    </button>
                    {!isBaseline && (
                      <button
                        type="button"
                        onClick={() => onCompareWithGen1(entry.generation)}
                        aria-label={`Race Generation ${entry.generation} against Generation 1`}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <GitCompare className="w-3.5 h-3.5" />
                        <span>vs G1</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
