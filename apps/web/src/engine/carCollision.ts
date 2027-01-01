// apps/web/src/engine/carCollision.ts

/** Matched tightly to the visible 3D car body (43.6 long x 16.8 wide) — zero invisible air-gap crashes! */
export const CAR_HALF_LENGTH = 21.8;
export const CAR_HALF_WIDTH = 8.4;
const BROADPHASE_DIST_SQ = 50 * 50;

export interface CarBody2D {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

export interface CarContactSolution {
  nx: number;
  ny: number;
  overlap: number;
  closingSpeed: number;
  dvAx: number;
  dvAy: number;
  dvBx: number;
  dvBy: number;
  spinA: number;
  spinB: number;
  sideSignA: number;
}

export function solveCarOBBCollision(
  a: CarBody2D,
  b: CarBody2D
): CarContactSolution | null {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (dx * dx + dy * dy > BROADPHASE_DIST_SQ) return null;

  const aUx = Math.cos(a.angle);
  const aUy = Math.sin(a.angle);
  const aRx = -aUy;
  const aRy = aUx;

  const bUx = Math.cos(b.angle);
  const bUy = Math.sin(b.angle);
  const bRx = -bUy;
  const bRy = bUx;

  const axes: [number, number][] = [
    [aUx, aUy],
    [aRx, aRy],
    [bUx, bUy],
    [bRx, bRy],
  ];

  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNy = 0;

  for (let i = 0; i < 4; i++) {
    const ax = axes[i][0];
    const ay = axes[i][1];

    const centerProj = Math.abs(dx * ax + dy * ay);
    const rA =
      CAR_HALF_LENGTH * Math.abs(aUx * ax + aUy * ay) +
      CAR_HALF_WIDTH * Math.abs(aRx * ax + aRy * ay);
    const rB =
      CAR_HALF_LENGTH * Math.abs(bUx * ax + bUy * ay) +
      CAR_HALF_WIDTH * Math.abs(bRx * ax + bRy * ay);

    const overlap = rA + rB - centerProj;
    if (overlap <= 0.8) return null; // Ignore razor-thin near misses

    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestNx = ax;
      bestNy = ay;
    }
  }

  if (dx * bestNx + dy * bestNy < 0) {
    bestNx = -bestNx;
    bestNy = -bestNy;
  }

  const relVx = a.vx - b.vx;
  const relVy = a.vy - b.vy;

  const vRelNormal = relVx * bestNx + relVy * bestNy;
  const closingSpeed = Math.max(0, -vRelNormal);

  const tx = -bestNy;
  const ty = bestNx;
  const vRelTangent = relVx * tx + relVy * ty;

  // Grounded carbon-fiber restitution (no pinball bouncing!)
  const restitution = closingSpeed > 95 ? 0.14 : 0.05;
  const normalImpulse = closingSpeed > 14 ? (1 + restitution) * closingSpeed * 0.46 : 0;

  const maxFriction = normalImpulse * 0.1;
  const tangentImpulse = Math.max(
    -maxFriction,
    Math.min(maxFriction, -vRelTangent * 0.08)
  );

  const dvAx = bestNx * normalImpulse + tx * tangentImpulse;
  const dvAy = bestNy * normalImpulse + ty * tangentImpulse;
  const dvBx = -dvAx;
  const dvBy = -dvAy;

  const sideSignA = bestNx * aRx + bestNy * aRy >= 0 ? -1 : 1;

  // Spin ONLY on genuine heavy hits (closingSpeed > 85)
  let spinA = 0;
  let spinB = 0;
  if (closingSpeed > 85) {
    const torqueFactor = Math.min(1, (closingSpeed - 85) / 145);
    const aLongAlign = Math.abs(dx * aUx + dy * aUy) / Math.max(1, Math.hypot(dx, dy));
    const bLongAlign = Math.abs(dx * bUx + dy * bUy) / Math.max(1, Math.hypot(dx, dy));
    const offCenterA = Math.max(0.12, 1 - Math.abs(aLongAlign - 0.5) * 1.4);
    const offCenterB = Math.max(0.12, 1 - Math.abs(bLongAlign - 0.5) * 1.4);

    const sideSignB = -bestNx * bRx - bestNy * bRy >= 0 ? -1 : 1;
    spinA = -sideSignA * torqueFactor * offCenterA * 2.2;
    spinB = -sideSignB * torqueFactor * offCenterB * 2.6;
  }

  return {
    nx: bestNx,
    ny: bestNy,
    overlap: minOverlap,
    closingSpeed,
    dvAx,
    dvAy,
    dvBx,
    dvBy,
    spinA,
    spinB,
    sideSignA,
  };
}