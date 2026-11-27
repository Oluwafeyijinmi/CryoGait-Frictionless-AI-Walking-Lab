import { useCallback, useEffect, useRef, useState } from 'react';
import { FastForward } from 'lucide-react';
import {
  DEFAULT_EVOLUTION_CONFIG,
  DEFAULT_PHYSICS_CONFIG,
  EvolutionConfig,
  GaitType,
  GenerationSummary,
  Genome,
  PhysicsConfig,
  RagdollState,
} from './sim/types';
import { createRng, Rng } from './sim/rng';
import {
  breedNextGeneration,
  createInitialPopulation,
  evaluateGenerationHeadless,
  summarizeGeneration,
} from './sim/evolution';
import { applyUserImpulse, createRagdoll, getCenterOfMass, stepRagdoll } from './sim/physics';
import { cloneGenome } from './sim/genome';
import { ArenaRenderSource, ArenaViewMode, IceArenaCanvas } from './components/IceArenaCanvas';
import { ControlDeck, HudSnapshot } from './components/ControlDeck';
import { GaitAnalysisView } from './components/GaitAnalysisView';
import { HallOfFameView } from './components/HallOfFameView';

type ActiveTab = 'arena' | 'analysis' | 'hof';

interface EngineState {
  rng: Rng;
  generation: number;
  populationGenomes: Genome[];
  gen1ChampionGenome: Genome | null;
  history: GenerationSummary[];
  allTimeRecord: number;
  allTimeGait: GaitType;
  elapsed: number;
  isPlaying: boolean;
  isArenaVisible: boolean;
  speed: 1 | 2 | 5;
  physicsConfig: PhysicsConfig;
  evoConfig: EvolutionConfig;
  replayGeneration: number | null;
  fastForwardToken: number;
}

const INITIAL_SEED = 202604;

