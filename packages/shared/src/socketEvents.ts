import type {
  CarNetSnapshot,
  RaceLobbySettings,
  RaceRoomState,
  RemoteCarBroadcast,
} from "./types";

export type RoomAck =
  | { ok: true; room: RaceRoomState }
  | { ok: false; error: string };

export type SimpleAck = { ok: true } | { ok: false; error: string };

export interface CarHitPayload {
  targetPlayerId: string;
  attackerName: string;
  pushVx: number;
  pushVy: number;
  spinKick: number;
  impactSpeed: number;
}

export interface ClientToServerEvents {
  "room:create": (
    payload: { displayName: string; playerId: string },
    cb: (res: RoomAck) => void
  ) => void;
  "room:join": (
    payload: { code: string; displayName: string; playerId: string },
    cb: (res: RoomAck) => void
  ) => void;
  "room:updateSettings": (
    payload: { code: string; playerId: string; settings: Partial<RaceLobbySettings> },
    cb?: (res: SimpleAck) => void
  ) => void;
  "room:setColor": (
    payload: { code: string; playerId: string; color: string },
    cb?: (res: SimpleAck) => void
  ) => void;
  "room:setReady": (
    payload: { code: string; playerId: string; ready: boolean },
    cb?: (res: SimpleAck) => void
  ) => void;
  "room:start": (
    payload: { code: string; playerId: string },
    cb: (res: SimpleAck) => void
  ) => void;
  "room:returnLobby": (
    payload: { code: string; playerId: string },
    cb?: (res: SimpleAck) => void
  ) => void;
  "race:update": (snapshot: CarNetSnapshot) => void;
  "race:aiUpdate": (aiCars: RemoteCarBroadcast[]) => void;
  "race:hit": (hit: CarHitPayload) => void;
}

export interface ServerToClientEvents {
  "room:state": (room: RaceRoomState) => void;
  "race:carState": (car: RemoteCarBroadcast) => void;
  "race:aiState": (aiCars: RemoteCarBroadcast[]) => void;
  "race:gotHit": (hit: CarHitPayload) => void;
  "room:notice": (notice: { level: "info" | "warn"; message: string }) => void;
}