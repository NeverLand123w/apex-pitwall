// packages/shared/src/constants.ts
import type { CircuitId, EngineMode, SurfaceType, TyreCompound } from "./types";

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
  RECONNECT_WINDOW_MS: 45_000,
  MAX_HUMAN_PLAYERS: 8,
} as const;

export const RACE_DEFAULTS = {
  DEFAULT_LAPS: 5,
  SPRINT_LAP_OPTIONS: [3, 4, 5, 8] as const,
  TARGET_GRID_SIZE: 10,
  MIN_PIT_DURATION_MS: 800,
  MIN_PIT_COOLDOWN_MS: 12_000,
  /** Realistic minimum possible lap times (ms) for server anti-cheat validation */
  MIN_LAP_MS_BY_CIRCUIT: {
    "apex-gp": 32_000,
    "veloce-ring": 34_000,
    "azure-harbor": 36_000,
    "jade-snail": 36_000,
    "dune-bay": 35_000,
    "solaris-gp": 34_000,
    "lotus-crown": 36_000,
    "monarch-gp": 37_000,
  } satisfies Record<CircuitId, number>,
} as const;

export const PIT_STOP = {
  BASE_STOP_SECONDS: 2.2,
  MISSED_WHEEL_PENALTY_SECONDS: 1.2,
  LATE_COMPOUND_PENALTY_SECONDS: 2.0,
  PIT_SPEED_LIMIT: 180,
} as const;

export const CAR_TUNING = {
  MAX_SPEED: 520,
  ACCELERATION: 340,
  BRAKING_FORCE: 520,
  REVERSE_MAX_SPEED: 110,
  STEER_RATE: 2.7,
  LATERAL_GRIP: 7.5,
  DRAG: 0.35,
  ROLLING_RESISTANCE: 18,

  ERS_POWER_MULTIPLIER: 1.18,
  ERS_DRAIN_PER_SEC: 28,
  ERS_RECHARGE_BRAKING_PER_SEC: 18,
  ERS_RECHARGE_PASSIVE_PER_SEC: 4,

  STARTING_FUEL_LITERS: 24,
  BASE_FUEL_BURN_PER_SEC: 0.14,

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

/** Tuned for punchy 3-5 lap sprint strategy (softs peak 2-3 laps, mediums 4-5, hards no-stop) */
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
  SOFT: { peakGrip: 1.13, wearRate: 2.15, optimalTempMin: 85, optimalTempMax: 105, wetGripMult: 0.52 },
  MEDIUM: { peakGrip: 1.01, wearRate: 1.35, optimalTempMin: 80, optimalTempMax: 100, wetGripMult: 0.58 },
  HARD: { peakGrip: 0.92, wearRate: 0.85, optimalTempMin: 75, optimalTempMax: 95, wetGripMult: 0.6 },
  WET: { peakGrip: 0.88, wearRate: 1.25, optimalTempMin: 55, optimalTempMax: 80, wetGripMult: 1.0 },
};

export const SURFACE_GRIP: Record<SurfaceType, { gripMult: number; dragMult: number }> = {
  TRACK: { gripMult: 1.0, dragMult: 1.0 },
  KERB: { gripMult: 0.88, dragMult: 1.15 },
  GRASS: { gripMult: 0.45, dragMult: 2.6 },
  PIT_LANE: { gripMult: 0.95, dragMult: 1.0 },
};