function surfaceLabel(mu: number): string {
  if (mu <= 0.014) return 'Mirror Cryo-Ice';
  if (mu <= 0.045) return 'Wet Glacial Ice';
  if (mu <= 0.14) return 'Packed Frost';
  return 'Grip Rubber Mat';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('arena');
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2 | 5>(1);
  const [viewMode, setViewMode] = useState<ArenaViewMode>('swarm');
  const [physicsConfig, setPhysicsConfig] = useState<PhysicsConfig>(DEFAULT_PHYSICS_CONFIG);
  const [evoConfig, setEvoConfig] = useState<EvolutionConfig>(DEFAULT_EVOLUTION_CONFIG);
  const [showVectors, setShowVectors] = useState(false);
  const [showScuffs, setShowScuffs] = useState(true);
  const [showTrajectory, setShowTrajectory] = useState(true);
  const [history, setHistory] = useState<GenerationSummary[]>([]);
  const [fastForwardProgress, setFastForwardProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [selectedAnalysisGen, setSelectedAnalysisGen] = useState<number | null>(null);

  // Initialize deterministic population immediately on mount
  const initOnceRef = useRef<{
    engine: EngineState;
    renderSource: ArenaRenderSource;
  } | null>(null);

  if (!initOnceRef.current) {
    const rng = createRng(INITIAL_SEED);
    const initialGenomes = createInitialPopulation(DEFAULT_EVOLUTION_CONFIG.populationSize, rng, 1);
    const ragdolls = initialGenomes.map((g) => createRagdoll(g, 0, false));

    initOnceRef.current = {
      engine: {
        rng,
        generation: 1,
        populationGenomes: initialGenomes,
        gen1ChampionGenome: null,
        history: [],
        allTimeRecord: 0,
        allTimeGait: 'Chaotic Flail',
        elapsed: 0,
        isPlaying: true,
        isArenaVisible: true,
        speed: 1,
        physicsConfig: DEFAULT_PHYSICS_CONFIG,
        evoConfig: DEFAULT_EVOLUTION_CONFIG,
        replayGeneration: null,
        fastForwardToken: 0,
      },
      renderSource: {
        ragdolls,
        ghostRagdoll: null,
        scuffs: [],
        particles: [],
        cameraX: 0,
        gen1BestDistance: null,
        allTimeRecord: 0,
        focusedId: null,
        replayGeneration: null,
        physicsConfig: DEFAULT_PHYSICS_CONFIG,
        viewMode: 'swarm',
        showVectors: false,
        showScuffs: true,
        showTrajectory: true,
      },
    };
  }

  const engineRef = useRef<EngineState>(initOnceRef.current.engine);
  const renderSourceRef = useRef<ArenaRenderSource>(initOnceRef.current.renderSource);
  const renderHookRef = useRef<(() => void) | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    generation: 1,
    elapsed: 0,
    leaderDistance: 0,
    leaderSpeed: 0,
    leaderGait: 'Chaotic Flail',
    allTimeRecord: 0,
    allTimeGait: 'Chaotic Flail',
    gen1Best: null,
    replayGeneration: null,
  });

  const spawnCurrentGeneration = useCallback((replayGen: number | null = null) => {
    const eng = engineRef.current;
    const src = renderSourceRef.current;

    eng.elapsed = 0;
    eng.replayGeneration = replayGen;
    src.replayGeneration = replayGen;
    src.scuffs = [];
    src.particles = [];
    src.cameraX = 0;
    src.focusedId = null;

    if (replayGen !== null) {
      const target = eng.history.find((h) => h.generation === replayGen);
      if (target) {
        src.ragdolls = [createRagdoll(cloneGenome(target.championGenome), 0, false)];
      }
    } else {
      src.ragdolls = eng.populationGenomes.map((g) => createRagdoll(g, 0, false));
    }

    // Prepare Gen 1 ghost if we have evaluated Gen 1 already
    const gen1Entry = eng.history[0];
    const ghostGenome = eng.gen1ChampionGenome ?? gen1Entry?.championGenome ?? null;
    src.ghostRagdoll = ghostGenome ? createRagdoll(cloneGenome(ghostGenome), 0, true) : null;
    src.gen1BestDistance = gen1Entry ? gen1Entry.bestDistance : null;
    src.allTimeRecord = eng.allTimeRecord;
  }, []);

  const syncHudFromEngine = useCallback(() => {
    const eng = engineRef.current;
    const src = renderSourceRef.current;
    let leader = src.ragdolls[0] ?? null;
    if (src.focusedId) {
      leader = src.ragdolls.find((r) => r.id === src.focusedId) ?? leader;
    } else {
      for (let i = 1; i < src.ragdolls.length; i++) {
        if (src.ragdolls[i].telemetry.currentX > (leader?.telemetry.currentX ?? -Infinity)) {
          leader = src.ragdolls[i];
        }
      }
    }

    const com = leader ? getCenterOfMass(leader.nodes) : { x: 0, vx: 0 };
    const leaderDist = leader ? com.x - leader.telemetry.startX : 0;

    setHud({
      generation: eng.generation,
      elapsed: eng.elapsed,
      leaderDistance: leaderDist,
      leaderSpeed: com.vx,
      leaderGait: leader ? leader.gait : 'Chaotic Flail',
      allTimeRecord: Math.max(eng.allTimeRecord, leaderDist),
      allTimeGait: eng.allTimeGait,
      gen1Best: eng.history[0]?.bestDistance ?? null,
      replayGeneration: eng.replayGeneration,
    });
  }, []);

  // Keep engine visibility flag synced with activeTab so offscreen tabs never burn CPU
  useEffect(() => {
    engineRef.current.isArenaVisible = activeTab === 'arena';
    if (activeTab === 'arena') {
      requestAnimationFrame(() => renderHookRef.current?.());
    }
  }, [activeTab]);

  // Main physics simulation loop (single mount, compositor-friendly pacing)
  useEffect(() => {
    let rafId = 0;
    let timeoutId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let accumulator = 0;
    let uiFrameCounter = 0;

    const scheduleNext = (workMs: number) => {
      if (disposed) return;
      // Yield a macrotask so the browser compositor always commits painted frames cleanly
      const delay = workMs > 8 ? 20 : 12;
      timeoutId = window.setTimeout(() => {
        if (!disposed) {
          rafId = requestAnimationFrame(tick);
        }
      }, delay);
    };

    const tick = (now: number) => {
      if (disposed) return;
      const frameStart = performance.now();
      const eng = engineRef.current;
      const src = renderSourceRef.current;
      const dtMs = Math.min(50, Math.max(0, now - lastTs));
      lastTs = now;

      if (eng.isArenaVisible && eng.isPlaying && eng.fastForwardToken === 0) {
        const fixedDt = eng.physicsConfig.dt;
        accumulator += (dtMs / 1000) * eng.speed;
        const maxSteps = Math.min(eng.speed * 2, 6);
        let stepsRun = 0;

        while (accumulator >= fixedDt && stepsRun < maxSteps) {
          accumulator -= fixedDt;
          stepsRun += 1;
          eng.elapsed += fixedDt;

          // Determine leader before stepping so we only spawn scuff/particle VFX for foreground actors
          let leaderIdx = 0;
          if (src.focusedId) {
            const idx = src.ragdolls.findIndex((r) => r.id === src.focusedId);
            if (idx >= 0) leaderIdx = idx;
          } else {
            for (let i = 1; i < src.ragdolls.length; i++) {
              if (src.ragdolls[i].telemetry.currentX > src.ragdolls[leaderIdx].telemetry.currentX) {
                leaderIdx = i;
              }
            }
          }

          for (let i = 0; i < src.ragdolls.length; i++) {
            const collectVfx = i === leaderIdx || src.viewMode !== 'swarm';
            const fx = stepRagdoll(src.ragdolls[i], eng.physicsConfig, collectVfx);
            if (fx) {
              if (fx.scuffs.length > 0) {
                for (const s of fx.scuffs) src.scuffs.push(s);
                if (src.scuffs.length > 220) src.scuffs.splice(0, src.scuffs.length - 220);
              }
              if (fx.particles.length > 0) {
                for (const p of fx.particles) src.particles.push(p);
                if (src.particles.length > 80) src.particles.splice(0, src.particles.length - 80);
              }
            }
          }

          if (src.viewMode === 'compare' && src.ghostRagdoll) {
            stepRagdoll(src.ghostRagdoll, eng.physicsConfig, false);
          }

          // Age ice scuffs & frost particles
          for (let i = src.scuffs.length - 1; i >= 0; i--) {
            src.scuffs[i].age += fixedDt;
            if (src.scuffs[i].age > 9) src.scuffs.splice(i, 1);
          }
          for (let i = src.particles.length - 1; i >= 0; i--) {
            const p = src.particles[i];
            p.life += fixedDt;
            p.vy -= eng.physicsConfig.gravity * 0.45 * fixedDt;
            p.x += p.vx * fixedDt;
            p.y = Math.max(0.01, p.y + p.vy * fixedDt);
            if (p.life >= p.maxLife) src.particles.splice(i, 1);
          }

          // Smooth camera tracking of leader
          const activeLeader = src.ragdolls[leaderIdx];
          if (activeLeader) {
            const targetX = activeLeader.telemetry.currentX;
            src.cameraX += (targetX - src.cameraX) * 0.12;
          }

          // Trial completion check
          if (eng.elapsed >= eng.physicsConfig.trialDuration) {
            if (eng.replayGeneration !== null) {
              spawnCurrentGeneration(eng.replayGeneration);
            } else {
              const evalRes = summarizeGeneration(eng.generation, src.ragdolls, eng.physicsConfig);
              eng.history = [...eng.history, evalRes.summary];
              if (eng.generation === 1) {
                eng.gen1ChampionGenome = cloneGenome(evalRes.summary.championGenome);
              }
              if (evalRes.summary.bestDistance > eng.allTimeRecord) {
                eng.allTimeRecord = evalRes.summary.bestDistance;
                eng.allTimeGait = evalRes.summary.championGait;
              }
              eng.generation += 1;
              eng.populationGenomes = breedNextGeneration(
                evalRes.ranked,
                eng.rng,
                eng.evoConfig,
                eng.generation
              );
              setHistory(eng.history);
              spawnCurrentGeneration(null);
            }
            syncHudFromEngine();
            break;
          }
        }

        renderHookRef.current?.();

        uiFrameCounter += 1;
        if (uiFrameCounter >= 8) {
          uiFrameCounter = 0;
          syncHudFromEngine();
        }
      }

      const workMs = performance.now() - frameStart;
      if (eng.isArenaVisible && eng.isPlaying && eng.fastForwardToken === 0) {
        scheduleNext(workMs);
      } else {
        // Idle polling when paused or viewing another tab (100ms, zero paint contention)
        timeoutId = window.setTimeout(() => {
          if (!disposed) {
            lastTs = performance.now();
            rafId = requestAnimationFrame(tick);
          }
        }, 120);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
    };
  }, [spawnCurrentGeneration, syncHudFromEngine]);

  // Keyboard shortcuts (Space: Play/Pause, R: Restart Trial)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (e.code === 'Space') {
        e.preventDefault();
        engineRef.current.isPlaying = !engineRef.current.isPlaying;
        setIsPlaying(engineRef.current.isPlaying);
      } else if (e.key === 'r' || e.key === 'R') {
        spawnCurrentGeneration(engineRef.current.replayGeneration);
        syncHudFromEngine();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [spawnCurrentGeneration, syncHudFromEngine]);

  // Handlers
  const handleTogglePlay = () => {
    engineRef.current.isPlaying = !engineRef.current.isPlaying;
    setIsPlaying(engineRef.current.isPlaying);
  };

  const handleRestartTrial = () => {
    spawnCurrentGeneration(engineRef.current.replayGeneration);
    syncHudFromEngine();
  };

  const handleResetLab = () => {
    const eng = engineRef.current;
    eng.fastForwardToken = 0;
    setFastForwardProgress(null);

    // Fresh seed variation on reset so users can explore new evolutionary paths
    const nextSeed = (INITIAL_SEED + Math.floor(performance.now())) >>> 0;
    eng.rng = createRng(nextSeed);
    eng.generation = 1;
    eng.populationGenomes = createInitialPopulation(eng.evoConfig.populationSize, eng.rng, 1);
    eng.gen1ChampionGenome = null;
    eng.history = [];
    eng.allTimeRecord = 0;
    eng.allTimeGait = 'Chaotic Flail';
    eng.replayGeneration = null;
    eng.isPlaying = true;

    setIsPlaying(true);
    setHistory([]);
    setSelectedAnalysisGen(null);
    spawnCurrentGeneration(null);
    syncHudFromEngine();
  };

  const handleSpeedChange = (nextSpeed: 1 | 2 | 5) => {
    engineRef.current.speed = nextSpeed;
    setSpeed(nextSpeed);
  };

  const handleViewModeChange = (nextMode: ArenaViewMode) => {
    renderSourceRef.current.viewMode = nextMode;
    setViewMode(nextMode);
    if (nextMode === 'compare' && !renderSourceRef.current.ghostRagdoll) {
      const fallback = engineRef.current.populationGenomes[0];
      if (fallback) {
        renderSourceRef.current.ghostRagdoll = createRagdoll(cloneGenome(fallback), 0, true);
      }
    }
    renderHookRef.current?.();
  };

  const handlePhysicsChange = (patch: Partial<PhysicsConfig>) => {
    const next = { ...engineRef.current.physicsConfig, ...patch };
    engineRef.current.physicsConfig = next;
    renderSourceRef.current.physicsConfig = next;
    setPhysicsConfig(next);
    renderHookRef.current?.();
  };

  const handleEvoChange = (patch: Partial<EvolutionConfig>) => {
    const next = { ...engineRef.current.evoConfig, ...patch };
    engineRef.current.evoConfig = next;
    setEvoConfig(next);
  };

  const handleToggleVectors = (v: boolean) => {
    renderSourceRef.current.showVectors = v;
    setShowVectors(v);
    renderHookRef.current?.();
  };

  const handleToggleScuffs = (v: boolean) => {
    renderSourceRef.current.showScuffs = v;
    setShowScuffs(v);
    renderHookRef.current?.();
  };

  const handleToggleTrajectory = (v: boolean) => {
    renderSourceRef.current.showTrajectory = v;
    setShowTrajectory(v);
    renderHookRef.current?.();
  };

  const handleSelectRagdoll = useCallback((id: string) => {
    renderSourceRef.current.focusedId = id;
    syncHudFromEngine();
  }, [syncHudFromEngine]);

  const handleFlickRagdoll = useCallback((id: string, dvx: number, dvy: number) => {
    const target = renderSourceRef.current.ragdolls.find((r) => r.id === id);
    if (!target) return;
    applyUserImpulse(target, dvx, dvy, engineRef.current.physicsConfig.dt / engineRef.current.physicsConfig.substeps);
  }, []);

  const handleSelectGenFromChart = (gen: number) => {
    setSelectedAnalysisGen(gen);
    if (activeTab === 'arena') {
      spawnCurrentGeneration(gen);
      engineRef.current.isPlaying = true;
      setIsPlaying(true);
      syncHudFromEngine();
    }
  };

  const handleWatchGenOnIce = (gen: number) => {
    setSelectedAnalysisGen(gen);
    setActiveTab('arena');
    renderSourceRef.current.viewMode = 'champion';
    setViewMode('champion');
    spawnCurrentGeneration(gen);
    engineRef.current.isPlaying = true;
    setIsPlaying(true);
    syncHudFromEngine();
  };

  const handleCompareWithGen1 = (gen: number) => {
    setSelectedAnalysisGen(gen);
    setActiveTab('arena');
    renderSourceRef.current.viewMode = 'compare';
    setViewMode('compare');
    spawnCurrentGeneration(gen);
    engineRef.current.isPlaying = true;
    setIsPlaying(true);
    syncHudFromEngine();
  };

  const handleExitReplay = () => {
    spawnCurrentGeneration(null);
    engineRef.current.isPlaying = true;
    setIsPlaying(true);
    syncHudFromEngine();
  };

  // Chunked non-blocking Fast-Forward +10 Real Physics Generations
  const handleFastForward10 = () => {
    const eng = engineRef.current;
    if (eng.fastForwardToken !== 0) return;

    const totalBatch = 10;
    const token = Date.now();
    eng.fastForwardToken = token;
    eng.replayGeneration = null;
    setFastForwardProgress({ done: 0, total: totalBatch });

    let completed = 0;

    const runNextChunk = () => {
      if (engineRef.current.fastForwardToken !== token) return;

      const evalRes = evaluateGenerationHeadless(
        eng.generation,
        eng.populationGenomes,
        eng.physicsConfig
      );
      eng.history = [...eng.history, evalRes.summary];
      if (eng.generation === 1) {
        eng.gen1ChampionGenome = cloneGenome(evalRes.summary.championGenome);
      }
      if (evalRes.summary.bestDistance > eng.allTimeRecord) {
        eng.allTimeRecord = evalRes.summary.bestDistance;
        eng.allTimeGait = evalRes.summary.championGait;
      }

      eng.generation += 1;
      eng.populationGenomes = breedNextGeneration(
        evalRes.ranked,
        eng.rng,
        eng.evoConfig,
        eng.generation
      );

      completed += 1;
      setHistory(eng.history);
      setFastForwardProgress({ done: completed, total: totalBatch });

      if (completed < totalBatch) {
        window.setTimeout(runNextChunk, 12);
      } else {
        eng.fastForwardToken = 0;
        setFastForwardProgress(null);
        // Drop the newly evolved population live onto the ice rink!
        spawnCurrentGeneration(null);
        eng.isPlaying = true;
        setIsPlaying(true);
        syncHudFromEngine();
      }
    };

    window.setTimeout(runNextChunk, 12);
  };

  const isFastForwarding = fastForwardProgress !== null;
  const activeLeaderGenome =
    renderSourceRef.current.ragdolls[0]?.genome ??
    history[history.length - 1]?.championGenome ??
    null;

  return (
    <div
      className="h-screen w-full flex flex-col bg-[#F6F9FC] text-slate-900 overflow-hidden"
      data-generation={hud.generation}
      data-best-distance={hud.allTimeRecord.toFixed(2)}
      data-gait={hud.leaderGait}
    >
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-8 overflow-hidden">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#arena"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('arena');
          }}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          CryoGait
        </a>

        {/* Zone 2: Clean single-line text navigation tabs */}
        <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium min-w-0" aria-label="Workspace views">
          {(
            [
              { id: 'arena', label: 'Live Arena', shortLabel: 'Arena' },
              { id: 'analysis', label: 'Gait Analysis', shortLabel: 'Analysis' },
              { id: 'hof', label: 'Hall of Fame', shortLabel: 'Archive' },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-4 -my-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-sky-600 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleFastForward10}
            disabled={isFastForwarding}
            className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs font-semibold rounded-md bg-sky-600 text-white hover:bg-sky-700 disabled:bg-sky-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {fastForwardProgress
                ? `Evolving ${fastForwardProgress.done}/${fastForwardProgress.total}...`
                : 'Evolve +10 Gens'}
            </span>
            <span className="sm:hidden">
              {fastForwardProgress
                ? `${fastForwardProgress.done}/${fastForwardProgress.total}`
                : '+10 Gens'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {activeTab === 'arena' && (
          <>
            {/* Interactive Ice Rink Stage */}
            <section
              aria-label="Frictionless ice simulation arena"
              className="relative flex-1 min-h-[380px] lg:min-h-0 flex flex-col bg-[#EDF4FA]"
            >
              {/* Clean Top-Left Minimal Context Overlay (unboxed text, subtle readability scrim) */}
              <div className="pointer-events-none absolute top-3 left-3 sm:top-4 sm:left-5 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-600 bg-[#F4F8FC]/85 px-2.5 py-1 rounded">
                <span className="font-semibold text-slate-900">
                  {hud.replayGeneration !== null
                    ? `Replay · Gen ${hud.replayGeneration}`
                    : `Generation ${hud.generation}`}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-mono tabular-nums">
                  {surfaceLabel(physicsConfig.friction)} (μ = {physicsConfig.friction.toFixed(3)})
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-mono tabular-nums text-slate-700">
                  {hud.leaderSpeed.toFixed(2)} m/s
                </span>
              </div>

              <div className="flex-1 min-h-0">
                <IceArenaCanvas
                  sourceRef={renderSourceRef}
                  renderHookRef={renderHookRef}
                  onSelectRagdoll={handleSelectRagdoll}
                  onFlickRagdoll={handleFlickRagdoll}
                />
              </div>

              {/* Subtle Bottom Instruction Hairline */}
              <div className="shrink-0 px-5 py-2 bg-white/85 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  Click any ragdoll to focus, or drag across it to push and test ice recovery.
                </span>
                <span className="font-mono tabular-nums text-slate-400">
                  Space: Pause · R: Retry Trial
                </span>
              </div>
            </section>

            {/* Right Laboratory Control & Telemetry Deck */}
            <ControlDeck
              hud={hud}
              isPlaying={isPlaying}
              isFastForwarding={isFastForwarding}
              speed={speed}
              viewMode={viewMode}
              physicsConfig={physicsConfig}
              evoConfig={evoConfig}
              showVectors={showVectors}
              showScuffs={showScuffs}
              showTrajectory={showTrajectory}
              history={history}
              onTogglePlay={handleTogglePlay}
              onRestartTrial={handleRestartTrial}
              onResetLab={handleResetLab}
              onSpeedChange={handleSpeedChange}
              onViewModeChange={handleViewModeChange}
              onPhysicsChange={handlePhysicsChange}
              onEvoChange={handleEvoChange}
              onToggleVectors={handleToggleVectors}
              onToggleScuffs={handleToggleScuffs}
              onToggleTrajectory={handleToggleTrajectory}
              onSelectGen={handleSelectGenFromChart}
              onExitReplay={handleExitReplay}
            />
          </>
        )}

        {activeTab === 'analysis' && (
          <GaitAnalysisView
            history={history}
            activeGenome={activeLeaderGenome}
            activeGait={hud.leaderGait}
            selectedGen={selectedAnalysisGen}
            onSelectGen={setSelectedAnalysisGen}
            onWatchGenOnIce={handleWatchGenOnIce}
          />
        )}

        {activeTab === 'hof' && (
          <HallOfFameView
            history={history}
            onWatchGen={handleWatchGenOnIce}
            onCompareWithGen1={handleCompareWithGen1}
            onFastForward={handleFastForward10}
            isFastForwarding={isFastForwarding}
          />
        )}
      </main>
    </div>
  );
}
