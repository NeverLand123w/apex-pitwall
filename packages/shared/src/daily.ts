// packages/shared/src/daily.ts
import type { CircuitId, TyreCompound } from "./types";

export interface GhostFrame {
  /** Elapsed lap time in milliseconds */
  t: number;
  x: number;
  y: number;
  angle: number;
  speed: number;
}

export interface DailyChallengeConfig {
  dateKey: string;
  trackId: CircuitId;
  weatherSeed: number;
  resetsAtMs: number;
}

export interface DailyLeaderboardEntry {
  rank: number;
  playerId: string;
  displayName: string;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  compound: TyreCompound;
  submittedAt: number;
}

export interface DailyBoardResponse {
  challenge: DailyChallengeConfig;
  entries: DailyLeaderboardEntry[];
  leaderGhost: GhostFrame[];
  leaderName: string | null;
}

export interface DailySubmitPayload {
  playerId: string;
  displayName: string;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  compound: TyreCompound;
  ghostFrames?: GhostFrame[];
}

export interface DailySubmitResponse {
  ok: true;
  rank: number;
  improved: boolean;
  board: DailyBoardResponse;
}

const DAILY_ROTATION: CircuitId[] = ["apex-gp", "veloce-ring", "azure-harbor"];

/** Computes today's UTC daily circuit, deterministic weather seed, and next midnight reset */
export function getDailyChallengeConfig(now = new Date()): DailyChallengeConfig {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();

  const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const dayIndex = Math.floor(Date.UTC(year, month, day) / 86_400_000);
  const trackId = DAILY_ROTATION[Math.abs(dayIndex) % DAILY_ROTATION.length];
  const weatherSeed = ((dayIndex * 2654435761) >>> 0) % 999_999 + 1;
  const resetsAtMs = Date.UTC(year, month, day + 1, 0, 0, 0);

  return { dateKey, trackId, weatherSeed, resetsAtMs };
}