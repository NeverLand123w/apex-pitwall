"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type {
  AiDifficultyTier,
  CarHitPayload,
  CarNetSnapshot,
  CircuitId,
  RaceLobbySettings,
  RaceRoomState,
  RemoteCarBroadcast,
} from "@apex/shared";
import { TRACK_LIST } from "@/engine/tracks/circuits";
import {
  getSocket,
  getStoredDisplayName,
  getTabPlayerId,
} from "@/lib/socket";
import { GrandPrixRace, type RemoteRacerState } from "@/components/GrandPrixRace";

const TEAM_COLORS = [
  "#dc2626",
  "#2563eb",
  "#14b8a6",
  "#f97316",
  "#10b981",
  "#eab308",
  "#a855f7",
  "#ec4899",
];

function toRemoteRacer(car: RemoteCarBroadcast): RemoteRacerState {
  return {
    id: car.playerId,
    name: car.displayName,
    color: car.color,
    x: car.x,
    y: car.y,
    angle: car.angle,
    speed: car.speed,
    steerAngle: car.steerAngle,
    braking: car.braking,
    lap: car.lap,
    progressScore: car.progressScore,
    pitStopsDone: car.pitStopsDone,
    inPit: car.inPit,
    finished: car.finished,
    totalRaceMs: car.totalRaceMs,
  };
}

