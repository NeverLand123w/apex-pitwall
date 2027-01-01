// apps/web/src/engine/carPhysics.ts
import {
  CAR_TUNING,
  PIT_STOP,
  SURFACE_GRIP,
  TYRE_COMPOUNDS,
  type BrakeBias,
  type CarNetSnapshot,
  type DriverInput,
  type DrivingAssists,
  type EngineMode,
  type FourCornerTuple,
  type SurfaceType,
  type TelemetrySnapshot,
  type TyreCompound,
} from "@apex/shared";
import { getPitBoxForSlot, type BuiltTrack } from "./tracks/circuits";
import { detectSurface, type SurfaceQueryResult } from "./surface";

const GEAR_SPEED_THRESHOLDS = [0, 85, 150, 215, 280, 345, 415, 480, 620];
const REAL_BRAKE_DECEL = 258;
const WHEELBASE = 38;
const MAX_WHEEL_LOCK_TAN = Math.tan((24 * Math.PI) / 180);
const BOOST_MAX_STEER_ANGLE = 0.14;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface WallImpactEvent {
  impactSpeed: number;
  damageAdded: number;
}

export class CarPhysics {
  readonly personalPitBox: { x: number; y: number };

  x: number;
  y: number;
  prevX: number;
  prevY: number;
  angle: number;
  prevAngle: number;

  vx = 0;
  vy = 0;

  spinVel = 0;
  lossOfControlTimer = 0;
  brakePressure = 0;
  throttleSmooth = 0;
  private postBrakeThrottleRamp = 1;

  speed = 0;
  lateralSpeed = 0;
  slipAngle = 0;
  steerAngle = 0;
  rpm = 4200;
  gear = 1;
  ersActive = false;
  braking = false;
  hydroplaning = false;
  tcActive = false;

  assists: DrivingAssists = {
    steeringAssist: true,
    tractionControl: true,
  };

  compound: TyreCompound = "SOFT";
  tyreWear: FourCornerTuple = [0, 0, 0, 0];
  tyreTemp: FourCornerTuple = [82, 82, 84, 84];
  frontWingDamage = 0;
  chassisDamage = 0;
  suspensionPullDir = 1;
  retiredDNF = false;

  fuel: number;
  maxFuel: number;
  fuelLapsRemaining = 5;
  fuelDeltaLaps = 0.5;

  ers = 100;
  visorGrime = 0;

  engineMode: EngineMode = "RACE";
  brakeBias: BrakeBias = "BALANCED";
  surface: SurfaceType = "TRACK";
  inPitLane = false;
  inPitBox = false;
  lastSurfaceQuery: SurfaceQueryResult | null = null;
  lastImpact: WallImpactEvent | null = null;

  private readonly totalLaps: number;
  private readonly gridSlot: number;
  private estimatedFuelPerLap = 3.2;
  private fuelAtLapStart: number;

  constructor(
    private readonly track: BuiltTrack,
    totalLaps = track.data.totalLapsDefault,
    gridSlot = 0
  ) {
    this.totalLaps = totalLaps;
    this.gridSlot = gridSlot;
    this.personalPitBox = getPitBoxForSlot(track, gridSlot);

    const spawn = track.data.startGrid[gridSlot] ?? track.data.startGrid[0];
    this.x = spawn.x;
    this.y = spawn.y;
    this.prevX = spawn.x;
    this.prevY = spawn.y;
    this.angle = spawn.angle;
    this.prevAngle = spawn.angle;

    this.maxFuel = Math.max(16, Math.min(totalLaps + 0.6, 6.2) * 3.4);
    this.fuel = totalLaps <= 5 ? this.maxFuel : this.maxFuel * 0.85;
    this.fuelAtLapStart = this.fuel;
  }

  setAssists(partial: Partial<DrivingAssists>): void {
    this.assists = { ...this.assists, ...partial };
  }

  restoreFromSnapshot(snap: CarNetSnapshot): void {
    this.x = snap.x;
    this.y = snap.y;
    this.prevX = snap.x;
    this.prevY = snap.y;
    this.angle = snap.angle;
    this.prevAngle = snap.angle;
    this.speed = snap.speed;
    this.vx = Math.cos(snap.angle) * snap.speed;
    this.vy = Math.sin(snap.angle) * snap.speed;
    this.steerAngle = snap.steerAngle;
    this.inPitLane = snap.inPit;
    this.spinVel = 0;
    this.lossOfControlTimer = 0;
    this.postBrakeThrottleRamp = 1;
  }

