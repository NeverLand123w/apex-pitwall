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
import { preloadRaceAssets } from "@/engine/assetCache";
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
  weight: ["600", "700", "900"],
});

const TEAM_COLORS = [
  { hex: "#dc2626", name: "Red" },
  { hex: "#2563eb", name: "Blue" },
  { hex: "#14b8a6", name: "Teal" },
  { hex: "#f97316", name: "Orange" },
  { hex: "#10b981", name: "Green" },
  { hex: "#eab308", name: "Yellow" },
  { hex: "#a855f7", name: "Purple" },
  { hex: "#ec4899", name: "Pink" },
];

const focusRing =
  "focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-sky-500";
const startButton = `block w-full -skew-x-6 bg-yellow-300 px-6 py-4 text-center text-3xl font-black uppercase italic text-black shadow-[6px_6px_0_#000] transition hover:bg-yellow-200 active:translate-x-1 active:translate-y-1 active:shadow-none ${focusRing}`;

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
    const preset = getSavedGraphicsPreset();
    setPlayerId(getTabPlayerId());
    setGraphicsPreset(preset);
    // Warm up device RAM cache silently while sitting in the lobby!
    preloadRaceAssets(preset);
  }, []);

  // Freeze race parameters on LOADING/RACING, and ONLY update lightsOutAtLocal once everyone is ready!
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
      const serverNow = room.serverTime ?? Date.now();
      const remainMs = room.lightsOutAt ? Math.max(0, room.lightsOutAt - serverNow) : null;
      const computedLights = remainMs !== null ? Date.now() + remainMs : null;

      if (prev && prev.raceSeed === seed) {
        if (prev.lightsOutAtLocal === null && computedLights !== null) {
          return { ...prev, lightsOutAtLocal: computedLights };
        }
        return prev;
      }

      return {
        raceSeed: seed,
        lightsOutAtLocal: computedLights,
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

  const handleSceneReady = useCallback(() => {
    if (!playerId) return;
    getSocket().emit("race:ready", { code: roomCode, playerId });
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
      <main className="flex min-h-screen flex-col items-center justify-center bg-red-600 p-6 text-black">
        <div className="w-full max-w-sm border-4 border-black bg-white p-6 text-center shadow-[8px_8px_0_#000]">
          <p className="text-xs font-black uppercase tracking-widest text-red-600">
            Could not join room
          </p>
          <p className="mt-2 text-lg font-bold">{error}</p>
          <Link
            href="/"
            className={`mt-5 block w-full -skew-x-6 bg-yellow-300 py-3 font-black uppercase italic text-black shadow-[4px_4px_0_#000] hover:bg-yellow-200 ${displayFont.className} ${focusRing}`}
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  if (!room || !playerId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white text-black">
        <div className={`${displayFont.className} text-3xl font-black uppercase italic`}>
          Connecting to room {roomCode}…
        </div>
      </main>
    );
  }

  const me = room.players.find((p) => p.id === playerId);
  const totalGridCars = room.players.length + room.effectiveAiCount;
  const activeTrackIdx = Math.max(
    0,
    TRACK_LIST.findIndex((t) => t.id === room.settings.trackId)
  );
  const activeTrack = TRACK_LIST[activeTrackIdx] ?? TRACK_LIST[0];

  const cycleTrack = (delta: number) => {
    if (!isHost) return;
    const nextIdx = (activeTrackIdx + delta + TRACK_LIST.length) % TRACK_LIST.length;
    updateSettings({ trackId: TRACK_LIST[nextIdx].id as CircuitId });
  };

  if ((room.status === "LOADING" || room.status === "RACING") && lockedRace) {
    const waitingPlayers = room.status === "LOADING";
    const readyCount = room.readyPlayerIds?.length ?? 0;
    const totalHumans = room.players.filter((p) => p.connected).length;

    return (
      <div className="relative">
        <GrandPrixRace
          key={lockedRace.raceSeed}
          isMultiplayer
          waitForAllPlayersReady={waitingPlayers}
          loadingStatusText={
            waitingPlayers
              ? `Waiting for drivers (${readyCount}/${totalHumans} ready)`
              : undefined
          }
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
          onSceneReady={handleSceneReady}
          onLocalStateEmit={handleEmitLocalCar}
          onHostAiEmit={isHost ? handleEmitHostAi : undefined}
          onHitRemoteCar={handleHitRemoteCar}
          onRegisterGotHitHandler={handleRegisterGotHit}
          onLapComplete={handleLapComplete}
          onPitComplete={handlePitComplete}
          onExitToLobby={isHost ? handleReturnLobby : undefined}
        />
        {notice && (
          <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 border-2 border-black bg-yellow-300 px-4 py-1.5 text-xs font-black uppercase text-black shadow-[4px_4px_0_#000]">
            {notice}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-black lg:grid lg:grid-cols-[minmax(22rem,2fr)_3fr]">
      <main className="flex flex-col gap-5 px-5 py-6 sm:px-10">
        <header className="flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-red-600">
              Private race room
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                title="Copy 4-letter code"
                className={`${displayFont.className} text-5xl font-black uppercase italic leading-none text-black hover:text-red-600 ${focusRing}`}
              >
                {room.code}
              </button>
              {copiedCode && (
                <span className="bg-black px-2 py-0.5 text-[10px] font-black uppercase text-yellow-300">
                  Copied
                </span>
              )}
            </div>
          </div>

          <Link
            href="/"
            className={`border-2 border-black bg-white px-3.5 py-2 text-xs font-black uppercase hover:bg-black hover:text-white ${focusRing}`}
          >
            Leave
          </Link>
        </header>

        <button
          type="button"
          onClick={handleCopyInvite}
          className={`w-full border-2 border-black py-3 text-sm font-black uppercase shadow-[4px_4px_0_#000] transition active:translate-x-0.5 active:translate-y-0.5 active:shadow-none ${focusRing} ${copiedLink ? "bg-black text-yellow-300" : "bg-white text-black hover:bg-neutral-100"
            }`}
        >
          {copiedLink ? "✓ Invite link copied — send to friends!" : "Copy invite link for friends"}
        </button>

        {notice && (
          <p role="status" className="border-l-4 border-red-600 bg-neutral-100 px-3 py-2 text-xs font-bold">
            {notice}
          </p>
        )}

        <div>
          <p className="mb-1.5 text-sm font-bold">
            Players ({room.players.length}/8) • {totalGridCars} total cars
          </p>
          <div className="space-y-1.5">
            {room.players.map((p, idx) => (
              <div
                key={p.id}
                className={`flex items-center justify-between border-2 border-black px-3 py-2 text-sm font-bold ${p.id === playerId ? "bg-black text-white" : "bg-white text-black"
                  }`}
              >
                <span className="flex items-center gap-2">
                  <span className="opacity-60">P{idx + 1}</span>
                  <span
                    className="h-3.5 w-3.5 border border-current"
                    style={{ backgroundColor: p.color }}
                  />
                  <span>
                    {p.displayName}
                    {p.id === room.hostId && (
                      <span className="ml-1.5 bg-yellow-300 px-1.5 py-0.5 text-[10px] font-black uppercase text-black">
                        Host
                      </span>
                    )}
                  </span>
                </span>
                <span
                  className={`text-xs font-black uppercase ${!p.connected
                      ? "text-red-500"
                      : p.ready || p.id === room.hostId
                        ? "text-emerald-500"
                        : "opacity-50"
                    }`}
                >
                  {!p.connected ? "Rejoining" : p.ready || p.id === room.hostId ? "Ready" : "Waiting"}
                </span>
              </div>
            ))}
            {room.effectiveAiCount > 0 && (
              <p className="border-2 border-dashed border-neutral-400 px-3 py-2 text-xs font-bold text-neutral-600">
                + {room.effectiveAiCount} AI cars fill the remaining grid spots
              </p>
            )}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-sm font-bold">Your car color</p>
          <div className="grid grid-cols-4 gap-1.5">
            {TEAM_COLORS.map((c) => {
              const active = me?.color === c.hex;
              return (
                <button
                  key={c.hex}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handlePickColor(c.hex)}
                  className={`flex items-center gap-1.5 border-2 px-2 py-1.5 text-xs font-bold ${focusRing} ${active ? "border-black bg-black text-white" : "border-neutral-300 bg-white hover:border-black"
                    }`}
                >
                  <span className="h-3 w-3 shrink-0" style={{ backgroundColor: c.hex }} />
                  <span className="truncate">{c.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="mb-1 text-xs font-bold uppercase">Laps</p>
            <div className="grid grid-cols-4 gap-1">
              {RACE_DEFAULTS.SPRINT_LAP_OPTIONS.map((laps) => (
                <button
                  key={laps}
                  type="button"
                  disabled={!isHost}
                  onClick={() => updateSettings({ totalLaps: laps })}
                  className={`border-2 border-black py-1.5 text-xs font-black disabled:opacity-50 ${focusRing} ${room.settings.totalLaps === laps ? "bg-black text-yellow-300" : "bg-white"
                    }`}
                >
                  {laps}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs font-bold uppercase">Pit stops</p>
            <div className="grid grid-cols-3 gap-1">
              {[0, 1, 2].map((stops) => (
                <button
                  key={stops}
                  type="button"
                  disabled={!isHost}
                  onClick={() => updateSettings({ mandatoryPitStops: stops })}
                  className={`border-2 border-black py-1.5 text-xs font-black disabled:opacity-50 ${focusRing} ${room.settings.mandatoryPitStops === stops
                      ? "bg-black text-yellow-300"
                      : "bg-white"
                    }`}
                >
                  {stops === 0 ? "Off" : `${stops}x`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs font-bold uppercase">AI backfill</p>
            <button
              type="button"
              disabled={!isHost}
              onClick={() => updateSettings({ autoBackfill: !room.settings.autoBackfill })}
              className={`w-full border-2 border-black py-1.5 text-xs font-black uppercase disabled:opacity-50 ${focusRing} ${room.settings.autoBackfill ? "bg-black text-yellow-300" : "bg-white"
                }`}
            >
              {room.settings.autoBackfill ? "Auto-fill to 10" : `Manual (+${room.settings.aiCount})`}
            </button>
          </div>

          <div>
            <p className="mb-1 text-xs font-bold uppercase">AI speed</p>
            <div className="grid grid-cols-3 gap-1">
              {(["CLUB", "PRO", "ACE"] as AiDifficultyTier[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={!isHost}
                  onClick={() => updateSettings({ aiDifficulty: d })}
                  className={`border-2 border-black py-1.5 text-[11px] font-black disabled:opacity-50 ${focusRing} ${room.settings.aiDifficulty === d ? "bg-black text-yellow-300" : "bg-white"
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
            type="button"
            onClick={handleStartRace}
            className={`${startButton} ${displayFont.className}`}
          >
            Start race ({totalGridCars} cars)
          </button>
        ) : (
          <button
            type="button"
            onClick={handleToggleReady}
            className={`block w-full -skew-x-6 border-2 border-black px-6 py-4 text-center text-2xl font-black uppercase italic shadow-[6px_6px_0_#000] transition ${displayFont.className} ${focusRing} ${me?.ready ? "bg-black text-yellow-300" : "bg-yellow-300 text-black hover:bg-yellow-200"
              }`}
          >
            {me?.ready ? "✓ Ready — waiting for host" : "Click to ready up"}
          </button>
        )}

        <footer className="mt-auto flex items-center gap-1 pt-2 text-sm text-neutral-600">
          <span className="mr-2 font-bold text-black">Graphics</span>
          {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={graphicsPreset === preset}
              onClick={() => {
                setGraphicsPreset(preset);
                saveGraphicsPreset(preset);
                preloadRaceAssets(preset);
              }}
              className={`border-2 border-black px-3 py-1 text-xs font-black uppercase ${focusRing} ${graphicsPreset === preset ? "bg-black text-white" : "bg-white text-black"
                }`}
            >
              {preset.toLowerCase()}
            </button>
          ))}
        </footer>
      </main>

      <section
        aria-label="Track"
        className="flex min-h-[34rem] flex-col gap-4 bg-red-600 p-5 text-white sm:p-10 lg:sticky lg:top-0 lg:h-screen"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-yellow-300">
              {isHost
                ? `Pick track (${activeTrackIdx + 1}/${TRACK_LIST.length})`
                : "Host selected track"}
            </p>
            <h2
              className={`${displayFont.className} text-5xl font-black uppercase italic leading-none sm:text-6xl`}
            >
              {activeTrack.name}
            </h2>
            <p className="mt-1.5 text-base font-bold text-white/90">
              {activeTrack.difficulty} • {room.settings.totalLaps} laps
            </p>
          </div>

          {isHost && (
            <div className="flex shrink-0 gap-2 pt-2">
              <button
                type="button"
                aria-label="Previous track"
                onClick={() => cycleTrack(-1)}
                className={`flex h-12 w-12 items-center justify-center border-2 border-black bg-white text-2xl font-black text-black shadow-[4px_4px_0_#000] transition hover:bg-yellow-300 ${focusRing}`}
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="Next track"
                onClick={() => cycleTrack(1)}
                className={`flex h-12 w-12 items-center justify-center border-2 border-black bg-white text-2xl font-black text-black shadow-[4px_4px_0_#000] transition hover:bg-yellow-300 ${focusRing}`}
              >
                ›
              </button>
            </div>
          )}
        </div>

        <CircuitOutline
          trackId={room.settings.trackId}
          accent="#ffffff"
          dotColor="#fde047"
          animated
          className="min-h-48 w-full flex-1"
        />

        <p className="max-w-xl text-sm font-medium text-white/95 sm:text-base">
          {activeTrack.description}
        </p>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TRACK_LIST.map((t, i) => {
            const active = room.settings.trackId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={!isHost}
                aria-pressed={active}
                onClick={() => updateSettings({ trackId: t.id as CircuitId })}
                className={`border-2 px-3 py-2 text-left transition disabled:cursor-default ${focusRing} ${active
                    ? "border-black bg-yellow-300 text-black shadow-[4px_4px_0_#000]"
                    : "border-white/70 bg-red-700/40 text-white hover:border-white hover:bg-black/25 disabled:opacity-60"
                  }`}
              >
                <span className="block text-[10px] font-black uppercase opacity-75">
                  0{i + 1} • {t.difficulty}
                </span>
                <span className={`${displayFont.className} block truncate text-lg font-black uppercase italic leading-tight`}>
                  {t.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}