export default function MultiplayerRoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const roomCode = code.toUpperCase();
  const playerId = getTabPlayerId();

  const [room, setRoom] = useState<RaceRoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const remoteFriendsRef = useRef<Map<string, RemoteRacerState>>(new Map());
  const syncedAiRef = useRef<RemoteRacerState[]>([]);
  const gotHitHandlerRef = useRef<((hit: CarHitPayload) => void) | null>(null);
  const dirtyRef = useRef(false);
  const [remoteRacers, setRemoteRacers] = useState<RemoteRacerState[]>([]);

  useEffect(() => {
    const socket = getSocket();
    const displayName = getStoredDisplayName() || "Racer";

    const handleRoomState = (next: RaceRoomState) => {
      if (next.status === "LOBBY") {
        remoteFriendsRef.current.clear();
        syncedAiRef.current = [];
        setRemoteRacers([]);
      }
      setRoom(next);
    };

    const handleCarState = (car: RemoteCarBroadcast) => {
      if (car.playerId === playerId) return;
      remoteFriendsRef.current.set(car.playerId, toRemoteRacer(car));
      dirtyRef.current = true;
    };

    const handleAiState = (aiCars: RemoteCarBroadcast[]) => {
      syncedAiRef.current = aiCars.map(toRemoteRacer);
      dirtyRef.current = true;
    };

    const handleGotHit = (hit: CarHitPayload) => {
      gotHitHandlerRef.current?.(hit);
    };

    const handleNotice = (n: { level: "info" | "warn"; message: string }) => {
      setNotice(n.message);
      setTimeout(() => setNotice(null), 4500);
    };

    socket.on("room:state", handleRoomState);
    socket.on("race:carState", handleCarState);
    socket.on("race:aiState", handleAiState);
    socket.on("race:gotHit", handleGotHit);
    socket.on("room:notice", handleNotice);

    const flushTimer = setInterval(() => {
      if (dirtyRef.current) {
        dirtyRef.current = false;
        setRemoteRacers([...remoteFriendsRef.current.values(), ...syncedAiRef.current]);
      }
    }, 50);

    const joinNow = () => {
      socket.emit("room:join", { code: roomCode, displayName, playerId }, (res) => {
        if (!res.ok) setError(res.error);
        else {
          setRoom(res.room);
          setError(null);
        }
      });
    };

    if (socket.connected) joinNow();
    else socket.once("connect", joinNow);

    return () => {
      clearInterval(flushTimer);
      socket.off("room:state", handleRoomState);
      socket.off("race:carState", handleCarState);
      socket.off("race:aiState", handleAiState);
      socket.off("race:gotHit", handleGotHit);
      socket.off("room:notice", handleNotice);
    };
  }, [roomCode, playerId]);

  const handleEmitLocalCar = useCallback((snap: CarNetSnapshot) => {
    getSocket().emit("race:update", snap);
  }, []);

  const handleEmitHostAi = useCallback((aiCars: RemoteCarBroadcast[]) => {
    getSocket().emit("race:aiUpdate", aiCars);
  }, []);

  const handleHitRemoteCar = useCallback((hit: CarHitPayload) => {
    getSocket().emit("race:hit", hit);
  }, []);

  const handleRegisterGotHit = useCallback((fn: (hit: CarHitPayload) => void) => {
    gotHitHandlerRef.current = fn;
  }, []);

  const updateSettings = (partial: Partial<RaceLobbySettings>) => {
    getSocket().emit("room:updateSettings", { code: roomCode, playerId, settings: partial });
  };

  const handlePickColor = (color: string) => {
    getSocket().emit("room:setColor", { code: roomCode, playerId, color });
  };

  const handleToggleReady = () => {
    const me = room?.players.find((p) => p.id === playerId);
    if (!me) return;
    getSocket().emit("room:setReady", { code: roomCode, playerId, ready: !me.ready });
  };

  const handleStartRace = () => {
    remoteFriendsRef.current.clear();
    syncedAiRef.current = [];
    setRemoteRacers([]);
    getSocket().emit("room:start", { code: roomCode, playerId }, (res) => {
      if (!res.ok) setError(res.error);
    });
  };

  const handleReturnLobby = () => {
    getSocket().emit("room:returnLobby", { code: roomCode, playerId });
  };

  const handleCopyInvite = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/join/${roomCode}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Convert server's lightsOutAt using serverTime -> ZERO PC clock-skew desync!
  const localLightsOutAt = useMemo(() => {
    if (room?.status !== "RACING" || !room.lightsOutAt) return null;
    const serverNow = room.serverTime ?? Date.now();
    const remainMs = Math.max(0, room.lightsOutAt - serverNow);
    return Date.now() + remainMs;
  }, [room?.status, room?.lightsOutAt, room?.serverTime]);

  if (error && !room) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 p-6 text-zinc-100">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-center">
          <p className="text-sm text-red-400">{error}</p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-lg bg-zinc-800 px-4 py-2 text-xs font-semibold text-white"
          >
            Back to Main Menu
          </Link>
        </div>
      </main>
    );
  }

  if (!room) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 font-mono text-sm text-zinc-400">
        Connecting to Paddock {roomCode}...
      </main>
    );
  }

  const me = room.players.find((p) => p.id === playerId);
  const isHost = room.hostId === playerId;

  if (room.status === "RACING" && me) {
    return (
      <div className="relative">
        <GrandPrixRace
          isMultiplayer
          raceSeed={room.raceSeed ?? undefined}
          syncedLightsOutAt={localLightsOutAt}
          trackId={room.settings.trackId}
          totalLaps={room.settings.totalLaps}
          mandatoryPitStops={room.settings.mandatoryPitStops}
          aiCount={isHost ? room.settings.aiCount : 0}
          aiDifficulty={room.settings.aiDifficulty}
          playerName={me.displayName}
          playerColor={me.color}
          gridSlot={me.gridSlot}
          remoteRacers={remoteRacers}
          onLocalStateEmit={handleEmitLocalCar}
          onHostAiEmit={isHost ? handleEmitHostAi : undefined}
          onHitRemoteCar={handleHitRemoteCar}
          onRegisterGotHitHandler={handleRegisterGotHit}
          onExitToLobby={isHost ? handleReturnLobby : undefined}
        />
        {notice && (
          <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-amber-500/50 bg-zinc-950/90 px-4 py-2 font-mono text-xs text-amber-300">
            {notice}
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-zinc-950 p-6 text-zinc-100">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-red-500">
              Multiplayer Grand Prix Paddock
            </p>
            <div className="flex items-center gap-3">
              <h1 className="font-mono text-3xl font-black tracking-widest text-amber-400">
                {room.code}
              </h1>
              <button
                onClick={handleCopyInvite}
                className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-bold text-zinc-100 hover:bg-zinc-700"
              >
                {copied ? "Invite Link Copied!" : "Copy Invite Link"}
              </button>
            </div>
          </div>

          <Link
            href="/"
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-400 hover:text-white"
          >
            Leave Paddock
          </Link>
        </header>

        {notice && (
          <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
            {notice}
          </div>
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Starting Grid ({room.players.length} / 8 Friends)
            </h2>

            <div className="mt-3 space-y-2">
              {room.players.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 font-mono text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="text-zinc-500">P{idx + 1}</span>
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-white/30"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="font-bold text-white">
                      {p.displayName}
                      {p.id === room.hostId && (
                        <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] text-amber-300">
                          HOST
                        </span>
                      )}
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-bold ${
                      !p.connected
                        ? "text-red-400"
                        : p.ready
                          ? "text-emerald-400"
                          : "text-zinc-500"
                    }`}
                  >
                    {!p.connected ? "DROPPED" : p.ready ? "READY" : "WAITING"}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-5 border-t border-zinc-800 pt-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                Your Car Livery Color
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {TEAM_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => handlePickColor(c)}
                    className={`h-7 w-7 rounded-full border-2 transition ${
                      me?.color === c
                        ? "scale-110 border-white"
                        : "border-transparent opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {!isHost && (
              <button
                onClick={handleToggleReady}
                className={`mt-5 w-full rounded-xl py-3 text-xs font-black tracking-wider ${
                  me?.ready
                    ? "border border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                }`}
              >
                {me?.ready ? "READY ✓ (CLICK TO UNREADY)" : "CLICK TO READY UP"}
              </button>
            )}
          </section>

          <section className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900 p-5 lg:col-span-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Circuit &amp; FIA Race Rules
              </h2>
              {!isHost && (
                <span className="text-[11px] text-zinc-500">Host controls race settings</span>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {TRACK_LIST.map((t) => {
                const selected = room.settings.trackId === t.id;
                return (
                  <button
                    key={t.id}
                    disabled={!isHost}
                    onClick={() => updateSettings({ trackId: t.id as CircuitId })}
                    className={`rounded-xl border-2 p-3 text-left transition ${
                      selected
                        ? "border-red-500 bg-red-600/15"
                        : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                    } disabled:cursor-default`}
                  >
                    <div className="text-[10px] font-bold uppercase text-zinc-400">
                      {t.difficulty}
                    </div>
                    <div className="mt-0.5 text-sm font-black text-white">{t.name}</div>
                    <div className="mt-1 text-[10px] text-zinc-500">{t.country}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="text-[11px] font-bold uppercase text-zinc-400">Race Laps</div>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5 font-mono">
                  {[5, 10, 15, 20].map((laps) => (
                    <button
                      key={laps}
                      disabled={!isHost}
                      onClick={() => updateSettings({ totalLaps: laps })}
                      className={`rounded-lg py-2 text-xs font-bold ${
                        room.settings.totalLaps === laps
                          ? "bg-red-600 text-white"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      {laps}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase text-zinc-400">
                  Mandatory Pit Stops
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono">
                  {[0, 1, 2].map((stops) => (
                    <button
                      key={stops}
                      disabled={!isHost}
                      onClick={() => updateSettings({ mandatoryPitStops: stops })}
                      className={`rounded-lg py-2 text-xs font-bold ${
                        room.settings.mandatoryPitStops === stops
                          ? "bg-amber-500 text-zinc-950"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      {stops === 0 ? "OFF" : `${stops}x`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase text-zinc-400">
                  AI Opponents Fill
                </div>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5 font-mono">
                  {[0, 4, 6, 8].map((ai) => (
                    <button
                      key={ai}
                      disabled={!isHost}
                      onClick={() => updateSettings({ aiCount: ai })}
                      className={`rounded-lg py-2 text-xs font-bold ${
                        room.settings.aiCount === ai
                          ? "bg-emerald-500 text-zinc-950"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      {ai === 0 ? "PvP" : `+${ai} AI`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-bold uppercase text-zinc-400">AI Pace</div>
                <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono">
                  {(["CLUB", "PRO", "ACE"] as AiDifficultyTier[]).map((d) => (
                    <button
                      key={d}
                      disabled={!isHost}
                      onClick={() => updateSettings({ aiDifficulty: d })}
                      className={`rounded-lg py-2 text-xs font-bold ${
                        room.settings.aiDifficulty === d
                          ? "bg-sky-500 text-zinc-950"
                          : "bg-zinc-950 text-zinc-400"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {isHost ? (
              <button
                onClick={handleStartRace}
                className="w-full rounded-xl bg-red-600 py-4 text-sm font-black tracking-wider text-white hover:bg-red-500"
              >
                LAUNCH GRAND PRIX ({room.players.length + room.settings.aiCount} CARS ON GRID) →
              </button>
            ) : (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950 py-3.5 text-center font-mono text-xs text-zinc-400">
                Waiting for host to launch the Grand Prix...
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}