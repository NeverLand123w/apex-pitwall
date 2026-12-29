// apps/web/src/app/room/[code]/page.tsx
"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Saira_Semi_Condensed } from "next/font/google";
import {
  RACE_DEFAULTS,
  type AiDifficultyTier,
  type CarHitPayload,
  type CarNetSnapshot,
  type CircuitId,
  type GraphicsPreset,
  type LapCompleteReport,
  type PitCompleteReport,
  type RaceLobbySettings,
  type RaceRoomState,
  type RemoteCarBroadcast,
} from "@apex/shared";
import { TRACK_LIST } from "@/engine/tracks/circuits";
import { getSavedGraphicsPreset, saveGraphicsPreset } from "@/engine/graphicsConfig";
import {
  getReconnectToken,
  getSocket,
  getStoredDisplayName,
  getTabPlayerId,
  setReconnectToken,
} from "@/lib/socket";
import { trackFunnel } from "@/lib/analytics";
import { CircuitOutline } from "@/components/CircuitOutline";
import { GrandPrixRace, type RemoteRacerState } from "@/components/GrandPrixRace";

const displayFont = Saira_Semi_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const TEAM_COLORS = [
  { hex: "#dc2626", name: "Crimson" },
  { hex: "#2563eb", name: "Cobalt" },
  { hex: "#14b8a6", name: "Teal" },
  { hex: "#f97316", name: "Papaya" },
  { hex: "#10b981", name: "Emerald" },
  { hex: "#eab308", name: "Solar" },
  { hex: "#a855f7", name: "Violet" },
  { hex: "#ec4899", name: "Magenta" },
];

