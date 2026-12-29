// apps/server/src/dailyLeaderboard.ts
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  getDailyChallengeConfig,
  RACE_DEFAULTS,
  type DailyBoardResponse,
  type DailyLeaderboardEntry,
  type GhostFrame,
  type TyreCompound,
} from "@apex/shared";

const ghostFrameSchema = z.object({
  t: z.number().finite().min(0).max(300_000),
  x: z.number().finite().min(-15_000).max(15_000),
  y: z.number().finite().min(-15_000).max(15_000),
  angle: z.number().finite(),
  speed: z.number().finite().min(-200).max(900),
});

export const dailySubmitSchema = z.object({
  playerId: z.string().trim().min(4).max(64),
  displayName: z.string().trim().min(1).max(20),
  lapTimeMs: z.number().finite().min(1000).max(300_000),
  sectorTimesMs: z.tuple([
    z.number().finite().min(500).max(200_000),
    z.number().finite().min(500).max(200_000),
    z.number().finite().min(500).max(200_000),
  ]),
  compound: z.enum(["SOFT", "MEDIUM", "HARD", "WET"]),
  ghostFrames: z.array(ghostFrameSchema).max(1200).optional(),
});

interface StoredRecord {
  playerId: string;
  displayName: string;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  compound: TyreCompound;
  submittedAt: number;
  ghostFrames: GhostFrame[];
}

interface PersistedFile {
  dateKey: string;
  records: StoredRecord[];
}

const DATA_DIR = path.resolve("data");
const DATA_FILE = path.join(DATA_DIR, "daily-leaderboard.json");

export class DailyLeaderboardStore {
  private dateKey: string;
  private records = new Map<string, StoredRecord>();

  constructor() {
    this.dateKey = getDailyChallengeConfig().dateKey;
    this.loadFromDisk();
  }

  private ensureCurrentDay(): void {
    const today = getDailyChallengeConfig().dateKey;
    if (today !== this.dateKey) {
      this.dateKey = today;
      this.records.clear();
      this.saveToDisk();
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")) as PersistedFile;
      if (raw.dateKey === this.dateKey && Array.isArray(raw.records)) {
        for (const rec of raw.records) {
          this.records.set(rec.playerId, rec);
        }
      }
    } catch {
      // Ignore corrupt/missing file on fresh boot
    }
  }

  private saveToDisk(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const payload: PersistedFile = {
        dateKey: this.dateKey,
        records: [...this.records.values()],
      };
      fs.writeFileSync(DATA_FILE, JSON.stringify(payload));
    } catch {
      // Non-fatal in read-only containers
    }
  }

  getBoard(limit = 25): DailyBoardResponse {
    this.ensureCurrentDay();
    const challenge = getDailyChallengeConfig();
    const sorted = [...this.records.values()].sort((a, b) => a.lapTimeMs - b.lapTimeMs);

    const entries: DailyLeaderboardEntry[] = sorted.slice(0, limit).map((r, idx) => ({
      rank: idx + 1,
      playerId: r.playerId,
      displayName: r.displayName,
      lapTimeMs: Math.round(r.lapTimeMs),
      sectorTimesMs: r.sectorTimesMs,
      compound: r.compound,
      submittedAt: r.submittedAt,
    }));

    const leader = sorted[0] ?? null;
    return {
      challenge,
      entries,
      leaderGhost: leader?.ghostFrames ?? [],
      leaderName: leader?.displayName ?? null,
    };
  }

  submit(
    raw: z.infer<typeof dailySubmitSchema>
  ):
    | { ok: true; rank: number; improved: boolean; board: DailyBoardResponse }
    | { ok: false; error: string } {
    this.ensureCurrentDay();
    const challenge = getDailyChallengeConfig();
    const minLapMs = RACE_DEFAULTS.MIN_LAP_MS_BY_CIRCUIT[challenge.trackId];

    if (raw.lapTimeMs < minLapMs) {
      return { ok: false, error: "Lap time below circuit physical bound" };
    }

    const sectorSum = raw.sectorTimesMs[0] + raw.sectorTimesMs[1] + raw.sectorTimesMs[2];
    if (
      raw.sectorTimesMs.some((s) => s < minLapMs * 0.12) ||
      Math.abs(sectorSum - raw.lapTimeMs) > 3500
    ) {
      return { ok: false, error: "Sector times inconsistent with total lap time" };
    }

    const existing = this.records.get(raw.playerId);
    const improved = !existing || raw.lapTimeMs < existing.lapTimeMs;

    if (improved) {
      this.records.set(raw.playerId, {
        playerId: raw.playerId,
        displayName: raw.displayName,
        lapTimeMs: Math.round(raw.lapTimeMs),
        sectorTimesMs: [
          Math.round(raw.sectorTimesMs[0]),
          Math.round(raw.sectorTimesMs[1]),
          Math.round(raw.sectorTimesMs[2]),
        ],
        compound: raw.compound,
        submittedAt: Date.now(),
        ghostFrames: raw.ghostFrames ?? [],
      });
      this.saveToDisk();
    }

    const sorted = [...this.records.values()].sort((a, b) => a.lapTimeMs - b.lapTimeMs);
    const rank = sorted.findIndex((r) => r.playerId === raw.playerId) + 1;

    return {
      ok: true,
      rank: rank > 0 ? rank : sorted.length,
      improved,
      board: this.getBoard(25),
    };
  }
}