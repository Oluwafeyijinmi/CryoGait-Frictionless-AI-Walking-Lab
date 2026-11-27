import {
  DEFAULT_EVOLUTION_CONFIG,
  DEFAULT_PHYSICS_CONFIG,
  EvolutionConfig,
  GaitType,
  GenerationSummary,
  Genome,
  PhysicsConfig,
  RagdollState,
} from './types';
import { createRng, Rng } from './rng';
import { cloneGenome, createRandomGenome, crossoverGenomes, mutateGenome } from './genome';
import { createRagdoll, stepRagdoll } from './physics';
import { classifyGait } from './gaitClassifier';

export interface PopulationEvaluation {
  summary: GenerationSummary;
  ranked: RagdollState[];
}

export function createInitialPopulation(
  size: number,
  rng: Rng,
  generation = 1
): Genome[] {
  const genomes: Genome[] = [];
  for (let i = 0; i < size; i++) {
    genomes.push(createRandomGenome(rng, generation));
  }
  return genomes;
}

export function summarizeGeneration(
  generation: number,
  ragdolls: RagdollState[],
  physicsConfig: PhysicsConfig
): PopulationEvaluation {
  const ranked = [...ragdolls].sort((a, b) => b.fitness - a.fitness);
  const champion = ranked[0];
  champion.gait = classifyGait(champion.telemetry);

  let sumDist = 0;
  const gaitCounts: Partial<Record<GaitType, number>> = {};

  for (const r of ranked) {
    r.gait = classifyGait(r.telemetry);
    sumDist += r.telemetry.currentX - r.telemetry.startX;
    gaitCounts[r.gait] = (gaitCounts[r.gait] ?? 0) + 1;
  }

  const bestDistance = champion.telemetry.currentX - champion.telemetry.startX;
  const meanDistance = ranked.length > 0 ? sumDist / ranked.length : 0;

  return {
    ranked,
    summary: {
      generation,
      bestDistance,
      meanDistance,
      bestFitness: champion.fitness,
      championGait: champion.gait,
      championGenome: cloneGenome(champion.genome),
      frictionAtEval: physicsConfig.friction,
      peakSpeed: champion.telemetry.peakSpeed,
      gaitCounts,
    },
  };
}

function tournamentSelect(ranked: readonly RagdollState[], rng: Rng, k = 3): Genome {
  let best = ranked[rng.int(0, ranked.length - 1)];
  for (let i = 1; i < k; i++) {
    const candidate = ranked[rng.int(0, ranked.length - 1)];
    if (candidate.fitness > best.fitness) {
      best = candidate;
    }
  }
  return best.genome;
}

export function breedNextGeneration(
  ranked: readonly RagdollState[],
  rng: Rng,
  evoConfig: EvolutionConfig,
  nextGenerationNumber: number
): Genome[] {
  const nextGen: Genome[] = [];
  const eliteCount = Math.min(evoConfig.eliteCount, ranked.length);

  // Preserve top elites intact
  for (let i = 0; i < eliteCount; i++) {
    nextGen.push(cloneGenome(ranked[i].genome));
  }

  // Inject 1 fresh random explorer every generation to prevent premature local-optima lock-in
  const freshExplorers = evoConfig.populationSize >= 10 ? 1 : 0;
  for (let i = 0; i < freshExplorers && nextGen.length < evoConfig.populationSize; i++) {
    nextGen.push(createRandomGenome(rng, nextGenerationNumber));
  }

  // Fill remainder with tournament selection + crossover + mutation
  while (nextGen.length < evoConfig.populationSize) {
    const parentA = tournamentSelect(ranked, rng, 3);
    let child: Genome;
    if (rng.next() < evoConfig.crossoverRate) {
      const parentB = tournamentSelect(ranked, rng, 3);
      child = crossoverGenomes(parentA, parentB, rng, nextGenerationNumber);
    } else {
      child = cloneGenome(parentA);
    }
    child = mutateGenome(child, rng, evoConfig, nextGenerationNumber);
    nextGen.push(child);
  }

  return nextGen;
}

/**
 * Synchronously evaluates an entire generation headlessly.
 * Used for both deterministic unit tests and non-blocking chunked "Fast-Forward +10 Gens".
 */
export function evaluateGenerationHeadless(
  generation: number,
  genomes: readonly Genome[],
  physicsConfig: PhysicsConfig = DEFAULT_PHYSICS_CONFIG
): PopulationEvaluation {
  const ragdolls = genomes.map((g) => createRagdoll(g, 0, false));
  const totalTicks = Math.round(physicsConfig.trialDuration / physicsConfig.dt);

  for (let tick = 0; tick < totalTicks; tick++) {
    for (let i = 0; i < ragdolls.length; i++) {
      stepRagdoll(ragdolls[i], physicsConfig, false);
    }
  }

  return summarizeGeneration(generation, ragdolls, physicsConfig);
}

/**
 * Convenience helper for running N headless generations from a seed.
 */
export function runEvolutionBatch(
  generations: number,
  seed = 42,
  physicsConfig: PhysicsConfig = DEFAULT_PHYSICS_CONFIG,
  evoConfig: EvolutionConfig = DEFAULT_EVOLUTION_CONFIG
): {
  history: GenerationSummary[];
  finalPopulation: Genome[];
  rng: Rng;
} {
  const rng = createRng(seed);
  let population = createInitialPopulation(evoConfig.populationSize, rng, 1);
  const history: GenerationSummary[] = [];

  for (let gen = 1; gen <= generations; gen++) {
    const evalResult = evaluateGenerationHeadless(gen, population, physicsConfig);
    history.push(evalResult.summary);
    if (gen < generations) {
      population = breedNextGeneration(evalResult.ranked, rng, evoConfig, gen + 1);
    }
  }

  return { history, finalPopulation: population, rng };
}
