// apps/web/src/engine/gameLoop.tsx
import { SIMULATION } from "@apex/shared";

export type UpdateFn = (dt: number) => void;
export type RenderFn = (alpha: number, fps: number) => void;

export class GameLoop {
  private readonly fixedDt = SIMULATION.FIXED_DT;
  private rafId: number | null = null;
  private bgIntervalId: ReturnType<typeof setInterval> | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private paused = false;

  private fpsFrameCount = 0;
  private fpsTimer = 0;
  private currentFps = 60;

  constructor(
    private readonly onUpdate: UpdateFn,
    private readonly onRender: RenderFn,
    private readonly keepAliveInBackground = false
  ) {}

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);

    // In multiplayer, keep physics/AI ticking if the tab is briefly backgrounded
    if (this.keepAliveInBackground && this.bgIntervalId === null) {
      this.bgIntervalId = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden && !this.paused) {
          this.stepSimulation(performance.now());
        }
      }, 50);
    }
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.bgIntervalId !== null) {
      clearInterval(this.bgIntervalId);
      this.bgIntervalId = null;
    }
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.lastTime = performance.now();
    this.accumulator = 0;
  }

  togglePause(): boolean {
    if (this.paused) {
      this.resume();
    } else {
      this.pause();
    }
    return this.paused;
  }

  isPaused(): boolean {
    return this.paused;
  }

  private stepSimulation(now: number): number {
    const frameDt = Math.min(Math.max((now - this.lastTime) / 1000, 0), 0.1);
    this.lastTime = now;

    if (!this.paused) {
      this.accumulator += frameDt;
      while (this.accumulator >= this.fixedDt) {
        this.onUpdate(this.fixedDt);
        this.accumulator -= this.fixedDt;
      }
    }
    return frameDt;
  }

  private tick = (now: number): void => {
    const frameDt = this.stepSimulation(now);

    this.fpsFrameCount++;
    this.fpsTimer += frameDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrameCount / this.fpsTimer);
      this.fpsFrameCount = 0;
      this.fpsTimer = 0;
    }

    const alpha = this.paused ? 0 : this.accumulator / this.fixedDt;
    this.onRender(alpha, this.currentFps);

    this.rafId = requestAnimationFrame(this.tick);
  };
}