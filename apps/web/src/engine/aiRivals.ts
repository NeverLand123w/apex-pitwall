// apps/web/src/engine/aiRivals.ts
import { PIT_STOP } from "@apex/shared";
import type { BuiltTrack } from "./tracks/circuits";

export type AiDifficulty = "CLUB" | "PRO" | "ACE";
export type SafetyCarPhase = "NONE" | "DEPLOYED" | "IN_THIS_LAP";

export interface AiRivalCar {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  angle: number;
  prevAngle: number;
  speed: number;
  steerAngle: number;
  braking: boolean;
  ersActive: boolean;
  onWetTyres: boolean;

  knockVx: number;
  knockVy: number;
  spinVel: number;
  spinRecoveryTimer: number;
  retiredDNF: boolean;

  sampleIdx: number;
  lap: number;
  progressSamples: number;
  laneOffset: number;
  currentLaneOffset: number;
  skillFactor: number;
  tyreWear: number;
  damage: number;

  pitLap: number;
  pitState: "ON_TRACK" | "PIT_LANE" | "IN_BOX";
  pitSampleIdx: number;
  pitBoxTimer: number;
  pitStopsDone: number;
  servicedThisVisit: boolean;
}

export interface SafetyCarEntity {
  phase: SafetyCarPhase;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  angle: number;
  prevAngle: number;
  speed: number;
  sampleIdx: number;
  timerSec: number;
  reason: string;
}

export interface CarCollisionEvent {
  otherName: string;
  impactSpeed: number;
}

export interface RaceStanding {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  position: number;
  lap: number;
  progressScore: number;
  gapSec: number;
  pitStopsDone: number;
  inPit: boolean;
}

export interface PlayerCrashBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  speed: number;
  applyCollisionImpulse?: (
    pushVx: number,
    pushVy: number,
    spinKickRadPerSec: number,
    stunSeconds: number
  ) => void;
}

const DIFFICULTY_SPEED: Record<AiDifficulty, { top: number; cornerLat: number; accel: number }> = {
  CLUB: { top: 485, cornerLat: 285, accel: 390 },
  PRO:  { top: 538, cornerLat: 330, accel: 445 },
  ACE:  { top: 582, cornerLat: 368, accel: 495 },
};

const RIVAL_ROSTER = [
  { id: "ai-1", name: "VEX", color: "#2563eb", skill: 1.035, laneOffset: -24 },
  { id: "ai-2", name: "KAI", color: "#14b8a6", skill: 1.02, laneOffset: 24 },
  { id: "ai-3", name: "REX", color: "#f97316", skill: 1.01, laneOffset: -18 },
  { id: "ai-4", name: "SOL", color: "#eab308", skill: 0.995, laneOffset: 18 },
  { id: "ai-5", name: "ZED", color: "#a855f7", skill: 0.985, laneOffset: -12 },
  { id: "ai-6", name: "NOV", color: "#10b981", skill: 0.975, laneOffset: 12 },
  { id: "ai-7", name: "JAX", color: "#06b6d4", skill: 0.965, laneOffset: -20 },
  { id: "ai-8", name: "LUX", color: "#f43f5e", skill: 0.955, laneOffset: 20 },
  { id: "ai-9", name: "TOR", color: "#ec4899", skill: 0.945, laneOffset: -10 },
  { id: "ai-10", name: "FIN", color: "#3b82f6", skill: 0.935, laneOffset: 10 },
  { id: "ai-11", name: "ACE", color: "#84cc16", skill: 0.925, laneOffset: 0 },
];

