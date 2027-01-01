// apps/web/src/engine/surface.ts
import type { SurfaceType } from "@apex/shared";
import type { BuiltTrack } from "./tracks/circuits";

export interface SurfaceQueryResult {
  surface: SurfaceType;
  distFromCenter: number;
  signedOffset: number;
  nearestSampleIndex: number;
  curvature: number;
  isCuttingInsideCorner: boolean;
  inPitLane: boolean;
  inPitBox: boolean;
}

export function detectSurface(
  x: number,
  y: number,
  track: BuiltTrack,
  customPitBox?: { x: number; y: number }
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

  const activeBox = customPitBox ?? track.pitBoxPoint;
  const inPitBox = Math.abs(x - activeBox.x) <= 58 && Math.abs(y - activeBox.y) <= 42;

  let pitDistSq = Infinity;
  for (let i = 0; i < track.pitSamples.length; i++) {
    const dx = x - track.pitSamples[i].x;
    const dy = y - track.pitSamples[i].y;
    const dSq = dx * dx + dy * dy;
    if (dSq < pitDistSq) pitDistSq = dSq;
  }
  const pitDist = Math.sqrt(pitDistSq);

  const pw = track.data.pitWall;
  const inPitPaddockZone =
    Math.abs(x - pw.x) <= pw.length * 0.62 && y >= pw.y - 10 && y <= pw.y + 185;

  const inPitLane =
    inPitBox || inPitPaddockZone || (pitDist <= 68 && distFromCenter > halfTrackW - 8);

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

  const isCorner = Math.abs(nearestSample.curvature) >= 0.022;
  const onInsideSide = signedOffset * nearestSample.curvature > 0;
  const isCuttingInsideCorner =
    pitDist > 95 &&
    isCorner &&
    onInsideSide &&
    distFromCenter > halfTrackW + kerbW + 8;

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