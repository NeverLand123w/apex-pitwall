// apps/web/src/engine/aiRivals.ts
import { PIT_STOP } from "@apex/shared";
import type { BuiltTrack } from "./tracks/circuits";
import { solveCarOBBCollision } from "./carCollision";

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
  wetSlipOffset: number;
  retiredDNF: boolean;
  finished: boolean;
  finishTimeMs: number | null;
  parkSlotX: number;
  parkSlotY: number;

  sampleIdx: number;
  lap: number;
  progressSamples: number;
  laneOffset: number;
  currentLaneOffset: number;
  skillFactor: number;
  tyreWear: number;
  fuelPct: number;
  damage: number;

  pitLap: number;
  pitState: "ON_TRACK" | "PIT_LANE" | "IN_BOX" | "PARK_COOLDOWN" | "FINISHED_PARKED";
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
  sideSign: number;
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
  finished?: boolean;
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
  PRO: { top: 538, cornerLat: 330, accel: 445 },
  ACE: { top: 582, cornerLat: 368, accel: 495 },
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
    const basePit = this.track.pitBoxPoint;
    const parkSpan = Math.min(760, this.track.data.pitWall.length * 0.36);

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

      // Dedicated parked spot along the paddock pit lane so finished AI cars park cleanly side-by-side
      const spreadFrac = aiCount > 1 ? aiPlaced / (aiCount - 1) - 0.5 : 0;
      const parkSlotX = basePit.x + spreadFrac * parkSpan * 2;
      const parkSlotY = basePit.y + 8;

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
        wetSlipOffset: 0,
        retiredDNF: false,
        finished: false,
        finishTimeMs: null,
        parkSlotX,
        parkSlotY,
        sampleIdx: startSample,
        lap: 0,
        progressSamples: signedPreStart,
        laneOffset: cfg.laneOffset,
        currentLaneOffset: cfg.laneOffset,
        skillFactor: cfg.skill,
        tyreWear: 0,
        fuelPct: totalLaps <= 5 ? 100 : 85,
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

  private markAiFinished(ai: AiRivalCar): void {
    if (ai.finished) return;
    ai.finished = true;
    ai.finishTimeMs = Math.round(this.raceElapsedSec * 1000);
    ai.progressSamples = this.totalLaps * this.sampleCount;
    ai.pitState = "PARK_COOLDOWN";
    ai.ersActive = false;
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

      // Finished & cleanly parked in pit garage — stays completely stationary!
      if (ai.pitState === "FINISHED_PARKED") {
        ai.speed = 0;
        ai.steerAngle = 0;
        ai.braking = false;
        ai.ersActive = false;
        continue;
      }

      // Smooth cooldown roll into dedicated pit-lane parking bay after crossing the chequered flag
      if (ai.pitState === "PARK_COOLDOWN") {
        const dxPark = ai.parkSlotX - ai.x;
        const dyPark = ai.parkSlotY - ai.y;
        const distPark = Math.hypot(dxPark, dyPark);

        if (distPark < 24) {
          ai.x = ai.parkSlotX;
          ai.y = ai.parkSlotY;
          ai.angle = 0;
          ai.speed = 0;
          ai.steerAngle = 0;
          ai.braking = false;
          ai.pitState = "FINISHED_PARKED";
          continue;
        }

        // Pull right into pit lane first, then glide smoothly to assigned bay
        const desiredAngle = Math.atan2(dyPark, dxPark);
        const diff = shortestAngleDelta(ai.angle, desiredAngle);
        ai.steerAngle = Math.max(-0.55, Math.min(0.55, diff * 1.4));
        ai.angle += Math.max(-4.2, Math.min(4.2, diff * 7.5)) * dt;

        const targetSpd = distPark < 130 ? Math.max(45, distPark * 0.65) : 140;
        if (ai.speed < targetSpd) {
          ai.speed = Math.min(targetSpd, ai.speed + 220 * dt);
          ai.braking = false;
        } else {
          ai.speed = Math.max(targetSpd, ai.speed - 360 * dt);
          ai.braking = true;
        }
        ai.x += Math.cos(ai.angle) * ai.speed * dt;
        ai.y += Math.sin(ai.angle) * ai.speed * dt;
        continue;
      }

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
        ai.spinVel *= Math.exp(-2.6 * dt);

        ai.x += ai.knockVx * dt;
        ai.y += ai.knockVy * dt;
        ai.knockVx *= Math.exp(-2.2 * dt);
        ai.knockVy *= Math.exp(-2.2 * dt);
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
          ai.fuelPct = 100;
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
        const distToBox = Math.hypot(
          this.track.pitBoxPoint.x - ai.x,
          this.track.pitBoxPoint.y - ai.y
        );
        if (!ai.servicedThisVisit && distToBox < 46) {
          const fuelMissingPct = Math.max(0, 100 - ai.fuelPct);
          const jackSec = 0.6;
          const tyreSec = 2.2;
          const refuelSec = fuelMissingPct * 0.045;
          const repairSec = ai.damage * 0.08;
          const crewReactionSec = 0.7 + Math.random() * 0.6;

          ai.pitState = "IN_BOX";
          ai.pitBoxTimer = jackSec + tyreSec + refuelSec + repairSec + crewReactionSec;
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
          if (ai.lap > this.totalLaps) {
            this.markAiFinished(ai);
            continue;
          }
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
        if (ai.lap > this.totalLaps) {
          ai.sampleIdx = bestIdx;
          this.markAiFinished(ai);
          continue;
        }
      }
      ai.sampleIdx = bestIdx;
      ai.progressSamples =
        ai.lap === 0
          ? nextRel > n * 0.5
            ? nextRel - n
            : nextRel
          : (ai.lap - 1) * n + nextRel;

      const fuelBurnPerSec = (0.34 + (ai.ersActive ? 0.06 : 0)) * (ai.speed / 460);
      ai.fuelPct = Math.max(0, ai.fuelPct - fuelBurnPerSec * dt);

      const needsMandatoryPit =
        ai.pitStopsDone < this.mandatoryPitStops && ai.lap >= ai.pitLap;
      const needsWetSwap = trackWetness > 0.24 && !ai.onWetTyres;
      const needsDrySwap = trackWetness < 0.1 && ai.onWetTyres;
      const needsFuel = ai.fuelPct <= 18;
      const wantsPit =
        needsMandatoryPit ||
        needsFuel ||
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
      const curSample = samples[bestIdx];
      const curCurv = curSample.curvature;
      const inCornerZone = maxCurv >= 0.022;
      const maxOffset = this.track.data.trackWidth * 0.36;

      const slickWetSeverity = ai.onWetTyres ? 0 : trackWetness;

      const wetUndersteerWide =
        slickWetSeverity > 0.18 && Math.abs(curCurv) > 0.018
          ? -Math.sign(curCurv) * slickWetSeverity * maxOffset * 0.95
          : 0;

      const apexOffset =
        Math.abs(signedUpcomingCurv) > 0.018
          ? Math.sign(signedUpcomingCurv) * maxOffset * 0.72
          : ai.laneOffset * 0.55;

      let desiredOffset = apexOffset + wetUndersteerWide;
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

        if (forwardDist > -58 && forwardDist < 58 && Math.abs(sideDist) < 52) {
          desiredOffset = sideDist >= 0 ? -maxOffset * 0.85 : maxOffset * 0.85;
          if (Math.abs(sideDist) < 34 && forwardDist > -5 && inCornerZone) {
            speedCapFromTraffic = Math.min(speedCapFromTraffic, other.speed * 0.94);
          }
          continue;
        }

        if (forwardDist >= 52 && forwardDist < 225 && Math.abs(sideDist) < 40) {
          if (!inCornerZone && !scActive && forwardDist > 75 && Math.abs(sideDist) < 22) {
            inSlipstream = true;
          }

          if (scActive || other.isSC) {
            const scGapCap = other.speed - Math.max(0, (105 - forwardDist) * 2.2);
            speedCapFromTraffic = Math.min(speedCapFromTraffic, Math.max(60, scGapCap));
          } else if (inCornerZone) {
            const safeFollowSpeed =
              forwardDist < 95
                ? other.speed * 0.85
                : other.speed + (forwardDist - 95) * 1.1;
            speedCapFromTraffic = Math.min(speedCapFromTraffic, Math.max(50, safeFollowSpeed));
          } else {
            desiredOffset = sideDist >= 0 ? -maxOffset * 0.85 : maxOffset * 0.85;
            if (Math.abs(sideDist) < 26 && forwardDist < 130) {
              const brakeCap =
                forwardDist < 80
                  ? other.speed * 0.86
                  : other.speed + (forwardDist - 80) * 1.3;
              speedCapFromTraffic = Math.min(speedCapFromTraffic, Math.max(55, brakeCap));
            }
          }
        }
      }

      const clampedDesired = Math.max(-maxOffset * 1.15, Math.min(maxOffset * 1.15, desiredOffset));
      ai.currentLaneOffset += (clampedDesired - ai.currentLaneOffset) * Math.min(1, 3.6 * dt);

      const lookSamples = Math.max(5, Math.min(12, Math.round(ai.speed / 54)));
      const targetSample = samples[(bestIdx + lookSamples) % n];
      const tx = targetSample.x + targetSample.nx * ai.currentLaneOffset;
      const ty = targetSample.y + targetSample.ny * ai.currentLaneOffset;

      const desiredAngle = Math.atan2(ty - ai.y, tx - ai.x);
      const angleDiff = shortestAngleDelta(ai.angle, desiredAngle);

      if (slickWetSeverity > 0.2 && ai.speed > 170) {
        const slipTarget =
          Math.abs(curCurv) > 0.016
            ? -Math.sign(curCurv) *
            slickWetSeverity *
            0.28 *
            Math.sin(this.raceElapsedSec * 5.2 + ai.skillFactor * 40)
            : 0;
        ai.wetSlipOffset += (slipTarget - ai.wetSlipOffset) * Math.min(1, 4.5 * dt);

        if (Math.abs(curCurv) > 0.022 && ai.speed > 210) {
          const outDir = -Math.sign(curCurv);
          const slideForce = slickWetSeverity * Math.abs(curCurv) * ai.speed * 11.5;
          ai.knockVx += curSample.nx * outDir * slideForce * dt;
          ai.knockVy += curSample.ny * outDir * slideForce * dt;

          if (slickWetSeverity > 0.48 && ai.speed > 255 && Math.random() < slickWetSeverity * 0.45 * dt) {
            ai.spinVel = outDir * (3.2 + Math.random() * 2.2);
            ai.spinRecoveryTimer = 1.0 + Math.random() * 0.65;
            ai.knockVx = Math.cos(ai.angle) * ai.speed * 0.72 + curSample.nx * outDir * 95;
            ai.knockVy = Math.sin(ai.angle) * ai.speed * 0.72 + curSample.ny * outDir * 95;
          }
        }
      } else {
        ai.wetSlipOffset *= Math.exp(-6 * dt);
      }

      const wetSteerDamp = 1 - slickWetSeverity * 0.38;
      ai.steerAngle = Math.max(-0.55, Math.min(0.55, (angleDiff - ai.wetSlipOffset) * 1.4));
      ai.angle +=
        Math.max(-3.6, Math.min(3.6, angleDiff * 6.5 * wetSteerDamp + ai.wetSlipOffset * 2.2)) * dt;

      const ds = Math.max(
        10,
        Math.hypot(
          samples[(bestIdx + 1) % n].x - samples[bestIdx].x,
          samples[(bestIdx + 1) % n].y - samples[bestIdx].y
        )
      );

      const wetGripMult = ai.onWetTyres
        ? 0.9 + trackWetness * 0.08
        : Math.max(0.34, 1 - trackWetness * 0.64);
      const geomKappa = maxCurv / ds;
      const cornerLimitSpeed =
        geomKappa > 0.0005
          ? Math.sqrt((diffCfg.cornerLat * wetGripMult) / geomKappa)
          : diffCfg.top;

      ai.tyreWear = Math.min(
        92,
        ai.tyreWear + (ai.onWetTyres && trackWetness < 0.12 ? 0.38 : 0.2) * dt
      );
      const wearMult = 1 - (ai.tyreWear / 100) * 0.1;
      const dmgMult = 1 - (ai.damage / 100) * 0.52;
      const outOfFuelMult = ai.fuelPct <= 0 ? 0.35 : 1.0;

      ai.ersActive =
        !scActive &&
        !inCornerZone &&
        slickWetSeverity < 0.25 &&
        ai.damage < 25 &&
        ai.fuelPct > 5 &&
        speedCapFromTraffic === Infinity &&
        ai.speed > diffCfg.top * 0.74;
      const boostMult = (ai.ersActive ? 1.06 : 1.0) * (inSlipstream ? 1.05 : 1.0);

      let targetSpeed =
        Math.min(diffCfg.top * boostMult, cornerLimitSpeed) *
        ai.skillFactor *
        wearMult *
        dmgMult *
        outOfFuelMult *
        (ai.onWetTyres ? 0.95 : 1 - trackWetness * 0.22);

      if (scActive) targetSpeed = Math.min(targetSpeed, 265);
      targetSpeed = Math.min(targetSpeed, speedCapFromTraffic);

      const wetAccelMult = 1 - slickWetSeverity * 0.38;
      const wetBrakeMult = 1 - slickWetSeverity * 0.52;

      if (ai.speed < targetSpeed) {
        ai.speed = Math.min(
          targetSpeed,
          ai.speed + diffCfg.accel * startLaunchMult * wetAccelMult * dt
        );
        ai.braking = false;
      } else {
        ai.speed = Math.max(targetSpeed, ai.speed - 660 * wetBrakeMult * dt);
        ai.braking = ai.speed - targetSpeed > 20;
      }

      const knockDamp = slickWetSeverity > 0.2 ? 2.4 : 5.0;
      ai.knockVx *= Math.exp(-knockDamp * dt);
      ai.knockVy *= Math.exp(-knockDamp * dt);
      ai.x += (Math.cos(ai.angle) * ai.speed + ai.knockVx) * dt;
      ai.y += (Math.sin(ai.angle) * ai.speed + ai.knockVy) * dt;
      this.clampAiToBarrier(ai);

      if (!playerGhosted) {
        const aiVx = Math.cos(ai.angle) * ai.speed + ai.knockVx;
        const aiVy = Math.sin(ai.angle) * ai.speed + ai.knockVy;

        const contact = solveCarOBBCollision(
          {
            x: player.x,
            y: player.y,
            vx: player.vx,
            vy: player.vy,
            angle: player.angle,
          },
          {
            x: ai.x,
            y: ai.y,
            vx: aiVx,
            vy: aiVy,
            angle: ai.angle,
          }
        );

        if (contact) {
          const sep = contact.overlap + 0.25;
          player.x += contact.nx * sep * 0.52;
          player.y += contact.ny * sep * 0.52;
          ai.x -= contact.nx * sep * 0.48;
          ai.y -= contact.ny * sep * 0.48;

          if (contact.closingSpeed > 6) {
            const stunSec =
              contact.closingSpeed > 85 ? Math.min(0.42, (contact.closingSpeed - 85) / 260) : 0;
            if (player.applyCollisionImpulse) {
              player.applyCollisionImpulse(contact.dvAx, contact.dvAy, contact.spinA, stunSec);
            } else {
              player.vx += contact.dvAx;
              player.vy += contact.dvAy;
            }

            const newAiVx = aiVx + contact.dvBx;
            const newAiVy = aiVy + contact.dvBy;
            const aiFwd = newAiVx * Math.cos(ai.angle) + newAiVy * Math.sin(ai.angle);
            ai.speed = Math.max(0, aiFwd);
            ai.knockVx = newAiVx - Math.cos(ai.angle) * ai.speed;
            ai.knockVy = newAiVy - Math.sin(ai.angle) * ai.speed;

            if (contact.closingSpeed > 85 && Math.abs(contact.spinB) > 0.6) {
              ai.spinVel = contact.spinB * 1.4;
              ai.spinRecoveryTimer = Math.min(1.6, 0.45 + (contact.closingSpeed - 85) / 150);
              ai.knockVx = newAiVx;
              ai.knockVy = newAiVy;
            }

            if (contact.closingSpeed > 42) {
              ai.damage = Math.min(100, ai.damage + (contact.closingSpeed - 42) * 0.45);
              if (ai.damage >= 100) ai.retiredDNF = true;
            }

            collisions.push({
              otherName: ai.name,
              impactSpeed: contact.closingSpeed,
              sideSign: contact.sideSignA,
            });
          }
        }
      }
    }

    // Light OBB separation between active ON_TRACK AI <-> AI
    for (let i = 0; i < this.cars.length; i++) {
      const a = this.cars[i];
      if (a.pitState !== "ON_TRACK") continue;
      for (let j = i + 1; j < this.cars.length; j++) {
        const b = this.cars[j];
        if (b.pitState !== "ON_TRACK") continue;
        const contact = solveCarOBBCollision(
          {
            x: a.x,
            y: a.y,
            vx: Math.cos(a.angle) * a.speed,
            vy: Math.sin(a.angle) * a.speed,
            angle: a.angle,
          },
          {
            x: b.x,
            y: b.y,
            vx: Math.cos(b.angle) * b.speed,
            vy: Math.sin(b.angle) * b.speed,
            angle: b.angle,
          }
        );
        if (contact) {
          const sep = contact.overlap * 0.5 + 0.15;
          a.x += contact.nx * sep;
          a.y += contact.ny * sep;
          b.x -= contact.nx * sep;
          b.y -= contact.ny * sep;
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
    playerName = "YOU",
    playerFinished = false,
    playerPenaltySec = 0
  ): RaceStanding[] {
    const n = this.sampleCount;
    const avgUnitsPerSample = this.track.totalLength / Math.max(1, n);
    const playerRel = (playerNearestSample - this.track.startFinishIndex + n) % n;

    const rawPlayerScore = playerFinished
      ? this.totalLaps * n + (playerRel < n * 0.5 ? playerRel : 0)
      : !playerHasCrossedStart && playerRel > n * 0.5
        ? playerRel - n
        : Math.max(0, playerLap - 1) * n + playerRel;

    const penaltySamples = playerFinished
      ? (playerPenaltySec * 460) / Math.max(1, avgUnitsPerSample)
      : 0;
    const playerScore = rawPlayerScore - penaltySamples;

    const playerFinishMs = playerFinished
      ? Math.round((this.raceElapsedSec + playerPenaltySec) * 1000)
      : null;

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
        finished: playerFinished,
        finishTimeMs: playerFinishMs,
      },
      ...this.cars.map((ai) => ({
        id: ai.id,
        name: ai.retiredDNF
          ? `${ai.name} (OUT)`
          : ai.finished
            ? `${ai.name} (FIN)`
            : ai.name,
        color: ai.color,
        isPlayer: false,
        lap: Math.min(this.totalLaps, Math.max(1, ai.lap)),
        progressScore: ai.retiredDNF ? -9999 : ai.progressSamples,
        pitStopsDone: ai.pitStopsDone,
        inPit: ai.pitState !== "ON_TRACK",
        finished: ai.finished,
        finishTimeMs: ai.finishTimeMs,
      })),
    ];

    // Finished cars always rank above unfinished cars, sorted by exact finishTimeMs!
    list.sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
      }
      if (a.finished !== b.finished) {
        return a.finished ? -1 : 1;
      }
      return b.progressScore - a.progressScore;
    });

    const leader = list[0];
    const leaderScore = leader?.progressScore ?? 0;
    const leaderTimeMs = leader?.finishTimeMs ?? null;

    return list.map((entry, idx) => {
      let gapSec = 0;
      if (idx > 0) {
        if (entry.finished && leaderTimeMs !== null && entry.finishTimeMs !== null) {
          gapSec = Number((Math.max(0, entry.finishTimeMs - leaderTimeMs) / 1000).toFixed(2));
        } else {
          const distBehind = Math.max(0, (leaderScore - entry.progressScore) * avgUnitsPerSample);
          gapSec = Number((distBehind / 460).toFixed(2));
        }
      }
      return {
        id: entry.id,
        name: entry.name,
        color: entry.color,
        isPlayer: entry.isPlayer,
        position: idx + 1,
        lap: entry.lap,
        progressScore: entry.progressScore,
        gapSec,
        pitStopsDone: entry.pitStopsDone,
        inPit: entry.inPit,
        finished: entry.finished,
      };
    });
  }
}