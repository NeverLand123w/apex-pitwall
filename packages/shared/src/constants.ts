import type { EngineMode, SurfaceType, TyreCompound } from "./types";

export const SIMULATION = {
  PHYSICS_HZ: 60,
  FIXED_DT: 1 / 60,
  TELEMETRY_HZ: 20,
  TELEMETRY_INTERVAL_MS: 50,
} as const;

export const NETWORK = {
  // 4-char room codes excluding look-alikes (0/O, 1/I/L)
  ROOM_CODE_ALPHABET: "ABCDEFGHJKMNPQRSTUVWXYZ23456789",
  ROOM_CODE_LENGTH: 4,
  RECONNECT_WINDOW_MS: 30_000,
} as const;

export const PIT_STOP = {
  BASE_STOP_SECONDS: 2.2,
  MISSED_WHEEL_PENALTY_SECONDS: 1.2,
  LATE_COMPOUND_PENALTY_SECONDS: 2.0,
  PIT_SPEED_LIMIT: 180, // world units / sec
} as const;

export const CAR_TUNING = {
  MAX_SPEED: 520,
  ACCELERATION: 340,
  BRAKING_FORCE: 520,
  REVERSE_MAX_SPEED: 110,
  STEER_RATE: 2.7, // rad/sec
  LATERAL_GRIP: 7.5, // higher = snappier cornering, lower = more drift
  DRAG: 0.35,
  ROLLING_RESISTANCE: 18,

  // ERS Boost
  ERS_POWER_MULTIPLIER: 1.18,
  ERS_DRAIN_PER_SEC: 28,
  ERS_RECHARGE_BRAKING_PER_SEC: 18,
  ERS_RECHARGE_PASSIVE_PER_SEC: 4,

  // Fuel
  STARTING_FUEL_LITERS: 35,
  BASE_FUEL_BURN_PER_SEC: 0.12,

  // Warning light thresholds (Driver HUD)
  WARN_TEMP_C: 115,
  WARN_FUEL_LAPS: 0.5,
  WARN_GRIP_WEAR_PCT: 75,
} as const;

export const ENGINE_MODES: Record<
  EngineMode,
  { powerMult: number; fuelMult: number; heatMult: number }
> = {
  LEAN: { powerMult: 0.88, fuelMult: 0.72, heatMult: 0.85 },
  RACE: { powerMult: 1.0, fuelMult: 1.0, heatMult: 1.0 },
  PUSH: { powerMult: 1.1, fuelMult: 1.35, heatMult: 1.25 },
};

export const TYRE_COMPOUNDS: Record<
  TyreCompound,
  {
    peakGrip: number;
    wearRate: number;
    optimalTempMin: number;
    optimalTempMax: number;
    wetGripMult: number;
  }
> = {
  SOFT:   { peakGrip: 1.12, wearRate: 1.55, optimalTempMin: 85, optimalTempMax: 105, wetGripMult: 0.55 },
  MEDIUM: { peakGrip: 1.0,  wearRate: 1.0,  optimalTempMin: 80, optimalTempMax: 100, wetGripMult: 0.6 },
  HARD:   { peakGrip: 0.91, wearRate: 0.65, optimalTempMin: 75, optimalTempMax: 95,  wetGripMult: 0.62 },
  WET:    { peakGrip: 0.86, wearRate: 1.1,  optimalTempMin: 55, optimalTempMax: 80,  wetGripMult: 1.0 },
};

export const SURFACE_GRIP: Record<SurfaceType, { gripMult: number; dragMult: number }> = {
  TRACK:    { gripMult: 1.0,  dragMult: 1.0 },
  KERB:     { gripMult: 0.88, dragMult: 1.15 },
  GRASS:    { gripMult: 0.45, dragMult: 2.6 },
  PIT_LANE: { gripMult: 0.95, dragMult: 1.0 },
};