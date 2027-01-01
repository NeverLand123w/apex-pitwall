// apps/server/src/index.ts
import http from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import { NETWORK, type ClientToServerEvents, type ServerToClientEvents } from "@apex/shared";
import { RoomManager } from "./roomManager";
import { DailyLeaderboardStore, dailySubmitSchema } from "./dailyLeaderboard";
import {
  aiUpdateSchema,
  carHitSchema,
  carSnapshotSchema,
  createRoomSchema,
  joinRoomSchema,
  lapCompleteSchema,
  pitCompleteSchema,
  roomActionSchema,
  setColorSchema,
  setReadySchema,
  SocketRateLimiter,
  updateSettingsSchema,
  validateCarSnapshot,
} from "./validation";

const PORT = Number(process.env.PORT ?? 4000);
const ALLOWED_ORIGINS = (process.env.WEB_ORIGIN ?? "http://localhost:3000,http://127.0.0.1:3000")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const isOriginAllowed = (origin: string | undefined): boolean => {
  if (!origin) return true;
  const clean = origin.replace(/\/+$/, "");
  return ALLOWED_ORIGINS.includes("*") || ALLOWED_ORIGINS.includes(clean);
};

const app = express();
app.use(
  cors({
    origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    credentials: true,
  })
);
app.use(express.json({ limit: "256kb" }));

const roomManager = new RoomManager();
const dailyStore = new DailyLeaderboardStore();
const rateLimiter = new SocketRateLimiter();

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "apex-pitwall-multiplayer",
    activeRooms: roomManager.getRoomCount(),
    activePlayers: roomManager.getActivePlayerCount(),
    uptimeSec: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
  });
});

app.get("/api/daily", (_req, res) => {
  res.json(dailyStore.getBoard(25));
});

app.post("/api/daily/submit", (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (!rateLimiter.allow(`http:${ip}:daily`, 10, 60_000)) {
    return res.status(429).json({ ok: false, error: "Too many submissions, slow down." });
  }
  const parsed = dailySubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: "Invalid lap payload" });
  }
  const result = dailyStore.submit(parsed.data);
  if (!result.ok) {
    return res.status(400).json(result);
  }
  return res.json(result);
});

const httpServer = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: (origin, cb) => cb(null, isOriginAllowed(origin)),
    methods: ["GET", "POST"],
  },
});

