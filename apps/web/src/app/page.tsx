// apps/web/src/app/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Saira_Semi_Condensed } from "next/font/google";
import {
  getDailyChallengeConfig,
  type DailyBoardResponse,
  type GraphicsPreset,
} from "@apex/shared";
import { TRACK_LIST, type TrackId } from "@/engine/tracks/circuits";
import { formatLapTime } from "@/engine/raceControl";
import { getSavedGraphicsPreset, saveGraphicsPreset } from "@/engine/graphicsConfig";
import {
  getSocket,
  getStoredDisplayName,
  getTabPlayerId,
  setReconnectToken,
  setStoredDisplayName,
} from "@/lib/socket";
import { trackFunnel } from "@/lib/analytics";
import { CircuitOutline } from "@/components/CircuitOutline";

import { preloadRaceAssets } from "@/engine/assetCache";


const displayFont = Saira_Semi_Condensed({
  subsets: ["latin"],
  weight: ["600", "700", "900"],
});

type Mode = "race" | "friends" | "daily" | "practice";

const MODES: { id: Mode; title: string; hint: string }[] = [
  { id: "race", title: "Quick race", hint: "5 laps against AI, with pit stops" },
  { id: "friends", title: "With friends", hint: "Private room for up to 8 players" },
  { id: "daily", title: "Daily challenge", hint: "Beat today’s fastest lap" },
  { id: "practice", title: "Practice", hint: "Drive alone and learn a track" },
];

const CONTROLS = [
  ["W A S D", "Drive"],
  ["Space", "Boost"],
  ["C", "Camera"],
  ["Esc", "Settings"],
];

const focusRing =
  "focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-sky-500";
const startButton = `block w-full -skew-x-6 bg-yellow-300 px-6 py-5 text-center text-3xl font-black uppercase italic text-black shadow-[6px_6px_0_#000] transition hover:bg-yellow-200 active:translate-x-1 active:translate-y-1 active:shadow-none disabled:opacity-50 ${focusRing}`;
const field = `w-full border-2 border-black bg-white px-4 py-3 text-lg font-bold text-black ${focusRing}`;

