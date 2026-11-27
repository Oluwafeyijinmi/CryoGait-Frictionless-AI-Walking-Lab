import React from 'react';
import { Pause, Play, RotateCcw, RefreshCw } from 'lucide-react';
import { EvolutionConfig, GaitType, GenerationSummary, PhysicsConfig } from '../sim/types';
import { getGaitDescription } from '../sim/gaitClassifier';
import { ArenaViewMode } from './IceArenaCanvas';
import { FitnessChart } from './FitnessChart';

export interface HudSnapshot {
  generation: number;
  elapsed: number;
  leaderDistance: number;
  leaderSpeed: number;
  leaderGait: GaitType;
  allTimeRecord: number;
  allTimeGait: GaitType;
  gen1Best: number | null;
  replayGeneration: number | null;
}

interface ControlDeckProps {
  hud: HudSnapshot;
  isPlaying: boolean;
  isFastForwarding: boolean;
  speed: 1 | 2 | 5;
  viewMode: ArenaViewMode;
  physicsConfig: PhysicsConfig;
  evoConfig: EvolutionConfig;
  showVectors: boolean;
  showScuffs: boolean;
  showTrajectory: boolean;
  history: readonly GenerationSummary[];
  onTogglePlay: () => void;
  onRestartTrial: () => void;
  onResetLab: () => void;
  onSpeedChange: (speed: 1 | 2 | 5) => void;
  onViewModeChange: (mode: ArenaViewMode) => void;
  onPhysicsChange: (patch: Partial<PhysicsConfig>) => void;
  onEvoChange: (patch: Partial<EvolutionConfig>) => void;
  onToggleVectors: (v: boolean) => void;
  onToggleScuffs: (v: boolean) => void;
  onToggleTrajectory: (v: boolean) => void;
  onSelectGen: (gen: number) => void;
  onExitReplay: () => void;
}

const FRICTION_PRESETS = [
  { label: 'Mirror', value: 0.008 },
  { label: 'Ice', value: 0.025 },
  { label: 'Frost', value: 0.09 },
  { label: 'Rubber', value: 0.5 },
] as const;

