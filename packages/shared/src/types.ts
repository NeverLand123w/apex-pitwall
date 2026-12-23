// ============================================================
// APEX PITWALL GP — Complete Shared Data Contracts
// ============================================================

export type PlayerRole = "DRIVER" | "ENGINEER";

export type EngineMode = "LEAN" | "RACE" | "PUSH";

export type TyreCompound = "SOFT" | "MEDIUM" | "HARD" | "WET";

export type BrakeBias = "FRONT" | "BALANCED" | "REAR";

export type SurfaceType = "TRACK" | "KERB" | "GRASS" | "PIT_LANE";

export type FourCornerTuple = [number, number, number, number];

export interface DriverInput {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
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

export type EngineerCommand =
  | { type: "SET_ENGINE_MODE"; mode: EngineMode }
  | { type: "SET_BRAKE_BIAS"; bias: BrakeBias }
  | { type: "PRE_SELECT_COMPOUND"; compound: TyreCompound }
  | { type: "PIT_WHEEL_HIT"; wheelIndex: 0 | 1 | 2 | 3; hit: boolean }
  | { type: "VISOR_TEAR_OFF" }
  | { type: "PIT_GREEN_LIGHT" };

export type PitStopPhase =
  | "NONE"
  | "REQUESTED"
  | "ENTERING"
  | "SERVICING"
  | "READY_TO_RELEASE";

export interface PitStopState {
  phase: PitStopPhase;
  selectedCompound: TyreCompound | null;
  compoundLockedBeforeStop: boolean;
  wheelsDone: [boolean, boolean, boolean, boolean];
  visorCleared: boolean;
  penaltySeconds: number;
  startedAt: number | null;
  minReleaseAt: number | null;
}

export interface PitReleasedPayload {
  compound: TyreCompound;
  stopTimeSec: number;
  visorCleared: boolean;
}

export interface RoomPlayer {
  id: string;
  displayName: string;
  role: PlayerRole;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface RoomState {
  code: string;
  status: "LOBBY" | "RACING" | "FINISHED";
  totalLaps: number;
  players: RoomPlayer[];
  pitStop: PitStopState;
}

// ============================================================
// Track Data Format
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

export type CircuitId = "apex-gp" | "monza-temple" | "harbor-street";
export type AiDifficultyTier = "CLUB" | "PRO" | "ACE";

export interface RaceLobbySettings {
  trackId: CircuitId;
  totalLaps: number;
  mandatoryPitStops: number;
  aiCount: number;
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
  status: "LOBBY" | "RACING";
  settings: RaceLobbySettings;
  players: RacerLobbyPlayer[];
  raceSeed: number | null;
  lightsOutAt: number | null;
  serverTime?: number;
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