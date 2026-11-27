import React, { useEffect, useRef } from 'react';
import {
  IceParticle,
  IceScuff,
  PhysicsConfig,
  RagdollState,
} from '../sim/types';
import {
  ACTUATOR_JOINTS,
  getCenterOfMass,
  N_CHEST,
  N_HEAD,
  N_L_ELBOW,
  N_L_FOOT,
  N_L_HAND,
  N_L_KNEE,
  N_PELVIS,
  N_R_ELBOW,
  N_R_FOOT,
  N_R_HAND,
  N_R_KNEE,
} from '../sim/physics';

export type ArenaViewMode = 'swarm' | 'champion' | 'compare';

export interface ArenaRenderSource {
  ragdolls: RagdollState[];
  ghostRagdoll: RagdollState | null;
  scuffs: IceScuff[];
  particles: IceParticle[];
  cameraX: number;
  gen1BestDistance: number | null;
  allTimeRecord: number;
  focusedId: string | null;
  replayGeneration: number | null;
  physicsConfig: PhysicsConfig;
  viewMode: ArenaViewMode;
  showVectors: boolean;
  showScuffs: boolean;
  showTrajectory: boolean;
}

interface IceArenaCanvasProps {
  sourceRef: React.MutableRefObject<ArenaRenderSource>;
  renderHookRef: React.MutableRefObject<(() => void) | null>;
  onSelectRagdoll: (id: string) => void;
  onFlickRagdoll: (id: string, dvx: number, dvy: number) => void;
}

const PIXELS_PER_METER = 108;