export const ControlDeck: React.FC<ControlDeckProps> = ({
  hud,
  isPlaying,
  isFastForwarding,
  speed,
  viewMode,
  physicsConfig,
  evoConfig,
  showVectors,
  showScuffs,
  showTrajectory,
  history,
  onTogglePlay,
  onRestartTrial,
  onResetLab,
  onSpeedChange,
  onViewModeChange,
  onPhysicsChange,
  onEvoChange,
  onToggleVectors,
  onToggleScuffs,
  onToggleTrajectory,
  onSelectGen,
  onExitReplay,
}) => {
  const trialProgress = Math.min(100, (hud.elapsed / physicsConfig.trialDuration) * 100);

  return (
    <aside
      aria-label="Simulation controls and telemetry"
      className="w-full lg:w-[356px] lg:shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col overflow-y-auto"
    >
      {/* Playback & Speed Row */}
      <div className="p-4 border-b border-slate-200 space-y-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={isFastForwarding}
            className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Resume'}</span>
          </button>
          <button
            type="button"
            onClick={onRestartTrial}
            disabled={isFastForwarding}
            aria-label="Restart current trial"
            title="Restart current trial"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
          <button
            type="button"
            onClick={onResetLab}
            disabled={isFastForwarding}
            aria-label="Reset evolution to Generation 1"
            title="Reset evolution to Generation 1"
            className="inline-flex items-center justify-center p-2 text-xs font-medium rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-rose-600 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Speed & View Mode Segmented Controls */}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center p-0.5 bg-slate-100 rounded-md" role="group" aria-label="Simulation speed">
            {([1, 2, 5] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onSpeedChange(s)}
                className={`flex-1 py-1.5 text-xs font-mono font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  speed === s
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 bg-slate-100 rounded-md" role="group" aria-label="Camera display mode">
            {(
              [
                { id: 'swarm', label: 'Swarm' },
                { id: 'champion', label: 'Solo' },
                { id: 'compare', label: 'vs G1' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onViewModeChange(m.id)}
                className={`flex-1 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  viewMode === m.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {hud.replayGeneration !== null && (
          <div className="flex items-center justify-between pt-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
            <span>Replaying Gen {hud.replayGeneration} Champion</span>
            <button
              type="button"
              onClick={onExitReplay}
              className="font-semibold text-amber-900 underline hover:no-underline cursor-pointer"
            >
              Return Live
            </button>
          </div>
        )}
      </div>

      {/* Live Telemetry Block */}
      <div className="p-4 border-b border-slate-200 space-y-3">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Generation</div>
            <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
              {hud.replayGeneration !== null ? hud.replayGeneration : hud.generation}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] font-medium text-slate-500">Trial Clock</div>
            <div className="text-sm font-mono tabular-nums text-slate-700">
              {hud.elapsed.toFixed(1)}s / {physicsConfig.trialDuration.toFixed(0)}s
            </div>
          </div>
        </div>

        {/* Hairline Trial Progress Bar */}
        <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-sky-600"
            style={{ width: `${trialProgress}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-4 pt-1">
          <div>
            <div className="text-[11px] text-slate-500">Leader Distance</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-slate-900">
              {hud.leaderDistance.toFixed(2)}
              <span className="text-xs font-normal text-slate-400 ml-1">m</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">All-Time Best</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-sky-700">
              {hud.allTimeRecord.toFixed(2)}
              <span className="text-xs font-normal text-slate-400 ml-1">m</span>
            </div>
          </div>
        </div>

        {/* Discovered Gait Strategy Callout (clean unboxed text hierarchy) */}
        <div className="pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Observed Exploit</span>
            <span className="font-mono font-semibold text-slate-900">{hud.leaderGait}</span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500 mt-1">
            {getGaitDescription(hud.leaderGait)}
          </p>
        </div>
      </div>

      {/* Physics & Evolution Sliders */}
      <div className="p-4 border-b border-slate-200 space-y-4">
        {/* Surface Friction Control */}
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <label htmlFor="friction-slider" className="text-xs font-semibold text-slate-800">
              Surface Friction (μ)
            </label>
            <span className="text-xs font-mono tabular-nums text-sky-700 font-medium">
              {physicsConfig.friction.toFixed(3)}
            </span>
          </div>
          <input
            id="friction-slider"
            type="range"
            min={0.005}
            max={0.6}
            step={0.005}
            value={physicsConfig.friction}
            onChange={(e) => onPhysicsChange({ friction: parseFloat(e.target.value) })}
            className="w-full lab-slider"
          />
          <div className="grid grid-cols-4 gap-1 mt-2">
            {FRICTION_PRESETS.map((preset) => {
              const active = Math.abs(physicsConfig.friction - preset.value) < 0.004;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onPhysicsChange({ friction: preset.value })}
                  className={`py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Gravity Slider */}
        <div>
          <div className="flex items-baseline justify-between mb-1">
            <label htmlFor="gravity-slider" className="text-xs font-medium text-slate-700">
              Gravity (g)
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {physicsConfig.gravity.toFixed(1)} m/s²
            </span>
          </div>
          <input
            id="gravity-slider"
            type="range"
            min={3.0}
            max={15.0}
            step={0.2}
            value={physicsConfig.gravity}
            onChange={(e) => onPhysicsChange({ gravity: parseFloat(e.target.value) })}
            className="w-full lab-slider"
          />
        </div>

        {/* Mutation Rate Slider */}
        <div>
          <div className="flex items-baseline justify-between mb-1">
            <label htmlFor="mutation-slider" className="text-xs font-medium text-slate-700">
              Mutation Rate
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-600">
              {Math.round(evoConfig.mutationRate * 100)}%
            </span>
          </div>
          <input
            id="mutation-slider"
            type="range"
            min={0.05}
            max={0.4}
            step={0.01}
            value={evoConfig.mutationRate}
            onChange={(e) => onEvoChange({ mutationRate: parseFloat(e.target.value) })}
            className="w-full lab-slider"
          />
        </div>

        {/* Visual Overlays */}
        <div className="pt-1 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showVectors}
              onChange={(e) => onToggleVectors(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>Force Vectors</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showScuffs}
              onChange={(e) => onToggleScuffs(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>Ice Scuffs</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={showTrajectory}
              onChange={(e) => onToggleTrajectory(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>COM Path</span>
          </label>
        </div>
      </div>

      {/* Embedded Compact Fitness Progression Curve */}
      <div className="p-4 flex-1">
        <div className="text-xs font-semibold text-slate-800 mb-2">Fitness Progression</div>
        <FitnessChart
          history={history}
          selectedGen={hud.replayGeneration}
          onSelectGen={onSelectGen}
          height={138}
          compact
        />
      </div>
    </aside>
  );
};
