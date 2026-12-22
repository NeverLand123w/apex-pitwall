import type { Checkpoint, Vec2 } from "@apex/shared";

export interface LapTimerState {
  lap: number;            // 0 before crossing start line, 1..totalLaps while racing
  totalLaps: number;
  nextCheckpoint: number; // 0..checkpoints.length - 1
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  totalRaceMs: number;
  lapTimesMs: number[];
  finished: boolean;
}

/** 2D line segment intersection test between AB and CD */
function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const ccw = (p1: Vec2, p2: Vec2, p3: Vec2) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

/** Expand checkpoint gate slightly so riding a kerb still registers cleanly */
function expandGate(cp: Checkpoint, scale = 1.4): { a: Vec2; b: Vec2 } {
  const mx = (cp.a.x + cp.b.x) * 0.5;
  const my = (cp.a.y + cp.b.y) * 0.5;
  return {
    a: { x: mx + (cp.a.x - mx) * scale, y: my + (cp.a.y - my) * scale },
    b: { x: mx + (cp.b.x - mx) * scale, y: my + (cp.b.y - my) * scale },
  };
}

export class LapTimer {
  private readonly checkpoints: Checkpoint[];
  private readonly expandedGates: { a: Vec2; b: Vec2 }[];
  private state: LapTimerState;

  constructor(checkpoints: Checkpoint[], totalLaps: number) {
    this.checkpoints = checkpoints;
    this.expandedGates = checkpoints.map((cp) => expandGate(cp, 1.45));
    this.state = {
      lap: 0,
      totalLaps,
      nextCheckpoint: 0, // Must cross Start/Finish (index 0) first to start Lap 1
      currentLapMs: 0,
      lastLapMs: null,
      bestLapMs: null,
      totalRaceMs: 0,
      lapTimesMs: [],
      finished: false,
    };
  }

  reset(): void {
    this.state = {
      lap: 0,
      totalLaps: this.state.totalLaps,
      nextCheckpoint: 0,
      currentLapMs: 0,
      lastLapMs: null,
      bestLapMs: null,
      totalRaceMs: 0,
      lapTimesMs: [],
      finished: false,
    };
  }

  /** Returns true on the exact tick a lap is completed */
  update(prevPos: Vec2, nextPos: Vec2, dt: number): boolean {
    if (this.state.finished) return false;

    const dtMs = dt * 1000;
    if (this.state.lap >= 1) {
      this.state.currentLapMs += dtMs;
      this.state.totalRaceMs += dtMs;
    }

    const expectedIdx = this.state.nextCheckpoint;
    const gate = this.expandedGates[expectedIdx];
    if (!segmentsIntersect(prevPos, nextPos, gate.a, gate.b)) {
      return false;
    }

    // Crossed Start / Finish line (checkpoint 0)
    if (expectedIdx === 0) {
      if (this.state.lap === 0) {
        // Race start! Begin Lap 1
        this.state.lap = 1;
        this.state.currentLapMs = 0;
        this.state.nextCheckpoint = 1;
        return false;
      }

      // Completed a valid lap after hitting all checkpoints in order
      const completedTime = this.state.currentLapMs;
      this.state.lapTimesMs.push(completedTime);
      this.state.lastLapMs = completedTime;
      if (this.state.bestLapMs === null || completedTime < this.state.bestLapMs) {
        this.state.bestLapMs = completedTime;
      }

      if (this.state.lap >= this.state.totalLaps) {
        this.state.finished = true;
        return true;
      }

      this.state.lap += 1;
      this.state.currentLapMs = 0;
      this.state.nextCheckpoint = 1;
      return true;
    }

    // Crossed an intermediate sector checkpoint
    this.state.nextCheckpoint = (expectedIdx + 1) % this.checkpoints.length;
    return false;
  }

  getState(): LapTimerState {
    return { ...this.state, lapTimesMs: [...this.state.lapTimesMs] };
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