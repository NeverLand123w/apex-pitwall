import { SIMULATION } from "@apex/shared";

export type UpdateFn = (dt: number) => void;
export type RenderFn = (alpha: number, fps: number) => void;

/**
 * Fixed-timestep 60 Hz game loop with render interpolation and pause/resume.
 */
export class GameLoop {
  private readonly fixedDt = SIMULATION.FIXED_DT;
  private rafId: number | null = null;
  private lastTime = 0;
  private accumulator = 0;
  private paused = false;

  // Lightweight FPS tracker
  private fpsFrameCount = 0;
  private fpsTimer = 0;
  private currentFps = 60;

  constructor(
    private readonly onUpdate: UpdateFn,
    private readonly onRender: RenderFn
  ) {}

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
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

  private tick = (now: number): void => {
    // Clamp dt to 100ms to prevent a "spiral of death" when switching browser tabs
    const frameDt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    // Update FPS readout every 0.5s
    this.fpsFrameCount++;
    this.fpsTimer += frameDt;
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsFrameCount / this.fpsTimer);
      this.fpsFrameCount = 0;
      this.fpsTimer = 0;
    }

    if (!this.paused) {
      this.accumulator += frameDt;
      while (this.accumulator >= this.fixedDt) {
        this.onUpdate(this.fixedDt);
        this.accumulator -= this.fixedDt;
      }
    }

    const alpha = this.paused ? 0 : this.accumulator / this.fixedDt;
    this.onRender(alpha, this.currentFps);

    this.rafId = requestAnimationFrame(this.tick);
  };
}