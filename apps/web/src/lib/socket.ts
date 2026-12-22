import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@apex/shared";

export type ApexSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

let socketInstance: ApexSocket | null = null;

export function getSocket(): ApexSocket {
  if (!socketInstance) {
    socketInstance = io(SERVER_URL, {
      transports: ["websocket"],
      autoConnect: true,
    });
  }
  return socketInstance;
}

/** Per-tab stable player ID so two local tabs act as Driver + Engineer, and F5 reconnects */
export function getTabPlayerId(): string {
  if (typeof window === "undefined") return "ssr-temp";
  const key = "apex_pitwall_player_id";
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = `p_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    sessionStorage.setItem(key, id);
  }
  return id;
}

export function getStoredDisplayName(): string {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem("apex_pitwall_name") ?? "";
}

export function setStoredDisplayName(name: string): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem("apex_pitwall_name", name);
}