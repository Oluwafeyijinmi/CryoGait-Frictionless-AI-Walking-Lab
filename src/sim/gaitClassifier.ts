import { GaitType, RagdollTelemetry } from './types';

export function classifyGait(t: RagdollTelemetry): GaitType {
  const displacement = t.currentX - t.startX;
  const samples = Math.max(1, t.samples);
  const uprightRatio = t.uprightSamples / samples;
  const proneRatio = t.proneSamples / samples;
  const kneeRatio = t.kneeContactSamples / samples;
  const torsoIceRatio = t.torsoContactSamples / samples;
  const avgSplit = t.splitWidthSum / samples;
  const pelvisRange = t.pelvisYMax - t.pelvisYMin;

  if (displacement < -0.6) {
    return 'Backward Tumble';
  }

  // Require meaningful forward progress proportional to elapsed trial time
  const minProgress = Math.min(2.0, 0.55 + (samples / 360) * 1.45);
  if (displacement < minProgress) {
    return 'Chaotic Flail';
  }

  // Upright skating stride (rare on ice, common when friction is raised)
  if (uprightRatio > 0.58 && torsoIceRatio < 0.12) {
    return 'Skate-Stride';
  }

  // Dolphin-Dive: rhythmic vertical arches/launches + forward torso dive/glide
  if (
    t.airborneTransitions >= 2 &&
    pelvisRange > 0.34 &&
    (proneRatio > 0.25 || torsoIceRatio > 0.14) &&
    t.peakSpeed > 1.75
  ) {
    return 'Dolphin-Dive';
  }

  // Split-Glide: low pelvis with wide front-back leg split sliding along ice
  if (avgSplit > 0.62 && proneRatio < 0.45 && uprightRatio < 0.55) {
    return 'Split-Glide';
  }

  // Belly-Slide: sustained prone chest/pelvis sliding across the ice
  if (torsoIceRatio > 0.32 || proneRatio > 0.52) {
    return 'Belly-Slide';
  }

  // Knee-Scoot: crouching low and pumping knees/shins on the ice
  if (kneeRatio > 0.22) {
    return 'Knee-Scoot';
  }

  return displacement > 5.0 ? 'Dolphin-Dive' : 'Chaotic Flail';
}

export function getGaitDescription(gait: GaitType): string {
  switch (gait) {
    case 'Chaotic Flail':
      return 'Uncoordinated joint torque; feet lose grip immediately and torso whips unpredictably.';
    case 'Backward Tumble':
      return 'Over-torqued hip extension kicks the center of mass into a reverse somersault.';
    case 'Split-Glide':
      return 'Drops center of mass low into a wide leg split, pulsing hip contractions to creep forward.';
    case 'Knee-Scoot':
      return 'Plants shins and knees sharply downward to bite the ice and scoot in short bursts.';
    case 'Belly-Slide':
      return 'Exploits minimal chest friction to glide prone while kicking feet behind like flippers.';
    case 'Dolphin-Dive':
      return 'Slams extremities down for peak normal-force bite, then launches forward into rhythmic chest glides.';
    case 'Skate-Stride':
      return 'Maintains elevated torso posture and angled edge push-offs to glide upright across the rink.';
  }
}