  reset(): void {
    const spawn = this.track.data.startGrid[this.gridSlot] ?? this.track.data.startGrid[0];
    this.x = spawn.x;
    this.y = spawn.y;
    this.prevX = spawn.x;
    this.prevY = spawn.y;
    this.angle = spawn.angle;
    this.prevAngle = spawn.angle;
    this.vx = 0;
    this.vy = 0;
    this.spinVel = 0;
    this.lossOfControlTimer = 0;
    this.brakePressure = 0;
    this.throttleSmooth = 0;
    this.postBrakeThrottleRamp = 1;
    this.speed = 0;
    this.lateralSpeed = 0;
    this.slipAngle = 0;
    this.steerAngle = 0;
    this.rpm = 4200;
    this.gear = 1;
    this.ersActive = false;
    this.braking = false;
    this.hydroplaning = false;
    this.tcActive = false;
    this.compound = "SOFT";
    this.tyreWear = [0, 0, 0, 0];
    this.tyreTemp = [82, 82, 84, 84];
    this.frontWingDamage = 0;
    this.chassisDamage = 0;
    this.retiredDNF = false;
    this.maxFuel = Math.max(16, Math.min(this.totalLaps + 0.6, 6.2) * 3.4);
    this.fuel = this.totalLaps <= 5 ? this.maxFuel : this.maxFuel * 0.85;
    this.fuelAtLapStart = this.fuel;
    this.estimatedFuelPerLap = 3.2;
    this.ers = 100;
    this.visorGrime = 0;
    this.engineMode = "RACE";
    this.brakeBias = "BALANCED";
    this.surface = "TRACK";
    this.inPitLane = false;
    this.inPitBox = false;
    this.lastSurfaceQuery = null;
    this.lastImpact = null;
  }

  onLapCompleted(): void {
    const burned = this.fuelAtLapStart - this.fuel;
    if (burned > 0.4) {
      this.estimatedFuelPerLap = this.estimatedFuelPerLap * 0.4 + burned * 0.6;
    }
    this.fuelAtLapStart = this.fuel;
  }

  setEngineMode(mode: EngineMode): void {
    this.engineMode = mode;
  }

  setBrakeBias(bias: BrakeBias): void {
    this.brakeBias = bias;
  }

  fitFreshTyres(compound: TyreCompound): void {
    this.compound = compound;
    this.tyreWear = [0, 0, 0, 0];
    this.tyreTemp = compound === "WET" ? [62, 62, 64, 64] : [80, 80, 82, 82];
  }

  repairDamage(): void {
    this.frontWingDamage = 0;
    this.chassisDamage = 0;
    this.retiredDNF = false;
  }

  refuel(): void {
    this.fuel = this.maxFuel;
    this.fuelAtLapStart = this.fuel;
  }

  towToPitBox(): void {
    const box = this.personalPitBox;
    this.x = box.x;
    this.y = box.y;
    this.prevX = box.x;
    this.prevY = box.y;
    this.angle = 0;
    this.prevAngle = 0;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.lateralSpeed = 0;
    this.spinVel = 0;
    this.lossOfControlTimer = 0;
    this.brakePressure = 0;
    this.throttleSmooth = 0;
    this.postBrakeThrottleRamp = 1;
    this.retiredDNF = false;
    this.inPitLane = true;
    this.inPitBox = true;
  }

  getFuelPercent(): number {
    return Math.round((this.fuel / Math.max(1, this.maxFuel)) * 100);
  }

  applyCollisionImpulse(
    pushVx: number,
    pushVy: number,
    spinKickRadPerSec: number,
    stunSeconds: number
  ): void {
    this.vx += pushVx;
    this.vy += pushVy;
    this.spinVel = clamp(this.spinVel + spinKickRadPerSec, -9.5, 9.5);
    this.lossOfControlTimer = Math.max(this.lossOfControlTimer, stunSeconds);
  }

  applyImpactDamage(impactSpeed: number, sideSign = 1): number {
    if (impactSpeed < 28) return 0;

    const severity = (impactSpeed - 28) / 150;
    const wingDelta = clamp(severity * 46, 4, 72);
    const chassisDelta = clamp(severity * 32, 3, 56);

    this.frontWingDamage = clamp(this.frontWingDamage + wingDelta, 0, 100);
    this.chassisDamage = clamp(this.chassisDamage + chassisDelta, 0, 100);
    this.suspensionPullDir = sideSign >= 0 ? 1 : -1;

    if (this.chassisDamage >= 100) {
      this.retiredDNF = true;
    }

    return Math.round(wingDelta);
  }

