import type { Checkpoint, TyreCompound, Vec2 } from "@apex/shared";

export type SectorColor = "NONE" | "YELLOW" | "GREEN" | "PURPLE";
export type FiaActiveFlag = "GREEN" | "YELLOW" | "BLACK_WHITE" | "BLUE" | "SC" | "BLACK_DSQ";

export interface FiaStewardPenalty {
  article: string;
  reason: string;
  seconds: number;
}

export interface FiaRaceState {
  startPhase: "LIGHTS" | "GO";
  redLightsLit: number;
  lightsOutFlash: boolean;
  hasCrossedStartLine: boolean;

  lap: number;
  totalLaps: number;
  nextCheckpoint: number;
  currentLapMs: number;
  currentLapInvalidated: boolean; // FIA Art. 33.3: Lap Time Deleted for Track Limits / Cut!
  currentSector: 1 | 2 | 3;
  sectorTimesMs: [number | null, number | null, number | null];
  sectorColors: [SectorColor, SectorColor, SectorColor];
  lastLapMs: number | null;
  bestLapMs: number | null;
  totalRaceMs: number;
  lapTimesMs: number[];

  // FIA Art. 30.5: Mandatory 2-Compound Rule (waived if WET tyres are used!)
  mandatoryPitStops: number;
  pitStopsDone: number;
  compoundsUsed: TyreCompound[];
  fiaPitCompliant: boolean;

  // FIA Art. 33.3 / 38 / 55: Track Limits, Black & White Flag, Black Flag DSQ
  trackLimitStrikes: number; // 3 = B&W Flag, 4 = +5s, 5+ = +10s
  blackAndWhiteFlagShown: boolean;
  disqualifiedDSQ: boolean; // Black Flag at >= 25s steward penalties!
  stewardPenalties: FiaStewardPenalty[];
  fiaPenaltySec: number;

  finished: boolean;
}

function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const ccw = (p1: Vec2, p2: Vec2, p3: Vec2) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

function expandGate(cp: Checkpoint, scale = 1.45): { a: Vec2; b: Vec2 } {
  const mx = (cp.a.x + cp.b.x) * 0.5;
  const my = (cp.a.y + cp.b.y) * 0.5;
  return {
    a: { x: mx + (cp.a.x - mx) * scale, y: my + (cp.a.y - my) * scale },
    b: { x: mx + (cp.b.x - mx) * scale, y: my + (cp.b.y - my) * scale },
  };
}

export class FiaRaceController {
  private readonly checkpoints: Checkpoint[];
  private readonly expandedGates: { a: Vec2; b: Vec2 }[];
  private readonly sectorCheckpoints: [number, number, number];
  private readonly syncedLightsOutAt: number | null;

  private startElapsedSec = 0;
  private lightsOutDelaySec = 4.3;
  private sectorStartMs = 0;
  private bestSectorsMs: [number | null, number | null, number | null] = [null, null, null];

  private state: FiaRaceState;

  constructor(
    checkpoints: Checkpoint[],
    sectorCheckpoints: [number, number, number],
    totalLaps: number,
    mandatoryPitStops: number,
    startingCompound: TyreCompound = "SOFT",
    syncedLightsOutAt: number | null = null
  ) {
    this.checkpoints = checkpoints;
    this.sectorCheckpoints = sectorCheckpoints;
    this.syncedLightsOutAt = syncedLightsOutAt;
    this.expandedGates = checkpoints.map((cp) => expandGate(cp, 1.45));
    this.state = this.makeInitialState(totalLaps, mandatoryPitStops, startingCompound);
  }

