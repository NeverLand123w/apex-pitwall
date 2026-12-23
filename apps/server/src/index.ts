import http from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@apex/shared";
import { RoomManager } from "./roomManager";
import {
  carSnapshotSchema,
  createRoomSchema,
  joinRoomSchema,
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
  .map((s) => s.trim());

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true }));
app.use(express.json());

const roomManager = new RoomManager();
const rateLimiter = new SocketRateLimiter();

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "apex-pitwall-multiplayer",
    activeRooms: roomManager.getRoomCount(),
    uptimeSec: Math.round(process.uptime()),
  });
});

const httpServer = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ["GET", "POST"],
  },
});

io.on("connection", (socket) => {
  console.log(`[socket] connected: ${socket.id}`);

  socket.on("room:create", (raw, cb) => {
    const parsed = createRoomSchema.safeParse(raw);
    if (!parsed.success) return cb({ ok: false, error: "Invalid display name" });
    const room = roomManager.createRoom(parsed.data.displayName, parsed.data.playerId, socket.id);
    socket.join(room.code);
    io.to(room.code).emit("room:state", room);
    cb({ ok: true, room });
  });

  socket.on("room:join", (raw, cb) => {
    const parsed = joinRoomSchema.safeParse(raw);
    if (!parsed.success) return cb({ ok: false, error: "Invalid room code or name" });
    const res = roomManager.joinRoom(
      parsed.data.code,
      parsed.data.displayName,
      parsed.data.playerId,
      socket.id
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
    res.room.serverTime = Date.now();
    cb({ ok: true, room: res.room });
  });

  socket.on("room:updateSettings", (raw, cb) => {
    const parsed = updateSettingsSchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid race settings" });
    const res = roomManager.updateSettings(
      parsed.data.code,
      parsed.data.playerId,
      parsed.data.settings
    );
    if (!res.ok) return cb?.(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb?.({ ok: true });
  });

  socket.on("room:setColor", (raw, cb) => {
    const parsed = setColorSchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid color" });
    const room = roomManager.setPlayerColor(
      parsed.data.code,
      parsed.data.playerId,
      parsed.data.color
    );
    if (!room) return cb?.({ ok: false, error: "Room not found" });
    io.to(room.code).emit("room:state", room);
    cb?.({ ok: true });
  });

  socket.on("room:setReady", (raw, cb) => {
    const parsed = setReadySchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid payload" });
    const room = roomManager.setPlayerReady(
      parsed.data.code,
      parsed.data.playerId,
      parsed.data.ready
    );
    if (!room) return cb?.({ ok: false, error: "Room not found" });
    io.to(room.code).emit("room:state", room);
    cb?.({ ok: true });
  });

  socket.on("room:start", (raw, cb) => {
    const parsed = roomActionSchema.safeParse(raw);
    if (!parsed.success) return cb({ ok: false, error: "Invalid payload" });
    const res = roomManager.startRace(parsed.data.code, parsed.data.playerId);
    if (!res.ok) return cb(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb({ ok: true });
  });

  socket.on("room:returnLobby", (raw, cb) => {
    const parsed = roomActionSchema.safeParse(raw);
    if (!parsed.success) return cb?.({ ok: false, error: "Invalid payload" });
    const res = roomManager.returnToLobby(parsed.data.code, parsed.data.playerId);
    if (!res.ok) return cb?.(res);
    io.to(res.room.code).emit("room:state", res.room);
    cb?.({ ok: true });
  });

  // 20 Hz Head-to-Head Human Racer Broadcast
  socket.on("race:update", (rawSnap) => {
    if (!rateLimiter.allow(`${socket.id}:race`, 30, 1000)) return;
    const ctx = roomManager.getSocketContext(socket.id);
    if (!ctx || ctx.internal.state.status !== "RACING") return;

    const parsed = carSnapshotSchema.safeParse(rawSnap);
    if (!parsed.success) return;

    const prev = ctx.internal.lastSnapshotByPlayer.get(ctx.player.id);
    const checked = validateCarSnapshot(prev, parsed.data);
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

  // 20 Hz Host-Authoritative AI + Safety Car Broadcast -> All Friends
  socket.on("race:aiUpdate", (aiCars) => {
    if (!rateLimiter.allow(`${socket.id}:ai`, 30, 1000)) return;
    const ctx = roomManager.getSocketContext(socket.id);
    if (!ctx || ctx.internal.state.status !== "RACING") return;
    if (ctx.internal.state.hostId !== ctx.player.id) return;
    if (!Array.isArray(aiCars) || aiCars.length > 15) return;

    socket.to(ctx.code).emit("race:aiState", aiCars);
  });

  // Two-Way Multiplayer Car-to-Car Collision Impulse (server-clamped)
  socket.on("race:hit", (rawHit) => {
    if (!rateLimiter.allow(`${socket.id}:hit`, 10, 1000)) return;
    const ctx = roomManager.getSocketContext(socket.id);
    if (!ctx || ctx.internal.state.status !== "RACING") return;
    if (!rawHit || typeof rawHit.targetPlayerId !== "string") return;

    const targetSocketId = roomManager.getPlayerSocketId(ctx.code, rawHit.targetPlayerId);
    if (!targetSocketId) return;

    const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, Number(v) || 0));
    io.to(targetSocketId).emit("race:gotHit", {
      targetPlayerId: rawHit.targetPlayerId,
      attackerName: ctx.player.displayName,
      pushVx: clamp(rawHit.pushVx, 340),
      pushVy: clamp(rawHit.pushVy, 340),
      spinKick: clamp(rawHit.spinKick, 7.5),
      impactSpeed: Math.max(0, Math.min(350, Number(rawHit.impactSpeed) || 0)),
    });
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
      io.to(dropped.code).emit("room:state", dropped.room);
      io.to(dropped.code).emit("room:notice", {
        level: "warn",
        message: `${dropped.playerName} disconnected — holding seat for 30s...`,
      });
    }
  });
});

httpServer.listen(PORT, () => {
  console.log(`APEX PITWALL Multiplayer Server listening on http://localhost:${PORT}`);
});