  private computeCornerAssistDecel(
    nearestIdx: number,
    vForward: number,
    trackWetness: number
  ): number {
    if (this.inPitLane || vForward < 140) return 0;

    const samples = this.track.samples;
    const n = samples.length;
    let peakCurv = 0;
    let peakIdx = nearestIdx;

    for (let k = 3; k <= 14; k++) {
      const idx = (nearestIdx + k) % n;
      const c = Math.abs(samples[idx].curvature);
      if (c > peakCurv) {
        peakCurv = c;
        peakIdx = idx;
      }
    }

    if (peakCurv < 0.025) return 0;

    const next = samples[(peakIdx + 1) % n];
    const curr = samples[peakIdx];
    const ds = Math.max(10, Math.hypot(next.x - curr.x, next.y - curr.y));
    const geomKappa = peakCurv / ds;
    if (geomKappa < 0.0005) return 0;

    const wetScale = this.compound === "WET" ? 0.94 : Math.max(0.55, 1 - trackWetness * 0.42);
    const assistCeiling = Math.sqrt((430 * wetScale) / geomKappa);
    const excess = vForward - assistCeiling;
    if (excess <= 0) return 0;

    return Math.min(185, excess * 2.1);
  }

  step(input: DriverInput, currentLap: number, dt: number, trackWetness = 0): void {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevAngle = this.angle;
    this.lastImpact = null;
    this.tcActive = false;

    if (this.retiredDNF) {
      this.angle += this.spinVel * dt;
      this.spinVel *= Math.exp(-3.5 * dt);
      this.vx *= Math.max(0, 1 - 3.8 * dt);
      this.vy *= Math.max(0, 1 - 3.8 * dt);
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.speed = Math.hypot(this.vx, this.vy);
      this.rpm = Math.max(0, this.rpm - 8000 * dt);
      this.ersActive = false;
      this.braking = true;
      this.hydroplaning = false;
      return;
    }

    if (this.lossOfControlTimer > 0) {
      this.lossOfControlTimer = Math.max(0, this.lossOfControlTimer - dt);
    }
    if (Math.abs(this.spinVel) > 0.01) {
      this.angle += this.spinVel * dt;
      this.spinVel *= Math.exp(-4.8 * dt);
    } else {
      this.spinVel = 0;
    }

    const surf = detectSurface(this.x, this.y, this.track, this.personalPitBox);
    this.lastSurfaceQuery = surf;
    this.surface = surf.surface;
    this.inPitLane = surf.inPitLane;
    this.inPitBox = surf.inPitBox;

    const halfW = this.track.data.trackWidth * 0.5;
    const inDeepGravel = !surf.inPitLane && surf.distFromCenter > halfW + 18;
    const surfaceProps = SURFACE_GRIP[this.surface];

    const isSlick = this.compound !== "WET";
    const slickWetSeverity = isSlick ? clamp(trackWetness, 0, 1) : 0;
    this.hydroplaning = slickWetSeverity > 0.22 && Math.abs(this.speed) > 150;

    const preSpeedNorm = clamp(Math.abs(this.speed) / CAR_TUNING.MAX_SPEED, 0, 1.15);
    const aeroDownforce = 1.0 + 0.58 * preSpeedNorm * preSpeedNorm;

    const wingGripPenalty = 1 - (this.frontWingDamage / 100) * 0.54;
    const chassisPowerPenalty = 1 - (this.chassisDamage / 100) * 0.55;
    const wingDragPenalty = 1 + (this.frontWingDamage / 100) * 0.65;

    const tyreGripMult = this.computeAverageTyreGrip(trackWetness);
    const totalGrip = clamp(
      surfaceProps.gripMult * tyreGripMult * wingGripPenalty * (1 + (aeroDownforce - 1) * 0.35),
      0.18,
      1.35
    );

    const fx = Math.cos(this.angle);
    const fy = Math.sin(this.angle);
    const rx = -fy;
    const ry = fx;

    let vForward = this.vx * fx + this.vy * fy;
    let vLateral = this.vx * rx + this.vy * ry;

    const rawSteer =
      input.analogSteer !== undefined
        ? clamp(input.analogSteer, -1, 1)
        : (input.steerRight ? 1 : 0) - (input.steerLeft ? 1 : 0);

    const absSpeed = Math.abs(vForward);
    const speedNorm = clamp(absSpeed / CAR_TUNING.MAX_SPEED, 0, 1);

    const isAnalog = input.analogSteer !== undefined && Math.abs(rawSteer) < 0.99;
    const assistScale =
      this.assists.steeringAssist && !isAnalog
        ? 1.0 - speedNorm * 0.34
        : 1.0 - speedNorm * 0.12;
    const targetSteerAngle = rawSteer * 0.55 * assistScale;

    const steerInRate = this.assists.steeringAssist && !isAnalog ? 9.5 - speedNorm * 3.0 : 14.0;
    const steerReturnRate = 22.0;
    const steerRate = rawSteer === 0 ? steerReturnRate : steerInRate;
    const steerSmooth = 1 - Math.exp(-steerRate * dt);
    this.steerAngle += (targetSteerAngle - this.steerAngle) * steerSmooth;
    const steerNorm = this.steerAngle / 0.55;

    const rawThrottleTarget =
      input.analogThrottle !== undefined
        ? clamp(input.analogThrottle, 0, 1)
        : input.throttle
          ? 1
          : 0;
    const brakeTarget =
      input.analogBrake !== undefined ? clamp(input.analogBrake, 0, 1) : input.brake ? 1 : 0;

    if (brakeTarget > 0.08) {
      this.postBrakeThrottleRamp = 0;
    } else {
      this.postBrakeThrottleRamp = Math.min(1, this.postBrakeThrottleRamp + dt / 1.0);
    }
    const postBrakeScale = Math.pow(this.postBrakeThrottleRamp, 1.3);

    const turnAmount = clamp(Math.abs(steerNorm), 0, 1);
    const cornerThrottleScale = 1.0 - turnAmount * 0.6;

    const assistBrakeDecel =
      brakeTarget <= 0.08
        ? this.computeCornerAssistDecel(surf.nearestSampleIndex, vForward, trackWetness)
        : 0;
    const assistThrottleCut = assistBrakeDecel > 0 ? 0.25 : 1.0;

    const throttleTarget =
      brakeTarget > 0.08
        ? 0
        : rawThrottleTarget * postBrakeScale * cornerThrottleScale * assistThrottleCut;

    const wheelNearlyStraight = Math.abs(this.steerAngle) < BOOST_MAX_STEER_ANGLE;
    const canUseErs =
      brakeTarget <= 0.08 &&
      input.ersBoost &&
      wheelNearlyStraight &&
      rawThrottleTarget > 0.1 &&
      this.ers > 1 &&
      this.fuel > 0;
    this.ersActive = canUseErs;
    this.braking = brakeTarget > 0.08 && vForward > 10;

    this.throttleSmooth += (throttleTarget - this.throttleSmooth) * Math.min(1, 14 * dt);
    if (this.braking) {
      this.brakePressure += (brakeTarget - this.brakePressure) * Math.min(1, 10 * dt);
    } else {
      this.brakePressure = Math.max(0, this.brakePressure - dt * 13.0);
    }

    if (canUseErs) {
      this.ers = Math.max(0, this.ers - CAR_TUNING.ERS_DRAIN_PER_SEC * dt);
    } else if (this.braking) {
      this.ers = Math.min(100, this.ers + CAR_TUNING.ERS_RECHARGE_BRAKING_PER_SEC * dt);
    } else {
      this.ers = Math.min(100, this.ers + CAR_TUNING.ERS_RECHARGE_PASSIVE_PER_SEC * dt);
    }

    let tcPowerCut = 1.0;
    if (this.throttleSmooth > 0.25 && vForward > 0) {
      const exitInstability =
        Math.abs(steerNorm) * 0.45 +
        Math.min(1, Math.abs(this.slipAngle) * 3.5) * 0.55 +
        slickWetSeverity * 0.45 +
        (this.surface === "KERB" ? 0.25 : 0);

      if (this.assists.tractionControl) {
        if (exitInstability > 0.52) {
          this.tcActive = true;
          tcPowerCut = clamp(1 - (exitInstability - 0.52) * 0.42, 0.7, 1.0);
        }
      } else if (exitInstability > 0.65 && absSpeed > 90 && absSpeed < 340) {
        const oversteerKick = Math.sign(steerNorm || 1) * (exitInstability - 0.65) * 0.9;
        this.spinVel = clamp(this.spinVel + oversteerKick * dt * 2.2, -3.5, 3.5);
      }
    }

    const outOfFuelMult = this.fuel <= 0 ? 0.25 : 1.0;
    const ersMult = this.ersActive ? CAR_TUNING.ERS_POWER_MULTIPLIER : 1.0;
    const stunPowerMult = this.lossOfControlTimer > 0 ? 0.45 : 1.0;
    const powerMult = ersMult * outOfFuelMult * chassisPowerPenalty * stunPowerMult * tcPowerCut;

    if (this.throttleSmooth > 0.01) {
      const gravelTraction = inDeepGravel ? 0.52 : 1.0;
      const lowSpeedBlend = clamp(1 - Math.abs(vForward) / 140, 0, 1);
      const tyreLaunchTraction = 1 - lowSpeedBlend * (1 - clamp(totalGrip, 0.45, 1.0)) * 0.45;
      const wetWheelspin = 1 - slickWetSeverity * lowSpeedBlend * 0.35;
      const traction = tyreLaunchTraction * wetWheelspin * gravelTraction;

      vForward +=
        CAR_TUNING.ACCELERATION * 1.15 * powerMult * traction * this.throttleSmooth * dt;
    }

    if (brakeTarget > 0.08) {
      if (vForward > 8) {
        const aeroBrakeBoost = 0.9 + speedNorm * 0.32;
        const wetBrakeMult = 1 - slickWetSeverity * 0.52;
        const effectiveDecel =
          REAL_BRAKE_DECEL *
          this.brakePressure *
          aeroBrakeBoost *
          Math.min(1.18, 0.52 + totalGrip * 0.62) *
          wetBrakeMult;

        vForward -= effectiveDecel * dt;
        if (vForward < 0) vForward = 0;
      } else {
        vForward -= CAR_TUNING.ACCELERATION * 0.46 * brakeTarget * dt;
      }
    } else if (assistBrakeDecel > 0 && vForward > 10) {
      vForward = Math.max(0, vForward - assistBrakeDecel * dt);
    }

    const engineBrake = rawThrottleTarget < 0.05 && brakeTarget < 0.05 && absSpeed > 15 ? 46 : 0;
    const cornerScrubDrag = Math.abs(steerNorm) * speedNorm * 92;
    const gravelDragMult = inDeepGravel ? 3.8 : surfaceProps.dragMult;
    const dragCoeff = 0.22 * gravelDragMult * wingDragPenalty;
    const dragForce =
      dragCoeff * vForward * speedNorm +
      Math.sign(vForward) * (cornerScrubDrag + engineBrake);
    const rolling =
      Math.sign(vForward) *
      Math.min(absSpeed, CAR_TUNING.ROLLING_RESISTANCE * 1.25 * gravelDragMult * dt);
    vForward -= dragForce * dt + rolling;

    const offTrackCap = inDeepGravel ? 0.42 : this.surface === "GRASS" ? 0.62 : 1.0;
    const maxAllowedSpeed = this.inPitLane
      ? PIT_STOP.PIT_SPEED_LIMIT
      : CAR_TUNING.MAX_SPEED * ersMult * outOfFuelMult * chassisPowerPenalty * offTrackCap;
    vForward = clamp(vForward, -CAR_TUNING.REVERSE_MAX_SPEED, maxAllowedSpeed);

    const ackermannMaxYaw = (absSpeed / WHEELBASE) * MAX_WHEEL_LOCK_TAN;
    const trailBrakeBite =
      this.braking && this.brakePressure < 0.85
        ? 1.18
        : this.braking && slickWetSeverity > 0.25
          ? 0.72
          : rawThrottleTarget > 0.5 && absSpeed > 260
            ? 0.9
            : 1.0;

    const maxLatAccel = 365 * totalGrip * trailBrakeBite;
    const centripetalMaxYaw = absSpeed > 20 ? maxLatAccel / absSpeed : ackermannMaxYaw;
    const effectiveMaxYaw = Math.min(ackermannMaxYaw, centripetalMaxYaw);

    const reverseSign = vForward >= 0 ? 1 : -1;
    const bentPull =
      this.frontWingDamage >= 25 && absSpeed > 60
        ? ((this.frontWingDamage - 25) / 75) * 0.24 * this.suspensionPullDir
        : 0;

    const stabilityAssistYaw =
      this.assists.steeringAssist && this.lossOfControlTimer <= 0
        ? -clamp(this.slipAngle * 1.2, -0.35, 0.35)
        : 0;

    const wetTurnCut = 1 - slickWetSeverity * 0.28;
    const yawRate =
      (steerNorm * effectiveMaxYaw * wetTurnCut + bentPull + stabilityAssistYaw) * reverseSign;

    this.angle += yawRate * dt;

    const newFx = Math.cos(this.angle);
    const newFy = Math.sin(this.angle);
    const newRx = -newFy;
    const newRy = newFx;

    const worldVx = fx * vForward + rx * vLateral;
    const worldVy = fy * vForward + ry * vLateral;
    vForward = worldVx * newFx + worldVy * newFy;
    vLateral = worldVx * newRx + worldVy * newRy;

    const maxWear = Math.max(...this.tyreWear);
    const wornSlideMult = maxWear > 70 ? 1 - ((maxWear - 70) / 30) * 0.55 : 1.0;
    const grassSlideMult = this.surface === "GRASS" ? 0.3 : 1.0;
    const stunGripCut = this.lossOfControlTimer > 0 ? 0.14 : 1.0;
    const wetLateralCut = 1 - slickWetSeverity * 0.85;
    const tcLateralBoost = this.assists.tractionControl ? 1.18 : 1.0;

    const lateralGripStrength = Math.max(
      2.2,
      48.0 *
        aeroDownforce *
        totalGrip *
        wornSlideMult *
        grassSlideMult *
        wetLateralCut *
        stunGripCut *
        tcLateralBoost
    );
    vLateral *= Math.exp(-lateralGripStrength * dt);

    if (this.lossOfControlTimer <= 0) {
      const maxLateralRatio =
        slickWetSeverity > 0.22
          ? 0.12 + slickWetSeverity * 0.34
          : this.surface === "GRASS"
            ? 0.3
            : maxWear > 75
              ? 0.12
              : 0.025;
      const maxLateral = absSpeed * maxLateralRatio;
      vLateral = clamp(vLateral, -maxLateral, maxLateral);
    }

    this.vx = newFx * vForward + newRx * vLateral;
    this.vy = newFy * vForward + newRy * vLateral;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    this.resolvePitWallAndOuterCorridorCollision();
    this.resolveTrackBarrierCollision();

    this.speed = this.vx * newFx + this.vy * newFy;
    this.lateralSpeed = this.vx * newRx + this.vy * newRy;
    this.slipAngle =
      Math.abs(this.speed) > 25 ? Math.atan2(this.lateralSpeed, Math.abs(this.speed)) : 0;

    this.updateGearAndRpm(Math.abs(this.speed));
    this.updateTyres(this.throttleSmooth > 0.1, rawSteer, dt, trackWetness);
    this.updateFuel(this.throttleSmooth, currentLap, dt);

    if (Math.abs(this.speed) > 60) {
      const grimeMult = this.surface === "GRASS" ? 4.0 : trackWetness > 0.2 ? 2.2 : 1.0;
      this.visorGrime = Math.min(100, this.visorGrime + 0.25 * grimeMult * dt);
    }
  }