  private makeInitialState(
    totalLaps: number,
    mandatoryPitStops: number,
    startingCompound: TyreCompound
  ): FiaRaceState {
    this.startElapsedSec = 0;
    this.lightsOutDelaySec = 4.1 + Math.random() * 0.85;
    this.sectorStartMs = 0;
    this.bestSectorsMs = [null, null, null];
    return {
      startPhase: "LIGHTS",
      redLightsLit: 0,
      lightsOutFlash: false,
      hasCrossedStartLine: false,
      lap: 1,
      totalLaps,
      nextCheckpoint: 0,
      currentLapMs: 0,
      currentLapInvalidated: false,
      currentSector: 1,
      sectorTimesMs: [null, null, null],
      sectorColors: ["NONE", "NONE", "NONE"],
      lastLapMs: null,
      bestLapMs: null,
      totalRaceMs: 0,
      lapTimesMs: [],
      mandatoryPitStops,
      pitStopsDone: 0,
      compoundsUsed: [startingCompound],
      fiaPitCompliant: mandatoryPitStops === 0,
      trackLimitStrikes: 0,
      blackAndWhiteFlagShown: false,
      disqualifiedDSQ: false,
      stewardPenalties: [],
      fiaPenaltySec: 0,
      finished: false,
    };
  }

  reset(
    totalLaps = this.state.totalLaps,
    mandatoryPitStops = this.state.mandatoryPitStops,
    startingCompound: TyreCompound = "SOFT"
  ): void {
    this.state = this.makeInitialState(totalLaps, mandatoryPitStops, startingCompound);
  }

  /** FIA Art. 30.5: 2 dry compounds required unless WET tyres were used in rain */
  recordPitStop(newCompound: TyreCompound): void {
    this.state.pitStopsDone += 1;
    if (!this.state.compoundsUsed.includes(newCompound)) {
      this.state.compoundsUsed.push(newCompound);
    }
    const usedWet = this.state.compoundsUsed.includes("WET");
    const metCount = this.state.pitStopsDone >= this.state.mandatoryPitStops;
    const metTwoCompounds =
      this.state.mandatoryPitStops === 0 || usedWet || this.state.compoundsUsed.length >= 2;
    this.state.fiaPitCompliant = metCount && metTwoCompounds;
  }

  /** FIA Art. 33.3: Delete current lap time from best-lap eligibility */
  invalidateCurrentLap(): void {
    this.state.currentLapInvalidated = true;
  }

  /**
   * Official FIA Art. 33.3 Track Limits Rule:
   * - Strikes 1-2: Warning + Lap Time Deleted
   * - Strike 3: Official BLACK & WHITE FLAG (Final Warning)
   * - Strike 4: +5s Time Penalty
   * - Strike 5+: +10s Time Penalty
   */
  recordTrackLimitStrike(): {
    strikes: number;
    blackWhiteFlag: boolean;
    penaltySec: number;
  } {
    this.state.trackLimitStrikes += 1;
    this.state.currentLapInvalidated = true;

    const s = this.state.trackLimitStrikes;
    if (s === 3) {
      this.state.blackAndWhiteFlagShown = true;
      return { strikes: s, blackWhiteFlag: true, penaltySec: 0 };
    }
    if (s === 4) {
      this.addStewardPenalty("Art. 33.3", "TRACK LIMITS (4th VIOLATION)", 5);
      return { strikes: s, blackWhiteFlag: false, penaltySec: 5 };
    }
    if (s >= 5) {
      this.addStewardPenalty("Art. 33.3", `TRACK LIMITS (${s}th VIOLATION)`, 10);
      return { strikes: s, blackWhiteFlag: false, penaltySec: 10 };
    }
    return { strikes: s, blackWhiteFlag: false, penaltySec: 0 };
  }

  /** Issue an official FIA Steward Penalty (Black Flag DSQ at >= 25s total penalties!) */
  addStewardPenalty(article: string, reason: string, seconds: number): void {
    this.state.stewardPenalties.push({ article, reason, seconds });
    this.state.fiaPenaltySec += seconds;
    this.state.totalRaceMs += seconds * 1000;

    if (this.state.fiaPenaltySec >= 25 && !this.state.finished) {
      this.state.disqualifiedDSQ = true;
    }
  }

