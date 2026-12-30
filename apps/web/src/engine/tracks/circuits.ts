// apps/web/src/engine/tracks/circuits.ts
import {
  RACE_DEFAULTS,
  type Checkpoint,
  type CircuitId,
  type TrackData,
  type Vec2,
} from "@apex/shared";

export type TrackId = CircuitId;

export interface ExtendedTrackData extends TrackData {
  id: TrackId;
  shortLabel: string;
  country: string;
  difficulty: "Medium" | "Hard" | "Extreme";
  description: string;
  skyColor: string;
  pitWall: { x: number; y: number; length: number };
  grandstand: { x: number; y: number; length: number };
}

export interface SampledPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
  tx: number;
  ty: number;
  curvature: number;
  cumDist: number;
}

export interface BuiltTrack {
  data: ExtendedTrackData;
  samples: SampledPoint[];
  totalLength: number;
  pitSamples: Vec2[];
  pitBoxPoint: Vec2;
  startFinishIndex: number;
  sectorIndices: [number, number, number];
}

function makeStartGrid(startY: number, laneSpread = 34, count = 12) {
  const slots: { x: number; y: number; angle: number }[] = [];
  for (let i = 0; i < count; i++) {
    slots.push({
      x: -95 - i * 74,
      y: startY + (i % 2 === 0 ? -laneSpread : laneSpread),
      angle: 0,
    });
  }
  return slots;
}