  /** Smooth realistic barrier physics — glancing scrapes slide cleanly instead of exploding! */
  private applyWallBounce(outX: number, outY: number): void {
    const vOut = this.vx * outX + this.vy * outY;
    if (vOut <= 0) return;

    const effectiveImpact = vOut;
    const isGlancing = effectiveImpact < 55;

    const bounceRestitution = isGlancing ? 0.08 : 0.22;
    this.vx -= outX * vOut * (1 + bounceRestitution);
    this.vy -= outY * vOut * (1 + bounceRestitution);

    const scrub = effectiveImpact > 140 ? 0.72 : effectiveImpact > 75 ? 0.86 : 0.96;
    this.vx *= scrub;
    this.vy *= scrub;

    if (effectiveImpact > 52) {
      const rightX = -Math.sin(this.angle);
      const rightY = Math.cos(this.angle);
      const sideSign = outX * rightX + outY * rightY >= 0 ? 1 : -1;
      const dmg = this.applyImpactDamage(effectiveImpact, sideSign);
      this.applyCollisionImpulse(
        0,
        0,
        -sideSign * Math.min(2.6, (effectiveImpact - 52) * 0.015),
        effectiveImpact > 120 ? Math.min(0.32, (effectiveImpact - 120) / 300) : 0
      );
      this.lastImpact = { impactSpeed: effectiveImpact, damageAdded: dmg };
    }
  }