export const IceArenaCanvas: React.FC<IceArenaCanvasProps> = ({
  sourceRef,
  renderHookRef,
  onSelectRagdoll,
  onFlickRagdoll,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef({ width: 960, height: 540, dpr: 1 });
  const dragRef = useRef<{
    active: boolean;
    ragdollId: string;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);

  const callbacksRef = useRef({ onSelectRagdoll, onFlickRagdoll });
  callbacksRef.current = { onSelectRagdoll, onFlickRagdoll };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(260, Math.floor(rect.height));
      sizeRef.current = { width: w, height: h, dpr };
      const targetW = Math.floor(w * dpr);
      const targetH = Math.floor(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = () => {
      const { width, height } = sizeRef.current;
      const src = sourceRef.current;
      const floorY = height * 0.76;
      const originScreenX = width * 0.34;
      const camX = src.cameraX;

      const worldToScreenX = (wx: number) => originScreenX + (wx - camX) * PIXELS_PER_METER;
      const worldToScreenY = (wy: number) => floorY - wy * PIXELS_PER_METER;

      // 1. Clean Arctic Lab Backdrop
      const skyGrad = ctx.createLinearGradient(0, 0, 0, floorY);
      skyGrad.addColorStop(0, '#F7FAFD');
      skyGrad.addColorStop(0.65, '#F0F6FC');
      skyGrad.addColorStop(1, '#E4EFF9');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, floorY);

      // Subtle architectural lab wall panels (parallax 0.25x)
      const wallSpacing = 220;
      const wallOffset = -((camX * PIXELS_PER_METER * 0.25) % wallSpacing);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = wallOffset - wallSpacing; x < width + wallSpacing; x += wallSpacing) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, floorY);
      }
      ctx.stroke();

      // Horizontal altitude guide lines
      ctx.font = '500 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      for (let m = 0.5; m <= 2.5; m += 0.5) {
        const y = worldToScreenY(m);
        if (y < 24) continue;
        ctx.strokeStyle = m % 1 === 0 ? 'rgba(148, 163, 184, 0.22)' : 'rgba(148, 163, 184, 0.10)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        if (m % 1 === 0) {
          ctx.fillStyle = '#94A3B8';
          ctx.fillText(`${m.toFixed(0)}m`, 12, y - 4);
        }
      }

      // 2. Glacial Ice Floor (visually reacts to friction coefficient mu!)
      const mu = src.physicsConfig.friction;
      const iciness = Math.max(0, Math.min(1, 1 - (mu - 0.01) / 0.45));
      const iceGrad = ctx.createLinearGradient(0, floorY, 0, height);
      if (iciness > 0.35) {
        iceGrad.addColorStop(0, '#D7ECF9');
        iceGrad.addColorStop(0.3, '#C2DFF4');
        iceGrad.addColorStop(1, '#AED1EC');
      } else {
        iceGrad.addColorStop(0, '#CBD5E1');
        iceGrad.addColorStop(0.3, '#B8C4D4');
        iceGrad.addColorStop(1, '#94A3B8');
      }
      ctx.fillStyle = iceGrad;
      ctx.fillRect(0, floorY, width, height - floorY);

      // Meter distance markers along the track (drawn cleanly over backdrop + ice rim)
      const minMeter = Math.floor(camX - originScreenX / PIXELS_PER_METER - 1);
      const maxMeter = Math.ceil(camX + (width - originScreenX) / PIXELS_PER_METER + 1);
      ctx.textAlign = 'center';
      for (let m = minMeter; m <= maxMeter; m++) {
        const sx = worldToScreenX(m);
        const isMajor = m % 2 === 0;
        ctx.strokeStyle =
          m === 0
            ? 'rgba(2, 132, 199, 0.45)'
            : isMajor
              ? 'rgba(148, 163, 184, 0.26)'
              : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = m === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(sx, isMajor ? 22 : floorY - 36);
        ctx.lineTo(sx, floorY);
        ctx.stroke();

        if (isMajor) {
          ctx.fillStyle = m === 0 ? '#0369A1' : '#475569';
          ctx.font = m === 0 ? '600 11px "IBM Plex Mono", monospace' : '500 10px "IBM Plex Mono", monospace';
          ctx.fillText(`${m}m`, sx, floorY + 20);
        }
      }

      // Diagonal specular ice sheen bands
      if (iciness > 0.2) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, floorY, width, height - floorY);
        ctx.clip();
        const sheenSpacing = 260;
        const sheenOffset = -((camX * PIXELS_PER_METER) % sheenSpacing);
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.28 * iciness).toFixed(2)})`;
        for (let x = sheenOffset - sheenSpacing; x < width + sheenSpacing; x += sheenSpacing) {
          ctx.beginPath();
          ctx.moveTo(x, floorY);
          ctx.lineTo(x + 76, floorY);
          ctx.lineTo(x + 12, height);
          ctx.lineTo(x - 64, height);
          ctx.closePath();
          ctx.fill();
        }
        // Subsurface ice fracture lines
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.35 * iciness).toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let m = minMeter; m <= maxMeter; m += 3) {
          const sx = worldToScreenX(m + 0.4);
          ctx.moveTo(sx, floorY + 12);
          ctx.lineTo(sx + 28, floorY + 34);
          ctx.lineTo(sx + 58, floorY + 26);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 3. Determine active leader
      const ragdolls = src.ragdolls;
      let leader = ragdolls[0] ?? null;
      if (src.focusedId) {
        const found = ragdolls.find((r) => r.id === src.focusedId);
        if (found) leader = found;
      } else if (ragdolls.length > 0) {
        for (let i = 1; i < ragdolls.length; i++) {
          if (ragdolls[i].telemetry.currentX > leader!.telemetry.currentX) {
            leader = ragdolls[i];
          }
        }
      }

      // 4. Sub-surface Ice Reflection of the leading ragdoll
      if (leader && iciness > 0.25) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, floorY, width, height - floorY);
        ctx.clip();
        ctx.globalAlpha = 0.16 * iciness;
        drawRagdollFigure(ctx, leader, worldToScreenX, (wy) => floorY + wy * PIXELS_PER_METER * 0.72, {
          variant: 'reflection',
          showTorques: false,
        });
        ctx.restore();
      }

      // Ice surface top specular rim
      ctx.strokeStyle = iciness > 0.35 ? '#7CBCE2' : '#64748B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, floorY);
      ctx.lineTo(width, floorY);
      ctx.stroke();

      // 5. Etched Ice Scuff & Slam Marks
      if (src.showScuffs && src.scuffs.length > 0) {
        ctx.lineCap = 'round';
        for (let i = 0; i < src.scuffs.length; i++) {
          const s = src.scuffs[i];
          const x1 = worldToScreenX(s.x1);
          const x2 = worldToScreenX(s.x2);
          if (x2 < -20 || x1 > width + 20) continue;
          const alpha = Math.max(0, (1 - s.age / 9) * s.intensity * 0.75);
          ctx.strokeStyle =
            s.kind === 'slam'
              ? `rgba(2, 132, 199, ${alpha.toFixed(2)})`
              : `rgba(255, 255, 255, ${(alpha * 1.1).toFixed(2)})`;
          ctx.lineWidth = s.kind === 'slam' ? 3.2 : 2;
          ctx.beginPath();
          ctx.moveTo(x1, floorY + (s.kind === 'slam' ? 2 : 1));
          ctx.lineTo(x2, floorY + (s.kind === 'slam' ? 2 : 1));
          ctx.stroke();
        }
      }

      // 6. Milestone Flags
      if (src.gen1BestDistance !== null && src.gen1BestDistance > 0.3) {
        drawMilestoneFlag(
          ctx,
          worldToScreenX(src.gen1BestDistance),
          floorY,
          `Gen 1 Best · ${src.gen1BestDistance.toFixed(1)}m`,
          '#E11D48',
          46
        );
      }
      if (src.allTimeRecord > 1.0) {
        drawMilestoneFlag(
          ctx,
          worldToScreenX(src.allTimeRecord),
          floorY,
          `Record · ${src.allTimeRecord.toFixed(1)}m`,
          '#D97706',
          76
        );
      }

      // 7. Background Swarm Ragdolls
      if (src.viewMode === 'swarm') {
        for (let i = 0; i < ragdolls.length; i++) {
          const r = ragdolls[i];
          if (r === leader) continue;
          drawRagdollFigure(ctx, r, worldToScreenX, worldToScreenY, {
            variant: 'swarm',
            showTorques: false,
          });
        }
      }

      // 8. Gen 1 Ghost Comparison Ragdoll
      if (src.viewMode === 'compare' && src.ghostRagdoll) {
        drawRagdollFigure(ctx, src.ghostRagdoll, worldToScreenX, worldToScreenY, {
          variant: 'ghost',
          showTorques: false,
        });
        const gCom = getCenterOfMass(src.ghostRagdoll.nodes);
        const gx = worldToScreenX(gCom.x);
        const gy = worldToScreenY(Math.max(0.75, src.ghostRagdoll.nodes[N_HEAD].y + 0.42));
        const ghostLabel = `Gen 1 Ghost · ${(gCom.x - src.ghostRagdoll.telemetry.startX).toFixed(1)}m`;
        ctx.font = '600 11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(244, 248, 252, 0.9)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(ghostLabel, gx, Math.max(26, gy));
        ctx.fillStyle = '#BE123C';
        ctx.fillText(ghostLabel, gx, Math.max(26, gy));
      }

      // 9. Leader Center-of-Mass Trajectory Ribbon
      if (leader && src.showTrajectory && leader.telemetry.comTrail.length > 2) {
        const trail = leader.telemetry.comTrail;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < trail.length; i++) {
          const p0 = trail[i - 1];
          const p1 = trail[i];
          const frac = i / trail.length;
          const speedBoost = Math.min(1, Math.max(0, p1.vx / 2.8));
          ctx.strokeStyle =
            speedBoost > 0.55
              ? `rgba(2, 132, 199, ${(0.18 + frac * 0.65).toFixed(2)})`
              : `rgba(100, 116, 139, ${(0.12 + frac * 0.42).toFixed(2)})`;
          ctx.beginPath();
          ctx.moveTo(worldToScreenX(p0.x), worldToScreenY(p0.y));
          ctx.lineTo(worldToScreenX(p1.x), worldToScreenY(p1.y));
          ctx.stroke();
        }
      }

      // 10. Foreground Leader / Champion Ragdoll
      if (leader) {
        drawRagdollFigure(ctx, leader, worldToScreenX, worldToScreenY, {
          variant: 'leader',
          showTorques: src.showVectors,
        });

        if (src.showVectors) {
          drawForceVectors(ctx, leader, worldToScreenX, worldToScreenY);
        }

        const com = getCenterOfMass(leader.nodes);
        const headY = Math.max(leader.nodes[N_HEAD].y, leader.nodes[N_CHEST].y, leader.nodes[N_PELVIS].y);
        const lx = worldToScreenX(com.x);
        const ly = Math.max(46, worldToScreenY(headY + 0.36));
        const dist = com.x - leader.telemetry.startX;
        const prefix = src.replayGeneration !== null ? `Gen ${src.replayGeneration} · ` : '';
        const leaderLabel = `${prefix}${dist.toFixed(2)}m · ${leader.gait}`;
        ctx.font = '600 11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(244, 248, 252, 0.92)';
        ctx.lineWidth = 3.5;
        ctx.strokeText(leaderLabel, lx, ly);
        ctx.fillStyle = '#0F172A';
        ctx.fillText(leaderLabel, lx, ly);
      }

      // 11. Frost Spray Particles
      if (src.particles.length > 0) {
        for (let i = 0; i < src.particles.length; i++) {
          const p = src.particles[i];
          const sx = worldToScreenX(p.x);
          const sy = worldToScreenY(p.y);
          const alpha = Math.max(0, 1 - p.life / p.maxLife);
          ctx.fillStyle = `rgba(255, 255, 255, ${(alpha * 0.92).toFixed(2)})`;
          ctx.strokeStyle = `rgba(56, 189, 248, ${(alpha * 0.65).toFixed(2)})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(sx, sy, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 12. Interactive User Perturbation Drag Arrow
      const drag = dragRef.current;
      if (drag && drag.active) {
        const dx = drag.curX - drag.startX;
        const dy = drag.curY - drag.startY;
        const len = Math.hypot(dx, dy);
        if (len > 6) {
          ctx.save();
          ctx.strokeStyle = '#E11D48';
          ctx.fillStyle = '#E11D48';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(drag.startX, drag.startY);
          ctx.lineTo(drag.curX, drag.curY);
          ctx.stroke();
          ctx.setLineDash([]);
          const angle = Math.atan2(dy, dx);
          ctx.beginPath();
          ctx.moveTo(drag.curX, drag.curY);
          ctx.lineTo(drag.curX - 10 * Math.cos(angle - 0.4), drag.curY - 10 * Math.sin(angle - 0.4));
          ctx.lineTo(drag.curX - 10 * Math.cos(angle + 0.4), drag.curY - 10 * Math.sin(angle + 0.4));
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    };

    resize();
    drawFrame();
    renderHookRef.current = drawFrame;

    const ro = new ResizeObserver(() => {
      resize();
      drawFrame();
    });
    ro.observe(canvas);

    return () => {
      renderHookRef.current = null;
      ro.disconnect();
    };
  }, [sourceRef, renderHookRef]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const src = sourceRef.current;
    const floorY = rect.height * 0.76;
    const originScreenX = rect.width * 0.34;

    let bestId: string | null = null;
    let bestDist = 72;
    const candidates = src.viewMode === 'swarm' ? src.ragdolls : src.ragdolls.slice(0, 1);
    for (const r of candidates) {
      const com = getCenterOfMass(r.nodes);
      const sx = originScreenX + (com.x - src.cameraX) * PIXELS_PER_METER;
      const sy = floorY - com.y * PIXELS_PER_METER;
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestDist) {
        bestDist = d;
        bestId = r.id;
      }
    }

    if (bestId) {
      canvas.setPointerCapture(e.pointerId);
      callbacksRef.current.onSelectRagdoll(bestId);
      dragRef.current = {
        active: true,
        ragdollId: bestId,
        startX: px,
        startY: py,
        curX: px,
        curY: py,
      };
      renderHookRef.current?.();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !dragRef.current.active) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current.curX = e.clientX - rect.left;
    dragRef.current.curY = e.clientY - rect.top;
    renderHookRef.current?.();
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    if (!drag || !drag.active) return;
    const dx = drag.curX - drag.startX;
    const dy = drag.curY - drag.startY;
    if (Math.hypot(dx, dy) > 12) {
      callbacksRef.current.onFlickRagdoll(drag.ragdollId, dx * 0.032, -dy * 0.032);
    }
    dragRef.current = null;
    renderHookRef.current?.();
  };

  return (
    <canvas
      ref={canvasRef}
      data-testid="ice-arena-canvas"
      className="w-full h-full block cursor-crosshair touch-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
};

