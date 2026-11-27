import {
  BoneConstraint,
  Genome,
  IceParticle,
  IceScuff,
  PhysicsConfig,
  RagdollState,
  VerletNode,
} from './types';
import { clamp, evaluateActuatorTarget } from './genome';
import { classifyGait } from './gaitClassifier';

// Node indices
export const N_PELVIS = 0;
export const N_CHEST = 1;
export const N_HEAD = 2;
export const N_L_KNEE = 3;
export const N_L_FOOT = 4;
export const N_R_KNEE = 5;
export const N_R_FOOT = 6;
export const N_L_ELBOW = 7;
export const N_L_HAND = 8;
export const N_R_ELBOW = 9;
export const N_R_HAND = 10;

export const BONES: readonly BoneConstraint[] = [
  { a: N_PELVIS, b: N_CHEST, length: 0.48 },
  { a: N_CHEST, b: N_HEAD, length: 0.28 },
  { a: N_PELVIS, b: N_L_KNEE, length: 0.42 },
  { a: N_L_KNEE, b: N_L_FOOT, length: 0.42 },
  { a: N_PELVIS, b: N_R_KNEE, length: 0.42 },
  { a: N_R_KNEE, b: N_R_FOOT, length: 0.42 },
  { a: N_CHEST, b: N_L_ELBOW, length: 0.32 },
  { a: N_L_ELBOW, b: N_L_HAND, length: 0.30 },
  { a: N_CHEST, b: N_R_ELBOW, length: 0.32 },
  { a: N_R_ELBOW, b: N_R_HAND, length: 0.30 },
];

export interface JointDef {
  parent: number;
  pivot: number;
  child: number;
  restAngle: number; // Neutral standing relative angle from (parent - pivot) to (child - pivot)
  minDelta: number;
  maxDelta: number;
  kp: number;
  kd: number;
  maxTorque: number;
}

// In world coordinates (+x right, +y up):
// For lHip: parent=CHEST (above pelvis, angle +PI/2), child=L_KNEE (below pelvis, angle -PI/2).
// Signed angle from u=(parent-pivot) to v=(child-pivot) when straight down is PI (or -PI).
// To avoid branch-cut discontinuities near ±PI, we compute angle relative to (-u) = straight-through extension!
// That way, delta = 0 means straight continuation of parent->pivot->child,
// positive delta rotates counter-clockwise (forward swing for legs!), negative rotates clockwise (backward swing).
export const ACTUATOR_JOINTS: readonly JointDef[] = [
  // 0: lHip (chest -> pelvis -> lKnee): +delta swings leg forward (+x), -delta kicks leg back (-x)
  {
    parent: N_CHEST,
    pivot: N_PELVIS,
    child: N_L_KNEE,
    restAngle: 0.08,
    minDelta: -1.4,
    maxDelta: 1.6,
    kp: 145,
    kd: 11.0,
    maxTorque: 112,
  },
  // 1: lKnee (pelvis -> lKnee -> lFoot): negative bends knee backward naturally
  {
    parent: N_PELVIS,
    pivot: N_L_KNEE,
    child: N_L_FOOT,
    restAngle: -0.18,
    minDelta: -2.2,
    maxDelta: 0.08,
    kp: 120,
    kd: 9.0,
    maxTorque: 92,
  },
  // 2: rHip
  {
    parent: N_CHEST,
    pivot: N_PELVIS,
    child: N_R_KNEE,
    restAngle: -0.08,
    minDelta: -1.4,
    maxDelta: 1.6,
    kp: 145,
    kd: 11.0,
    maxTorque: 112,
  },
  // 3: rKnee
  {
    parent: N_PELVIS,
    pivot: N_R_KNEE,
    child: N_R_FOOT,
    restAngle: -0.18,
    minDelta: -2.2,
    maxDelta: 0.08,
    kp: 120,
    kd: 9.0,
    maxTorque: 92,
  },
  // 4: lShoulder (pelvis -> chest -> lElbow)
  {
    parent: N_PELVIS,
    pivot: N_CHEST,
    child: N_L_ELBOW,
    restAngle: 2.85,
    minDelta: -2.2,
    maxDelta: 2.2,
    kp: 62,
    kd: 5.5,
    maxTorque: 48,
  },
  // 5: rShoulder
  {
    parent: N_PELVIS,
    pivot: N_CHEST,
    child: N_R_ELBOW,
    restAngle: -2.85,
    minDelta: -2.2,
    maxDelta: 2.2,
    kp: 62,
    kd: 5.5,
    maxTorque: 48,
  },
  // 6: lElbow (chest -> lElbow -> lHand)
  {
    parent: N_CHEST,
    pivot: N_L_ELBOW,
    child: N_L_HAND,
    restAngle: 0.35,
    minDelta: -0.1,
    maxDelta: 2.1,
    kp: 42,
    kd: 4.0,
    maxTorque: 32,
  },
  // 7: rElbow
  {
    parent: N_CHEST,
    pivot: N_R_ELBOW,
    child: N_R_HAND,
    restAngle: 0.35,
    minDelta: -0.1,
    maxDelta: 2.1,
    kp: 42,
    kd: 4.0,
    maxTorque: 32,
  },
];

