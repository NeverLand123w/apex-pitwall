import { z } from "zod";
import { CAR_TUNING, type CarNetSnapshot } from "@apex/shared";

export const createRoomSchema = z.object({
  displayName: z.string().trim().min(1).max(20),
  playerId: z.string().trim().min(4).max(64),
});

export const joinRoomSchema = z.object({
  code: z.string().trim().length(4),
  displayName: z.string().trim().min(1).max(20),
  playerId: z.string().trim().min(4).max(64),
});

export const roomActionSchema = z.object({
  code: z.string().trim().length(4),
  playerId: z.string().trim().min(4).max(64),
});

export const updateSettingsSchema = z.object({
  code: z.string().trim().length(4),
  playerId: z.string().trim().min(4).max(64),
  settings: z.object({
    trackId: z.enum(["apex-gp", "monza-temple", "harbor-street"]).optional(),
    totalLaps: z.number().int().min(1).max(30).optional(),
    mandatoryPitStops: z.number().int().min(0).max(3).optional(),
    aiCount: z.number().int().min(0).max(10).optional(),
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
  x: z.number().finite(),
  y: z.number().finite(),
  angle: z.number().finite(),
  speed: z.number().finite(),
  steerAngle: z.number().finite(),
  braking: z.boolean(),
  lap: z.number().int().min(0).max(50),
  progressScore: z.number().finite(),
  pitStopsDone: z.number().int().min(0).max(20),
  inPit: z.boolean(),
  finished: z.boolean(),
  totalRaceMs: z.number().min(0),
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
  next: CarNetSnapshot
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
    if (dist > maxJump) {
      return { valid: false, sanitized: prev.snap };
    }
  }

  return { valid: true, sanitized: { ...next, speed: clampedSpeed } };
}