// apps/web/src/engine/carCollision.ts

/** Exact 3D race car hull extents (total length 50, total width 22.4) */
export const CAR_HALF_LENGTH = 25.0;
export const CAR_HALF_WIDTH = 11.2;
const BROADPHASE_DIST_SQ = 58 * 58;

export interface CarBody2D {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

export interface CarContactSolution {
  /** Unit normal pointing from B -> A */
  nx: number;
  ny: number;
  /** Minimum translation overlap to separate hulls */
  overlap: number;
  /** True closing speed along the contact normal (> 0 means moving into each other) */
  closingSpeed: number;
  /** Momentum-conserving velocity delta to apply to Car A */
  dvAx: number;
  dvAy: number;
  /** Momentum-conserving velocity delta to apply to Car B */
  dvBx: number;
  dvBy: number;
  /** Realistic yaw spin kick (rad/s) for A & B (0 on gentle rubs) */
  spinA: number;
  spinB: number;
  /** Side sign (+1 right, -1 left) relative to Car A for suspension/damage */
  sideSignA: number;
}

/**
 * Exact 2D OBB (Oriented Bounding Box) SAT collision + realistic momentum impulse.
 * Returns null if the two rotated rectangular car hulls are not physically touching.
 */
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

  // Test the 4 SAT candidate axes: A forward, A right, B forward, B right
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
    if (overlap <= 0) return null; // Separated! Zero air-gap collisions.

    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestNx = ax;
      bestNy = ay;
    }
  }

  // Ensure normal points cleanly from B -> A
  if (dx * bestNx + dy * bestNy < 0) {
    bestNx = -bestNx;
    bestNy = -bestNy;
  }

  // Relative velocity of A with respect to B
  const relVx = a.vx - b.vx;
  const relVy = a.vy - b.vy;

  // Positive closingSpeed = cars actively moving into each other along the contact normal
  const vRelNormal = relVx * bestNx + relVy * bestNy;
  const closingSpeed = Math.max(0, -vRelNormal);

  // Tangential rub velocity (parallel to contact face)
  const tx = -bestNy;
  const ty = bestNx;
  const vRelTangent = relVx * tx + relVy * ty;

  // Equal-mass F1 cars, low carbon-fiber restitution (absorbs energy instead of pinball bounce)
  const restitution = closingSpeed > 70 ? 0.22 : 0.12;
  const normalImpulse = closingSpeed > 0 ? (1 + restitution) * closingSpeed * 0.5 : 0;

  // Light tyre/body friction scrub only along the tangent (preserves ~96% forward speed on rubs!)
  const maxFriction = normalImpulse * 0.14;
  const tangentImpulse = Math.max(
    -maxFriction,
    Math.min(maxFriction, -vRelTangent * 0.12)
  );

  const dvAx = bestNx * normalImpulse + tx * tangentImpulse;
  const dvAy = bestNy * normalImpulse + ty * tangentImpulse;
  const dvBx = -dvAx;
  const dvBy = -dvAy;

  // Side sign relative to Car A (+1 hit on right, -1 hit on left)
  const sideSignA = bestNx * aRx + bestNy * aRy >= 0 ? -1 : 1;

  // Realistic yaw spin ONLY on genuine off-center hits (closingSpeed > 52)
  let spinA = 0;
  let spinB = 0;
  if (closingSpeed > 52) {
    const torqueFactor = Math.min(1, (closingSpeed - 52) / 140);
    // Longitudinal offset between centers determines whether it's a rear-quarter PIT tap
    const aLongAlign = Math.abs(dx * aUx + dy * aUy) / Math.max(1, Math.hypot(dx, dy));
    const bLongAlign = Math.abs(dx * bUx + dy * bUy) / Math.max(1, Math.hypot(dx, dy));
    const offCenterA = Math.max(0.15, 1 - Math.abs(aLongAlign - 0.5) * 1.4);
    const offCenterB = Math.max(0.15, 1 - Math.abs(bLongAlign - 0.5) * 1.4);

    const sideSignB = -bestNx * bRx - bestNy * bRy >= 0 ? -1 : 1;
    spinA = -sideSignA * torqueFactor * offCenterA * 3.4;
    spinB = -sideSignB * torqueFactor * offCenterB * 3.8;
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