function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export class AiRivalManager {
  readonly cars: AiRivalCar[] = [];
  readonly safetyCar: SafetyCarEntity;
  localYellowFlag = false;

  private readonly sampleCount: number;
  private readonly pitEntrySampleIdx: number;
  private readonly pitBoxSampleIdx: number;
  private difficulty: AiDifficulty;
  private totalLaps: number;
  private mandatoryPitStops: number;
  private raceElapsedSec = 0;

  constructor(
    private readonly track: BuiltTrack,
    difficulty: AiDifficulty = "PRO",
    aiCount = 9,
    totalLaps = 5,
    playerGridSlot = 5,
    mandatoryPitStops = 1
  ) {
    this.sampleCount = track.samples.length;
    this.difficulty = difficulty;
    this.totalLaps = totalLaps;
    this.mandatoryPitStops = mandatoryPitStops;

    const pitStart = track.pitSamples[0];
    let bestEntry = 0;
    let bestD = Infinity;
    for (let i = 0; i < track.samples.length; i++) {
      const d = Math.hypot(track.samples[i].x - pitStart.x, track.samples[i].y - pitStart.y);
      if (d < bestD) {
        bestD = d;
        bestEntry = i;
      }
    }
    this.pitEntrySampleIdx = bestEntry;

    let bestBox = Math.floor(track.pitSamples.length * 0.5);
    let bestBoxD = Infinity;
    for (let i = 0; i < track.pitSamples.length; i++) {
      const d = Math.hypot(
        track.pitSamples[i].x - track.pitBoxPoint.x,
        track.pitSamples[i].y - track.pitBoxPoint.y
      );
      if (d < bestBoxD) {
        bestBoxD = d;
        bestBox = i;
      }
    }
    this.pitBoxSampleIdx = bestBox;

    this.safetyCar = {
      phase: "NONE",
      x: track.pitBoxPoint.x + 250,
      y: track.pitBoxPoint.y,
      prevX: track.pitBoxPoint.x + 250,
      prevY: track.pitBoxPoint.y,
      angle: 0,
      prevAngle: 0,
      speed: 0,
      sampleIdx: track.startFinishIndex,
      timerSec: 0,
      reason: "",
    };

    this.reset(aiCount, difficulty, totalLaps, playerGridSlot, mandatoryPitStops);
  }

  reset(
    aiCount = this.cars.length || 9,
    difficulty = this.difficulty,
    totalLaps = this.totalLaps,
    playerGridSlot = 5,
    mandatoryPitStops = this.mandatoryPitStops
  ): void {
    this.difficulty = difficulty;
    this.totalLaps = totalLaps;
    this.mandatoryPitStops = mandatoryPitStops;
    this.raceElapsedSec = 0;
    this.localYellowFlag = false;
    this.cars.length = 0;

    this.safetyCar.phase = "NONE";
    this.safetyCar.timerSec = 0;
    this.safetyCar.reason = "";

    const sfIdx = this.track.startFinishIndex;
    const grid = this.track.data.startGrid;

    let aiPlaced = 0;
    for (let slotIdx = 0; slotIdx < grid.length && aiPlaced < aiCount; slotIdx++) {
      if (slotIdx === playerGridSlot) continue;
      const cfg = RIVAL_ROSTER[aiPlaced % RIVAL_ROSTER.length];
      const slot = grid[slotIdx];

      const maxPitLap = Math.max(1, totalLaps - 1);
      const basePitLap =
        mandatoryPitStops >= 2
          ? Math.max(1, Math.floor(totalLaps / 3))
          : Math.max(1, Math.floor(totalLaps * 0.45));
      const pitLap = Math.min(maxPitLap, basePitLap + (aiPlaced % 2));

      const startSample = this.findNearestSample(slot.x, slot.y);
      const startRel = (startSample - sfIdx + this.sampleCount) % this.sampleCount;
      const signedPreStart =
        startRel > this.sampleCount * 0.5 ? startRel - this.sampleCount : startRel;

      this.cars.push({
        id: cfg.id,
        name: cfg.name,
        color: cfg.color,
        x: slot.x,
        y: slot.y,
        prevX: slot.x,
        prevY: slot.y,
        angle: slot.angle,
        prevAngle: slot.angle,
        speed: 0,
        steerAngle: 0,
        braking: false,
        ersActive: false,
        onWetTyres: false,
        knockVx: 0,
        knockVy: 0,
        spinVel: 0,
        spinRecoveryTimer: 0,
        retiredDNF: false,
        sampleIdx: startSample,
        lap: 0,
        progressSamples: signedPreStart,
        laneOffset: cfg.laneOffset,
        currentLaneOffset: cfg.laneOffset,
        skillFactor: cfg.skill,
        tyreWear: 0,
        damage: 0,
        pitLap,
        pitState: "ON_TRACK",
        pitSampleIdx: 0,
        pitBoxTimer: 0,
        pitStopsDone: 0,
        servicedThisVisit: false,
      });
      aiPlaced++;
    }
  }

  deploySafetyCar(reason: string, leaderSampleIdx: number): void {
    if (this.safetyCar.phase !== "NONE") return;
    const spawnIdx = (leaderSampleIdx + 14) % this.sampleCount;
    const pt = this.track.samples[spawnIdx];
    this.safetyCar.phase = "DEPLOYED";
    this.safetyCar.reason = reason;
    this.safetyCar.timerSec = 28;
    this.safetyCar.sampleIdx = spawnIdx;
    this.safetyCar.x = pt.x;
    this.safetyCar.y = pt.y;
    this.safetyCar.prevX = pt.x;
    this.safetyCar.prevY = pt.y;
    this.safetyCar.angle = Math.atan2(pt.ty, pt.tx);
    this.safetyCar.prevAngle = this.safetyCar.angle;
    this.safetyCar.speed = 255;
  }

  step(
    player: PlayerCrashBody,
    dt: number,
    raceStarted: boolean,
    trackWetness = 0,
    playerGhosted = false
  ): CarCollisionEvent[] {
    const collisions: CarCollisionEvent[] = [];
    this.localYellowFlag = false;
    if (!raceStarted) return collisions;

    this.raceElapsedSec += dt;
    const startLaunchMult = Math.min(1, 0.72 + (this.raceElapsedSec / 2.5) * 0.28);

    const samples = this.track.samples;
    const pitSamples = this.track.pitSamples;
    const n = this.sampleCount;
    const sfX = samples[this.track.startFinishIndex].x;
    const diffCfg = DIFFICULTY_SPEED[this.difficulty];

    this.stepSafetyCar(dt);
    const scActive = this.safetyCar.phase !== "NONE";

    for (const ai of this.cars) {
      ai.prevX = ai.x;
      ai.prevY = ai.y;
      ai.prevAngle = ai.angle;

      if (ai.spinRecoveryTimer > 0 || ai.retiredDNF) {
        const distToPlayer = Math.hypot(ai.x - player.x, ai.y - player.y);
        if (distToPlayer < 750) this.localYellowFlag = true;
      }

      if (ai.retiredDNF) {
        ai.knockVx *= Math.exp(-3.0 * dt);
        ai.knockVy *= Math.exp(-3.0 * dt);
        ai.spinVel *= Math.exp(-2.8 * dt);
        ai.x += ai.knockVx * dt;
        ai.y += ai.knockVy * dt;
        ai.angle += ai.spinVel * dt;
        ai.speed = 0;
        ai.braking = true;
        this.clampAiToBarrier(ai);
        continue;
      }

      if (ai.spinRecoveryTimer > 0) {
        ai.spinRecoveryTimer = Math.max(0, ai.spinRecoveryTimer - dt);
        ai.angle += ai.spinVel * dt;
        ai.spinVel *= Math.exp(-2.2 * dt);

        ai.x += ai.knockVx * dt;
        ai.y += ai.knockVy * dt;
        ai.knockVx *= Math.exp(-2.0 * dt);
        ai.knockVy *= Math.exp(-2.0 * dt);
        ai.speed = Math.hypot(ai.knockVx, ai.knockVy);
        ai.braking = true;

        this.clampAiToBarrier(ai);
        ai.sampleIdx = this.findNearestSample(ai.x, ai.y);
        continue;
      }

      if (ai.pitState === "IN_BOX") {
        ai.pitBoxTimer -= dt;
        ai.speed = 0;
        ai.braking = true;
        if (ai.pitBoxTimer <= 0) {
          ai.pitStopsDone += 1;
          ai.servicedThisVisit = true;
          ai.tyreWear = 0;
          ai.damage = 0;
          ai.onWetTyres = trackWetness > 0.22;
          ai.pitState = "PIT_LANE";
          ai.pitSampleIdx = Math.min(pitSamples.length - 1, this.pitBoxSampleIdx + 2);
          if (ai.pitStopsDone < this.mandatoryPitStops) {
            ai.pitLap = Math.min(Math.max(1, this.totalLaps - 1), ai.lap + 2);
          }
        }
        continue;
      }

      if (ai.pitState === "PIT_LANE") {
        // Check arrival at pit box directly BEFORE advancing pit waypoints
        const distToBox = Math.hypot(
          this.track.pitBoxPoint.x - ai.x,
          this.track.pitBoxPoint.y - ai.y
        );
        if (!ai.servicedThisVisit && distToBox < 46) {
          ai.pitState = "IN_BOX";
          ai.pitBoxTimer = 2.2 + ai.damage * 0.04;
          ai.speed = 0;
          continue;
        }

        const target = pitSamples[ai.pitSampleIdx];
        const distToTarget = Math.hypot(target.x - ai.x, target.y - ai.y);

        if (distToTarget < 34) {
          ai.pitSampleIdx++;
          if (ai.pitSampleIdx >= pitSamples.length) {
            ai.pitState = "ON_TRACK";
            ai.sampleIdx = this.findNearestSample(ai.x, ai.y);
            continue;
          }
        }

        const nextPt = pitSamples[Math.min(ai.pitSampleIdx, pitSamples.length - 1)];
        const desiredAngle = Math.atan2(nextPt.y - ai.y, nextPt.x - ai.x);
        const diff = shortestAngleDelta(ai.angle, desiredAngle);
        ai.steerAngle = Math.max(-0.55, Math.min(0.55, diff * 1.4));
        ai.angle += Math.max(-4.0, Math.min(4.0, diff * 7.5)) * dt;

        const approachingBox = !ai.servicedThisVisit && distToBox < 165;
        const pitTargetSpeed = approachingBox ? 65 : PIT_STOP.PIT_SPEED_LIMIT * 0.92;
        if (ai.speed < pitTargetSpeed) {
          ai.speed = Math.min(pitTargetSpeed, ai.speed + 280 * dt);
          ai.braking = false;
        } else {
          ai.speed = Math.max(pitTargetSpeed, ai.speed - 450 * dt);
          ai.braking = true;
        }

        const prevPitX = ai.x;
        ai.x += Math.cos(ai.angle) * ai.speed * dt;
        ai.y += Math.sin(ai.angle) * ai.speed * dt;

        if (prevPitX < sfX && ai.x >= sfX) {
          ai.lap += 1;
        }

        const nearPitTrackIdx = this.findNearestSample(ai.x, ai.y);
        const pitRel = (nearPitTrackIdx - this.track.startFinishIndex + n) % n;
        ai.sampleIdx = nearPitTrackIdx;
        ai.progressSamples = Math.max(0, ai.lap - 1) * n + pitRel;
        continue;
      }

      // ON-TRACK RACING
      let bestIdx = ai.sampleIdx;
      let bestDistSq = Infinity;
      for (let offset = -4; offset <= 12; offset++) {
        const idx = (ai.sampleIdx + offset + n) % n;
        const dx = ai.x - samples[idx].x;
        const dy = ai.y - samples[idx].y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }

      const prevRel = (ai.sampleIdx - this.track.startFinishIndex + n) % n;
      const nextRel = (bestIdx - this.track.startFinishIndex + n) % n;
      if (prevRel > n * 0.75 && nextRel < n * 0.25) {
        ai.lap += 1;
      }
      ai.sampleIdx = bestIdx;
      ai.progressSamples =
        ai.lap === 0
          ? nextRel > n * 0.5
            ? nextRel - n
            : nextRel
          : (ai.lap - 1) * n + nextRel;

      const needsMandatoryPit =
        ai.pitStopsDone < this.mandatoryPitStops && ai.lap >= ai.pitLap;
      const needsWetSwap = trackWetness > 0.28 && !ai.onWetTyres;
      const needsDrySwap = trackWetness < 0.1 && ai.onWetTyres;
      const wantsPit =
        needsMandatoryPit ||
        (scActive && ai.lap >= 1 && ai.tyreWear > 22 && ai.pitStopsDone === 0) ||
        ai.tyreWear >= 74 ||
        ai.damage >= 35 ||
        needsWetSwap ||
        needsDrySwap;

      const rawEntryDiff = Math.abs(bestIdx - this.pitEntrySampleIdx);
      const distToPitEntry = Math.min(rawEntryDiff, n - rawEntryDiff);

      if (wantsPit && ai.lap >= 1 && distToPitEntry <= 7) {
        ai.pitState = "PIT_LANE";
        ai.pitSampleIdx = Math.min(2, pitSamples.length - 1);
        ai.servicedThisVisit = false;
        continue;
      }

      let maxCurv = 0;
      let signedUpcomingCurv = 0;
      for (let k = 2; k <= 16; k++) {
        const c = samples[(bestIdx + k) % n].curvature;
        if (Math.abs(c) > maxCurv) {
          maxCurv = Math.abs(c);
          signedUpcomingCurv = c;
        }
      }
      const inCornerZone = maxCurv >= 0.022;
      const maxOffset = this.track.data.trackWidth * 0.36;

      const apexOffset =
        Math.abs(signedUpcomingCurv) > 0.018
          ? Math.sign(signedUpcomingCurv) * maxOffset * 0.72
          : ai.laneOffset * 0.55;

      let desiredOffset = apexOffset;
      let speedCapFromTraffic = Infinity;
      let inSlipstream = false;

      const aiFx = Math.cos(ai.angle);
      const aiFy = Math.sin(ai.angle);
      const aiRx = -aiFy;
      const aiRy = aiFx;

      const others = [
        ...(playerGhosted
          ? []
          : [{ x: player.x, y: player.y, speed: Math.abs(player.speed), isSC: false }]),
        ...this.cars
          .filter((o) => o.id !== ai.id && o.pitState === "ON_TRACK" && !o.retiredDNF)
          .map((o) => ({ x: o.x, y: o.y, speed: o.speed, isSC: false })),
        ...(scActive
          ? [{ x: this.safetyCar.x, y: this.safetyCar.y, speed: this.safetyCar.speed, isSC: true }]
          : []),
      ];

      for (const other of others) {
        const dx = other.x - ai.x;
        const dy = other.y - ai.y;
        const forwardDist = dx * aiFx + dy * aiFy;
        const sideDist = dx * aiRx + dy * aiRy;

        if (forwardDist < -32 && forwardDist > -110 && Math.abs(sideDist) < 42 && inCornerZone) {
          desiredOffset = Math.sign(signedUpcomingCurv || 1) * maxOffset * 0.78;
        }

        if (forwardDist > -54 && forwardDist < 54 && Math.abs(sideDist) < 56) {
          desiredOffset = sideDist >= 0 ? -maxOffset * 0.85 : maxOffset * 0.85;
          if (Math.abs(sideDist) < 36 && forwardDist > -5 && inCornerZone) {
            speedCapFromTraffic = Math.min(speedCapFromTraffic, other.speed * 0.94);
          }
          continue;
        }

        if (forwardDist >= 40 && forwardDist < 220 && Math.abs(sideDist) < 42) {
          if (!inCornerZone && !scActive && forwardDist > 65 && Math.abs(sideDist) < 24) {
            inSlipstream = true;
          }

          if (scActive || other.isSC) {
            const scGapCap = other.speed - Math.max(0, (95 - forwardDist) * 2.2);
            speedCapFromTraffic = Math.min(speedCapFromTraffic, Math.max(60, scGapCap));
          } else if (inCornerZone) {
            const safeFollowSpeed =
              forwardDist < 85
                ? other.speed * 0.85
                : other.speed + (forwardDist - 85) * 1.1;
            speedCapFromTraffic = Math.min(speedCapFromTraffic, Math.max(50, safeFollowSpeed));
          } else {
            desiredOffset = sideDist >= 0 ? -maxOffset * 0.85 : maxOffset * 0.85;
            if (Math.abs(sideDist) < 28 && forwardDist < 125) {
              const brakeCap =
                forwardDist < 70
                  ? other.speed * 0.86
                  : other.speed + (forwardDist - 70) * 1.3;
              speedCapFromTraffic = Math.min(speedCapFromTraffic, Math.max(55, brakeCap));
            }
          }
        }
      }

      const clampedDesired = Math.max(-maxOffset, Math.min(maxOffset, desiredOffset));
      ai.currentLaneOffset += (clampedDesired - ai.currentLaneOffset) * Math.min(1, 3.8 * dt);

      const lookSamples = Math.max(5, Math.min(12, Math.round(ai.speed / 54)));
      const targetSample = samples[(bestIdx + lookSamples) % n];
      const tx = targetSample.x + targetSample.nx * ai.currentLaneOffset;
      const ty = targetSample.y + targetSample.ny * ai.currentLaneOffset;

      const desiredAngle = Math.atan2(ty - ai.y, tx - ai.x);
      const angleDiff = shortestAngleDelta(ai.angle, desiredAngle);
      ai.steerAngle = Math.max(-0.55, Math.min(0.55, angleDiff * 1.4));
      ai.angle += Math.max(-3.6, Math.min(3.6, angleDiff * 6.5)) * dt;

      const ds = Math.max(
        10,
        Math.hypot(
          samples[(bestIdx + 1) % n].x - samples[bestIdx].x,
          samples[(bestIdx + 1) % n].y - samples[bestIdx].y
        )
      );
      const wetGripMult = ai.onWetTyres
        ? 0.92 + trackWetness * 0.06
        : 1 - trackWetness * 0.36;
      const geomKappa = maxCurv / ds;
      const cornerLimitSpeed =
        geomKappa > 0.0005
          ? Math.sqrt((diffCfg.cornerLat * wetGripMult) / geomKappa)
          : diffCfg.top;

      ai.tyreWear = Math.min(
        92,
        ai.tyreWear + (ai.onWetTyres && trackWetness < 0.12 ? 0.36 : 0.18) * dt
      );
      const wearMult = 1 - (ai.tyreWear / 100) * 0.08;
      const dmgMult = 1 - (ai.damage / 100) * 0.52;

      ai.ersActive =
        !scActive &&
        !inCornerZone &&
        ai.damage < 25 &&
        speedCapFromTraffic === Infinity &&
        ai.speed > diffCfg.top * 0.74;
      const boostMult = (ai.ersActive ? 1.06 : 1.0) * (inSlipstream ? 1.05 : 1.0);

      let targetSpeed =
        Math.min(diffCfg.top * boostMult, cornerLimitSpeed) *
        ai.skillFactor *
        wearMult *
        dmgMult *
        (ai.onWetTyres ? 0.96 : 1 - trackWetness * 0.14);

      if (scActive) targetSpeed = Math.min(targetSpeed, 265);
      targetSpeed = Math.min(targetSpeed, speedCapFromTraffic);

      if (ai.speed < targetSpeed) {
        ai.speed = Math.min(targetSpeed, ai.speed + diffCfg.accel * startLaunchMult * dt);
        ai.braking = false;
      } else {
        ai.speed = Math.max(targetSpeed, ai.speed - 680 * dt);
        ai.braking = ai.speed - targetSpeed > 20;
      }

      ai.knockVx *= Math.exp(-5 * dt);
      ai.knockVy *= Math.exp(-5 * dt);
      ai.x += (Math.cos(ai.angle) * ai.speed + ai.knockVx) * dt;
      ai.y += (Math.sin(ai.angle) * ai.speed + ai.knockVy) * dt;

      const dx = player.x - ai.x;
      const dy = player.y - ai.y;
      const dist = Math.hypot(dx, dy);
      const minDist = 31;

      if (!playerGhosted && dist > 0.1 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        player.x += nx * overlap * 0.55;
        player.y += ny * overlap * 0.55;
        ai.x -= nx * overlap * 0.55;
        ai.y -= ny * overlap * 0.55;

        const aiVx = Math.cos(ai.angle) * ai.speed + ai.knockVx;
        const aiVy = Math.sin(ai.angle) * ai.speed + ai.knockVy;
        const relVx = player.vx - aiVx;
        const relVy = player.vy - aiVy;

        const closingSpeed = -(relVx * nx + relVy * ny);
        const totalRelSpeed = Math.hypot(relVx, relVy);
        const impactEnergy = Math.max(closingSpeed, totalRelSpeed * 0.55);

        if (impactEnergy > 14) {
          const aiRightX = -Math.sin(ai.angle);
          const aiRightY = Math.cos(ai.angle);
          const hitSide = nx * aiRightX + ny * aiRightY >= 0 ? -1 : 1;

          const sideLaunch = Math.min(340, impactEnergy * 1.4 + 95);
          const aiFwdKeep = Math.max(0.2, 0.58 - impactEnergy / 360);
          ai.knockVx = Math.cos(ai.angle) * ai.speed * aiFwdKeep + aiRightX * hitSide * sideLaunch;
          ai.knockVy = Math.sin(ai.angle) * ai.speed * aiFwdKeep + aiRightY * hitSide * sideLaunch;
          ai.speed = Math.hypot(ai.knockVx, ai.knockVy);

          if (impactEnergy > 24) {
            ai.spinVel = hitSide * Math.min(9.5, 2.8 + impactEnergy * 0.055);
            ai.spinRecoveryTimer = Math.min(2.6, 0.95 + impactEnergy / 110);
          }

          ai.damage = Math.min(100, ai.damage + Math.max(8, (impactEnergy - 12) * 0.58));
          if (ai.damage >= 100) ai.retiredDNF = true;

          const playerBounce = Math.min(260, impactEnergy * 1.05 + 50);
          player.vx *= 0.58;
          player.vy *= 0.58;
          if (player.applyCollisionImpulse) {
            player.applyCollisionImpulse(
              nx * playerBounce,
              ny * playerBounce,
              -hitSide * Math.min(5.8, impactEnergy * 0.032),
              Math.min(0.7, 0.16 + impactEnergy / 250)
            );
          } else {
            player.vx += nx * playerBounce;
            player.vy += ny * playerBounce;
          }

          collisions.push({ otherName: ai.name, impactSpeed: impactEnergy });
        }
      }
    }

    return collisions;
  }

  private clampAiToBarrier(ai: AiRivalCar): void {
    const idx = this.findNearestSample(ai.x, ai.y);
    const s = this.track.samples[idx];
    const halfW = this.track.data.trackWidth * 0.5;
    const maxR = halfW + (this.track.data.id === "azure-harbor" ? 14 : 44);
    const dx = ai.x - s.x;
    const dy = ai.y - s.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0.01) {
      const ox = dx / dist;
      const oy = dy / dist;
      ai.x = s.x + ox * maxR;
      ai.y = s.y + oy * maxR;
      const vOut = ai.knockVx * ox + ai.knockVy * oy;
      if (vOut > 0) {
        ai.knockVx -= ox * vOut * 1.4;
        ai.knockVy -= oy * vOut * 1.4;
        ai.knockVx *= 0.45;
        ai.knockVy *= 0.45;
        ai.damage = Math.min(100, ai.damage + vOut * 0.25);
        if (ai.damage >= 100) ai.retiredDNF = true;
      }
    }
  }

  private stepSafetyCar(dt: number): void {
    if (this.safetyCar.phase === "NONE") return;

    const samples = this.track.samples;
    const n = this.sampleCount;
    this.safetyCar.prevX = this.safetyCar.x;
    this.safetyCar.prevY = this.safetyCar.y;
    this.safetyCar.prevAngle = this.safetyCar.angle;

    this.safetyCar.timerSec -= dt;
    if (this.safetyCar.phase === "DEPLOYED" && this.safetyCar.timerSec <= 7) {
      this.safetyCar.phase = "IN_THIS_LAP";
    }
    if (this.safetyCar.timerSec <= 0) {
      this.safetyCar.phase = "NONE";
      this.safetyCar.reason = "";
      return;
    }

    const targetIdx = (this.safetyCar.sampleIdx + 5) % n;
    const target = samples[targetIdx];
    const desiredAngle = Math.atan2(target.y - this.safetyCar.y, target.x - this.safetyCar.x);
    const diff = shortestAngleDelta(this.safetyCar.angle, desiredAngle);
    this.safetyCar.angle += Math.max(-3.5, Math.min(3.5, diff * 6.5)) * dt;
    this.safetyCar.speed = 255;
    this.safetyCar.x += Math.cos(this.safetyCar.angle) * this.safetyCar.speed * dt;
    this.safetyCar.y += Math.sin(this.safetyCar.angle) * this.safetyCar.speed * dt;
    this.safetyCar.sampleIdx = this.findNearestSample(this.safetyCar.x, this.safetyCar.y);
  }

  private findNearestSample(x: number, y: number): number {
    let best = 0;
    let bestSq = Infinity;
    for (let i = 0; i < this.track.samples.length; i++) {
      const dx = x - this.track.samples[i].x;
      const dy = y - this.track.samples[i].y;
      const d = dx * dx + dy * dy;
      if (d < bestSq) {
        bestSq = d;
        best = i;
      }
    }
    return best;
  }

  getStandings(
    playerLap: number,
    playerNearestSample: number,
    playerPitStopsDone: number,
    playerInPit: boolean,
    playerHasCrossedStart: boolean,
    playerName = "YOU"
  ): RaceStanding[] {
    const n = this.sampleCount;
    const playerRel = (playerNearestSample - this.track.startFinishIndex + n) % n;
    const playerScore =
      !playerHasCrossedStart && playerRel > n * 0.5
        ? playerRel - n
        : Math.max(0, playerLap - 1) * n + playerRel;

    const list = [
      {
        id: "player",
        name: playerName,
        color: "#ef4444",
        isPlayer: true,
        lap: Math.max(1, playerLap),
        progressScore: playerScore,
        pitStopsDone: playerPitStopsDone,
        inPit: playerInPit,
      },
      ...this.cars.map((ai) => ({
        id: ai.id,
        name: ai.retiredDNF ? `${ai.name} (OUT)` : ai.name,
        color: ai.color,
        isPlayer: false,
        lap: Math.max(1, ai.lap),
        progressScore: ai.retiredDNF ? -9999 : ai.progressSamples,
        pitStopsDone: ai.pitStopsDone,
        inPit: ai.pitState !== "ON_TRACK",
      })),
    ];

    list.sort((a, b) => b.progressScore - a.progressScore);
    const leaderScore = list[0]?.progressScore ?? 0;
    const avgUnitsPerSample = this.track.totalLength / Math.max(1, n);

    return list.map((entry, idx) => {
      const distBehind = Math.max(0, (leaderScore - entry.progressScore) * avgUnitsPerSample);
      const gapSec = Number((distBehind / 460).toFixed(2));
      return { ...entry, position: idx + 1, gapSec };
    });
  }
}