// Neck passive stabilizer joint (keeps head naturally aligned with torso)
const NECK_JOINT: JointDef = {
  parent: N_PELVIS,
  pivot: N_CHEST,
  child: N_HEAD,
  restAngle: 0,
  minDelta: -0.55,
  maxDelta: 0.55,
  kp: 48,
  kd: 6.0,
  maxTorque: 24,
};

function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * Signed continuation angle from vector (pivot - parent) to (child - pivot).
 * Zero means completely straight line parent -> pivot -> child.
 */
export function computeContinuationAngle(
  parent: VerletNode,
  pivot: VerletNode,
  child: VerletNode
): number {
  const ax = pivot.x - parent.x;
  const ay = pivot.y - parent.y;
  const bx = child.x - pivot.x;
  const by = child.y - pivot.y;
  const cross = ax * by - ay * bx;
  const dot = ax * bx + ay * by;
  return Math.atan2(cross, dot);
}

function makeNode(
  name: string,
  x: number,
  y: number,
  mass: number,
  radius: number,
  isExtremity: boolean
): VerletNode {
  return {
    name,
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    mass,
    invMass: 1 / mass,
    radius,
    isExtremity,
    onIce: false,
    slipSpeed: 0,
    normalImpulse: 0,
    frictionForceX: 0,
  };
}

export function createRagdoll(genome: Genome, startX = 0, isGhost = false): RagdollState {
  // Spawn upright standing right above the ice floor (y = 0)
  const pelvisY = 0.90;
  const nodes: VerletNode[] = [
    makeNode('pelvis', startX, pelvisY, 3.0, 0.11, false),
    makeNode('chest', startX, pelvisY + 0.48, 3.2, 0.13, false),
    makeNode('head', startX, pelvisY + 0.76, 1.2, 0.12, false),
    makeNode('lKnee', startX + 0.05, pelvisY - 0.417, 1.15, 0.07, true),
    makeNode('lFoot', startX + 0.03, pelvisY - 0.836, 0.9, 0.06, true),
    makeNode('rKnee', startX - 0.05, pelvisY - 0.417, 1.15, 0.07, true),
    makeNode('rFoot', startX - 0.07, pelvisY - 0.836, 0.9, 0.06, true),
    makeNode('lElbow', startX + 0.08, pelvisY + 0.17, 0.65, 0.055, true),
    makeNode('lHand', startX + 0.12, pelvisY - 0.125, 0.45, 0.05, true),
    makeNode('rElbow', startX - 0.08, pelvisY + 0.17, 0.65, 0.055, true),
    makeNode('rHand', startX - 0.05, pelvisY - 0.125, 0.45, 0.05, true),
  ];

  // Ensure exact initial bone lengths
  for (let iter = 0; iter < 6; iter++) {
    solveBones(nodes);
  }
  for (const n of nodes) {
    n.prevX = n.x;
    n.prevY = n.y;
  }

  const com = getCenterOfMass(nodes);

  return {
    id: genome.id,
    genome,
    nodes,
    jointAngles: new Array(ACTUATOR_JOINTS.length).fill(0),
    jointTorques: new Array(ACTUATOR_JOINTS.length).fill(0),
    time: 0,
    fitness: 0,
    gait: 'Chaotic Flail',
    isGhost,
    telemetry: {
      startX: com.x,
      currentX: com.x,
      maxX: com.x,
      minX: com.x,
      peakSpeed: 0,
      samples: 0,
      uprightSamples: 0,
      proneSamples: 0,
      kneeContactSamples: 0,
      torsoContactSamples: 0,
      splitWidthSum: 0,
      airborneTransitions: 0,
      wasLowToIce: false,
      pelvisYMin: pelvisY,
      pelvisYMax: pelvisY,
      totalSlipEnergy: 0,
      totalJointEffort: 0,
      pitchOscillations: 0,
      lastPitchSign: 0,
      comTrail: [{ x: com.x, y: com.y, vx: 0 }],
    },
  };
}

