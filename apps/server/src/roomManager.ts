import {
  NETWORK,
  type CarNetSnapshot,
  type RaceLobbySettings,
  type RaceRoomState,
} from "@apex/shared";

const MAX_HUMAN_PLAYERS = 8;

const DEFAULT_LIVERIES = [
  "#dc2626",
  "#2563eb",
  "#14b8a6",
  "#f97316",
  "#10b981",
  "#eab308",
  "#a855f7",
  "#ec4899",
];

interface InternalRoom {
  state: RaceRoomState;
  socketByPlayerId: Map<string, string>;
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
  lastSnapshotByPlayer: Map<string, { snap: CarNetSnapshot; at: number }>;
}

function defaultSettings(): RaceLobbySettings {
  return {
    trackId: "apex-gp",
    totalLaps: 10,
    mandatoryPitStops: 1,
    aiCount: 4,
    aiDifficulty: "PRO",
  };
}

function generateRoomCode(existing: Set<string>): string {
  const chars = NETWORK.ROOM_CODE_ALPHABET;
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < NETWORK.ROOM_CODE_LENGTH; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  throw new Error("Could not allocate unique room code");
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToRoom = new Map<string, { code: string; playerId: string }>();

  createRoom(displayName: string, playerId: string, socketId: string): RaceRoomState {
    const code = generateRoomCode(new Set(this.rooms.keys()));
    const state: RaceRoomState = {
      code,
      hostId: playerId,
      status: "LOBBY",
      settings: defaultSettings(),
      raceSeed: null,
      lightsOutAt: null,
      players: [
        {
          id: playerId,
          displayName,
          color: DEFAULT_LIVERIES[0],
          gridSlot: 0,
          ready: true,
          connected: true,
          disconnectedAt: null,
        },
      ],
    };

    this.rooms.set(code, {
      state,
      socketByPlayerId: new Map([[playerId, socketId]]),
      disconnectTimers: new Map(),
      lastSnapshotByPlayer: new Map(),
    });
    this.socketToRoom.set(socketId, { code, playerId });
    return state;
  }

  joinRoom(
    rawCode: string,
    displayName: string,
    playerId: string,
    socketId: string
  ): { ok: true; room: RaceRoomState; reconnected: boolean } | { ok: false; error: string } {
    const code = rawCode.toUpperCase();
    const internal = this.rooms.get(code);
    if (!internal) return { ok: false, error: `Room ${code} not found` };

    const existing = internal.state.players.find((p) => p.id === playerId);
    if (existing) {
      const pending = internal.disconnectTimers.get(playerId);
      if (pending) {
        clearTimeout(pending);
        internal.disconnectTimers.delete(playerId);
      }
      existing.connected = true;
      existing.disconnectedAt = null;
      if (displayName) existing.displayName = displayName;
      internal.socketByPlayerId.set(playerId, socketId);
      this.socketToRoom.set(socketId, { code, playerId });
      return { ok: true, room: internal.state, reconnected: true };
    }

    if (internal.state.players.length >= MAX_HUMAN_PLAYERS) {
      return { ok: false, error: `Room ${code} is full (max ${MAX_HUMAN_PLAYERS} racers)` };
    }

    if (internal.state.status === "RACING") {
      return { ok: false, error: `Race in room ${code} already started` };
    }

    const usedSlots = new Set(internal.state.players.map((p) => p.gridSlot));
    let gridSlot = 0;
    while (usedSlots.has(gridSlot)) gridSlot++;

    const usedColors = new Set(internal.state.players.map((p) => p.color));
    const color =
      DEFAULT_LIVERIES.find((c) => !usedColors.has(c)) ??
      DEFAULT_LIVERIES[gridSlot % DEFAULT_LIVERIES.length];

    internal.state.players.push({
      id: playerId,
      displayName,
      color,
      gridSlot,
      ready: false,
      connected: true,
      disconnectedAt: null,
    });
    internal.socketByPlayerId.set(playerId, socketId);
    this.socketToRoom.set(socketId, { code, playerId });
    return { ok: true, room: internal.state, reconnected: false };
  }

  updateSettings(
    code: string,
    playerId: string,
    partial: Partial<RaceLobbySettings>
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const internal = this.rooms.get(code.toUpperCase());
    if (!internal) return { ok: false, error: "Room not found" };
    if (internal.state.hostId !== playerId) {
      return { ok: false, error: "Only the room host can change race settings" };
    }
    internal.state.settings = { ...internal.state.settings, ...partial };
    return { ok: true, room: internal.state };
  }

  setPlayerColor(code: string, playerId: string, color: string): RaceRoomState | null {
    const internal = this.rooms.get(code.toUpperCase());
    if (!internal) return null;
    const player = internal.state.players.find((p) => p.id === playerId);
    if (!player) return null;
    player.color = color;
    return internal.state;
  }

  setPlayerReady(code: string, playerId: string, ready: boolean): RaceRoomState | null {
    const internal = this.rooms.get(code.toUpperCase());
    if (!internal) return null;
    const player = internal.state.players.find((p) => p.id === playerId);
    if (!player) return null;
    player.ready = ready;
    return internal.state;
  }

  startRace(
    code: string,
    playerId: string
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const internal = this.rooms.get(code.toUpperCase());
    if (!internal) return { ok: false, error: "Room not found" };
    if (internal.state.hostId !== playerId) {
      return { ok: false, error: "Only the host can start the Grand Prix" };
    }

    internal.state.players.forEach((p, idx) => {
      p.gridSlot = idx;
    });
    const now = Date.now();
    internal.state.status = "RACING";
    internal.state.raceSeed = Math.floor(Math.random() * 999_999) + 1;
    internal.state.lightsOutAt = now + 4600;
    internal.state.serverTime = now;
    internal.state.lightsOutAt = Date.now() + 4600;
    internal.lastSnapshotByPlayer.clear();
    return { ok: true, room: internal.state };
  }

  returnToLobby(
    code: string,
    playerId: string
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const internal = this.rooms.get(code.toUpperCase());
    if (!internal) return { ok: false, error: "Room not found" };
    if (internal.state.hostId !== playerId) {
      return { ok: false, error: "Only the host can return to lobby" };
    }
    internal.state.status = "LOBBY";
    internal.state.raceSeed = null;
    internal.state.lightsOutAt = null;
    internal.lastSnapshotByPlayer.clear();
    return { ok: true, room: internal.state };
  }

  getPlayerSocketId(code: string, playerId: string): string | null {
    return this.rooms.get(code.toUpperCase())?.socketByPlayerId.get(playerId) ?? null;
  }

  getSocketContext(socketId: string) {
    const ref = this.socketToRoom.get(socketId);
    if (!ref) return null;
    const internal = this.rooms.get(ref.code);
    if (!internal) return null;
    const player = internal.state.players.find((p) => p.id === ref.playerId);
    if (!player) return null;
    return { code: ref.code, player, internal };
  }

  handleDisconnect(
    socketId: string,
    onExpired: (code: string, room: RaceRoomState | null, playerName: string) => void
  ): { code: string; room: RaceRoomState; playerName: string } | null {
    const ref = this.socketToRoom.get(socketId);
    if (!ref) return null;
    this.socketToRoom.delete(socketId);

    const internal = this.rooms.get(ref.code);
    if (!internal) return null;
    if (internal.socketByPlayerId.get(ref.playerId) !== socketId) return null;

    const player = internal.state.players.find((p) => p.id === ref.playerId);
    if (!player) return null;

    player.connected = false;
    player.disconnectedAt = Date.now();

    const timer = setTimeout(() => {
      internal.disconnectTimers.delete(ref.playerId);
      internal.state.players = internal.state.players.filter((p) => p.id !== ref.playerId);
      internal.socketByPlayerId.delete(ref.playerId);

      if (internal.state.players.length === 0) {
        this.rooms.delete(ref.code);
        onExpired(ref.code, null, player.displayName);
      } else {
        if (internal.state.hostId === ref.playerId) {
          internal.state.hostId = internal.state.players[0].id;
        }
        onExpired(ref.code, internal.state, player.displayName);
      }
    }, NETWORK.RECONNECT_WINDOW_MS);

    internal.disconnectTimers.set(ref.playerId, timer);
    return { code: ref.code, room: internal.state, playerName: player.displayName };
  }

  getRoomCount(): number {
    return this.rooms.size;
  }
}