  update(prevPos: Vec2, nextPos: Vec2, dt: number): boolean {
    if (this.state.finished || this.state.disqualifiedDSQ) return false;

    if (this.state.startPhase === "LIGHTS") {
      if (this.syncedLightsOutAt !== null) {
        const remainSec = (this.syncedLightsOutAt - Date.now()) / 1000;
        if (remainSec <= 0) {
          this.state.startPhase = "GO";
          this.state.redLightsLit = 0;
          this.state.lightsOutFlash = true;
        } else {
          const elapsed = Math.max(0, 4.6 - remainSec);
          this.state.redLightsLit = Math.min(5, Math.floor(elapsed / 0.72));
        }
        return false;
      }

      this.startElapsedSec += dt;
      this.state.redLightsLit = Math.min(5, Math.floor(this.startElapsedSec / 0.65));
      if (this.startElapsedSec >= this.lightsOutDelaySec) {
        this.state.startPhase = "GO";
        this.state.redLightsLit = 0;
        this.state.lightsOutFlash = true;
      }
      return false;
    }

    if (this.state.lightsOutFlash && this.state.totalRaceMs > 1800) {
      this.state.lightsOutFlash = false;
    }

    const dtMs = dt * 1000;
    this.state.currentLapMs += dtMs;
    this.state.totalRaceMs += dtMs;

    const expectedIdx = this.state.nextCheckpoint;
    const gate = this.expandedGates[expectedIdx];
    if (!segmentsIntersect(prevPos, nextPos, gate.a, gate.b)) {
      return false;
    }

    if (expectedIdx === 0 && !this.state.hasCrossedStartLine) {
      this.state.hasCrossedStartLine = true;
      this.state.nextCheckpoint = 1;
      this.sectorStartMs = this.state.currentLapMs;
      return false;
    }

    if (expectedIdx === this.sectorCheckpoints[0]) {
      this.recordSector(0);
      this.state.currentSector = 2;
    } else if (expectedIdx === this.sectorCheckpoints[1]) {
      this.recordSector(1);
      this.state.currentSector = 3;
    } else if (expectedIdx === 0) {
      this.recordSector(2);
      const completedTime = this.state.currentLapMs;
      this.state.lapTimesMs.push(completedTime);
      this.state.lastLapMs = completedTime;

      // Only valid (non-deleted) laps count as official Fastest Lap!
      if (
        !this.state.currentLapInvalidated &&
        (this.state.bestLapMs === null || completedTime < this.state.bestLapMs)
      ) {
        this.state.bestLapMs = completedTime;
      }

      if (this.state.lap >= this.state.totalLaps) {
        this.state.finished = true;
        if (!this.state.fiaPitCompliant) {
          this.addStewardPenalty("Art. 30.5", "MANDATORY PIT / 2ND COMPOUND MISSED", 20);
        }
        return true;
      }

      this.state.lap += 1;
      this.state.currentLapMs = 0;
      this.state.currentLapInvalidated = false;
      this.sectorStartMs = 0;
      this.state.currentSector = 1;
      this.state.nextCheckpoint = 1;
      return true;
    }

    this.state.nextCheckpoint = (expectedIdx + 1) % this.checkpoints.length;
    return false;
  }

  private recordSector(sectorIdx: 0 | 1 | 2): void {
    const split = this.state.currentLapMs - this.sectorStartMs;
    this.sectorStartMs = this.state.currentLapMs;
    this.state.sectorTimesMs[sectorIdx] = split;

    if (this.state.currentLapInvalidated) {
      this.state.sectorColors[sectorIdx] = "YELLOW";
      return;
    }
    const prevBest = this.bestSectorsMs[sectorIdx];
    if (prevBest === null || split < prevBest) {
      this.bestSectorsMs[sectorIdx] = split;
      this.state.sectorColors[sectorIdx] = prevBest === null ? "GREEN" : "PURPLE";
    } else {
      this.state.sectorColors[sectorIdx] = "YELLOW";
    }
  }

  getState(): FiaRaceState {
    return {
      ...this.state,
      sectorTimesMs: [...this.state.sectorTimesMs],
      sectorColors: [...this.state.sectorColors],
      lapTimesMs: [...this.state.lapTimesMs],
      compoundsUsed: [...this.state.compoundsUsed],
      stewardPenalties: [...this.state.stewardPenalties],
    };
  }
}

export function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "--:--.---";
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const millis = Math.floor(ms % 1000);
  return `${mins}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

export function formatSectorTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "--.--";
  return (ms / 1000).toFixed(2);
}