function formatCountdown(resetsAtMs: number): string {
  const diff = Math.max(0, Math.floor((resetsAtMs - Date.now()) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  return `${h}h ${m}m ${diff % 60}s`;
}

export default function HomePage() {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("race");
  const [displayName, setDisplayName] = useState("Racer");
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("apex-gp");
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>("MEDIUM");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  const fallbackDaily = useMemo(() => getDailyChallengeConfig(), []);
  const [dailyBoard, setDailyBoard] = useState<DailyBoardResponse | null>(null);
  const [dailyCountdown, setDailyCountdown] = useState("");

  const activeTrackIdx = Math.max(
    0,
    TRACK_LIST.findIndex((t) => t.id === selectedTrack)
  );
  const activeTrack = TRACK_LIST[activeTrackIdx] ?? TRACK_LIST[0];
  const dailyTrackId: TrackId = dailyBoard?.challenge.trackId ?? fallbackDaily.trackId;
  const dailyTrack = TRACK_LIST.find((t) => t.id === dailyTrackId) ?? TRACK_LIST[0];
  const dailyResetsAt = dailyBoard?.challenge.resetsAtMs ?? fallbackDaily.resetsAtMs;
  const dailyLeader = dailyBoard?.entries[0] ?? null;

  useEffect(() => {
    trackFunnel("landing_viewed");

    const savedName = getStoredDisplayName();
    if (savedName) setDisplayName(savedName);
    setGraphicsPreset(getSavedGraphicsPreset());

    let cancelled = false;
    const socket = getSocket();

    const preset = getSavedGraphicsPreset();
    setGraphicsPreset(preset);
    preloadRaceAssets(preset); // Loads 3D car & textures straight into RAM while on Home!

    const onSocketConnect = () => {
      if (!cancelled) setServerOnline(true);
    };
    if (socket.connected) setServerOnline(true);
    socket.on("connect", onSocketConnect);

    const checkHealth = () => {
      fetch("/api/server-health", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((data: { online?: boolean }) => {
          if (!cancelled && data.online) setServerOnline(true);
          else if (!cancelled && !socket.connected) setServerOnline(false);
        })
        .catch(() => {
          if (!cancelled && !socket.connected) setServerOnline(false);
        });
    };

    checkHealth();
    const retryId = setInterval(() => {
      if (!cancelled && !socket.connected) checkHealth();
    }, 6000);

    fetch("/api/daily", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: DailyBoardResponse) => {
        if (!cancelled) setDailyBoard(data);
      })
      .catch(() => {
        // Offline fallback still works
      });

    return () => {
      cancelled = true;
      clearInterval(retryId);
      socket.off("connect", onSocketConnect);
    };
  }, []);

  useEffect(() => {
    const tick = () => setDailyCountdown(formatCountdown(dailyResetsAt));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [dailyResetsAt]);

  const cycleTrack = (delta: number) => {
    const nextIdx = (activeTrackIdx + delta + TRACK_LIST.length) % TRACK_LIST.length;
    setSelectedTrack(TRACK_LIST[nextIdx].id);
  };

  const handleNameChange = (val: string) => {
    setDisplayName(val);
    setError(null);
    setStoredDisplayName(val.trim() || "Racer");
  };

  const handleGraphicsChange = (preset: GraphicsPreset) => {
    setGraphicsPreset(preset);
    saveGraphicsPreset(preset);
  };

  const handleCreateLobby = () => {
    const cleanName = displayName.trim();
    if (!cleanName) return setError("Enter your name above to create a room.");
    setError(null);
    setCreating(true);
    setStoredDisplayName(cleanName);

    getSocket().emit(
      "room:create",
      { displayName: cleanName, playerId: getTabPlayerId() },
      (res) => {
        setCreating(false);
        if (!res.ok) return setError(res.error);
        setReconnectToken(res.room.code, res.reconnectToken);
        router.push(`/room/${res.room.code}`);
      }
    );
  };

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase();
    if (cleanCode.length !== 4) {
      return setError("Room codes have 4 characters. Check the code and try again.");
    }
    setError(null);
    setStoredDisplayName(displayName.trim() || "Racer");
    router.push(`/join/${cleanCode}`);
  };

  const usesTrack = mode === "race" || mode === "practice";
  const stageTrackId = mode === "daily" ? dailyTrackId : selectedTrack;
  const stageTrack = mode === "daily" ? dailyTrack : activeTrack;

  const start =
    mode === "race" ? (
      <Link
        href={`/solo?go=1&track=${selectedTrack}&laps=5&grid=10&pits=1&diff=PRO`}
        className={`${startButton} ${displayFont.className}`}
      >
        Start race
      </Link>
    ) : mode === "practice" ? (
      <Link
        href={`/solo?go=1&track=${selectedTrack}&laps=5&grid=1&pits=0&diff=PRO`}
        className={`${startButton} ${displayFont.className}`}
      >
        Start practice
      </Link>
    ) : mode === "daily" ? (
      <Link href="/daily" className={`${startButton} ${displayFont.className}`}>
        Start challenge
      </Link>
    ) : (
      <button
        type="button"
        onClick={handleCreateLobby}
        disabled={creating}
        className={`${startButton} ${displayFont.className}`}
      >
        {creating ? "Creating room…" : "Create room"}
      </button>
    );

  return (
    <div className="min-h-screen bg-white text-black lg:grid lg:grid-cols-[minmax(22rem,2fr)_3fr]">
      <main className="flex flex-col gap-6 px-5 py-6 sm:px-10">
        <header className="flex flex-wrap items-end justify-between gap-2">
          <h1 className={`${displayFont.className} text-5xl font-black uppercase italic leading-none`}>
            Apex Pitwall <span className="text-red-600">GP</span>
          </h1>
          <span role="status" className="text-sm font-bold text-neutral-600">
            {serverOnline ? "● Online" : serverOnline === false ? "○ Ready" : "Connecting…"}
          </span>
        </header>

        <nav aria-label="Game mode" className="flex flex-col">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => {
                setMode(m.id);
                setError(null);
              }}
              className={`border-l-8 px-4 py-2.5 text-left transition-all ${focusRing} ${mode === m.id
                ? "border-red-600 bg-black text-white"
                : "border-transparent hover:bg-neutral-100"
                }`}
            >
              <span className={`${displayFont.className} block text-3xl font-black uppercase italic`}>
                {m.title}
              </span>
              {mode === m.id && <span className="block text-sm text-neutral-300">{m.hint}</span>}
            </button>
          ))}
        </nav>

        <label className="block text-sm font-bold">
          Your driver name
          <input
            value={displayName}
            onChange={(e) => handleNameChange(e.target.value)}
            maxLength={18}
            className={`${field} mt-1`}
          />
        </label>

        <div aria-live="polite" className="space-y-4">
          {start}

          {mode === "race" && (
            <Link
              href={`/solo?track=${selectedTrack}`}
              className={`${displayFont.className} flex w-full -skew-x-6 items-center justify-center gap-2 border-2 border-black bg-white px-5 py-3 text-center text-lg font-black uppercase italic text-black shadow-[4px_4px_0_#000] transition hover:bg-black hover:text-yellow-300 active:translate-x-0.5 active:translate-y-0.5 active:shadow-none ${focusRing}`}
            >
              <span>⚙</span>
              <span>Customize Laps, Cars &amp; AI</span>
              <span>→</span>
            </Link>
          )}

          {mode === "daily" && (
            <p className="text-center font-bold">
              {dailyLeader
                ? `Beat ${formatLapTime(dailyLeader.lapTimeMs)} by ${dailyLeader.displayName}. `
                : "No leading time yet — set P1! "}
              Resets in {dailyCountdown}.
            </p>
          )}

          {mode === "friends" && (
            <form onSubmit={handleJoinByCode} className="flex gap-2 pt-2">
              <input
                aria-label="Friend’s room code"
                placeholder="Friend’s code"
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(e.target.value.toUpperCase());
                  setError(null);
                }}
                maxLength={4}
                autoComplete="off"
                className={field}
              />
              <button
                type="submit"
                className={`shrink-0 border-2 border-black bg-black px-6 font-black uppercase text-white hover:bg-neutral-800 ${focusRing}`}
              >
                Join
              </button>
            </form>
          )}

          {error && (
            <p role="alert" className="font-bold text-red-700">
              {error}
            </p>
          )}
        </div>

        <footer className="mt-auto space-y-3 pt-4 text-sm text-neutral-600">
          <p>
            {CONTROLS.map(([key, action]) => (
              <span key={key} className="mr-4 inline-block">
                <kbd className="mr-1 font-bold text-black">{key}</kbd>
                {action}
              </span>
            ))}
            <span className="block">To make a pit stop, stop inside the yellow box.</span>
          </p>
          <div className="flex items-center gap-1">
            <span className="mr-2 font-bold text-black">Graphics</span>
            {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={graphicsPreset === preset}
                onClick={() => handleGraphicsChange(preset)}
                className={`border-2 border-black px-3 py-1 text-xs font-black uppercase ${focusRing} ${graphicsPreset === preset ? "bg-black text-white" : "bg-white text-black hover:bg-neutral-100"
                  }`}
              >
                {preset.toLowerCase()}
              </button>
            ))}
          </div>
        </footer>
      </main>

      <section
        aria-label="Track"
        className="flex min-h-[34rem] flex-col gap-4 bg-red-600 p-5 text-white sm:p-10 lg:sticky lg:top-0 lg:h-screen"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-yellow-300">
              {mode === "daily"
                ? "Today’s challenge track"
                : `Track ${activeTrackIdx + 1} of ${TRACK_LIST.length}`}
            </p>
            <h2
              className={`${displayFont.className} text-5xl font-black uppercase italic leading-none sm:text-6xl`}
            >
              {stageTrack.name}
            </h2>
            <p className="mt-1.5 text-base font-bold text-white/90">{stageTrack.difficulty}</p>
          </div>

          {usesTrack && (
            <div className="flex shrink-0 gap-2 pt-2">
              <button
                type="button"
                aria-label="Previous track"
                onClick={() => cycleTrack(-1)}
                className={`flex h-12 w-12 items-center justify-center border-2 border-black bg-white text-2xl font-black text-black shadow-[4px_4px_0_#000] transition hover:bg-yellow-300 active:translate-x-0.5 active:translate-y-0.5 active:shadow-none ${focusRing}`}
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="Next track"
                onClick={() => cycleTrack(1)}
                className={`flex h-12 w-12 items-center justify-center border-2 border-black bg-white text-2xl font-black text-black shadow-[4px_4px_0_#000] transition hover:bg-yellow-300 active:translate-x-0.5 active:translate-y-0.5 active:shadow-none ${focusRing}`}
              >
                ›
              </button>
            </div>
          )}
        </div>

        <CircuitOutline
          trackId={stageTrackId}
          accent="#ffffff"
          dotColor="#fde047"
          animated
          className="min-h-48 w-full flex-1"
        />

        <p className="max-w-xl text-sm font-medium text-white/95 sm:text-base">
          {stageTrack.description}
        </p>

        {/* Clean 2x4 button grid — every circuit visible at once, zero horizontal scrolling! */}
        {usesTrack && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {TRACK_LIST.map((t, i) => {
              const active = selectedTrack === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedTrack(t.id)}
                  className={`border-2 px-3 py-2 text-left transition ${focusRing} ${active
                    ? "border-black bg-yellow-300 text-black shadow-[4px_4px_0_#000]"
                    : "border-white/70 bg-red-700/40 text-white hover:border-white hover:bg-black/25"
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
        )}
      </section>
    </div>
  );
}