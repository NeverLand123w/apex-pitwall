// apps/web/src/engine/ghostRecorder.ts
import type { GhostFrame } from "@apex/shared";

function lerpAngle(a: number, b: number, t: number): number {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
}

export class GhostRecorder {
  private frames: GhostFrame[] = [];
  private lastSampleMs = -1000;
  private readonly sampleIntervalMs = 100; // 10 Hz -> ~600 frames per 60s lap

  reset(): void {
    this.frames = [];
    this.lastSampleMs = -1000;
  }

  record(lapMs: number, x: number, y: number, angle: number, speed: number): void {
    if (lapMs - this.lastSampleMs < this.sampleIntervalMs) return;
    if (this.frames.length >= 1190) return;

    this.lastSampleMs = lapMs;
    this.frames.push({
      t: Math.round(lapMs),
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      angle: Math.round(angle * 1000) / 1000,
      speed: Math.round(speed),
    });
  }

  finishLap(): GhostFrame[] {
    const out = this.frames;
    this.reset();
    return out;
  }
}

export class GhostPlayer {
  private frames: GhostFrame[] = [];
  private cursor = 0;

  constructor(initialFrames: GhostFrame[] = []) {
    this.setFrames(initialFrames);
  }

  setFrames(frames: GhostFrame[]): void {
    this.frames = frames;
    this.cursor = 0;
  }

  hasGhost(): boolean {
    return this.frames.length >= 2;
  }

  sample(lapMs: number): { x: number; y: number; angle: number; speed: number } | null {
    const n = this.frames.length;
    if (n < 2) return null;

    if (lapMs <= this.frames[0].t) {
      return this.frames[0];
    }
    if (lapMs >= this.frames[n - 1].t) {
      return this.frames[n - 1];
    }

    if (this.cursor >= n - 1 || this.frames[this.cursor].t > lapMs) {
      this.cursor = 0;
    }
    while (this.cursor < n - 2 && this.frames[this.cursor + 1].t < lapMs) {
      this.cursor++;
    }

    const a = this.frames[this.cursor];
    const b = this.frames[this.cursor + 1];
    const span = Math.max(1, b.t - a.t);
    const t = Math.max(0, Math.min(1, (lapMs - a.t) / span));

    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: lerpAngle(a.angle, b.angle, t),
      speed: a.speed + (b.speed - a.speed) * t,
    };
  }
}