function drawMilestoneFlag(
  ctx: CanvasRenderingContext2D,
  sx: number,
  floorY: number,
  label: string,
  color: string,
  poleHeight: number
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(sx, floorY);
  ctx.lineTo(sx, floorY - poleHeight);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.globalAlpha = 0.92;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(sx, floorY - poleHeight, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '500 10px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, sx + 7, floorY - poleHeight + 3);
  ctx.restore();
}

function strokeBone(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawRagdollFigure(
  ctx: CanvasRenderingContext2D,
  ragdoll: RagdollState,
  toX: (wx: number) => number,
  toY: (wy: number) => number,
  opts: { variant: 'leader' | 'swarm' | 'ghost' | 'reflection'; showTorques: boolean }
) {
  const n = ragdoll.nodes;
  const pts = n.map((node) => ({ x: toX(node.x), y: toY(node.y) }));

  const isLeader = opts.variant === 'leader';
  const isGhost = opts.variant === 'ghost';
  const isSwarm = opts.variant === 'swarm';
  const isRefl = opts.variant === 'reflection';

  const backLimbColor = isLeader
    ? '#475569'
    : isGhost
      ? 'rgba(225, 29, 72, 0.38)'
      : isRefl
        ? '#0369A1'
        : 'rgba(100, 116, 139, 0.22)';
  const frontLimbColor = isLeader
    ? '#0F172A'
    : isGhost
      ? 'rgba(225, 29, 72, 0.62)'
      : isRefl
        ? '#0F172A'
        : 'rgba(2, 132, 199, 0.28)';
  const torsoColor = isLeader
    ? '#0F172A'
    : isGhost
      ? 'rgba(190, 18, 60, 0.6)'
      : isRefl
        ? '#0F172A'
        : 'rgba(30, 41, 59, 0.26)';
  const headFill = isLeader
    ? '#FFFFFF'
    : isGhost
      ? 'rgba(255, 241, 242, 0.72)'
      : isRefl
        ? '#0369A1'
        : 'rgba(255, 255, 255, 0.45)';

  ctx.lineCap = 'round';
  if (isGhost) ctx.setLineDash([4, 4]);

  // Back arm & back leg
  strokeBone(ctx, pts[N_CHEST].x, pts[N_CHEST].y, pts[N_R_ELBOW].x, pts[N_R_ELBOW].y, isSwarm ? 4 : 6.5, backLimbColor);
  strokeBone(ctx, pts[N_R_ELBOW].x, pts[N_R_ELBOW].y, pts[N_R_HAND].x, pts[N_R_HAND].y, isSwarm ? 3.5 : 5.5, backLimbColor);
  strokeBone(ctx, pts[N_PELVIS].x, pts[N_PELVIS].y, pts[N_R_KNEE].x, pts[N_R_KNEE].y, isSwarm ? 5.5 : 9, backLimbColor);
  strokeBone(ctx, pts[N_R_KNEE].x, pts[N_R_KNEE].y, pts[N_R_FOOT].x, pts[N_R_FOOT].y, isSwarm ? 4.5 : 7.5, backLimbColor);

  // Torso core
  strokeBone(ctx, pts[N_PELVIS].x, pts[N_PELVIS].y, pts[N_CHEST].x, pts[N_CHEST].y, isSwarm ? 8 : 13.5, torsoColor);

  // Front leg & front arm
  strokeBone(ctx, pts[N_PELVIS].x, pts[N_PELVIS].y, pts[N_L_KNEE].x, pts[N_L_KNEE].y, isSwarm ? 6 : 9.5, frontLimbColor);
  strokeBone(ctx, pts[N_L_KNEE].x, pts[N_L_KNEE].y, pts[N_L_FOOT].x, pts[N_L_FOOT].y, isSwarm ? 5 : 8, frontLimbColor);
  strokeBone(ctx, pts[N_CHEST].x, pts[N_CHEST].y, pts[N_L_ELBOW].x, pts[N_L_ELBOW].y, isSwarm ? 4 : 6.8, frontLimbColor);
  strokeBone(ctx, pts[N_L_ELBOW].x, pts[N_L_ELBOW].y, pts[N_L_HAND].x, pts[N_L_HAND].y, isSwarm ? 3.5 : 5.5, frontLimbColor);

  // Neck + Head
  strokeBone(ctx, pts[N_CHEST].x, pts[N_CHEST].y, pts[N_HEAD].x, pts[N_HEAD].y, isSwarm ? 3.5 : 5.5, torsoColor);
  if (isGhost) ctx.setLineDash([]);

  const headR = isSwarm ? 8.5 : 12.5;
  ctx.fillStyle = headFill;
  ctx.strokeStyle = frontLimbColor;
  ctx.lineWidth = isSwarm ? 1.5 : 2.2;
  ctx.beginPath();
  ctx.arc(pts[N_HEAD].x, pts[N_HEAD].y, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (isLeader) {
    const neckAngle = Math.atan2(pts[N_HEAD].y - pts[N_CHEST].y, pts[N_HEAD].x - pts[N_CHEST].x);
    const faceAngle = neckAngle + Math.PI * 0.5;
    ctx.strokeStyle = '#0284C7';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pts[N_HEAD].x, pts[N_HEAD].y, headR - 3.5, faceAngle - 0.55, faceAngle + 0.55);
    ctx.stroke();

    for (const fIdx of [N_L_FOOT, N_R_FOOT]) {
      const f = n[fIdx];
      ctx.fillStyle = f.onIce ? '#0284C7' : '#334155';
      ctx.beginPath();
      ctx.arc(pts[fIdx].x, pts[fIdx].y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const jointPivots = [N_PELVIS, N_L_KNEE, N_PELVIS, N_R_KNEE, N_CHEST, N_CHEST, N_L_ELBOW, N_R_ELBOW];
    for (let j = 0; j < ACTUATOR_JOINTS.length; j++) {
      const pIdx = jointPivots[j];
      const mag = Math.abs(ragdoll.jointTorques[j] ?? 0);
      const torqueColor =
        opts.showTorques && mag > 0.55 ? '#E11D48' : mag > 0.25 ? '#0284C7' : '#94A3B8';
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = torqueColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pts[pIdx].x, pts[pIdx].y, pIdx === N_PELVIS || pIdx === N_CHEST ? 4.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawForceVectors(
  ctx: CanvasRenderingContext2D,
  ragdoll: RagdollState,
  toX: (wx: number) => number,
  toY: (wy: number) => number
) {
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';

  for (const node of ragdoll.nodes) {
    if (!node.onIce) continue;
    const sx = toX(node.x);
    const sy = toY(0.02);

    const normalLen = Math.min(68, node.normalImpulse * 14);
    if (normalLen > 4) {
      ctx.strokeStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, sy - normalLen);
      ctx.moveTo(sx - 4, sy - normalLen + 5);
      ctx.lineTo(sx, sy - normalLen);
      ctx.lineTo(sx + 4, sy - normalLen + 5);
      ctx.stroke();
    }

    const fxLen = Math.max(-56, Math.min(56, node.frictionForceX * 0.45));
    if (Math.abs(fxLen) > 4) {
      ctx.strokeStyle = fxLen > 0 ? '#059669' : '#E11D48';
      const dir = Math.sign(fxLen);
      ctx.beginPath();
      ctx.moveTo(sx, sy - 2);
      ctx.lineTo(sx + fxLen, sy - 2);
      ctx.moveTo(sx + fxLen - dir * 5, sy - 6);
      ctx.lineTo(sx + fxLen, sy - 2);
      ctx.lineTo(sx + fxLen - dir * 5, sy + 2);
      ctx.stroke();
    }
  }
}