  private resolvePitWallAndOuterCorridorCollision(): void {
    const pw = this.track.data.pitWall;
    const halfLen = pw.length * 0.5 + 6;
    const wallHalfThick = 15.5;

    const withinX =
      (this.x >= pw.x - halfLen && this.x <= pw.x + halfLen) ||
      (this.prevX >= pw.x - halfLen && this.prevX <= pw.x + halfLen);

    if (withinX) {
      const prevSide = this.prevY - pw.y;
      const currSide = this.y - pw.y;
      const crossedWall = prevSide * currSide <= 0;
      const insideWall = Math.abs(currSide) < wallHalfThick;

      if (crossedWall || insideWall) {
        const sideSign = prevSide <= 0 ? -1 : 1;
        this.y = pw.y + sideSign * wallHalfThick;
        this.applyWallBounce(0, -sideSign);
      }
    }

    const pitPts = this.track.pitSamples;
    const pitFirst = pitPts[0];
    const pitLast = pitPts[pitPts.length - 1];
    const minPitX = Math.min(pitFirst.x, pitLast.x) - 60;
    const maxPitX = Math.max(pitFirst.x, pitLast.x) + 60;

    if (this.x >= minPitX && this.x <= maxPitX && this.y > pw.y - 160 && this.y < pw.y + 320) {
      let bestDistSq = Infinity;
      let bestIdx = 0;
      for (let i = 0; i < pitPts.length; i++) {
        const dx = this.x - pitPts[i].x;
        const dy = this.y - pitPts[i].y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }

      const pt = pitPts[bestIdx];
      const maxOuterY = pt.y + 30;
      if (this.y > maxOuterY) {
        this.y = maxOuterY;
        this.applyWallBounce(0, 1);
      }
    }
  }