export function getCenterOfMass(nodes: readonly VerletNode[]): {
  x: number;
  y: number;
  vx: number;
  vy: number;
} {
  let totalM = 0;
  let sx = 0;
  let sy = 0;
  let svx = 0;
  let svy = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    totalM += n.mass;
    sx += n.x * n.mass;
    sy += n.y * n.mass;
    svx += n.vx * n.mass;
    svy += n.vy * n.mass;
  }
  const inv = 1 / totalM;
  return { x: sx * inv, y: sy * inv, vx: svx * inv, vy: svy * inv };
}

function solveBones(nodes: VerletNode[]): void {
  for (let i = 0; i < BONES.length; i++) {
    const bone = BONES[i];
    const a = nodes[bone.a];
    const b = nodes[bone.b];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) continue;
    const diff = (dist - bone.length) / dist;
    const totalInvMass = a.invMass + b.invMass;
    const wA = a.invMass / totalInvMass;
    const wB = b.invMass / totalInvMass;
    a.x += dx * diff * wA;
    a.y += dy * diff * wA;
    b.x -= dx * diff * wB;
    b.y -= dy * diff * wB;
  }
}

/**
 * Applies equal-and-opposite internal joint torque around pivot B between parent A and child C.
 * Strictly conserves linear and angular momentum: F_A + F_B + F_C = 0.
 */
function applyInternalJointTorque(
  nodes: VerletNode[],
  joint: JointDef,
  targetDelta: number,
  stiffnessScale: number,
  forcesX: Float64Array,
  forcesY: Float64Array
): { angle: number; normalizedTorque: number } {
  const A = nodes[joint.parent];
  const B = nodes[joint.pivot];
  const C = nodes[joint.child];

  const angle = computeContinuationAngle(A, B, C);
  const clampedTarget = clamp(targetDelta, joint.minDelta, joint.maxDelta);

  // Relative angular velocity around pivot B
  const rAx = A.x - B.x;
  const rAy = A.y - B.y;
  const rCx = C.x - B.x;
  const rCy = C.y - B.y;
  const lenA2 = Math.max(0.02, rAx * rAx + rAy * rAy);
  const lenC2 = Math.max(0.02, rCx * rCx + rCy * rCy);

  const omegaA = (rAx * (A.vy - B.vy) - rAy * (A.vx - B.vx)) / lenA2;
  const omegaC = (rCx * (C.vy - B.vy) - rCy * (C.vx - B.vx)) / lenC2;
  const relOmega = omegaC - omegaA;

  const targetWorldAngle = wrapAngle(joint.restAngle + clampedTarget);
  const err = wrapAngle(targetWorldAngle - angle);

  let torque = joint.kp * stiffnessScale * err - joint.kd * relOmega;

  // Hard elastic joint-limit stop (internal restoring torque)
  const deltaFromRest = wrapAngle(angle - joint.restAngle);
  if (deltaFromRest < joint.minDelta) {
    const over = joint.minDelta - deltaFromRest;
    torque += over * 260 - Math.min(0, relOmega) * 14;
  } else if (deltaFromRest > joint.maxDelta) {
    const over = deltaFromRest - joint.maxDelta;
    torque -= over * 260 + Math.max(0, relOmega) * 14;
  }

  const maxT = joint.maxTorque * (0.75 + 0.35 * stiffnessScale);
  torque = clamp(torque, -maxT * 1.45, maxT * 1.45);

  const lenC = Math.sqrt(lenC2);
  const lenA = Math.sqrt(lenA2);

  // Tangent unit vector perpendicular to BC (positive CCW)
  const fCx = (-rCy / lenC) * (torque / lenC);
  const fCy = (rCx / lenC) * (torque / lenC);

  // Equal and opposite torque on parent arm BA (negative CCW)
  const fAx = (rAy / lenA) * (torque / lenA);
  const fAy = (-rAx / lenA) * (torque / lenA);

  // Reaction force on pivot B so sum of internal forces is identically zero
  const fBx = -(fAx + fCx);
  const fBy = -(fAy + fCy);

  forcesX[joint.child] += fCx;
  forcesY[joint.child] += fCy;
  forcesX[joint.parent] += fAx;
  forcesY[joint.parent] += fAy;
  forcesX[joint.pivot] += fBx;
  forcesY[joint.pivot] += fBy;

  return {
    angle: deltaFromRest,
    normalizedTorque: clamp(torque / maxT, -1, 1),
  };
}