const RAW_TRACKS: Record<TrackId, Omit<ExtendedTrackData, "checkpoints">> = {
  "apex-gp": {
    id: "apex-gp",
    shortLabel: "APEX DOWNS",
    name: "Apex Downs International",
    country: "High-Speed Flowing GP (~60s Lap)",
    difficulty: "Medium",
    description:
      "Sweeping high-downforce esses, double-apex mid-sector hairpins, long slipstream back straight, and a tight final chicane.",
    skyColor: "#8fb8d8",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 162,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2060, length: 2200 },
    grandstand: { x: 0, y: -2365, length: 920 },
    centerline: [
      { x: -2450, y: -2180 },
      { x: 0, y: -2180 },
      { x: 2500, y: -2180 },
      { x: 3650, y: -1950 },
      { x: 4050, y: -1150 },
      { x: 3250, y: -550 },
      { x: 3850, y: 120 },
      { x: 3150, y: 820 },
      { x: 3950, y: 1650 },
      { x: 3200, y: 2350 },
      { x: 2250, y: 1750 },
      { x: 1450, y: 2420 },
      { x: -450, y: 2480 },
      { x: -2450, y: 2420 },
      { x: -3750, y: 2050 },
      { x: -4250, y: 1250 },
      { x: -3450, y: 580 },
      { x: -4150, y: -180 },
      { x: -3950, y: -1350 },
      { x: -3450, y: -2040 },
    ],
    pitLane: [
      { x: -1850, y: -2150 },
      { x: -1300, y: -1985 },
      { x: -550, y: -1985 },
      { x: 0, y: -1985 },
      { x: 550, y: -1985 },
      { x: 1300, y: -1985 },
      { x: 1920, y: -2155 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2180, 34, 12),
  },

  "veloce-ring": {
    id: "veloce-ring",
    shortLabel: "VELOCE RING",
    name: "Autodromo Veloce",
    country: "Power & Heavy Braking (~65s Lap)",
    difficulty: "Hard",
    description:
      "Flat-out 330 km/h straights slamming into heavy braking chicanes, fast twin right-handers, and a sweeping final bend.",
    skyColor: "#9cc2e6",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 164,
    kerbWidth: 18,
    pitWall: { x: 0, y: -2175, length: 2400 },
    grandstand: { x: 0, y: -2490, length: 1020 },
    centerline: [
      { x: -2750, y: -2300 },
      { x: 0, y: -2300 },
      { x: 3050, y: -2300 },
      { x: 3480, y: -1880 },
      { x: 4050, y: -2020 },
      { x: 4650, y: -1200 },
      { x: 4450, y: 150 },
      { x: 3650, y: 780 },
      { x: 4150, y: 1450 },
      { x: 3450, y: 2220 },
      { x: 2350, y: 2380 },
      { x: 550, y: 2350 },
      { x: -1150, y: 2350 },
      { x: -1780, y: 1750 },
      { x: -2450, y: 2220 },
      { x: -3550, y: 1950 },
      { x: -4550, y: 1150 },
      { x: -4680, y: -250 },
      { x: -4350, y: -1580 },
      { x: -3650, y: -2220 },
    ],
    pitLane: [
      { x: -2050, y: -2270 },
      { x: -1450, y: -2100 },
      { x: -600, y: -2100 },
      { x: 0, y: -2100 },
      { x: 600, y: -2100 },
      { x: 1450, y: -2100 },
      { x: 2100, y: -2275 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2300, 35, 12),
  },

  "azure-harbor": {
    id: "azure-harbor",
    shortLabel: "AZURE HARBOR",
    name: "Azure Harbor Street Circuit",
    country: "Tight Coastal Walls (~68s Lap)",
    difficulty: "Extreme",
    description:
      "Unforgiving barrier-lined harbor streets with blind apexes, a 180° marina hairpin, and precision waterfront chicanes.",
    skyColor: "#78a9d6",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 134,
    kerbWidth: 14,
    pitWall: { x: 0, y: -1795, length: 1750 },
    grandstand: { x: 0, y: -2075, length: 780 },
    centerline: [
      { x: -1950, y: -1900 },
      { x: 0, y: -1900 },
      { x: 1950, y: -1900 },
      { x: 2850, y: -1580 },
      { x: 3250, y: -680 },
      { x: 2550, y: 120 },
      { x: 3350, y: 880 },
      { x: 2850, y: 1850 },
      { x: 1850, y: 1720 },
      { x: 2050, y: 920 },
      { x: 1120, y: 780 },
      { x: 650, y: 1820 },
      { x: -950, y: 2050 },
      { x: -1650, y: 1480 },
      { x: -2350, y: 1880 },
      { x: -3350, y: 1320 },
      { x: -2850, y: 420 },
      { x: -3550, y: -380 },
      { x: -3150, y: -1250 },
      { x: -2750, y: -1780 },
    ],
    pitLane: [
      { x: -1450, y: -1870 },
      { x: -1020, y: -1720 },
      { x: -450, y: -1720 },
      { x: 0, y: -1720 },
      { x: 450, y: -1720 },
      { x: 1020, y: -1720 },
      { x: 1500, y: -1875 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-1900, 26, 12),
  },

  // Image 1: Tightening spiral T1-T3 + technical midfield + massive back straight into T14 hairpin
  "jade-snail": {
    id: "jade-snail",
    shortLabel: "JADE DRAGON",
    name: "Jade Dragon International",
    country: "Spiral T1 & Ultra-Long Straight (~72s Lap)",
    difficulty: "Hard",
    description:
      "Iconic tightening snail-shell opening spiral, flowing technical infield, massive slipstream back straight, and heavy Turn 14 braking hairpin.",
    skyColor: "#8fb8d8",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 166,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2080, length: 2250 },
    grandstand: { x: 0, y: -2390, length: 980 },
    centerline: [
      { x: -2350, y: -2200 },
      { x: 0, y: -2200 },
      { x: 2350, y: -2200 },
      // Opening snail-shell spiral
      { x: 3350, y: -2080 },
      { x: 4050, y: -1380 },
      { x: 3450, y: -680 },
      { x: 2750, y: -980 },
      { x: 2450, y: -320 },
      // Technical infield esses
      { x: 3350, y: 150 },
      { x: 3750, y: 850 },
      { x: 2600, y: 1020 },
      { x: 1750, y: 420 },
      { x: 1100, y: 1180 },
      { x: 1800, y: 1780 },
      // Entry loop onto massive back straight
      { x: 2950, y: 1950 },
      { x: 3550, y: 2550 },
      { x: 2750, y: 3050 },
      { x: 550, y: 3050 },
      { x: -1950, y: 3050 },
      // T14 sharp hairpin back to main straight
      { x: -3650, y: 2900 },
      { x: -4050, y: 2320 },
      { x: -3350, y: 1880 },
      { x: -2950, y: 850 },
      { x: -3450, y: -550 },
      { x: -3200, y: -1850 },
    ],
    pitLane: [
      { x: -1900, y: -2170 },
      { x: -1320, y: -2005 },
      { x: -560, y: -2005 },
      { x: 0, y: -2005 },
      { x: 560, y: -2005 },
      { x: 1320, y: -2005 },
      { x: 1950, y: -2175 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2200, 34, 12),
  },

  // Image 2: Twin parallel straights + sharp chicanes + winding marina final sector
  "dune-bay": {
    id: "dune-bay",
    shortLabel: "DUNE BAY",
    name: "Dune Bay Marina Circuit",
    country: "Twin Straights & Technical Marina (~70s Lap)",
    difficulty: "Hard",
    description:
      "Hard-braking chicanes feed twin full-throttle parallel straights before diving into a tight, precision-demanding marina complex.",
    skyColor: "#93bce0",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 158,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2080, length: 2250 },
    grandstand: { x: 0, y: -2390, length: 980 },
    centerline: [
      { x: -2450, y: -2200 },
      { x: 0, y: -2200 },
      { x: 2450, y: -2200 },
      // T1-T6 opening sequence
      { x: 3150, y: -2050 },
      { x: 3450, y: -1480 },
      { x: 4050, y: -1350 },
      { x: 4350, y: -550 },
      { x: 3950, y: 450 },
      // First long back straight into tight hairpin
      { x: 3950, y: 1450 },
      { x: 3350, y: 2250 },
      { x: 2550, y: 2050 },
      { x: 2250, y: 1380 },
      // Parallel return straight into marina complex
      { x: 1050, y: 1180 },
      { x: -250, y: 1380 },
      { x: -1550, y: 1280 },
      { x: -2450, y: 1920 },
      { x: -3350, y: 1650 },
      { x: -3650, y: 680 },
      { x: -2950, y: 80 },
      { x: -3650, y: -720 },
      { x: -3400, y: -1750 },
      { x: -2950, y: -2120 },
    ],
    pitLane: [
      { x: -1900, y: -2170 },
      { x: -1320, y: -2005 },
      { x: -560, y: -2005 },
      { x: 0, y: -2005 },
      { x: 560, y: -2005 },
      { x: 1320, y: -2005 },
      { x: 1950, y: -2175 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2200, 34, 12),
  },

  // Image 3: Long sweeping T3 + sharp T5 hairpin + winding stadium T10-T13 finale
  "solaris-gp": {
    id: "solaris-gp",
    shortLabel: "SOLARIS GP",
    name: "Solaris Circuit",
    country: "High-Aero Balance & Stadium Esses (~66s Lap)",
    difficulty: "Medium",
    description:
      "The ultimate chassis test: long high-speed sweeping right-hander, heavy braking hairpin, fast downhill back straight, and tight stadium twisties.",
    skyColor: "#9cc2e6",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 162,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2080, length: 2300 },
    grandstand: { x: 0, y: -2390, length: 1000 },
    centerline: [
      { x: -2600, y: -2200 },
      { x: 0, y: -2200 },
      { x: 2600, y: -2200 },
      // Sweeping long right T1-T3
      { x: 3550, y: -1980 },
      { x: 4150, y: -1180 },
      { x: 3950, y: -220 },
      // T4 sharp right & T5 hairpin
      { x: 3150, y: 280 },
      { x: 2450, y: -250 },
      { x: 1950, y: 480 },
      { x: 2750, y: 1180 },
      { x: 2250, y: 2050 },
      // Long straight into stadium section
      { x: 1050, y: 2250 },
      { x: -650, y: 2280 },
      { x: -2250, y: 2220 },
      { x: -3250, y: 1850 },
      { x: -3450, y: 1080 },
      { x: -2650, y: 750 },
      { x: -2950, y: -150 },
      { x: -3950, y: -520 },
      { x: -3850, y: -1650 },
      { x: -3300, y: -2120 },
    ],
    pitLane: [
      { x: -1950, y: -2170 },
      { x: -1350, y: -2005 },
      { x: -580, y: -2005 },
      { x: 0, y: -2005 },
      { x: 580, y: -2005 },
      { x: 1350, y: -2005 },
      { x: 2000, y: -2175 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2200, 34, 12),
  },

  // Image 4: Huge flat-out back straight + T4 hairpin + flowing multi-apex parabola
  "lotus-crown": {
    id: "lotus-crown",
    shortLabel: "LOTUS CROWN",
    name: "Lotus Crown Grand Prix",
    country: "Elevation Flow & Multi-Apex Parabola (~71s Lap)",
    difficulty: "Hard",
    description:
      "Flat-out straight diving into a massive T4 braking zone, lightning-fast mid-sector esses, and a thrilling multi-apex sweeping parabola.",
    skyColor: "#8cb6dc",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 164,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2080, length: 2250 },
    grandstand: { x: 0, y: -2390, length: 980 },
    centerline: [
      { x: -2450, y: -2200 },
      { x: 0, y: -2200 },
      { x: 2450, y: -2200 },
      // T1-T3 drop onto huge back straight
      { x: 3350, y: -2050 },
      { x: 3650, y: -1350 },
      { x: 4350, y: -850 },
      { x: 4450, y: 450 },
      { x: 4150, y: 1850 },
      // T4 hairpin -> T5-T9 flowing esses
      { x: 3450, y: 2550 },
      { x: 2350, y: 2450 },
      { x: 1750, y: 1650 },
      { x: 1050, y: 1950 },
      { x: 350, y: 1150 },
      { x: -350, y: 1550 },
      // Iconic sweeping multi-apex parabola
      { x: -1150, y: 2250 },
      { x: -2550, y: 2350 },
      { x: -3750, y: 1750 },
      { x: -4150, y: 650 },
      { x: -3850, y: -650 },
      { x: -3450, y: -1820 },
    ],
    pitLane: [
      { x: -1900, y: -2170 },
      { x: -1320, y: -2005 },
      { x: -560, y: -2005 },
      { x: 0, y: -2005 },
      { x: 560, y: -2005 },
      { x: 1320, y: -2005 },
      { x: 1950, y: -2175 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2200, 34, 12),
  },

  // Image 5: 16-turn technical rhythm circuit with T1 hairpin, T7 loop, flowing esses & final chicane loop
  "monarch-gp": {
    id: "monarch-gp",
    shortLabel: "MONARCH GP",
    name: "Monarch Circuit",
    country: "16-Turn Technical Gauntlet (~74s Lap)",
    difficulty: "Extreme",
    description:
      "A demanding 16-corner masterpiece mixing a sharp T1 hairpin, fast looping midfield, rhythmic esses, and a dramatic final hairpin chicane.",
    skyColor: "#89b2d8",
    totalLapsDefault: RACE_DEFAULTS.DEFAULT_LAPS,
    trackWidth: 156,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2080, length: 2250 },
    grandstand: { x: 0, y: -2390, length: 960 },
    centerline: [
      { x: -2500, y: -2200 },
      { x: 0, y: -2200 },
      { x: 2500, y: -2200 },
      // T1 hairpin -> T2-T3 sweeping loop
      { x: 3550, y: -2050 },
      { x: 3950, y: -1350 },
      { x: 3150, y: -850 },
      { x: 2250, y: -1080 },
      { x: 1950, y: -350 },
      // Diagonal fast run -> T7 loop
      { x: 2550, y: 480 },
      { x: 3650, y: 1150 },
      { x: 3850, y: 2150 },
      { x: 2950, y: 2750 },
      // Flowing T8-T12 esses
      { x: 1750, y: 2650 },
      { x: 1050, y: 2050 },
      { x: 150, y: 2580 },
      { x: -850, y: 2180 },
      { x: -1750, y: 2680 },
      // Bottom straight -> T14-T16 final loop
      { x: -2850, y: 2480 },
      { x: -3650, y: 1780 },
      { x: -3250, y: 950 },
      { x: -2450, y: 680 },
      { x: -2950, y: -250 },
      { x: -3650, y: -1150 },
      { x: -3350, y: -1980 },
    ],
    pitLane: [
      { x: -1900, y: -2170 },
      { x: -1320, y: -2005 },
      { x: -560, y: -2005 },
      { x: 0, y: -2005 },
      { x: 560, y: -2005 },
      { x: 1320, y: -2005 },
      { x: 1950, y: -2175 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2200, 34, 12),
  },
};

export const TRACK_LIST = Object.values(RAW_TRACKS);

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

function sampleClosedSpline(controlPoints: Vec2[], subdivisions = 30): Vec2[] {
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

function sampleOpenSpline(controlPoints: Vec2[], subdivisions = 14): Vec2[] {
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

export function buildTrackById(trackId: TrackId = "apex-gp"): BuiltTrack {
  const raw = RAW_TRACKS[trackId] ?? RAW_TRACKS["apex-gp"];
  const subdivisions = 30;
  const dense = sampleClosedSpline(raw.centerline, subdivisions);
  const count = dense.length;

  let totalLength = 0;
  const samples: SampledPoint[] = dense.map((pt, i) => {
    const prev = dense[(i - 1 + count) % count];
    const next = dense[(i + 1) % count];

    if (i > 0) {
      totalLength += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    }

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const ax = pt.x - prev.x;
    const ay = pt.y - prev.y;
    const bx = next.x - pt.x;
    const by = next.y - pt.y;
    const cross = ax * by - ay * bx;
    const denom = Math.hypot(ax, ay) * Math.hypot(bx, by) || 1;
    const curvature = cross / denom;

    return { x: pt.x, y: pt.y, nx, ny, tx, ty, curvature, cumDist: totalLength };
  });

  totalLength += Math.hypot(dense[0].x - dense[count - 1].x, dense[0].y - dense[count - 1].y);

  const startFinishIndex = 1 * subdivisions;
  const numCheckpoints = 12;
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

  const pitLineY = raw.pitLane[raw.pitBoxIndex].y;
  const cp0 = checkpoints[0];
  const minY = Math.min(cp0.a.y, cp0.b.y, pitLineY - 60);
  const maxY = Math.max(cp0.a.y, cp0.b.y, pitLineY + 60);
  cp0.a = { x: cp0.a.x, y: minY };
  cp0.b = { x: cp0.b.x, y: maxY };

  const pitSamples = sampleOpenSpline(raw.pitLane, 14);
  const pitBoxPoint = raw.pitLane[raw.pitBoxIndex];

  return {
    data: { ...raw, checkpoints },
    samples,
    totalLength,
    pitSamples,
    pitBoxPoint,
    startFinishIndex,
    sectorIndices: [4, 8, 0],
  };
}

/** Assigns every grid slot (0..11) its own dedicated pit bay along the pit lane straight */
export function getPitBoxForSlot(track: BuiltTrack, gridSlot: number): Vec2 {
  const base = track.pitBoxPoint;
  const maxSpan = Math.min(720, track.data.pitWall.length * 0.34);
  const offset = ((gridSlot % 8) - 3.5) * 105;
  const clampedOffset = Math.max(-maxSpan, Math.min(maxSpan, offset));
  return { x: base.x + clampedOffset, y: base.y };
}