  private resolveTrackBarrierCollision(): void {
    const surf = detectSurface(this.x, this.y, this.track, this.personalPitBox);
    const pw = this.track.data.pitWall;
    const pitOpenZone =
      Math.abs(this.y - pw.y) < 220 && Math.abs(this.x - pw.x) < pw.length * 0.92;

    if (surf.inPitLane && pitOpenZone) return;

    const halfW = this.track.data.trackWidth * 0.5;
    const isStreet = this.track.data.id === "azure-harbor";
    const s = this.track.samples[surf.nearestSampleIndex];

    const dx = this.x - s.x;
    const dy = this.y - s.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.01) return;

    const outX = dx / dist;
    const outY = dy / dist;

    if (pitOpenZone && outY > 0.35) return;

    let barrierRadius: number;
    if (isStreet) {
      barrierRadius = halfW + 7;
    } else {
      const isCorner = Math.abs(s.curvature) >= 0.02;
      const outsideSide = s.curvature > 0 ? -1 : 1;
      const carSide = surf.signedOffset >= 0 ? 1 : -1;
      const isOuterCorner = isCorner && carSide === outsideSide;
      barrierRadius = isOuterCorner ? halfW + 28 : halfW + 38;
    }

    if (dist <= barrierRadius) return;

    this.x = s.x + outX * barrierRadius;
    this.y = s.y + outY * barrierRadius;
    this.applyWallBounce(outX, outY);
  }

  private updateGearAndRpm(absSpeed: number): void {
    let g = 1;
    for (let i = 1; i < GEAR_SPEED_THRESHOLDS.length - 1; i++) {
      if (absSpeed >= GEAR_SPEED_THRESHOLDS[i]) g = i + 1;
    }
    this.gear = g;
    const minS = GEAR_SPEED_THRESHOLDS[g - 1];
    const maxS = GEAR_SPEED_THRESHOLDS[g];
    const ratio = clamp((absSpeed - minS) / Math.max(1, maxS - minS), 0, 1);
    const targetRpm = 4200 + ratio * 8300 + (this.ersActive ? 450 : 0);
    this.rpm += (targetRpm - this.rpm) * 0.25;
  }

  private computeAverageTyreGrip(trackWetness: number): number {
    const compoundCfg = TYRE_COMPOUNDS[this.compound];
    const wetPenaltyMult =
      this.compound === "WET"
        ? 0.96 + trackWetness * 0.14
        : 1 - trackWetness * 0.62;

    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const wear = this.tyreWear[i];
      const temp = this.tyreTemp[i];

      let wearMult = 1 - (wear / 100) * 0.24;
      if (wear > 68) wearMult -= ((wear - 68) / 32) * 0.34;

      let tempMult = 1.0;
      if (temp < compoundCfg.optimalTempMin) {
        tempMult -= Math.min(0.15, (compoundCfg.optimalTempMin - temp) * 0.004);
      } else if (temp > compoundCfg.optimalTempMax) {
        tempMult -= Math.min(0.28, (temp - compoundCfg.optimalTempMax) * 0.009);
      }

      sum += compoundCfg.peakGrip * Math.max(0.4, wearMult) * tempMult * wetPenaltyMult;
    }
    return sum / 4;
  }

  private updateTyres(
    onThrottle: boolean,
    steerInput: number,
    dt: number,
    trackWetness: number
  ): void {
    const compoundCfg = TYRE_COMPOUNDS[this.compound];
    const speedRatio = clamp(Math.abs(this.speed) / CAR_TUNING.MAX_SPEED, 0, 1.2);
    const slipLoad = Math.min(1.5, Math.abs(this.slipAngle) * 2.4);
    const surfaceAbrasion =
      this.surface === "KERB" ? 1.45 : this.surface === "GRASS" ? 1.35 : 1.0;

    const wetOnDryPenalty = this.compound === "WET" && trackWetness < 0.15 ? 2.4 : 1.0;

    const leftCornerLoad = 1 + Math.max(0, steerInput) * 0.55 * speedRatio;
    const rightCornerLoad = 1 + Math.max(0, -steerInput) * 0.55 * speedRatio;

    const frontBrakeLoad = this.braking ? 1.28 : 1.0;
    const rearAccelLoad = onThrottle ? 1.22 : 1.0;

    const cornerLoads: FourCornerTuple = [
      leftCornerLoad * frontBrakeLoad,
      rightCornerLoad * frontBrakeLoad,
      leftCornerLoad * rearAccelLoad,
      rightCornerLoad * rearAccelLoad,
    ];

    const ambientTemp = 35 - trackWetness * 12;

    for (let i = 0; i < 4; i++) {
      const load = cornerLoads[i];
      const baseWearPerSec = 0.28 * compoundCfg.wearRate * surfaceAbrasion * wetOnDryPenalty;
      const wearDelta =
        speedRatio > 0.05
          ? baseWearPerSec * (0.35 + speedRatio * 0.65 + slipLoad * 0.55) * load * dt
          : 0;
      this.tyreWear[i] = clamp(this.tyreWear[i] + wearDelta, 0, 100);

      const waterCoolingBonus = trackWetness * 0.14;
      const heatGain =
        (9.5 * speedRatio + 11.0 * slipLoad) *
        load *
        (this.ersActive ? 1.08 : 1.0) *
        (this.compound === "WET" && trackWetness < 0.15 ? 1.55 : 1.0);
      const cooling =
        (this.tyreTemp[i] - ambientTemp) * (0.16 + 0.08 * speedRatio + waterCoolingBonus);
      this.tyreTemp[i] = clamp(this.tyreTemp[i] + (heatGain - cooling) * dt, 28, 135);
    }
  }

  private updateFuel(throttleAmount: number, currentLap: number, dt: number): void {
    const throttleLoad = 0.16 + throttleAmount * 0.84;
    const burnRate = CAR_TUNING.BASE_FUEL_BURN_PER_SEC * 0.82 * throttleLoad;

    this.fuel = Math.max(0, this.fuel - burnRate * dt);

    const fuelLapsAvailable = this.fuel / Math.max(1.2, this.estimatedFuelPerLap);
    this.fuelLapsRemaining = Number(fuelLapsAvailable.toFixed(1));

    const lapsCompleted = Math.max(0, currentLap - 1);
    const lapsRemaining = Math.max(0.1, this.totalLaps - lapsCompleted);
    this.fuelDeltaLaps = Number((fuelLapsAvailable - lapsRemaining).toFixed(2));
  }

  getWarnings(): { temp: boolean; fuel: boolean; grip: boolean; damage: boolean } {
    const maxTemp = Math.max(...this.tyreTemp);
    const maxWear = Math.max(...this.tyreWear);
    return {
      temp: maxTemp >= CAR_TUNING.WARN_TEMP_C,
      fuel: this.getFuelPercent() <= 16,
      grip: maxWear >= CAR_TUNING.WARN_GRIP_WEAR_PCT,
      damage: this.frontWingDamage >= 25 || this.chassisDamage >= 25,
    };
  }

  getSnapshot(lap: number, checkpointIndex: number): TelemetrySnapshot {
    return {
      timestamp: Date.now(),
      lap,
      checkpointIndex,
      x: this.x,
      y: this.y,
      angle: this.angle,
      speed: this.speed,
      rpm: Math.round(this.rpm),
      gear: this.gear,
      compound: this.compound,
      tyreWear: [
        Math.round(this.tyreWear[0]),
        Math.round(this.tyreWear[1]),
        Math.round(this.tyreWear[2]),
        Math.round(this.tyreWear[3]),
      ],
      tyreTemp: [
        Math.round(this.tyreTemp[0]),
        Math.round(this.tyreTemp[1]),
        Math.round(this.tyreTemp[2]),
        Math.round(this.tyreTemp[3]),
      ],
      fuel: Number(this.fuel.toFixed(2)),
      fuelDeltaLaps: this.fuelDeltaLaps,
      ers: Math.round(this.ers),
      visorGrime: Math.round(this.visorGrime),
      engineMode: this.engineMode,
      brakeBias: this.brakeBias,
      surface: this.surface,
      inPitLane: this.inPitLane,
    };
  }
}