// apps/server/src/roomManager.ts
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  NETWORK,
  RACE_DEFAULTS,
  type CarNetSnapshot,
  type LapCompleteReport,
  type PitCompleteReport,
  type RaceLobbySettings,
  type RaceRoomState,
} from "@apex/shared";
import { validateLapReport, validatePitReport } from "./validation";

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

interface PlayerRaceLedger {
  verifiedLaps: number;
  bestVerifiedLapMs: number | null;
  verifiedPitStops: number;
  lastLapAt: number;
  lastPitAt: number;
}

interface InternalRoom {
  state: RaceRoomState;
  socketByPlayerId: Map<string, string>;
  reconnectTokenByPlayerId: Map<string, string>;
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
  lastSnapshotByPlayer: Map<string, { snap: CarNetSnapshot; at: number }>;
  ledgerByPlayer: Map<string, PlayerRaceLedger>;
  readyPlayerIds: Set<string>;
  loadingTimeout: ReturnType<typeof setTimeout> | null;
}

function defaultSettings(): RaceLobbySettings {
  return {
    trackId: "apex-gp",
    totalLaps: RACE_DEFAULTS.DEFAULT_LAPS,
    mandatoryPitStops: 1,
    aiCount: 4,
    autoBackfill: true,
    aiDifficulty: "PRO",
  };
}

function computeEffectiveAiCount(settings: RaceLobbySettings, humanCount: number): number {
  if (settings.autoBackfill) {
    return Math.max(0, Math.min(10, RACE_DEFAULTS.TARGET_GRID_SIZE - humanCount));
  }
  return Math.max(0, Math.min(10, settings.aiCount));
}

function generateReconnectToken(): string {
  return randomBytes(24).toString("hex");
}

