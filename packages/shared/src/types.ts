// packages/shared/src/types.ts

export type EngineMode = "LEAN" | "RACE" | "PUSH";

export type TyreCompound = "SOFT" | "MEDIUM" | "HARD" | "WET";

export type BrakeBias = "FRONT" | "BALANCED" | "REAR";

export type SurfaceType = "TRACK" | "KERB" | "GRASS" | "PIT_LANE";

export type FourCornerTuple = [number, number, number, number];

export type GraphicsPreset = "LOW" | "MEDIUM" | "HIGH";

export interface DrivingAssists {
  steeringAssist: boolean;
  tractionControl: boolean;
}

export interface DriverInput {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  /** Optional analog inputs (-1..1 for steer, 0..1 for pedals) from Gamepad API */
  analogSteer?: number;
  analogThrottle?: number;
  analogBrake?: number;
  ersBoost: boolean;
  pitRequest: boolean;
}

export interface TelemetrySnapshot {
  timestamp: number;
  lap: number;
  checkpointIndex: number;
  x: number;
  y: number;
  angle: number;
  speed: number;
  rpm: number;
  gear: number;
  compound: TyreCompound;
  tyreWear: FourCornerTuple;
  tyreTemp: FourCornerTuple;
  fuel: number;
  fuelDeltaLaps: number;
  ers: number;
  visorGrime: number;
  engineMode: EngineMode;
  brakeBias: BrakeBias;
  surface: SurfaceType;
  inPitLane: boolean;
  rainIntensity?: number;
  trackWetness?: number;
  weatherForecast?: number[];
}

// ============================================================
// Track Data Format (Original, IP-Safe Circuit IDs)
// ============================================================

export interface Vec2 {
  x: number;
  y: number;
}

export interface Checkpoint {
  index: number;
  a: Vec2;
  b: Vec2;
}

export interface TrackData {
  id: string;
  name: string;
  totalLapsDefault: number;
  trackWidth: number;
  kerbWidth: number;
  centerline: Vec2[];
  pitLane: Vec2[];
  pitBoxIndex: number;
  startGrid: { x: number; y: number; angle: number }[];
  checkpoints: Checkpoint[];
}

// ============================================================
// Head-to-Head Multiplayer Racing Contracts (Up to 8 Friends)
// ============================================================

export type CircuitId =
  | "apex-gp"
  | "veloce-ring"
  | "azure-harbor"
  | "jade-snail"
  | "dune-bay"
  | "solaris-gp"
  | "lotus-crown"
  | "monarch-gp"; export type AiDifficultyTier = "CLUB" | "PRO" | "ACE";

export interface RaceLobbySettings {
  trackId: CircuitId;
  totalLaps: number;
  mandatoryPitStops: number;
  aiCount: number;
  autoBackfill: boolean;
  aiDifficulty: AiDifficultyTier;
}

export interface RacerLobbyPlayer {
  id: string;
  displayName: string;
  color: string;
  gridSlot: number;
  ready: boolean;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface RaceRoomState {
  code: string;
  hostId: string;
  status: "LOBBY" | "LOADING" | "RACING";
  settings: RaceLobbySettings;
  players: RacerLobbyPlayer[];
  effectiveAiCount: number;
  readyPlayerIds?: string[];
  raceSeed: number | null;
  lightsOutAt: number | null;
  serverTime: number;
}

export interface CarNetSnapshot {
  x: number;
  y: number;
  angle: number;
  speed: number;
  steerAngle: number;
  braking: boolean;
  lap: number;
  progressScore: number;
  pitStopsDone: number;
  inPit: boolean;
  finished: boolean;
  totalRaceMs: number;
}

export interface RemoteCarBroadcast extends CarNetSnapshot {
  playerId: string;
  displayName: string;
  color: string;
}

export interface LapCompleteReport {
  lap: number;
  lapTimeMs: number;
  sectorTimesMs: [number, number, number];
  invalidated: boolean;
}

export interface PitCompleteReport {
  stopDurationMs: number;
  compound: TyreCompound | "KEEP";
}