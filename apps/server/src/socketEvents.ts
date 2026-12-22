import type { EngineerCommand, RoomState, TelemetrySnapshot } from "./types";

export type RoomAck =
  | { ok: true; room: RoomState }
  | { ok: false; error: string };

export type SimpleAck = { ok: true } | { ok: false; error: string };

export interface ClientToServerEvents {
  "room:create": (
    payload: { displayName: string; playerId: string },
    cb: (res: RoomAck) => void
  ) => void;
  "room:join": (
    payload: { code: string; displayName: string; playerId: string },
    cb: (res: RoomAck) => void
  ) => void;
  "room:swapRoles": (
    payload: { code: string; playerId: string },
    cb: (res: SimpleAck) => void
  ) => void;
  "room:start": (
    payload: { code: string; playerId: string },
    cb: (res: SimpleAck) => void
  ) => void;
  "telemetry:update": (snapshot: TelemetrySnapshot) => void;
  "command:send": (
    cmd: EngineerCommand,
    cb?: (res: SimpleAck) => void
  ) => void;
}

export interface ServerToClientEvents {
  "room:state": (room: RoomState) => void;
  "telemetry:broadcast": (snapshot: TelemetrySnapshot) => void;
  "command:apply": (cmd: EngineerCommand) => void;
  "room:notice": (notice: { level: "info" | "warn"; message: string }) => void;
}