interface LockedRaceSession {
  raceSeed: number;
  lightsOutAtLocal: number | null;
  trackId: CircuitId;
  totalLaps: number;
  mandatoryPitStops: number;
  hostAiCount: number;
  aiDifficulty: AiDifficultyTier;
  playerName: string;
  playerColor: string;
  gridSlot: number;
}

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

  const [playerId, setPlayerId] = useState<string>("");
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>("MEDIUM");
  const [room, setRoom] = useState<RaceRoomState | null>(null);
  const [lockedRace, setLockedRace] = useState<LockedRaceSession | null>(null);
  const [restoreState, setRestoreState] = useState<CarNetSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const remoteFriendsRef = useRef<Map<string, RemoteRacerState>>(new Map());
  const syncedAiRef = useRef<RemoteRacerState[]>([]);
  const gotHitHandlerRef = useRef<((hit: CarHitPayload) => void) | null>(null);
  const dirtyRef = useRef(false);
  const [remoteRacers, setRemoteRacers] = useState<RemoteRacerState[]>([]);

  useEffect(() => {
    setPlayerId(getTabPlayerId());
    setGraphicsPreset(getSavedGraphicsPreset());
  }, []);

  // Freeze race parameters ONCE per raceSeed so mid-race room:state updates never restart or pause the race!
  useEffect(() => {
    if (!room || !playerId) return;
    if (room.status === "LOBBY") {
      setLockedRace(null);
      return;
    }

    const me = room.players.find((p) => p.id === playerId);
    if (!me) return;

    const seed = room.raceSeed ?? 1;
    setLockedRace((prev) => {
      if (prev && prev.raceSeed === seed) return prev;
      const serverNow = room.serverTime ?? Date.now();
      const remainMs = room.lightsOutAt ? Math.max(0, room.lightsOutAt - serverNow) : 0;
      return {
        raceSeed: seed,
        lightsOutAtLocal: room.lightsOutAt ? Date.now() + remainMs : null,
        trackId: room.settings.trackId,
        totalLaps: room.settings.totalLaps,
        mandatoryPitStops: room.settings.mandatoryPitStops,
        hostAiCount: room.effectiveAiCount,
        aiDifficulty: room.settings.aiDifficulty,
        playerName: me.displayName,
        playerColor: me.color,
        gridSlot: me.gridSlot,
      };
    });
  }, [room, playerId]);

  useEffect(() => {
    if (!playerId) return;

    trackFunnel("lobby_entered", { roomCode });
    const socket = getSocket();
    const displayName = getStoredDisplayName() || "Racer";

    const handleRoomState = (next: RaceRoomState) => {
      if (next.status === "LOBBY") {
        remoteFriendsRef.current.clear();
        syncedAiRef.current = [];
        setRemoteRacers([]);
        setRestoreState(null);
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

    const joinNow = () => {
      socket.emit(
        "room:join",
        {
          code: roomCode,
          displayName,
          playerId,
          reconnectToken: getReconnectToken(roomCode),
        },
        (res) => {
          if (!res.ok) setError(res.error);
          else {
            setReconnectToken(res.room.code, res.reconnectToken);
            if (res.restoreState) setRestoreState(res.restoreState);
            setRoom(res.room);
            setError(null);
          }
        }
      );
    };

    socket.on("room:state", handleRoomState);
    socket.on("race:carState", handleCarState);
    socket.on("race:aiState", handleAiState);
    socket.on("race:gotHit", handleGotHit);
    socket.on("room:notice", handleNotice);
    socket.on("connect", joinNow);

    const flushTimer = setInterval(() => {
      if (dirtyRef.current) {
        dirtyRef.current = false;
        setRemoteRacers([...remoteFriendsRef.current.values(), ...syncedAiRef.current]);
      }
    }, 50);

    if (socket.connected) joinNow();

    return () => {
      clearInterval(flushTimer);
      socket.off("room:state", handleRoomState);
      socket.off("race:carState", handleCarState);
      socket.off("race:aiState", handleAiState);
      socket.off("race:gotHit", handleGotHit);
      socket.off("room:notice", handleNotice);
      socket.off("connect", joinNow);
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

  const handleLapComplete = useCallback((report: LapCompleteReport) => {
    getSocket().emit("race:lapComplete", report);
  }, []);

  const handlePitComplete = useCallback((report: PitCompleteReport) => {
    getSocket().emit("race:pitComplete", report);
  }, []);

  const handleRegisterGotHit = useCallback((fn: (hit: CarHitPayload) => void) => {
    gotHitHandlerRef.current = fn;
  }, []);

  const updateSettings = (partial: Partial<RaceLobbySettings>) => {
    if (!playerId) return;
    getSocket().emit("room:updateSettings", { code: roomCode, playerId, settings: partial });
  };

  const handlePickColor = (color: string) => {
    if (!playerId) return;
    getSocket().emit("room:setColor", { code: roomCode, playerId, color });
  };

  const handleToggleReady = () => {
    if (!playerId) return;
    const me = room?.players.find((p) => p.id === playerId);
    if (!me) return;
    getSocket().emit("room:setReady", { code: roomCode, playerId, ready: !me.ready });
  };

  const handleStartRace = () => {
    if (!playerId) return;
    remoteFriendsRef.current.clear();
    syncedAiRef.current = [];
    setRemoteRacers([]);
    setRestoreState(null);
    getSocket().emit("room:start", { code: roomCode, playerId }, (res) => {
      if (!res.ok) setError(res.error);
    });
  };

  const handleReturnLobby = useCallback(() => {
    if (!playerId) return;
    getSocket().emit("room:returnLobby", { code: roomCode, playerId });
  }, [roomCode, playerId]);

  const handleCopyInvite = async () => {
    await navigator.clipboard.writeText(`${window.location.origin}/join/${roomCode}`);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2200);
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(roomCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const isHost = useMemo(() => Boolean(room && playerId && room.hostId === playerId), [room, playerId]);

  if (error && !room) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#08090d] p-6 text-zinc-100">
        <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#11141c] p-6 text-center shadow-2xl">
          <div className="font-mono text-xs font-bold uppercase text-red-400">
            Could Not Join Room
          </div>
          <p className="mt-2 text-sm text-zinc-200">{error}</p>
          <Link
            href="/"
            className="mt-5 block w-full rounded-xl bg-red-600 py-2.5 font-mono text-xs font-black uppercase tracking-wider text-white hover:bg-red-500"
          >
            Back to Home
          </Link>
        </div>
      </main>
    );
  }

  if (!room || !playerId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#08090d] font-mono text-sm text-zinc-400">
        Connecting to Paddock {roomCode}...
      </main>
    );
  }

  const me = room.players.find((p) => p.id === playerId);
  const totalGridCars = room.players.length + room.effectiveAiCount;
  const readyCount = room.players.filter((p) => p.ready || p.id === room.hostId).length;

  if (room.status === "RACING" && lockedRace) {
    return (
      <div className="relative">
        <GrandPrixRace
          key={lockedRace.raceSeed}
          isMultiplayer
          raceSeed={lockedRace.raceSeed}
          syncedLightsOutAt={lockedRace.lightsOutAtLocal}
          restoreState={restoreState}
          trackId={lockedRace.trackId}
          totalLaps={lockedRace.totalLaps}
          mandatoryPitStops={lockedRace.mandatoryPitStops}
          aiCount={isHost ? lockedRace.hostAiCount : 0}
          aiDifficulty={lockedRace.aiDifficulty}
          playerName={lockedRace.playerName}
          playerColor={lockedRace.playerColor}
          gridSlot={lockedRace.gridSlot}
          remoteRacers={remoteRacers}
          onLocalStateEmit={handleEmitLocalCar}
          onHostAiEmit={isHost ? handleEmitHostAi : undefined}
          onHitRemoteCar={handleHitRemoteCar}
          onRegisterGotHitHandler={handleRegisterGotHit}
          onLapComplete={handleLapComplete}
          onPitComplete={handlePitComplete}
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
    <div
      className="min-h-screen bg-[#08090d] text-zinc-100"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 80% 0%, rgba(14, 165, 233, 0.14), transparent 50%), linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 56px 56px, 56px 56px",
      }}
    >
      <header className="border-b border-white/10 bg-[#0b0d13]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-3">
              <div className="h-8 w-1.5 -skew-x-12 bg-sky-500" />
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-sky-400">
                  Private Race Lobby
                </p>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    title="Click to copy 4-letter code"
                    className="font-mono text-3xl font-black tracking-widest text-amber-400 transition hover:text-amber-300"
                  >
                    {room.code}
                  </button>
                  {copiedCode && (
                    <span className="font-mono text-[10px] font-bold text-emerald-400">
                      CODE COPIED
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyInvite}
              className={`rounded-xl px-4 py-2.5 font-mono text-xs font-black uppercase tracking-wider transition ${copiedLink
                  ? "border border-emerald-400 bg-emerald-500/20 text-emerald-300"
                  : "bg-sky-500 text-zinc-950 shadow-lg shadow-sky-500/20 hover:bg-sky-400"
                }`}
            >
              {copiedLink ? "✓ Invite Link Copied — Send to Friends!" : "Copy Invite Link"}
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1 font-mono text-[11px] sm:flex">
              {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setGraphicsPreset(preset);
                    saveGraphicsPreset(preset);
                  }}
                  className={`rounded px-2 py-1 font-bold ${graphicsPreset === preset
                      ? "bg-zinc-200 text-zinc-950"
                      : "text-zinc-400 hover:text-white"
                    }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <Link
              href="/"
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 font-mono text-xs font-bold text-zinc-400 transition hover:border-zinc-600 hover:text-white"
            >
              Leave
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-6">
        {notice && (
          <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 font-mono text-xs text-amber-300">
            {notice}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          <section className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#11141c]/90 p-5 shadow-xl lg:col-span-4">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Starting Grid ({totalGridCars} Cars)
                </h2>
                <span className="font-mono text-[11px] text-emerald-400">
                  {readyCount}/{room.players.length} Ready
                </span>
              </div>

              <div className="mt-3 space-y-2">
                {room.players.map((p, idx) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 font-mono text-xs ${p.id === playerId
                        ? "border-sky-500/40 bg-sky-500/10"
                        : "border-zinc-800 bg-zinc-950"
                      }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-5 text-zinc-500">P{idx + 1}</span>
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-white/40"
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
                      className={`text-[10px] font-bold ${!p.connected
                          ? "text-red-400"
                          : p.ready || p.id === room.hostId
                            ? "text-emerald-400"
                            : "text-zinc-500"
                        }`}
                    >
                      {!p.connected
                        ? "RECONNECTING"
                        : p.ready || p.id === room.hostId
                          ? "READY"
                          : "WAITING"}
                    </span>
                  </div>
                ))}

                {room.effectiveAiCount > 0 && (
                  <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-3.5 py-2.5 font-mono text-[11px] text-zinc-400">
                    + <strong className="text-emerald-400">{room.effectiveAiCount} AI Rivals</strong>{" "}
                    will backfill the remaining grid slots ({room.settings.aiDifficulty} pace)
                  </div>
                )}
              </div>

              <div className="mt-5 border-t border-white/10 pt-4">
                <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Pick Your Car Color
                </div>
                <div className="mt-2.5 grid grid-cols-4 gap-2">
                  {TEAM_COLORS.map((c) => {
                    const active = me?.color === c.hex;
                    return (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => handlePickColor(c.hex)}
                        className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 font-mono text-[10px] transition ${active
                            ? "border-white bg-zinc-800 font-bold text-white"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600"
                          }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: c.hex }}
                        />
                        <span className="truncate">{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {!isHost && (
              <button
                type="button"
                onClick={handleToggleReady}
                className={`mt-5 w-full rounded-xl py-3.5 font-mono text-xs font-black uppercase tracking-wider transition ${me?.ready
                    ? "border border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                  }`}
              >
                {me?.ready ? "✓ READY — WAITING FOR HOST" : "CLICK TO READY UP"}
              </button>
            )}
          </section>

          <section className="flex flex-col justify-between space-y-5 rounded-2xl border border-white/10 bg-[#11141c]/90 p-5 shadow-xl lg:col-span-8">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Circuit &amp; Sprint Settings
                </h2>
                <span className="font-mono text-[11px] text-zinc-500">
                  {isHost ? "You are the Host" : "Host configures the race"}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {TRACK_LIST.map((t) => {
                  const selected = room.settings.trackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => updateSettings({ trackId: t.id as CircuitId })}
                      className={`rounded-xl border-2 p-3 text-left transition ${selected
                          ? "border-red-500 bg-red-600/15"
                          : "border-zinc-800 bg-zinc-950/90 hover:border-zinc-700"
                        } disabled:cursor-default`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase">
                        <span className="text-zinc-400">{t.shortLabel}</span>
                        <span
                          className={
                            t.difficulty === "Extreme"
                              ? "text-red-400"
                              : t.difficulty === "Hard"
                                ? "text-amber-400"
                                : "text-emerald-400"
                          }
                        >
                          {t.difficulty}
                        </span>
                      </div>
                      <div className={`${displayFont.className} mt-0.5 text-lg font-bold text-white`}>
                        {t.name}
                      </div>
                      <div className="mt-2 rounded-lg bg-zinc-900/70 px-2 py-1.5">
                        <CircuitOutline
                          trackId={t.id}
                          accent={selected ? "#ef4444" : "#71717a"}
                          animated={selected}
                          className="h-16 w-full"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                    Race Laps
                  </div>
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5 font-mono">
                    {RACE_DEFAULTS.SPRINT_LAP_OPTIONS.map((laps) => (
                      <button
                        key={laps}
                        type="button"
                        disabled={!isHost}
                        onClick={() => updateSettings({ totalLaps: laps })}
                        className={`rounded-lg py-2 text-xs font-bold transition ${room.settings.totalLaps === laps
                            ? "bg-red-600 text-white"
                            : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                          }`}
                      >
                        {laps}L
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                    Mandatory Pit Stops
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono">
                    {[0, 1, 2].map((stops) => (
                      <button
                        key={stops}
                        type="button"
                        disabled={!isHost}
                        onClick={() => updateSettings({ mandatoryPitStops: stops })}
                        className={`rounded-lg py-2 text-xs font-bold transition ${room.settings.mandatoryPitStops === stops
                            ? "bg-amber-400 text-zinc-950"
                            : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                          }`}
                      >
                        {stops === 0 ? "OFF" : `${stops}x`}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase text-zinc-400">
                    <span>AI Grid Backfill</span>
                    <button
                      type="button"
                      disabled={!isHost}
                      onClick={() => updateSettings({ autoBackfill: !room.settings.autoBackfill })}
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${room.settings.autoBackfill
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-zinc-800 text-zinc-400"
                        }`}
                    >
                      {room.settings.autoBackfill ? "AUTO-FILL TO 10" : "MANUAL"}
                    </button>
                  </div>
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5 font-mono">
                    {[0, 4, 6, 8].map((ai) => (
                      <button
                        key={ai}
                        type="button"
                        disabled={!isHost || room.settings.autoBackfill}
                        onClick={() => updateSettings({ aiCount: ai })}
                        className={`rounded-lg py-2 text-xs font-bold disabled:opacity-40 ${!room.settings.autoBackfill && room.settings.aiCount === ai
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
                  <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                    AI Pace
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 font-mono">
                    {(["CLUB", "PRO", "ACE"] as AiDifficultyTier[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        disabled={!isHost}
                        onClick={() => updateSettings({ aiDifficulty: d })}
                        className={`rounded-lg py-2 text-xs font-bold ${room.settings.aiDifficulty === d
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
            </div>

            {isHost ? (
              <button
                type="button"
                onClick={handleStartRace}
                className="w-full rounded-xl bg-red-600 py-4 font-mono text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
              >
                LAUNCH GRAND PRIX ({totalGridCars} CARS ON GRID) →
              </button>
            ) : (
              <div className="rounded-xl border border-white/10 bg-zinc-950 py-4 text-center font-mono text-xs text-zinc-300">
                Waiting for host to start the {room.settings.totalLaps}-lap race...
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}