export interface StepEffects {
  scuffs: IceScuff[];
  particles: IceParticle[];
}

export function stepRagdoll(
  ragdoll: RagdollState,
  config: PhysicsConfig,
  collectEffects = false
): StepEffects | null {
  const effects: StepEffects | null = collectEffects ? { scuffs: [], particles: [] } : null;
  const h = config.dt / config.substeps;
  const nodes = ragdoll.nodes;
  const forcesX = new Float64Array(nodes.length);
  const forcesY = new Float64Array(nodes.length);

  for (let sub = 0; sub < config.substeps; sub++) {
    ragdoll.time += h;
    forcesX.fill(0);
    forcesY.fill(0);

    // Compute real-time proprioceptive sensors for the neural/CPG controller
    const pelvis = nodes[N_PELVIS];
    const chest = nodes[N_CHEST];
    const torsoDx = chest.x - pelvis.x;
    const torsoDy = chest.y - pelvis.y;
    const torsoTilt = Math.atan2(torsoDx, torsoDy); // 0 = upright, +PI/2 = face-down forward
    const torsoLen2 = Math.max(0.05, torsoDx * torsoDx + torsoDy * torsoDy);
    const torsoAngVel = (torsoDx * (chest.vy - pelvis.vy) - torsoDy * (chest.vx - pelvis.vx)) / torsoLen2;
    const com = getCenterOfMass(nodes);
    const lFootOn = nodes[N_L_FOOT].onIce ? 1 : 0;
    const rFootOn = nodes[N_R_FOOT].onIce ? 1 : 0;
    const feetContact = lFootOn + rFootOn === 0 ? -1 : lFootOn + rFootOn === 1 ? 0.4 : 1;
    const torsoOnIce = pelvis.onIce || chest.onIce ? 1 : 0;

    const sensors: readonly [number, number, number, number, number, number] = [
      Math.sin(torsoTilt),
      clamp(torsoAngVel / 6, -1, 1),
      clamp((pelvis.y - 0.55) / 0.5, -1, 1),
      clamp(com.vx / 4, -1, 1),
      feetContact,
      torsoOnIce,
    ];

    // Gravity
    for (let i = 0; i < nodes.length; i++) {
      forcesY[i] -= nodes[i].mass * config.gravity;
    }

    // Actuated muscles (8 joints)
    for (let j = 0; j < ACTUATOR_JOINTS.length; j++) {
      const joint = ACTUATOR_JOINTS[j];
      const target = evaluateActuatorTarget(
        ragdoll.genome,
        j,
        ragdoll.time,
        sensors,
        joint.minDelta,
        joint.maxDelta
      );
      const res = applyInternalJointTorque(
        nodes,
        joint,
        target,
        ragdoll.genome.joints[j].stiffness,
        forcesX,
        forcesY
      );
      ragdoll.jointAngles[j] = res.angle;
      ragdoll.jointTorques[j] = res.normalizedTorque;
    }

    // Neck stabilizer
    applyInternalJointTorque(nodes, NECK_JOINT, 0, 1.0, forcesX, forcesY);

    // Verlet integration step
    const h2 = h * h;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      // Subtle aerodynamic damping (0.9997 per substep) only for numerical stability; no horizontal propulsion
      const vx = (n.x - n.prevX) * 0.9996;
      const vy = (n.y - n.prevY) * 0.9996;
      n.prevX = n.x;
      n.prevY = n.y;
      n.x += vx + forcesX[i] * n.invMass * h2;
      n.y += vy + forcesY[i] * n.invMass * h2;
      n.onIce = false;
      n.normalImpulse = 0;
      n.slipSpeed = 0;
      n.frictionForceX = 0;
    }

    // Iterative bone length projection + floor collision
    for (let iter = 0; iter < 6; iter++) {
      solveBones(nodes);
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.y < n.radius) {
          n.y = n.radius;
        }
      }
    }

    // Resolve floor impulses & Stribeck ice friction
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      let vx = (n.x - n.prevX) / h;
      let vy = (n.y - n.prevY) / h;

      if (n.y <= n.radius + 0.0025) {
        n.onIce = true;
        n.y = n.radius;

        // Normal impulse from downward strike + gravity load on the ice
        const impactVy = Math.max(0, -vy);
        const normalImpulsePerMass = impactVy + config.gravity * h;
        const normalImpulse = normalImpulsePerMass * n.mass;
        n.normalImpulse = normalImpulse;

        // Lively vertical bounce on sharp slams (enables energetic dolphin-diving!)
        if (vy < -0.45) {
          vy = -vy * (n.isExtremity ? 0.28 : 0.16);
        } else if (vy < 0) {
          vy = 0;
        }

        // Stribeck + Edge-Bite ice friction model:
        // - Gentle footsteps slip out almost immediately (violent early flailing!)
        // - High-speed torso sliding drops to ultra-slick kinetic glide
        // - Extremities (feet/knees/hands) slamming downward sharply get brief static frost bite
        const absVx = Math.abs(vx);
        const muBase = config.friction;
        let muEff: number;

        if (n.isExtremity) {
          const stribeckFactor = 0.35 + 2.6 * Math.exp(-absVx / 0.9);
          const slamBite = impactVy > 0.18 ? Math.min(7.8, impactVy * 3.1) : 0;
          muEff = muBase * (stribeckFactor + slamBite);
        } else {
          // Smooth chest/pelvis/head glide effortlessly on ice
          const torsoGlide = 0.22 + 0.38 * Math.exp(-absVx / 0.45);
          muEff = muBase * torsoGlide;
        }

        const maxFrictionDeltaV = muEff * normalImpulsePerMass;
        const deltaVx = absVx <= maxFrictionDeltaV ? -vx : -Math.sign(vx) * maxFrictionDeltaV;

        vx += deltaVx;
        n.slipSpeed = Math.abs(vx);
        n.frictionForceX = (deltaVx * n.mass) / h;

        // Sync Verlet previous position with post-collision velocity
        n.prevX = n.x - vx * h;
        n.prevY = n.y - vy * h;

        if (effects && sub === config.substeps - 1) {
          if (absVx > 0.55) {
            effects.scuffs.push({
              x1: n.prevX,
              x2: n.x,
              intensity: clamp((absVx * 0.22 + impactVy * 0.25) * (n.isExtremity ? 1.0 : 0.7), 0.15, 1),
              age: 0,
              kind: impactVy > 0.8 ? 'slam' : 'slide',
            });
          }
          if (impactVy > 0.9 || (absVx > 1.8 && n.isExtremity)) {
            const count = impactVy > 1.6 ? 3 : 1;
            for (let p = 0; p < count; p++) {
              const spread = ((i * 37 + Math.floor(ragdoll.time * 100) + p * 17) % 100) / 100 - 0.5;
              effects.particles.push({
                x: n.x,
                y: 0.03,
                vx: -vx * 0.3 + spread * 1.4,
                vy: 0.55 + Math.abs(spread) * 1.6 + Math.min(1.5, impactVy * 0.4),
                size: 1.5 + Math.abs(spread) * 2.5,
                life: 0,
                maxLife: 0.35 + Math.abs(spread) * 0.35,
              });
            }
          }
        }
      }

      n.vx = vx;
      n.vy = vy;
    }
  }

  // Update telemetry once per outer tick (60 Hz)
  updateTelemetry(ragdoll);

  return effects;
}

