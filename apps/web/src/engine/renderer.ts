import type { BuiltTrack } from "./tracks/apexCircuit";
import type { DynamicCamera } from "./camera";

export interface RenderCarState {
  x: number;
  y: number;
  angle: number;
  steerAngle: number;
  ersActive: boolean;
}

export class CircuitRenderer {
  render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    track: BuiltTrack,
    camera: DynamicCamera,
    car: RenderCarState
  ): void {
    // 1. Grass background fill
    ctx.save();
    ctx.fillStyle = "#14261c";
    ctx.fillRect(0, 0, width, height);

    // 2. Apply camera transform (world space)
    ctx.translate(width / 2, height / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    this.drawGrassGrid(ctx, camera, width, height);
    this.drawPitLane(ctx, track);
    this.drawCircuitSurface(ctx, track);
    this.drawKerbs(ctx, track);
    this.drawStartFinishAndGrid(ctx, track);
    this.drawCar(ctx, car);

    ctx.restore();
  }

  /** Subtle mowed-turf grid so speed and drift feel immediately readable */
  private drawGrassGrid(
    ctx: CanvasRenderingContext2D,
    camera: DynamicCamera,
    viewportW: number,
    viewportH: number
  ): void {
    const gridSize = 120;
    const halfW = viewportW / (2 * camera.zoom) + gridSize;
    const halfH = viewportH / (2 * camera.zoom) + gridSize;

    const startX = Math.floor((camera.x - halfW) / gridSize) * gridSize;
    const endX = camera.x + halfW;
    const startY = Math.floor((camera.y - halfH) / gridSize) * gridSize;
    const endY = camera.y + halfH;

    ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (let x = startX; x <= endX; x += gridSize) {
      ctx.moveTo(x, startY);
      ctx.lineTo(x, endY);
    }
    for (let y = startY; y <= endY; y += gridSize) {
      ctx.moveTo(startX, y);
      ctx.lineTo(endX, y);
    }
    ctx.stroke();
  }

  private drawPitLane(ctx: CanvasRenderingContext2D, track: BuiltTrack): void {
    const pts = track.pitSamples;
    if (pts.length < 2) return;

    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Pit lane outer border
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.strokeStyle = "#3f3f46";
    ctx.lineWidth = 76;
    ctx.stroke();

    // Pit lane asphalt
    ctx.strokeStyle = "#27272a";
    ctx.lineWidth = 68;
    ctx.stroke();

    // Dashed yellow pit-lane center guide
    ctx.save();
    ctx.setLineDash([16, 14]);
    ctx.strokeStyle = "rgba(250, 204, 21, 0.45)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Pit wall concrete barrier between main straight and pit lane
    ctx.beginPath();
    ctx.moveTo(-480, -445);
    ctx.lineTo(420, -445);
    ctx.strokeStyle = "#d4d4d8";
    ctx.lineWidth = 8;
    ctx.stroke();

    // Painted PIT BOX at pitBoxPoint
    const box = track.pitBoxPoint;
    ctx.save();
    ctx.translate(box.x, box.y);
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 3;
    ctx.strokeRect(-42, -22, 84, 44);
    ctx.fillStyle = "rgba(250, 204, 21, 0.14)";
    ctx.fillRect(-42, -22, 84, 44);

    ctx.fillStyle = "#facc15";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PIT BOX", 0, -34);
    ctx.restore();
  }

  private drawCircuitSurface(ctx: CanvasRenderingContext2D, track: BuiltTrack): void {
    const samples = track.samples;
    const width = track.data.trackWidth;

    const traceCenterline = () => {
      ctx.beginPath();
      ctx.moveTo(samples[0].x, samples[0].y);
      for (let i = 1; i < samples.length; i++) {
        ctx.lineTo(samples[i].x, samples[i].y);
      }
      ctx.closePath();
    };

    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Outer gravel / shoulder runoff border
    traceCenterline();
    ctx.strokeStyle = "#3b3a36";
    ctx.lineWidth = width + 26;
    ctx.stroke();

    // White track boundary lines
    traceCenterline();
    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = width + 6;
    ctx.stroke();

    // Main dark asphalt surface
    traceCenterline();
    ctx.strokeStyle = "#1e2024";
    ctx.lineWidth = width;
    ctx.stroke();

    // Subtle rubbered-in racing groove along the center
    traceCenterline();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
    ctx.lineWidth = width * 0.42;
    ctx.stroke();
  }

  /** Alternating red/white kerbs drawn on corner apexes */
  private drawKerbs(ctx: CanvasRenderingContext2D, track: BuiltTrack): void {
    const samples = track.samples;
    const halfW = track.data.trackWidth * 0.5;
    const kerbW = track.data.kerbWidth;
    const threshold = 0.025; // draw kerbs wherever curvature exceeds this

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const next = samples[(i + 1) % samples.length];
      if (Math.abs(s.curvature) < threshold) continue;

      // Place kerb on the inside apex of the turn
      const side = s.curvature > 0 ? 1 : -1;
      const offset = side * (halfW + kerbW * 0.35);

      ctx.beginPath();
      ctx.moveTo(s.x + s.nx * offset, s.y + s.ny * offset);
      ctx.lineTo(next.x + next.nx * offset, next.y + next.ny * offset);
      ctx.strokeStyle = Math.floor(i / 2) % 2 === 0 ? "#dc2626" : "#f4f4f5";
      ctx.lineWidth = kerbW;
      ctx.lineCap = "butt";
      ctx.stroke();
    }
  }

  private drawStartFinishAndGrid(ctx: CanvasRenderingContext2D, track: BuiltTrack): void {
    const sf = track.samples[track.startFinishIndex];
    const halfW = track.data.trackWidth * 0.5;
    const angle = Math.atan2(sf.ty, sf.tx);

    // Checkered Start / Finish Line
    ctx.save();
    ctx.translate(sf.x, sf.y);
    ctx.rotate(angle);

    const cols = 2;
    const rows = 16;
    const cellW = 10;
    const cellH = (halfW * 2) / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "#ffffff" : "#111113";
        ctx.fillRect(
          -cols * cellW * 0.5 + c * cellW,
          -halfW + r * cellH,
          cellW,
          cellH + 0.5
        );
      }
    }
    ctx.restore();

    // Starting Grid Brackets
    for (const slot of track.data.startGrid) {
      ctx.save();
      ctx.translate(slot.x, slot.y);
      ctx.rotate(slot.angle);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, -14);
      ctx.lineTo(24, -14);
      ctx.lineTo(24, 14);
      ctx.lineTo(14, 14);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Top-down open-wheel race car sprite */
  private drawCar(ctx: CanvasRenderingContext2D, car: RenderCarState): void {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);

    // Ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(-23, -11, 48, 24);

    // ERS boost exhaust glow
    if (car.ersActive) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.85)";
      ctx.beginPath();
      ctx.moveTo(-24, -4);
      ctx.lineTo(-38, 0);
      ctx.lineTo(-24, 4);
      ctx.closePath();
      ctx.fill();
    }

    // Rear wheels
    ctx.fillStyle = "#09090b";
    ctx.fillRect(-18, -14, 11, 6);
    ctx.fillRect(-18, 8, 11, 6);

    // Front wheels (rotate visibly with steerAngle)
    const drawFrontWheel = (wy: number) => {
      ctx.save();
      ctx.translate(12, wy);
      ctx.rotate(car.steerAngle * 0.65);
      ctx.fillStyle = "#09090b";
      ctx.fillRect(-5.5, -3, 11, 6);
      ctx.restore();
    };
    drawFrontWheel(-11);
    drawFrontWheel(11);

    // Rear wing
    ctx.fillStyle = "#18181b";
    ctx.fillRect(-24, -12, 6, 24);

    // Main chassis body
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.moveTo(24, -2);
    ctx.lineTo(24, 2);
    ctx.lineTo(8, 8);
    ctx.lineTo(-18, 8);
    ctx.lineTo(-20, -8);
    ctx.lineTo(8, -8);
    ctx.closePath();
    ctx.fill();

    // Front wing
    ctx.fillStyle = "#f4f4f5";
    ctx.fillRect(19, -11, 4, 22);

    // Cockpit + Driver Helmet
    ctx.fillStyle = "#18181b";
    ctx.fillRect(-7, -4.5, 11, 9);
    ctx.fillStyle = "#facc15";
    ctx.beginPath();
    ctx.arc(-2, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}