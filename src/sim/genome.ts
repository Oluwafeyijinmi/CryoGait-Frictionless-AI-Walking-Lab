import { ACTUATOR_NAMES, EvolutionConfig, Genome, JointGene } from './types';
import { Rng } from './rng';

let genomeSeq = 1;

function nextGenomeId(gen: number): string {
  genomeSeq += 1;
  return `g${gen}-${genomeSeq}`;
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function createRandomGenome(rng: Rng, originGen = 1): Genome {
  // Early generations get wide, chaotic frequencies & amplitudes -> violent flailing on ice
  const frequency = rng.range(0.95, 3.1);
  const joints: JointGene[] = ACTUATOR_NAMES.map(() => ({
    bias: rng.range(-0.9, 0.9),
    amp1: rng.range(0.25, 1.35),
    phase1: rng.range(0, Math.PI * 2),
    amp2: rng.range(0.0, 0.75),
    phase2: rng.range(0, Math.PI * 2),
    stiffness: rng.range(0.55, 1.35),
    sensorWeights: [
      rng.range(-0.75, 0.75),
      rng.range(-0.45, 0.45),
      rng.range(-0.65, 0.65),
      rng.range(-0.55, 0.55),
      rng.range(-0.7, 0.7),
      rng.range(-0.85, 0.85),
    ],
  }));

  return {
    id: nextGenomeId(originGen),
    frequency,
    joints,
    originGen,
  };
}

export function cloneGenome(genome: Genome): Genome {
  return {
    id: genome.id,
    frequency: genome.frequency,
    originGen: genome.originGen,
    joints: genome.joints.map((j) => ({
      ...j,
      sensorWeights: [...j.sensorWeights] as JointGene['sensorWeights'],
    })),
  };
}

export function evaluateActuatorTarget(
  genome: Genome,
  jointIndex: number,
  time: number,
  sensors: readonly [number, number, number, number, number, number],
  minAngle: number,
  maxAngle: number
): number {
  const gene = genome.joints[jointIndex];
  const omega = 2 * Math.PI * genome.frequency;
  const cpg =
    gene.bias +
    gene.amp1 * Math.sin(omega * time + gene.phase1) +
    gene.amp2 * Math.sin(2 * omega * time + gene.phase2);

  let feedback = 0;
  for (let i = 0; i < 6; i++) {
    feedback += gene.sensorWeights[i] * sensors[i];
  }

  const rawTarget = cpg + Math.tanh(feedback) * 0.95;
  return clamp(rawTarget, minAngle, maxAngle);
}

export function crossoverGenomes(a: Genome, b: Genome, rng: Rng, nextGen: number): Genome {
  const mixFreq = rng.next() < 0.5 ? a.frequency : (a.frequency + b.frequency) * 0.5;
  const joints: JointGene[] = a.joints.map((ja, idx) => {
    const jb = b.joints[idx];
    const pickA = rng.next() < 0.5;
    const base = pickA ? ja : jb;
    const other = pickA ? jb : ja;
    const sensorWeights = base.sensorWeights.map((w, sIdx) =>
      rng.next() < 0.35 ? (w + other.sensorWeights[sIdx]) * 0.5 : w
    ) as JointGene['sensorWeights'];

    return {
      bias: rng.next() < 0.3 ? (ja.bias + jb.bias) * 0.5 : base.bias,
      amp1: rng.next() < 0.3 ? (ja.amp1 + jb.amp1) * 0.5 : base.amp1,
      phase1: rng.next() < 0.5 ? ja.phase1 : jb.phase1,
      amp2: rng.next() < 0.3 ? (ja.amp2 + jb.amp2) * 0.5 : base.amp2,
      phase2: rng.next() < 0.5 ? ja.phase2 : jb.phase2,
      stiffness: rng.next() < 0.3 ? (ja.stiffness + jb.stiffness) * 0.5 : base.stiffness,
      sensorWeights,
    };
  });

  return {
    id: nextGenomeId(nextGen),
    frequency: clamp(mixFreq, 0.55, 3.4),
    joints,
    originGen: nextGen,
  };
}

export function mutateGenome(
  genome: Genome,
  rng: Rng,
  config: EvolutionConfig,
  nextGen: number
): Genome {
  const child = cloneGenome(genome);
  child.id = nextGenomeId(nextGen);
  child.originGen = nextGen;

  const rate = config.mutationRate;
  const scale = config.mutationScale;

  if (rng.next() < rate * 1.1) {
    child.frequency = clamp(child.frequency + rng.gaussian(0, scale * 0.65), 0.55, 3.4);
  }

  for (const joint of child.joints) {
    if (rng.next() < rate) {
      joint.bias = clamp(joint.bias + rng.gaussian(0, scale * 0.8), -1.6, 1.6);
    }
    if (rng.next() < rate) {
      joint.amp1 = clamp(joint.amp1 + rng.gaussian(0, scale * 0.8), 0.0, 1.65);
    }
    if (rng.next() < rate) {
      joint.phase1 = (joint.phase1 + rng.gaussian(0, scale * 1.4) + Math.PI * 4) % (Math.PI * 2);
    }
    if (rng.next() < rate) {
      joint.amp2 = clamp(joint.amp2 + rng.gaussian(0, scale * 0.6), 0.0, 1.0);
    }
    if (rng.next() < rate) {
      joint.phase2 = (joint.phase2 + rng.gaussian(0, scale * 1.4) + Math.PI * 4) % (Math.PI * 2);
    }
    if (rng.next() < rate * 0.8) {
      joint.stiffness = clamp(joint.stiffness + rng.gaussian(0, scale * 0.45), 0.45, 1.55);
    }
    for (let s = 0; s < 6; s++) {
      if (rng.next() < rate * 0.85) {
        joint.sensorWeights[s] = clamp(
          joint.sensorWeights[s] + rng.gaussian(0, scale * 0.75),
          -1.5,
          1.5
        );
      }
    }
  }

  // Occasional bilateral leg-sync mutation helps evolution discover symmetric dolphin-diving!
  if (rng.next() < 0.08) {
    const syncMode = rng.next() < 0.5 ? 0 : Math.PI; // 0 = dolphin sync, PI = alternating stride
    child.joints[2].phase1 = (child.joints[0].phase1 + syncMode) % (Math.PI * 2);
    child.joints[3].phase1 = (child.joints[1].phase1 + syncMode) % (Math.PI * 2);
    child.joints[2].amp1 = child.joints[0].amp1;
    child.joints[3].amp1 = child.joints[1].amp1;
  }

  return child;
}
