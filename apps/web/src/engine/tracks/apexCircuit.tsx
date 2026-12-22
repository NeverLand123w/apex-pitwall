import type { Checkpoint, TrackData, Vec2 } from "@apex/shared";
export * from "./circuits";
export { buildTrackById as buildTrack } from "./circuits";

/**
 * Our first launch circuit: "Apex GP Circuit"
 * Clockwise layout with a long main straight, Turn 1 sweeper,
 * technical infield S-bends, back straight, chicane, and parallel pit lane.
 */
export const APEX_GP_DATA: Omit<TrackData, "checkpoints"> = {
  id: "apex-gp",
  name: "Apex GP Circuit",
  totalLapsDefault: 5,
  trackWidth: 170,
  kerbWidth: 16,
  centerline: [
    { x: -700, y: -550 },  // Main straight entry
    { x: 0, y: -550 },     // Start / Finish line
    { x: 750, y: -550 },   // Braking zone for T1
    { x: 1100, y: -450 },  // T1 entry
    { x: 1150, y: -100 },  // T1 exit
    { x: 850, y: 120 },    // Infield S-bend left
    { x: 980, y: 480 },    // Infield S-bend right
    { x: 680, y: 720 },    // Exit onto back straight
    { x: 100, y: 700 },    // Back straight mid
    { x: -450, y: 680 },   // Braking into chicane
    { x: -700, y: 440 },   // Chicane apex 1
    { x: -1050, y: 480 },  // Chicane apex 2
    { x: -1250, y: 200 },  // Fast sweep north
    { x: -1180, y: -240 }, // Final corner entry
    { x: -1000, y: -480 }, // Final corner exit
  ],
  pitLane: [
    { x: -820, y: -520 }, // Pit entry off final corner
    { x: -580, y: -390 }, // Pit lane entry straight
    { x: -240, y: -390 },
    { x: 0, y: -390 },    // Pit box (index 3)
    { x: 260, y: -390 },
    { x: 480, y: -390 },  // Pit exit straight
    { x: 720, y: -530 },  // Rejoin before T1
  ],
  pitBoxIndex: 3,
  startGrid: [
    { x: -120, y: -550, angle: 0 },
    { x: -210, y: -515, angle: 0 },
    { x: -300, y: -585, angle: 0 },
    { x: -390, y: -515, angle: 0 },
  ],
};

export interface SampledPoint {
  x: number;
  y: number;
  nx: number; // outward normal x
  ny: number; // outward normal y
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  curvature: number; // used to place kerbs on corners
}

export interface BuiltTrack {
  data: TrackData;
  samples: SampledPoint[];
  pitSamples: Vec2[];
  pitBoxPoint: Vec2;
  startFinishIndex: number;
}

/** Catmull-Rom interpolation for a single axis */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Sample a closed Catmull-Rom loop into dense, smooth points */
function sampleClosedSpline(controlPoints: Vec2[], subdivisions = 24): Vec2[] {
  const n = controlPoints.length;
  const pts: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];

    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      pts.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
      });
    }
  }
  return pts;
}

/** Sample an open polyline smoothly (used for pit lane) */
function sampleOpenSpline(controlPoints: Vec2[], subdivisions = 12): Vec2[] {
  const n = controlPoints.length;
  const pts: Vec2[] = [];

  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(n - 1, i + 2)];

    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      pts.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
      });
    }
  }
  pts.push(controlPoints[n - 1]);
  return pts;
}

export function buildTrack(raw: Omit<TrackData, "checkpoints"> = APEX_GP_DATA): BuiltTrack {
  const subdivisions = 24;
  const dense = sampleClosedSpline(raw.centerline, subdivisions);
  const count = dense.length;

  // Compute tangents, normals, and curvature at each sampled point
  const samples: SampledPoint[] = dense.map((pt, i) => {
    const prev = dense[(i - 1 + count) % count];
    const next = dense[(i + 1) % count];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;

    // Right-hand normal (perpendicular to direction of travel)
    const nx = -ty;
    const ny = tx;

    // Signed curvature estimate from change in segment vectors
    const ax = pt.x - prev.x;
    const ay = pt.y - prev.y;
    const bx = next.x - pt.x;
    const by = next.y - pt.y;
    const cross = ax * by - ay * bx;
    const denom = (Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1;
    const curvature = cross / denom;

    return { x: pt.x, y: pt.y, nx, ny, tx, ty, curvature };
  });

  // Control point index 1 is (0, -550) — our Start/Finish line
  const startFinishIndex = 1 * subdivisions;

  // Generate 8 evenly spaced ordered checkpoints starting at Start/Finish
  const numCheckpoints = 8;
  const halfWidth = raw.trackWidth * 0.5;
  const checkpoints: Checkpoint[] = [];

  for (let c = 0; c < numCheckpoints; c++) {
    const idx = (startFinishIndex + Math.floor((c * count) / numCheckpoints)) % count;
    const s = samples[idx];
    checkpoints.push({
      index: c,
      a: { x: s.x - s.nx * halfWidth, y: s.y - s.ny * halfWidth },
      b: { x: s.x + s.nx * halfWidth, y: s.y + s.ny * halfWidth },
    });
  }

  const pitSamples = sampleOpenSpline(raw.pitLane, 12);
  const pitBoxPoint = raw.pitLane[raw.pitBoxIndex];

  return {
    data: { ...raw, checkpoints },
    samples,
    pitSamples,
    pitBoxPoint,
    startFinishIndex,
  };
}