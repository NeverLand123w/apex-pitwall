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