function updateTelemetry(ragdoll: RagdollState): void {
  const t = ragdoll.telemetry;
  const nodes = ragdoll.nodes;
  const com = getCenterOfMass(nodes);
  const pelvis = nodes[N_PELVIS];
  const chest = nodes[N_CHEST];
  const lFoot = nodes[N_L_FOOT];
  const rFoot = nodes[N_R_FOOT];

  t.samples += 1;
  t.currentX = com.x;
  if (com.x > t.maxX) t.maxX = com.x;
  if (com.x < t.minX) t.minX = com.x;
  if (com.vx > t.peakSpeed) t.peakSpeed = com.vx;

  if (pelvis.y < t.pelvisYMin) t.pelvisYMin = pelvis.y;
  if (pelvis.y > t.pelvisYMax) t.pelvisYMax = pelvis.y;

  const torsoDy = chest.y - pelvis.y;
  const torsoDx = chest.x - pelvis.x;
  if (torsoDy > 0.28 && pelvis.y > 0.52) {
    t.uprightSamples += 1;
  }
  if (Math.abs(torsoDy) < 0.24 && pelvis.y < 0.42) {
    t.proneSamples += 1;
  }

  if (nodes[N_L_KNEE].onIce || nodes[N_R_KNEE].onIce) {
    t.kneeContactSamples += 1;
  }
  if (pelvis.onIce || chest.onIce) {
    t.torsoContactSamples += 1;
  }

  t.splitWidthSum += Math.abs(lFoot.x - rFoot.x);

  // Track rhythmic vertical bounce / dolphin dive cycles
  const isLow = pelvis.y < 0.36;
  if (isLow) {
    t.wasLowToIce = true;
  } else if (t.wasLowToIce && pelvis.y > 0.56) {
    t.airborneTransitions += 1;
    t.wasLowToIce = false;
  }

  const pitchSign = torsoDx >= 0 ? 1 : -1;
  if (t.lastPitchSign !== 0 && pitchSign !== t.lastPitchSign) {
    t.pitchOscillations += 1;
  }
  t.lastPitchSign = pitchSign;

  let slip = 0;
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].onIce) slip += nodes[i].slipSpeed;
  }
  t.totalSlipEnergy += slip * (1 / 60);

  let effort = 0;
  for (let j = 0; j < ragdoll.jointTorques.length; j++) {
    effort += Math.abs(ragdoll.jointTorques[j]);
  }
  t.totalJointEffort += effort * (1 / 60);

  // Record center-of-mass trail every 4 ticks
  if (t.samples % 4 === 0) {
    t.comTrail.push({ x: com.x, y: com.y, vx: com.vx });
    if (t.comTrail.length > 140) {
      t.comTrail.shift();
    }
  }

  ragdoll.fitness = computeFitness(ragdoll);
  if (t.samples % 12 === 0 || t.samples === 1) {
    ragdoll.gait = classifyGait(t);
  }
}

export function computeFitness(ragdoll: RagdollState): number {
  const t = ragdoll.telemetry;
  const netDist = t.currentX - t.startX;
  const maxDist = t.maxX - t.startX;
  // Reward net forward displacement strongly, plus peak forward progress & surge speed,
  // with a very small energy tie-breaker so evolution refines exploits rather than vibrating uselessly.
  const score =
    netDist * 1.15 +
    maxDist * 0.45 +
    Math.max(0, t.peakSpeed) * 0.35 -
    t.totalJointEffort * 0.008;
  return Number.isFinite(score) ? score : -100;
}

/**
 * Interactive sandbox flick/push on a ragdoll's torso/nodes.
 */
export function applyUserImpulse(
  ragdoll: RagdollState,
  dvx: number,
  dvy: number,
  dt: number
): void {
  const clampedVx = clamp(dvx, -5.5, 5.5);
  const clampedVy = clamp(dvy, -4.0, 5.5);
  for (const n of ragdoll.nodes) {
    n.vx += clampedVx;
    n.vy += clampedVy;
    n.prevX = n.x - n.vx * dt;
    n.prevY = n.y - n.vy * dt;
  }
}
