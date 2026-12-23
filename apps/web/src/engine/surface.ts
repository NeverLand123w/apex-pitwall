import type { SurfaceType } from "@apex/shared";
import type { BuiltTrack } from "./tracks/circuits";

export interface SurfaceQueryResult {
  surface: SurfaceType;
  distFromCenter: number;
  signedOffset: number; // + right of centerline, - left of centerline
  nearestSampleIndex: number;
  curvature: number;
  isCuttingInsideCorner: boolean;
  inPitLane: boolean;
  inPitBox: boolean;
}

export function detectSurface(
  x: number,
  y: number,
  track: BuiltTrack
): SurfaceQueryResult {
  const halfTrackW = track.data.trackWidth * 0.5;
  const kerbW = track.data.kerbWidth;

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
  const nearestSample = samples[nearestIdx];
  const signedOffset =
    (x - nearestSample.x) * nearestSample.nx + (y - nearestSample.y) * nearestSample.ny;

  // Inside apex of a corner shares the same sign as curvature!
  const isCorner = Math.abs(nearestSample.curvature) >= 0.022;
  const onInsideSide = signedOffset * nearestSample.curvature > 0;
  const isCuttingInsideCorner =
    isCorner && onInsideSide && distFromCenter > halfTrackW + kerbW + 6;

  // Check pit lane corridor & pit box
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
  const inPitLane = pitDist <= 34 && distFromCenter > halfTrackW - 6;

  if (inPitLane) {
    return {
      surface: "PIT_LANE",
      distFromCenter,
      signedOffset,
      nearestSampleIndex: nearestIdx,
      curvature: nearestSample.curvature,
      isCuttingInsideCorner: false,
      inPitLane: true,
      inPitBox,
    };
  }

  if (distFromCenter <= halfTrackW) {
    return {
      surface: "TRACK",
      distFromCenter,
      signedOffset,
      nearestSampleIndex: nearestIdx,
      curvature: nearestSample.curvature,
      isCuttingInsideCorner: false,
      inPitLane: false,
      inPitBox: false,
    };
  }

  const onCornerKerb =
    distFromCenter <= halfTrackW + kerbW && Math.abs(nearestSample.curvature) >= 0.022;

  return {
    surface: onCornerKerb ? "KERB" : "GRASS",
    distFromCenter,
    signedOffset,
    nearestSampleIndex: nearestIdx,
    curvature: nearestSample.curvature,
    isCuttingInsideCorner,
    inPitLane: false,
    inPitBox: false,
  };
}