function safeTokenMatch(expected: string, candidate?: string): boolean {
  if (!candidate || expected.length !== candidate.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(candidate));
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

function snapshotState(internal: InternalRoom): RaceRoomState {
  internal.state.effectiveAiCount = computeEffectiveAiCount(
    internal.state.settings,
    internal.state.players.length
  );
  internal.state.readyPlayerIds = [...internal.readyPlayerIds];
  internal.state.serverTime = Date.now();
  return internal.state;
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToRoom = new Map<string, { code: string; playerId: string }>();

  createRoom(
    displayName: string,
    playerId: string,
    socketId: string
  ): { room: RaceRoomState; reconnectToken: string } {
    const code = generateRoomCode(new Set(this.rooms.keys()));
    const settings = defaultSettings();
    const token = generateReconnectToken();

    const state: RaceRoomState = {
      code,
      hostId: playerId,
      status: "LOBBY",
      settings,
      effectiveAiCount: computeEffectiveAiCount(settings, 1),
      readyPlayerIds: [],
      raceSeed: null,
      lightsOutAt: null,
      serverTime: Date.now(),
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

    const internal: InternalRoom = {
      state,
      socketByPlayerId: new Map([[playerId, socketId]]),
      reconnectTokenByPlayerId: new Map([[playerId, token]]),
      disconnectTimers: new Map(),
      lastSnapshotByPlayer: new Map(),
      ledgerByPlayer: new Map(),
      readyPlayerIds: new Set(),
      loadingTimeout: null,
    };

    this.rooms.set(code, internal);
    this.socketToRoom.set(socketId, { code, playerId });
    return { room: snapshotState(internal), reconnectToken: token };
  }

  joinRoom(
    rawCode: string,
    displayName: string,
    playerId: string,
    socketId: string,
    reconnectToken?: string
  ):
    | {
        ok: true;
        room: RaceRoomState;
        reconnectToken: string;
        reconnected: boolean;
        restoreState: CarNetSnapshot | null;
      }
    | { ok: false; error: string } {
    const code = rawCode.toUpperCase();
    const internal = this.rooms.get(code);
    if (!internal) return { ok: false, error: `Room ${code} not found` };

    const existing = internal.state.players.find((p) => p.id === playerId);
    if (existing) {
      const currentOwnerSocket = internal.socketByPlayerId.get(playerId);
      const isSameSocket = currentOwnerSocket === socketId;
      const expectedToken = internal.reconnectTokenByPlayerId.get(playerId);
      const tokenMatches = Boolean(expectedToken && safeTokenMatch(expectedToken, reconnectToken));
      const providedWrongToken = Boolean(reconnectToken && expectedToken && !tokenMatches);
      const authorized = isSameSocket || tokenMatches || (!existing.connected && !providedWrongToken);

      if (!authorized) {
        return { ok: false, error: "Invalid session token for this seat" };
      }

      const pending = internal.disconnectTimers.get(playerId);
      if (pending) {
        clearTimeout(pending);
        internal.disconnectTimers.delete(playerId);
      }

      if (currentOwnerSocket && currentOwnerSocket !== socketId) {
        this.socketToRoom.delete(currentOwnerSocket);
      }

      const wasDisconnected = !existing.connected;
      existing.connected = true;
      existing.disconnectedAt = null;
      if (displayName) existing.displayName = displayName;
      internal.socketByPlayerId.set(playerId, socketId);
      this.socketToRoom.set(socketId, { code, playerId });

      const activeToken = expectedToken ?? generateReconnectToken();
      internal.reconnectTokenByPlayerId.set(playerId, activeToken);

      const restoreState =
        internal.state.status === "RACING"
          ? internal.lastSnapshotByPlayer.get(playerId)?.snap ?? null
          : null;

      return {
        ok: true,
        room: snapshotState(internal),
        reconnectToken: activeToken,
        reconnected: wasDisconnected,
        restoreState,
      };
    }

    if (internal.state.players.length >= NETWORK.MAX_HUMAN_PLAYERS) {
      return {
        ok: false,
        error: `Room ${code} is full (max ${NETWORK.MAX_HUMAN_PLAYERS} racers)`,
      };
    }

    if (internal.state.status !== "LOBBY") {
      return { ok: false, error: `Race in room ${code} already started` };
    }

    const usedSlots = new Set(internal.state.players.map((p) => p.gridSlot));
    let gridSlot = 0;
    while (usedSlots.has(gridSlot)) gridSlot++;

    const usedColors = new Set(internal.state.players.map((p) => p.color));
    const color =
      DEFAULT_LIVERIES.find((c) => !usedColors.has(c)) ??
      DEFAULT_LIVERIES[gridSlot % DEFAULT_LIVERIES.length];

    const newToken = generateReconnectToken();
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
    internal.reconnectTokenByPlayerId.set(playerId, newToken);
    this.socketToRoom.set(socketId, { code, playerId });

    return {
      ok: true,
      room: snapshotState(internal),
      reconnectToken: newToken,
      reconnected: false,
      restoreState: null,
    };
  }

  private assertMember(
    socketId: string,
    rawCode: string,
    playerId: string
  ): { ok: true; internal: InternalRoom } | { ok: false; error: string } {
    const code = rawCode.toUpperCase();
    const ref = this.socketToRoom.get(socketId);
    if (!ref || ref.code !== code || ref.playerId !== playerId) {
      return { ok: false, error: "Not authorized for this room" };
    }
    const internal = this.rooms.get(code);
    if (!internal) return { ok: false, error: "Room not found" };
    return { ok: true, internal };
  }

  updateSettings(
    socketId: string,
    code: string,
    playerId: string,
    partial: Partial<RaceLobbySettings>
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const auth = this.assertMember(socketId, code, playerId);
    if (!auth.ok) return auth;
    if (auth.internal.state.hostId !== playerId) {
      return { ok: false, error: "Only the room host can change race settings" };
    }
    if (auth.internal.state.status !== "LOBBY") {
      return { ok: false, error: "Cannot change settings while racing" };
    }
    auth.internal.state.settings = { ...auth.internal.state.settings, ...partial };
    return { ok: true, room: snapshotState(auth.internal) };
  }

  setPlayerColor(
    socketId: string,
    code: string,
    playerId: string,
    color: string
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const auth = this.assertMember(socketId, code, playerId);
    if (!auth.ok) return auth;
    const player = auth.internal.state.players.find((p) => p.id === playerId);
    if (!player) return { ok: false, error: "Player not found" };
    player.color = color;
    return { ok: true, room: snapshotState(auth.internal) };
  }

  setPlayerReady(
    socketId: string,
    code: string,
    playerId: string,
    ready: boolean
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const auth = this.assertMember(socketId, code, playerId);
    if (!auth.ok) return auth;
    const player = auth.internal.state.players.find((p) => p.id === playerId);
    if (!player) return { ok: false, error: "Player not found" };
    player.ready = ready;
    return { ok: true, room: snapshotState(auth.internal) };
  }

  private beginLightsOutCountdown(internal: InternalRoom): void {
    if (internal.loadingTimeout) {
      clearTimeout(internal.loadingTimeout);
      internal.loadingTimeout = null;
    }
    const now = Date.now();
    const lightsOutAt = now + 4600;
    internal.state.status = "RACING";
    internal.state.lightsOutAt = lightsOutAt;
    internal.ledgerByPlayer.clear();

    for (const p of internal.state.players) {
      internal.ledgerByPlayer.set(p.id, {
        verifiedLaps: 0,
        bestVerifiedLapMs: null,
        verifiedPitStops: 0,
        lastLapAt: lightsOutAt,
        lastPitAt: 0,
      });
    }
  }

  startRace(
    socketId: string,
    code: string,
    playerId: string,
    onLoadingTimeout: (room: RaceRoomState) => void
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const auth = this.assertMember(socketId, code, playerId);
    if (!auth.ok) return auth;
    const { internal } = auth;

    if (internal.state.hostId !== playerId) {
      return { ok: false, error: "Only the host can start the race" };
    }

    if (internal.loadingTimeout) {
      clearTimeout(internal.loadingTimeout);
      internal.loadingTimeout = null;
    }

    internal.state.players.forEach((p, idx) => {
      p.gridSlot = idx;
    });

    internal.state.status = "LOADING";
    internal.state.raceSeed = Math.floor(Math.random() * 999_999) + 1;
    internal.state.lightsOutAt = null;
    internal.readyPlayerIds.clear();
    internal.lastSnapshotByPlayer.clear();
    internal.ledgerByPlayer.clear();

    // 15s safety fallback so one frozen/disconnected device never blocks everyone forever
    internal.loadingTimeout = setTimeout(() => {
      if (internal.state.status !== "LOADING") return;
      this.beginLightsOutCountdown(internal);
      onLoadingTimeout(snapshotState(internal));
    }, 15_000);

    return { ok: true, room: snapshotState(internal) };
  }

  markPlayerSceneReady(
    socketId: string,
    code: string,
    playerId: string
  ): { ok: true; room: RaceRoomState; allReady: boolean } | { ok: false; error: string } {
    const auth = this.assertMember(socketId, code, playerId);
    if (!auth.ok) return auth;
    const { internal } = auth;

    if (internal.state.status !== "LOADING") {
      return { ok: true, room: snapshotState(internal), allReady: false };
    }

    internal.readyPlayerIds.add(playerId);
    const connectedPlayers = internal.state.players.filter((p) => p.connected);
    const allReady =
      connectedPlayers.length > 0 &&
      connectedPlayers.every((p) => internal.readyPlayerIds.has(p.id));

    if (allReady) {
      this.beginLightsOutCountdown(internal);
    }

    return { ok: true, room: snapshotState(internal), allReady };
  }

  returnToLobby(
    socketId: string,
    code: string,
    playerId: string
  ): { ok: true; room: RaceRoomState } | { ok: false; error: string } {
    const auth = this.assertMember(socketId, code, playerId);
    if (!auth.ok) return auth;
    const { internal } = auth;

    if (internal.state.hostId !== playerId) {
      return { ok: false, error: "Only the host can return to lobby" };
    }

    if (internal.loadingTimeout) {
      clearTimeout(internal.loadingTimeout);
      internal.loadingTimeout = null;
    }

    internal.state.status = "LOBBY";
    internal.state.raceSeed = null;
    internal.state.lightsOutAt = null;
    internal.readyPlayerIds.clear();
    internal.lastSnapshotByPlayer.clear();
    internal.ledgerByPlayer.clear();
    return { ok: true, room: snapshotState(internal) };
  }

  recordLapComplete(
    socketId: string,
    report: LapCompleteReport
  ): { ok: true } | { ok: false; error: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx || ctx.internal.state.status !== "RACING") {
      return { ok: false, error: "Race not active" };
    }

    const ledger = ctx.internal.ledgerByPlayer.get(ctx.player.id);
    if (!ledger) return { ok: false, error: "No race ledger" };

    const check = validateLapReport(
      ctx.internal.state.settings.trackId,
      report,
      ledger.verifiedLaps + 1,
      ledger.lastLapAt
    );
    if (!check.ok) return check;

    ledger.verifiedLaps = report.lap;
    ledger.lastLapAt = Date.now();
    if (
      !report.invalidated &&
      (ledger.bestVerifiedLapMs === null || report.lapTimeMs < ledger.bestVerifiedLapMs)
    ) {
      ledger.bestVerifiedLapMs = report.lapTimeMs;
    }
    return { ok: true };
  }

  recordPitComplete(
    socketId: string,
    report: PitCompleteReport
  ): { ok: true } | { ok: false; error: string } {
    const ctx = this.getSocketContext(socketId);
    if (!ctx || ctx.internal.state.status !== "RACING") {
      return { ok: false, error: "Race not active" };
    }

    const ledger = ctx.internal.ledgerByPlayer.get(ctx.player.id);
    if (!ledger) return { ok: false, error: "No race ledger" };

    const check = validatePitReport(report, ledger.lastPitAt);
    if (!check.ok) return check;

    ledger.verifiedPitStops += 1;
    ledger.lastPitAt = Date.now();
    return { ok: true };
  }

  getVerifiedPitStops(code: string, playerId: string): number {
    return this.rooms.get(code.toUpperCase())?.ledgerByPlayer.get(playerId)?.verifiedPitStops ?? 0;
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
      internal.reconnectTokenByPlayerId.delete(ref.playerId);
      internal.lastSnapshotByPlayer.delete(ref.playerId);
      internal.ledgerByPlayer.delete(ref.playerId);
      internal.readyPlayerIds.delete(ref.playerId);

      if (internal.state.players.length === 0) {
        if (internal.loadingTimeout) {
          clearTimeout(internal.loadingTimeout);
          internal.loadingTimeout = null;
        }
        this.rooms.delete(ref.code);
        onExpired(ref.code, null, player.displayName);
      } else {
        if (internal.state.hostId === ref.playerId) {
          internal.state.hostId = internal.state.players[0].id;
        }
        onExpired(ref.code, snapshotState(internal), player.displayName);
      }
    }, NETWORK.RECONNECT_WINDOW_MS);

    internal.disconnectTimers.set(ref.playerId, timer);
    return { code: ref.code, room: snapshotState(internal), playerName: player.displayName };
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getActivePlayerCount(): number {
    let total = 0;
    for (const r of this.rooms.values()) {
      total += r.state.players.filter((p) => p.connected).length;
    }
    return total;
  }
}