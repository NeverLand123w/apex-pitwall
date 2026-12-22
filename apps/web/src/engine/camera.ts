import { CAR_TUNING } from "@apex/shared";

export class DynamicCamera {
  x: number;
  y: number;
  zoom = 1.0;

  private readonly minZoom = 0.68; // zoomed out at max speed
  private readonly maxZoom = 1.05; // closer at low speed
  private readonly followSmoothing = 8;
  private readonly zoomSmoothing = 3.5;

  constructor(startX: number, startY: number) {
    this.x = startX;
    this.y = startY;
  }

  update(
    targetX: number,
    targetY: number,
    vx: number,
    vy: number,
    speed: number,
    dt: number
  ): void {
    // Slight forward look-ahead in the direction of motion
    const lookAheadFactor = 0.24;
    const desiredX = targetX + vx * lookAheadFactor;
    const desiredY = targetY + vy * lookAheadFactor;

    const posAlpha = 1 - Math.exp(-this.followSmoothing * dt);
    this.x += (desiredX - this.x) * posAlpha;
    this.y += (desiredY - this.y) * posAlpha;

    // Zoom out smoothly as speed rises
    const speedRatio = Math.min(Math.abs(speed) / CAR_TUNING.MAX_SPEED, 1);
    const desiredZoom = this.maxZoom - (this.maxZoom - this.minZoom) * speedRatio;
    const zoomAlpha = 1 - Math.exp(-this.zoomSmoothing * dt);
    this.zoom += (desiredZoom - this.zoom) * zoomAlpha;
  }
}