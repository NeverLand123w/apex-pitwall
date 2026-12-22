import type { Checkpoint, TrackData, Vec2 } from "@apex/shared";

export type TrackId = "apex-gp" | "monza-temple" | "harbor-street";

export interface ExtendedTrackData extends TrackData {
  id: TrackId;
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
    name: "Silverstone Apex GP",
    country: "UK • Technical High-Speed (~68s Lap)",
    difficulty: "Medium",
    description:
      "Massive GP circuit with Maggotts/Becketts S-bends, double-apex Brooklands, long Hangar straight & tight Club chicane.",
    skyColor: "#8fb8d8",
    totalLapsDefault: 10,
    trackWidth: 162,
    kerbWidth: 16,
    pitWall: { x: 0, y: -2060, length: 2200 },
    grandstand: { x: 0, y: -2365, length: 920 },
    centerline: [
      { x: -2450, y: -2180 }, // Main straight entry
      { x: 0, y: -2180 },     // Start / Finish line
      { x: 2500, y: -2180 },  // Fast Abbey braking
      { x: 3650, y: -1950 },  // Abbey sweeping right
      { x: 4050, y: -1150 },  // Farm kink
      { x: 3250, y: -550 },   // Village tight right-left
      { x: 3850, y: 120 },    // The Loop hairpin
      { x: 3150, y: 820 },    // Aintree exit
      { x: 3950, y: 1650 },   // Maggotts high-speed entry
      { x: 3200, y: 2350 },   // Becketts Left
      { x: 2250, y: 1750 },   // Becketts Right (sharp flip!)
      { x: 1450, y: 2420 },   // Chapel exit onto massive Hangar straight
      { x: -450, y: 2480 },   // Hangar Straight mid (330+ km/h!)
      { x: -2450, y: 2420 },  // Heavy braking for Stowe
      { x: -3750, y: 2050 },  // Stowe wide right
      { x: -4250, y: 1250 },  // Vale heavy braking
      { x: -3450, y: 580 },   // Vale chicane left
      { x: -4150, y: -180 },  // Club chicane right
      { x: -3950, y: -1350 }, // Fast sweeping north straight
      { x: -3450, y: -2040 }, // Final Woodcote sweep onto main straight
    ],
    pitLane: [
      { x: -1850, y: -2150 },
      { x: -1300, y: -1985 },
      { x: -550, y: -1985 },
      { x: 0, y: -1985 },     // Pit Box (index 3)
      { x: 550, y: -1985 },
      { x: 1300, y: -1985 },
      { x: 1920, y: -2155 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2180, 34, 12),
  },

  "monza-temple": {
    id: "monza-temple",
    name: "Monza Temple of Speed",
    country: "Italy • Extreme Braking Chicanes (~72s Lap)",
    difficulty: "Hard",
    description:
      "Blistering 335 km/h straights slamming into brutal 80 km/h chicanes, double Lesmos, Ascari S-complex & sweeping Parabolica.",
    skyColor: "#9cc2e6",
    totalLapsDefault: 10,
    trackWidth: 164,
    kerbWidth: 18,
    pitWall: { x: 0, y: -2175, length: 2400 },
    grandstand: { x: 0, y: -2490, length: 1020 },
    centerline: [
      { x: -2750, y: -2300 },
      { x: 0, y: -2300 },     // Start / Finish
      { x: 3050, y: -2300 },  // 335 km/h braking for Rettifilo Chicane!
      { x: 3480, y: -1880 },  // Rettifilo tight right
      { x: 4050, y: -2020 },  // Rettifilo tight left
      { x: 4650, y: -1200 },  // Curva Grande flat-out sweep
      { x: 4450, y: 150 },    // Approach to Roggia Chicane
      { x: 3650, y: 780 },    // Roggia Left
      { x: 4150, y: 1450 },   // Roggia Right -> Lesmo 1
      { x: 3450, y: 2220 },   // Lesmo 1 sharp 90°
      { x: 2350, y: 2380 },   // Lesmo 2 exit onto Serraglio
      { x: 550, y: 2350 },    // Flat-out Serraglio Straight
      { x: -1150, y: 2350 },  // Braking for Ascari S-Chicane
      { x: -1780, y: 1750 },  // Ascari Left
      { x: -2450, y: 2220 },  // Ascari Right
      { x: -3550, y: 1950 },  // Back straight into Parabolica
      { x: -4550, y: 1150 },  // Parabolica braking
      { x: -4680, y: -250 },  // Parabolica long decreasing-radius sweep
      { x: -4350, y: -1580 }, // Parabolica exit
      { x: -3650, y: -2220 }, // Rejoin main straight
    ],
    pitLane: [
      { x: -2050, y: -2270 },
      { x: -1450, y: -2100 },
      { x: -600, y: -2100 },
      { x: 0, y: -2100 },     // Pit Box
      { x: 600, y: -2100 },
      { x: 1450, y: -2100 },
      { x: 2100, y: -2275 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-2300, 35, 12),
  },

  "harbor-street": {
    id: "harbor-street",
    name: "Monaco Harbor Street",
    country: "Monte Carlo • Narrow Street Gauntlet (~76s Lap)",
    difficulty: "Extreme",
    description:
      "Unforgiving wall-lined street circuit with Sainte Devote, Casino Square, 180° Fairmont Hairpin, Tunnel sweep & Swimming Pool chicanes.",
    skyColor: "#78a9d6",
    totalLapsDefault: 10,
    trackWidth: 134,
    kerbWidth: 14,
    pitWall: { x: 0, y: -1795, length: 1750 },
    grandstand: { x: 0, y: -2075, length: 780 },
    centerline: [
      { x: -1950, y: -1900 },
      { x: 0, y: -1900 },     // Start / Finish
      { x: 1950, y: -1900 },  // Sainte Devote heavy braking
      { x: 2850, y: -1580 },  // Sainte Devote sharp right
      { x: 3250, y: -680 },   // Beau Rivage fast climb
      { x: 2550, y: 120 },    // Massenet / Casino double-left
      { x: 3350, y: 880 },    // Mirabeau Haute
      { x: 2850, y: 1850 },   // 180° Fairmont Hairpin entry
      { x: 1850, y: 1720 },   // Fairmont Hairpin tight inner apex
      { x: 2050, y: 920 },    // Mirabeau Bas
      { x: 1120, y: 780 },    // Portier double right
      { x: 650, y: 1820 },    // Tunnel flat-out fast sweeper
      { x: -950, y: 2050 },   // Tunnel exit braking into Nouvelle Chicane!
      { x: -1650, y: 1480 },  // Nouvelle Chicane apex 1
      { x: -2350, y: 1880 },  // Tabac fast left
      { x: -3350, y: 1320 },  // Swimming Pool S-1 (fast left-right!)
      { x: -2850, y: 420 },   // Swimming Pool S-2
      { x: -3550, y: -380 },  // La Rascasse tight hairpin approach
      { x: -3150, y: -1250 }, // La Rascasse apex
      { x: -2750, y: -1780 }, // Anthony Noghes onto Start Straight
    ],
    pitLane: [
      { x: -1450, y: -1870 },
      { x: -1020, y: -1720 },
      { x: -450, y: -1720 },
      { x: 0, y: -1720 },     // Pit Box
      { x: 450, y: -1720 },
      { x: 1020, y: -1720 },
      { x: 1500, y: -1875 },
    ],
    pitBoxIndex: 3,
    startGrid: makeStartGrid(-1900, 26, 12),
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
    const denom = (Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1;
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