import test from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from './rng';
import { createRandomGenome } from './genome';
import { BONES, createRagdoll, getCenterOfMass, stepRagdoll } from './physics';
import { runEvolutionBatch } from './evolution';
import { classifyGait } from './gaitClassifier';
import { DEFAULT_EVOLUTION_CONFIG, DEFAULT_PHYSICS_CONFIG, RagdollTelemetry } from './types';

test('ragdoll physics remains finite and preserves rigid bone lengths', () => {
  const rng = createRng(101);
  const genome = createRandomGenome(rng, 1);
  const ragdoll = createRagdoll(genome, 0);

  for (let i = 0; i < 360; i++) {
    stepRagdoll(ragdoll, DEFAULT_PHYSICS_CONFIG, false);
  }

  for (const n of ragdoll.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `Node ${n.name} became non-finite`);
    assert.ok(n.y >= n.radius - 0.01, `Node ${n.name} penetrated below ice floor: ${n.y}`);
  }

  for (const b of BONES) {
    const a = ragdoll.nodes[b.a];
    const c = ragdoll.nodes[b.b];
    const d = Math.hypot(c.x - a.x, c.y - a.y);
    assert.ok(
      Math.abs(d - b.length) < 0.03,
      `Bone ${a.name}-${c.name} stretched to ${d.toFixed(4)} vs ${b.length}`
    );
  }
});

test('internal muscle torques strictly conserve horizontal momentum in zero gravity (no air-swimming)', () => {
  const rng = createRng(202);
  const genome = createRandomGenome(rng, 1);
  const ragdoll = createRagdoll(genome, 0);
  // Lift high above ice floor so no floor contact happens
  for (const n of ragdoll.nodes) {
    n.y += 10;
    n.prevY += 10;
  }

  const startCom = getCenterOfMass(ragdoll.nodes);
  const zeroGConfig = { ...DEFAULT_PHYSICS_CONFIG, gravity: 0 };

  for (let i = 0; i < 240; i++) {
    stepRagdoll(ragdoll, zeroGConfig, false);
  }

  const endCom = getCenterOfMass(ragdoll.nodes);
  assert.ok(
    Math.abs(endCom.x - startCom.x) < 0.02,
    `COM drifted horizontally in mid-air by ${(endCom.x - startCom.x).toFixed(4)}m`
  );
  assert.ok(
    Math.abs(endCom.y - startCom.y) < 0.02,
    `COM drifted vertically in zero-G by ${(endCom.y - startCom.y).toFixed(4)}m`
  );
});

test('neuroevolution measurably discovers better frictionless ice locomotion over 15 generations', () => {
  const result = runEvolutionBatch(
    15,
    1337,
    { ...DEFAULT_PHYSICS_CONFIG, friction: 0.025 },
    { ...DEFAULT_EVOLUTION_CONFIG, populationSize: 18 }
  );

  const gen1 = result.history[0];
  const gen15 = result.history[result.history.length - 1];
  const bestOverall = Math.max(...result.history.map((h) => h.bestDistance));

  console.log(
    `[Evolution Verification] Gen 1 best=${gen1.bestDistance.toFixed(2)}m (${gen1.championGait}), ` +
      `mean=${gen1.meanDistance.toFixed(2)}m -> Gen 15 best=${gen15.bestDistance.toFixed(2)}m (${gen15.championGait}), ` +
      `mean=${gen15.meanDistance.toFixed(2)}m, peakSpeed=${gen15.peakSpeed.toFixed(2)}m/s`
  );

  assert.ok(
    gen15.bestDistance > gen1.bestDistance + 1.5,
    `Expected Gen 15 (${gen15.bestDistance.toFixed(2)}m) to clearly outperform Gen 1 (${gen1.bestDistance.toFixed(2)}m)`
  );
  assert.ok(
    bestOverall > 4.0,
    `Expected evolved ice ragdoll to exceed 4.0m, got ${bestOverall.toFixed(2)}m`
  );
});

test('gait classifier distinguishes chaotic flailing, belly-sliding, and dolphin-diving', () => {
  const base: RagdollTelemetry = {
    startX: 0,
    currentX: 0.8,
    maxX: 1.1,
    minX: -0.4,
    peakSpeed: 0.9,
    samples: 300,
    uprightSamples: 40,
    proneSamples: 90,
    kneeContactSamples: 50,
    torsoContactSamples: 40,
    splitWidthSum: 90,
    airborneTransitions: 0,
    wasLowToIce: false,
    pelvisYMin: 0.2,
    pelvisYMax: 0.9,
    totalSlipEnergy: 12,
    totalJointEffort: 40,
    pitchOscillations: 5,
    lastPitchSign: 1,
    comTrail: [],
  };

  assert.equal(classifyGait(base), 'Chaotic Flail');

  const dolphin: RagdollTelemetry = {
    ...base,
    currentX: 16.5,
    maxX: 16.8,
    peakSpeed: 3.1,
    proneSamples: 130,
    torsoContactSamples: 95,
    airborneTransitions: 5,
    pelvisYMin: 0.16,
    pelvisYMax: 0.85,
  };
  assert.equal(classifyGait(dolphin), 'Dolphin-Dive');

  const belly: RagdollTelemetry = {
    ...base,
    currentX: 11.2,
    maxX: 11.4,
    peakSpeed: 1.5,
    proneSamples: 220,
    torsoContactSamples: 190,
    airborneTransitions: 0,
    pelvisYMin: 0.14,
    pelvisYMax: 0.35,
  };
  assert.equal(classifyGait(belly), 'Belly-Slide');
});
