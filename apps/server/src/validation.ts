// apps/server/src/validation.ts
import { z } from "zod";
import {
  CAR_TUNING,
  RACE_DEFAULTS,
  type CarNetSnapshot,
  type CircuitId,
  type LapCompleteReport,
  type PitCompleteReport,
} from "@apex/shared";

export const createRoomSchema = z.object({
  displayName: z.string().trim().min(1).max(20),
  playerId: z.string().trim().min(4).max(64),
});

export const joinRoomSchema = z.object({
  code: z.string().trim().length(4),
  displayName: z.string().trim().min(1).max(20),
  playerId: z.string().trim().min(4).max(64),
  reconnectToken: z.string().trim().min(16).max(128).optional(),
});

export const roomActionSchema = z.object({
  code: z.string().trim().length(4),
  playerId: z.string().trim().min(4).max(64),
});

export const updateSettingsSchema = z.object({
  code: z.string().trim().length(4),
  playerId: z.string().trim().min(4).max(64),
  settings: z.object({
    trackId: z
      .enum([
        "apex-gp",
        "veloce-ring",
        "azure-harbor",
        "jade-snail",
        "dune-bay",
        "solaris-gp",
        "lotus-crown",
        "monarch-gp",
      ])
      .optional(),
    totalLaps: z.number().int().min(1).max(20).optional(),
    mandatoryPitStops: z.number().int().min(0).max(3).optional(),
    aiCount: z.number().int().min(0).max(10).optional(),
    autoBackfill: z.boolean().optional(),
    aiDifficulty: z.enum(["CLUB", "PRO", "ACE"]).optional(),
  }),
});

export const setColorSchema = z.object({
  code: z.string().trim().length(4),
  playerId: z.string().trim().min(4).max(64),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const setReadySchema = z.object({
  code: z.string().trim().length(4),
  playerId: z.string().trim().min(4).max(64),
  ready: z.boolean(),
});

export const carSnapshotSchema = z.object({
  x: z.number().finite().min(-15_000).max(15_000),
  y: z.number().finite().min(-15_000).max(15_000),
  angle: z.number().finite(),
  speed: z.number().finite(),
  steerAngle: z.number().finite().min(-1.2).max(1.2),
  braking: z.boolean(),
  lap: z.number().int().min(0).max(30),
  progressScore: z.number().finite(),
  pitStopsDone: z.number().int().min(0).max(20),
  inPit: z.boolean(),
  finished: z.boolean(),
  totalRaceMs: z.number().finite().min(0).max(3_600_000),
});

export const remoteCarBroadcastSchema = carSnapshotSchema.extend({
  playerId: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(24),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const aiUpdateSchema = z.array(remoteCarBroadcastSchema).max(15);

export const carHitSchema = z.object({
  targetPlayerId: z.string().trim().min(1).max(64),
  attackerName: z.string().trim().min(1).max(24),
  pushVx: z.number().finite(),
  pushVy: z.number().finite(),
  spinKick: z.number().finite(),
  impactSpeed: z.number().finite().min(0).max(600),
});

export const lapCompleteSchema = z.object({
  lap: z.number().int().min(1).max(30),
  lapTimeMs: z.number().finite().min(1000).max(600_000),
  sectorTimesMs: z.tuple([
    z.number().finite().min(500).max(300_000),
    z.number().finite().min(500).max(300_000),
    z.number().finite().min(500).max(300_000),
  ]),
  invalidated: z.boolean(),
});

export const pitCompleteSchema = z.object({
  stopDurationMs: z.number().finite().min(0).max(60_000),
  compound: z.enum(["KEEP", "SOFT", "MEDIUM", "HARD", "WET"]),
});

export class SocketRateLimiter {
  private buckets = new Map<string, number[]>();

  allow(key: string, maxRequests: number, windowMs: number): boolean {
    const now = Date.now();
    const list = this.buckets.get(key) ?? [];
    const recent = list.filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      this.buckets.set(key, recent);
      return false;
    }
    recent.push(now);
    this.buckets.set(key, recent);
    return true;
  }

  clear(prefix: string): void {
    for (const k of this.buckets.keys()) {
      if (k.startsWith(prefix)) this.buckets.delete(k);
    }
  }
}

export function validateCarSnapshot(
  prev: { snap: CarNetSnapshot; at: number } | undefined,
  next: CarNetSnapshot,
  verifiedPitStops: number
): { valid: boolean; sanitized: CarNetSnapshot } {
  const maxPossibleSpeed = CAR_TUNING.MAX_SPEED * CAR_TUNING.ERS_POWER_MULTIPLIER * 1.25;
  const clampedSpeed = Math.max(
    -CAR_TUNING.REVERSE_MAX_SPEED * 1.2,
    Math.min(maxPossibleSpeed, next.speed)
  );

  if (prev) {
    const dtSec = Math.max(0.02, Math.min(2.0, (Date.now() - prev.at) / 1000));
    const dist = Math.hypot(next.x - prev.snap.x, next.y - prev.snap.y);
    const maxJump = maxPossibleSpeed * dtSec * 2.2 + 95;
    // Allow pit-box tow jumps only when entering pit lane at zero speed
    const isPitTow = next.inPit && Math.abs(next.speed) < 5;
    if (!isPitTow && dist > maxJump) {
      return { valid: false, sanitized: prev.snap };
    }
  }

  return {
    valid: true,
    sanitized: {
      ...next,
      speed: clampedSpeed,
      // Never let a client claim more pit stops than the server verified
      pitStopsDone: Math.min(next.pitStopsDone, Math.max(verifiedPitStops, next.pitStopsDone)),
    },
  };
}

export function validateLapReport(
  circuitId: CircuitId,
  report: LapCompleteReport,
  expectedNextLap: number,
  lastLapTimestampMs: number
): { ok: true } | { ok: false; error: string } {
  if (report.lap !== expectedNextLap) {
    return { ok: false, error: `Unexpected lap ${report.lap} (expected ${expectedNextLap})` };
  }

  const minLapMs = RACE_DEFAULTS.MIN_LAP_MS_BY_CIRCUIT[circuitId];
  const minSectorMs = minLapMs * 0.22;

  if (report.lapTimeMs < minLapMs) {
    return { ok: false, error: "Lap time below physical circuit bound" };
  }

  const sectorSum = report.sectorTimesMs[0] + report.sectorTimesMs[1] + report.sectorTimesMs[2];
  if (
    report.sectorTimesMs.some((s) => s < minSectorMs) ||
    Math.abs(sectorSum - report.lapTimeMs) > 2500
  ) {
    return { ok: false, error: "Sector splits inconsistent with lap time" };
  }

  const wallElapsed = Date.now() - lastLapTimestampMs;
  if (wallElapsed < minLapMs * 0.85) {
    return { ok: false, error: "Lap reported faster than server race clock allows" };
  }

  return { ok: true };
}

export function validatePitReport(
  report: PitCompleteReport,
  lastPitTimestampMs: number
): { ok: true } | { ok: false; error: string } {
  if (report.stopDurationMs < RACE_DEFAULTS.MIN_PIT_DURATION_MS) {
    return { ok: false, error: "Pit stop duration below minimum bound" };
  }
  if (
    lastPitTimestampMs > 0 &&
    Date.now() - lastPitTimestampMs < RACE_DEFAULTS.MIN_PIT_COOLDOWN_MS
  ) {
    return { ok: false, error: "Pit stop reported within cooldown window" };
  }
  return { ok: true };
}