io.on("connection", (socket) => {
  const clientIp = socket.handshake.address || socket.id;
  console.log(`[socket] connected: ${socket.id}`);

  socket.on("room:create", (raw, cb) => {
    if (!rateLimiter.allow(`ip:${clientIp}:create`, 6, 60_000)) {
      return cb({ ok: false, error: "Too many rooms created. Please wait a minute." });
    }
    const parsed = createRoomSchema.safeParse(raw);
    if (!parsed.success) return cb({ ok: false, error: "Invalid display name" });

    const { room, reconnectToken } = roomManager.createRoom(
      parsed.data.displayName,
      parsed.data.playerId,
      socket.id
    );
    socket.join(room.code);
    io.to(room.code).emit("room:state", room);
    cb({ ok: true, room, reconnectToken, restoreState: null });
  });

  socket.on("room:join", (raw, cb) => {
    if (!rateLimiter.allow(`ip:${clientIp}:join`, 20, 60_000)) {
      return cb({ ok: false, error: "Too many join attempts. Please wait." });
    }
    const parsed = joinRoomSchema.safeParse(raw);
    if (!parsed.success) return cb({ ok: false, error: "Invalid room code or name" });

    const res = roomManager.joinRoom(
      parsed.data.code,
      parsed.data.displayName,
      parsed.data.playerId,
      socket.id,
      parsed.data.reconnectToken
    );
    if (!res.ok) return cb(res);

    socket.join(res.room.code);
    io.to(res.room.code).emit("room:state", res.room);
    if (res.reconnected) {
      socket.to(res.room.code).emit("room:notice", {
        level: "info",
        message: `${parsed.data.displayName} reconnected!`,
      });
    }
    cb({
      ok: true,
      room: res.room,
      reconnectToken: res.reconnectToken,
      restoreState: res.restoreState,
    });
  });

  socket.on("room:updateSettings", (raw, cb) => {
    if (!rateLimiter.allow(`${socket.id}:lobby`, 25, 10_000)) {
      return cb?.({ ok: false, error: "Slow down" });
    }
    const parsed = updateSettingsSchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid race settings" });

    const res = roomManager.updateSettings(
      socket.id,
      parsed.data.code,
      parsed.data.playerId,
      parsed.data.settings
    );
    if (!res.ok) return cb?.(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb?.({ ok: true });
  });

  socket.on("room:setColor", (raw, cb) => {
    if (!rateLimiter.allow(`${socket.id}:lobby`, 25, 10_000)) {
      return cb?.({ ok: false, error: "Slow down" });
    }
    const parsed = setColorSchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid color" });

    const res = roomManager.setPlayerColor(
      socket.id,
      parsed.data.code,
      parsed.data.playerId,
      parsed.data.color
    );
    if (!res.ok) return cb?.(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb?.({ ok: true });
  });

  socket.on("room:setReady", (raw, cb) => {
    if (!rateLimiter.allow(`${socket.id}:lobby`, 25, 10_000)) {
      return cb?.({ ok: false, error: "Slow down" });
    }
    const parsed = setReadySchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid payload" });

    const res = roomManager.setPlayerReady(
      socket.id,
      parsed.data.code,
      parsed.data.playerId,
      parsed.data.ready
    );
    if (!res.ok) return cb?.(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb?.({ ok: true });
  });

  socket.on("room:start", (raw, cb) => {
    if (!rateLimiter.allow(`${socket.id}:start`, 4, 10_000)) {
      return cb({ ok: false, error: "Please wait before restarting" });
    }
    const parsed = roomActionSchema.safeParse(raw);
    if (!parsed.success) return cb({ ok: false, error: "Invalid payload" });

    const res = roomManager.startRace(
      socket.id,
      parsed.data.code,
      parsed.data.playerId,
      (startedRoom) => {
        io.to(startedRoom.code).emit("room:state", startedRoom);
      }
    );
    if (!res.ok) return cb(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb({ ok: true });
  });

  socket.on("race:ready", (raw) => {
    const parsed = roomActionSchema.safeParse(raw);
    if (!parsed.success) return;
    const res = roomManager.markPlayerSceneReady(
      socket.id,
      parsed.data.code,
      parsed.data.playerId
    );
    if (!res.ok) return;
    io.to(res.room.code).emit("room:state", res.room);
  });

  socket.on("room:returnLobby", (raw, cb) => {
    const parsed = roomActionSchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid payload" });

    const res = roomManager.returnToLobby(socket.id, parsed.data.code, parsed.data.playerId);
    if (!res.ok) return cb?.(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb?.({ ok: true });
  });

  socket.on("race:update", (rawSnap) => {
    if (!rateLimiter.allow(`${socket.id}:race`, 30, 1000)) return;
    const ctx = roomManager.getSocketContext(socket.id);
    if (!ctx || ctx.internal.state.status !== "RACING") return;

    const parsed = carSnapshotSchema.safeParse(rawSnap);
    if (!parsed.success) return;

    const prev = ctx.internal.lastSnapshotByPlayer.get(ctx.player.id);
    const verifiedPits = roomManager.getVerifiedPitStops(ctx.code, ctx.player.id);
    const checked = validateCarSnapshot(prev, parsed.data, verifiedPits);
    if (!checked.valid) return;

    ctx.internal.lastSnapshotByPlayer.set(ctx.player.id, {
      snap: checked.sanitized,
      at: Date.now(),
    });

    socket.to(ctx.code).emit("race:carState", {
      ...checked.sanitized,
      playerId: ctx.player.id,
      displayName: ctx.player.displayName,
      color: ctx.player.color,
    });
  });

  socket.on("race:aiUpdate", (rawAiCars) => {
    if (!rateLimiter.allow(`${socket.id}:ai`, 30, 1000)) return;
    const ctx = roomManager.getSocketContext(socket.id);
    if (!ctx || ctx.internal.state.status !== "RACING") return;
    if (ctx.internal.state.hostId !== ctx.player.id) return;

    const parsed = aiUpdateSchema.safeParse(rawAiCars);
    if (!parsed.success) return;

    socket.to(ctx.code).emit("race:aiState", parsed.data);
  });

  socket.on("race:hit", (rawHit) => {
    if (!rateLimiter.allow(`${socket.id}:hit`, 8, 1000)) return;
    const ctx = roomManager.getSocketContext(socket.id);
    if (!ctx || ctx.internal.state.status !== "RACING") return;

    const parsed = carHitSchema.safeParse(rawHit);
    if (!parsed.success) return;

    const targetSocketId = roomManager.getPlayerSocketId(ctx.code, parsed.data.targetPlayerId);
    if (!targetSocketId || targetSocketId === socket.id) return;

    const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
    io.to(targetSocketId).emit("race:gotHit", {
      targetPlayerId: parsed.data.targetPlayerId,
      attackerName: ctx.player.displayName,
      pushVx: clamp(parsed.data.pushVx, 340),
      pushVy: clamp(parsed.data.pushVy, 340),
      spinKick: clamp(parsed.data.spinKick, 7.5),
      impactSpeed: Math.max(0, Math.min(350, parsed.data.impactSpeed)),
    });
  });

  socket.on("race:lapComplete", (rawReport, cb) => {
    if (!rateLimiter.allow(`${socket.id}:lap`, 3, 10_000)) {
      return cb?.({ ok: false, error: "Rate limited" });
    }
    const parsed = lapCompleteSchema.safeParse(rawReport);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid lap report" });
    cb?.(roomManager.recordLapComplete(socket.id, parsed.data));
  });

  socket.on("race:pitComplete", (rawReport, cb) => {
    if (!rateLimiter.allow(`${socket.id}:pit`, 2, 10_000)) {
      return cb?.({ ok: false, error: "Rate limited" });
    }
    const parsed = pitCompleteSchema.safeParse(rawReport);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid pit report" });
    cb?.(roomManager.recordPitComplete(socket.id, parsed.data));
  });

  socket.on("disconnect", () => {
    rateLimiter.clear(socket.id);
    const dropped = roomManager.handleDisconnect(socket.id, (code, room, name) => {
      if (room) {
        io.to(code).emit("room:state", room);
        io.to(code).emit("room:notice", {
          level: "warn",
          message: `${name} left the paddock.`,
        });
      }
    });
    if (dropped) {
      const holdSec = Math.round(NETWORK.RECONNECT_WINDOW_MS / 1000);
      io.to(dropped.code).emit("room:state", dropped.room);
      io.to(dropped.code).emit("room:notice", {
        level: "warn",
        message: `${dropped.playerName} disconnected — holding seat for ${holdSec}s...`,
      });
    }
  });
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`APEX PITWALL Multiplayer Server listening on http://0.0.0.0:${PORT}`);
  console.log(`Allowed WEB_ORIGIN: ${ALLOWED_ORIGINS.join(", ")}`);
});