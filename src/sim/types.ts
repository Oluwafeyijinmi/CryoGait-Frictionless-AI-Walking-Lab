export type ActuatorName =
  | 'lHip'
  | 'lKnee'
  | 'rHip'
  | 'rKnee'
  | 'lShoulder'
  | 'rShoulder'
  | 'lElbow'
  | 'rElbow';

export const ACTUATOR_NAMES: readonly ActuatorName[] = [
  'lHip',
  'lKnee',
  'rHip',
  'rKnee',
  'lShoulder',
  'rShoulder',
  'lElbow',
  'rElbow',
] as const;

export const ACTUATOR_LABELS: Record<ActuatorName, string> = {
  lHip: 'Left Hip',
  lKnee: 'Left Knee',
  rHip: 'Right Hip',
  rKnee: 'Right Knee',
  lShoulder: 'Left Shoulder',
  rShoulder: 'Right Shoulder',
  lElbow: 'Left Elbow',
  rElbow: 'Right Elbow',
};

export interface PhysicsConfig {
  friction: number; // Base ice friction coefficient mu (0.005 - 0.60)
  gravity: number; // m/s^2 (default 9.8)
  trialDuration: number; // seconds per generation trial (default 12.0)
  dt: number; // fixed step (1/60)
  substeps: number; // constraint substeps per tick (default 3)
}

export interface EvolutionConfig {
  populationSize: number;
  eliteCount: number;
  mutationRate: number;
  mutationScale: number;
  crossoverRate: number;
}

export interface JointGene {
  bias: number; // Base target angle offset (radians)
  amp1: number; // Primary oscillator amplitude (radians)
  phase1: number; // Primary phase (radians)
  amp2: number; // 2nd harmonic amplitude for whip/dolphin asymmetry (radians)
  phase2: number; // 2nd harmonic phase (radians)
  stiffness: number; // Muscle gain multiplier (0.45 - 1.45)
  sensorWeights: [number, number, number, number, number, number];
}

export interface Genome {
  id: string;
  frequency: number; // Base CPG frequency in Hz
  joints: JointGene[]; // Length 8, aligned with ACTUATOR_NAMES
  originGen: number;
}

export interface VerletNode {
  name: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  mass: number;
  invMass: number;
  radius: number;
  isExtremity: boolean;
  onIce: boolean;
  slipSpeed: number;
  normalImpulse: number;
  frictionForceX: number;
}

export interface BoneConstraint {
  a: number;
  b: number;
  length: number;
}

export interface IceScuff {
  x1: number;
  x2: number;
  intensity: number; // 0..1
  age: number;
  kind: 'slide' | 'slam';
}

export interface IceParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
}

export type GaitType =
  | 'Chaotic Flail'
  | 'Dolphin-Dive'
  | 'Belly-Slide'
  | 'Knee-Scoot'
  | 'Split-Glide'
  | 'Skate-Stride'
  | 'Backward Tumble';

export interface RagdollTelemetry {
  startX: number;
  currentX: number;
  maxX: number;
  minX: number;
  peakSpeed: number;
  samples: number;
  uprightSamples: number;
  proneSamples: number;
  kneeContactSamples: number;
  torsoContactSamples: number;
  splitWidthSum: number;
  airborneTransitions: number;
  wasLowToIce: boolean;
  pelvisYMin: number;
  pelvisYMax: number;
  totalSlipEnergy: number;
  totalJointEffort: number;
  pitchOscillations: number;
  lastPitchSign: number;
  comTrail: Array<{ x: number; y: number; vx: number }>;
}

export interface RagdollState {
  id: string;
  genome: Genome;
  nodes: VerletNode[];
  jointAngles: number[];
  jointTorques: number[]; // Normalized -1..1
  time: number;
  fitness: number;
  gait: GaitType;
  telemetry: RagdollTelemetry;
  isGhost?: boolean;
}

export interface GenerationSummary {
  generation: number;
  bestDistance: number;
  meanDistance: number;
  bestFitness: number;
  championGait: GaitType;
  championGenome: Genome;
  frictionAtEval: number;
  peakSpeed: number;
  gaitCounts: Partial<Record<GaitType, number>>;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  friction: 0.025,
  gravity: 9.8,
  trialDuration: 12.0,
  dt: 1 / 60,
  substeps: 2,
};

export const DEFAULT_EVOLUTION_CONFIG: EvolutionConfig = {
  populationSize: 20,
  eliteCount: 3,
  mutationRate: 0.16,
  mutationScale: 0.28,
  crossoverRate: 0.65,
};
