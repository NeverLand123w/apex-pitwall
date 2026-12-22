import type { SurfaceType } from "@apex/shared";
import type { BuiltTrack } from "./tracks/apexCircuit";

export interface SurfaceQueryResult {
  surface: SurfaceType;
  distFromCenter: number;
  nearestSampleIndex: number;
  inPitLane: boolean;
  inPitBox: boolean;
}

/**
 * Determines which surface the car is currently on (TRACK, KERB, GRASS, PIT_LANE)
 * using the dense sampled spline points of the circuit and pit lane.
 */
export function detectSurface(
  x: number,
  y: number,
  track: BuiltTrack
): SurfaceQueryResult {
  const halfTrackW = track.data.trackWidth * 0.5;
  const kerbW = track.data.kerbWidth;

  // 1. Find nearest main circuit centerline sample
  let bestDistSq = Infinity;
  let nearestIdx = 0;
  const samples = track.samples;

  for (let i = 0; i < samples.length; i++) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      nearestIdx = i;
    }
  }

  const distFromCenter = Math.sqrt(bestDistSq);

  // 2. Check pit lane corridor & pit box
  let pitDistSq = Infinity;
  for (let i = 0; i < track.pitSamples.length; i++) {
    const dx = x - track.pitSamples[i].x;
    const dy = y - track.pitSamples[i].y;
    const dSq = dx * dx + dy * dy;
    if (dSq < pitDistSq) pitDistSq = dSq;
  }

  const pitDist = Math.sqrt(pitDistSq);
  const boxDist = Math.hypot(x - track.pitBoxPoint.x, y - track.pitBoxPoint.y);
  const inPitBox = boxDist <= 42;

  // Pit lane takes precedence once the car branches off the main asphalt
  const inPitLane = pitDist <= 34 && distFromCenter > halfTrackW - 6;

  if (inPitLane) {
    return {
      surface: "PIT_LANE",
      distFromCenter,
      nearestSampleIndex: nearestIdx,
      inPitLane: true,
      inPitBox,
    };
  }

  if (distFromCenter <= halfTrackW) {
    return {
      surface: "TRACK",
      distFromCenter,
      nearestSampleIndex: nearestIdx,
      inPitLane: false,
      inPitBox: false,
    };
  }

  // Kerb zone right outside track edge on corners
  const nearestSample = samples[nearestIdx];
  const onCornerKerb =
    distFromCenter <= halfTrackW + kerbW && Math.abs(nearestSample.curvature) >= 0.025;

  return {
    surface: onCornerKerb ? "KERB" : "GRASS",
    distFromCenter,
    nearestSampleIndex: nearestIdx,
    inPitLane: false,
    inPitBox: false,
  };
}