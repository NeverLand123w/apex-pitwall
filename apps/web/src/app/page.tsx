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
import { buildTrackById, TRACK_LIST, type TrackId } from "@/engine/tracks/circuits";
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

const displayFont = Saira_Semi_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL ?? "http://localhost:4000";

function formatCountdown(resetsAtMs: number): string {
  const diff = Math.max(0, Math.floor((resetsAtMs - Date.now()) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function MiniTrackSvg({
  trackId,
  accent = "#ef4444",
  animated = false,
  className = "h-36 w-full",
}: {
  trackId: TrackId;
  accent?: string;
  animated?: boolean;
  className?: string;
}) {
  const track = useMemo(() => buildTrackById(trackId), [trackId]);
  const [dotIdx, setDotIdx] = useState(0);

  useEffect(() => {
    if (!animated) return;
    setDotIdx(0);
    const id = setInterval(() => {
      setDotIdx((prev) => (prev + 4) % track.samples.length);
    }, 36);
    return () => clearInterval(id);
  }, [track, animated]);

  const { viewBox, mainPoints, pitPoints, sfPt } = useMemo(() => {
    const xs = track.samples.map((s) => s.x);
    const ys = track.samples.map((s) => s.y);
    const pad = 620;
    const minX = Math.min(...xs) - pad;
    const maxX = Math.max(...xs) + pad;
    const minY = Math.min(...ys) - pad;
    const maxY = Math.max(...ys) + pad;
    return {
      viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}`,
      mainPoints: track.samples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "),
      pitPoints: track.pitSamples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" "),
      sfPt: track.samples[track.startFinishIndex],
    };
  }, [track]);

  const activePt = track.samples[dotIdx % track.samples.length];

  return (
    <svg viewBox={viewBox} className={className} aria-hidden="true">
      <polyline
        points={pitPoints}
        fill="none"
        stroke="#52525b"
        strokeWidth="120"
        strokeLinecap="round"
      />
      <polygon
        points={mainPoints}
        fill="none"
        stroke={accent}
        strokeWidth="260"
        strokeLinejoin="round"
        opacity="0.16"
      />
      <polygon
        points={mainPoints}
        fill="none"
        stroke="#27272a"
        strokeWidth="175"
        strokeLinejoin="round"
      />
      <polygon
        points={mainPoints}
        fill="none"
        stroke="#e4e4e7"
        strokeWidth="46"
        strokeLinejoin="round"
      />
      <circle cx={sfPt.x} cy={sfPt.y} r="120" fill="#ffffff" />
      {animated && (
        <>
          <circle cx={activePt.x} cy={activePt.y} r="240" fill={accent} opacity="0.28" />
          <circle
            cx={activePt.x}
            cy={activePt.y}
            r="140"
            fill={accent}
            stroke="#ffffff"
            strokeWidth="36"
          />
        </>
      )}
    </svg>
  );
}

function KeyCap({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] font-bold text-zinc-100 shadow-[0_2px_0_#18181b]">
      {children}
    </kbd>
  );
}

export default function HomePage() {
  const router = useRouter();

  const [displayName, setDisplayName] = useState("Racer");
  const [selectedTrack, setSelectedTrack] = useState<TrackId>("apex-gp");
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>("MEDIUM");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [serverOnline, setServerOnline] = useState<boolean | null>(null);

  const fallbackDaily = useMemo(() => getDailyChallengeConfig(), []);
  const [dailyBoard, setDailyBoard] = useState<DailyBoardResponse | null>(null);
  const [dailyCountdown, setDailyCountdown] = useState("--:--:--");

  const activeTrackInfo = useMemo(
    () => TRACK_LIST.find((t) => t.id === selectedTrack) ?? TRACK_LIST[0],
    [selectedTrack]
  );

  const dailyTrackId: TrackId = dailyBoard?.challenge.trackId ?? fallbackDaily.trackId;
  const dailyTrackInfo = useMemo(
    () => TRACK_LIST.find((t) => t.id === dailyTrackId) ?? TRACK_LIST[0],
    [dailyTrackId]
  );
  const dailyResetsAt = dailyBoard?.challenge.resetsAtMs ?? fallbackDaily.resetsAtMs;
  const dailyLeader = dailyBoard?.entries[0] ?? null;

  useEffect(() => {
    trackFunnel("landing_viewed");

    const savedName = getStoredDisplayName();
    if (savedName) setDisplayName(savedName);
    setGraphicsPreset(getSavedGraphicsPreset());

    let cancelled = false;
    const socket = getSocket();

    const onSocketConnect = () => {
      if (!cancelled) setServerOnline(true);
    };
    if (socket.connected) setServerOnline(true);
    socket.on("connect", onSocketConnect);

    // Same-origin proxy -> NEVER blocked by Brave Shields or uBlock Origin!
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
        // Offline daily fallback works automatically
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

  const handleNameChange = (val: string) => {
    setDisplayName(val);
    setStoredDisplayName(val.trim() || "Racer");
  };

  const handleGraphicsChange = (preset: GraphicsPreset) => {
    setGraphicsPreset(preset);
    saveGraphicsPreset(preset);
  };

  const handleCreateLobby = () => {
    const cleanName = displayName.trim();
    if (!cleanName) return setError("Enter your Driver Name above first.");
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
      return setError("Enter the 4-letter room code (e.g. X9K2).");
    }
    setError(null);
    setStoredDisplayName(displayName.trim() || "Racer");
    router.push(`/join/${cleanCode}`);
  };

  return (
    <div
      className="flex min-h-screen flex-col justify-between bg-[#08090d] text-zinc-100"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 20% 0%, rgba(220, 38, 38, 0.16), transparent 48%), radial-gradient(ellipse at 85% 10%, rgba(14, 165, 233, 0.12), transparent 45%), linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 100% 100%, 56px 56px, 56px 56px",
      }}
    >
      {/* Top Bar */}
      <header className="border-b border-white/10 bg-[#0b0d13]/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="h-7 w-1.5 -skew-x-12 bg-red-600 shadow-[0_0_12px_rgba(220,38,38,0.8)]" />
            <div className={`${displayFont.className} flex items-baseline gap-2`}>
              <span className="text-2xl font-bold tracking-wide text-white">
                APEX PITWALL <span className="text-red-500">GP</span>
              </span>
              <span className="hidden text-xs font-semibold uppercase tracking-widest text-zinc-500 sm:inline">
                3D Browser Racing
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-zinc-900/90 px-3 py-1 font-mono text-[11px]">
              <span
                className={`h-2 w-2 rounded-full ${serverOnline === true
                  ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                  : serverOnline === false
                    ? "bg-amber-400"
                    : "bg-zinc-600"
                  }`}
              />
              <span className="text-zinc-300">
                {serverOnline === true
                  ? "MULTIPLAYER ONLINE"
                  : serverOnline === false
                    ? "SOLO MODE READY"
                    : "CHECKING SERVER..."}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-8">
        {/* Hero + Compact Driver Setup Bar */}
        <section className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-red-300">
              No Download • No Sign-Up • Instant Grid
            </div>
            <h1
              className={`${displayFont.className} mt-3 text-4xl font-bold leading-[1.05] tracking-tight text-white sm:text-5xl`}
            >
              Drop onto the grid in 5 seconds.
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
              Punchy 5-lap open-wheel sprints with tyre strategy, dynamic rain showers, pit stops,
              and one-link friend lobbies.
            </p>
          </div>

          {/* Driver Name + Graphics Quick Bar */}
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 bg-[#11141c]/90 p-3.5 shadow-xl">
            <div className="min-w-[180px] flex-1">
              <label
                htmlFor="driver-name"
                className="block font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400"
              >
                Driver Name
              </label>
              <input
                id="driver-name"
                value={displayName}
                onChange={(e) => handleNameChange(e.target.value)}
                maxLength={18}
                placeholder="Your callsign"
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm font-bold text-white outline-none transition focus:border-red-500"
              />
            </div>

            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                Graphics
              </div>
              <div className="mt-1 flex rounded-lg border border-zinc-800 bg-zinc-950 p-1 font-mono text-[11px]">
                {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleGraphicsChange(preset)}
                    className={`rounded-md px-2.5 py-1.5 font-bold transition ${graphicsPreset === preset
                      ? "bg-zinc-200 text-zinc-950"
                      : "text-zinc-400 hover:text-white"
                      }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3 Clear Play Modes — Everything Visible, Zero Guesswork */}
        <section className="mt-7 grid gap-5 lg:grid-cols-12">
          {/* CARD 1: QUICK SOLO GRAND PRIX (Primary) */}
          <div className="flex flex-col justify-between rounded-2xl border border-red-500/35 bg-gradient-to-b from-[#17131a] to-[#101218] p-6 shadow-2xl lg:col-span-5">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded bg-red-600/20 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-red-400">
                  Start Here • Solo
                </span>
                <span className="font-mono text-[11px] text-zinc-400">10 Cars • 5 Laps</span>
              </div>

              <h2 className={`${displayFont.className} mt-2.5 text-3xl font-bold text-white`}>
                Quick Grand Prix
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Pick a circuit and race immediately against 9 AI rivals with pit stops &amp; dynamic
                weather.
              </p>

              {/* Circuit Selector Pills */}
              <div className="mt-4 grid grid-cols-3 gap-2 font-mono">
                {TRACK_LIST.map((t) => {
                  const active = t.id === selectedTrack;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTrack(t.id)}
                      className={`rounded-xl border px-2.5 py-2 text-left transition ${active
                        ? "border-red-500 bg-red-600/20 text-white"
                        : "border-zinc-800 bg-zinc-950/90 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                        }`}
                    >
                      <div className="truncate text-[11px] font-black">{t.shortLabel}</div>
                      <div
                        className={`mt-0.5 text-[10px] ${t.difficulty === "Extreme"
                          ? "text-red-400"
                          : t.difficulty === "Hard"
                            ? "text-amber-400"
                            : "text-emerald-400"
                          }`}
                      >
                        {t.difficulty}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Live Animated Track Preview */}
              <div className="mt-4 rounded-xl border border-white/5 bg-zinc-950/75 px-4 py-3">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="font-bold text-zinc-200">{activeTrackInfo.name}</span>
                  <span className="text-zinc-500">{activeTrackInfo.country.split("•")[0]}</span>
                </div>
                <MiniTrackSvg
                  trackId={selectedTrack}
                  accent="#ef4444"
                  animated
                  className="mt-1 h-32 w-full"
                />
              </div>
            </div>

            <div className="mt-5 space-y-2.5">
              <Link
                href={`/solo?go=1&track=${selectedTrack}&laps=5&grid=10&pits=1&diff=PRO`}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-3.5 font-mono text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500"
              >
                <span>PLAY NOW</span>
                <span>→</span>
              </Link>

              <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                <Link
                  href={`/solo?track=${selectedTrack}`}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/90 py-2 text-center font-bold text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                >
                  Custom Setup
                </Link>
                <Link
                  href={`/solo?go=1&track=${selectedTrack}&laps=5&grid=1&pits=0&diff=PRO`}
                  className="rounded-lg border border-zinc-800 bg-zinc-900/90 py-2 text-center font-bold text-emerald-400 transition hover:border-emerald-500/50"
                >
                  Practice (0 AI)
                </Link>
              </div>
            </div>
          </div>

          {/* CARD 2: PLAY WITH FRIENDS (Multiplayer) */}
          <div className="flex flex-col justify-between rounded-2xl border border-sky-500/30 bg-gradient-to-b from-[#111722] to-[#101218] p-6 shadow-2xl lg:col-span-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded bg-sky-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-sky-400">
                  Multiplayer
                </span>
                <span className="font-mono text-[11px] text-zinc-400">Up to 8 Friends</span>
              </div>

              <h2 className={`${displayFont.className} mt-2.5 text-3xl font-bold text-white`}>
                Race With Friends
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Create a private lobby and share one link. Empty grid slots auto-fill with AI
                rivals.
              </p>

              {/* Host Button */}
              <button
                type="button"
                onClick={handleCreateLobby}
                disabled={false || serverOnline === false}
                className="mt-5 w-full rounded-xl bg-sky-500 py-3.5 font-mono text-sm font-black uppercase tracking-widest text-zinc-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creating ? "CREATING LOBBY..." : "CREATE PRIVATE ROOM →"}
              </button>

              {/* Divider */}
              <div className="my-5 flex items-center gap-3 font-mono text-[10px] font-bold text-zinc-500">
                <div className="h-px flex-1 bg-zinc-800" />
                <span>OR JOIN A FRIEND</span>
                <div className="h-px flex-1 bg-zinc-800" />
              </div>

              {/* Join By Code */}
              <form onSubmit={handleJoinByCode}>
                <label
                  htmlFor="room-code"
                  className="block font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400"
                >
                  4-Letter Room Code
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="room-code"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    maxLength={4}
                    placeholder="X9K2"
                    className="w-28 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-center font-mono text-base font-black tracking-widest text-white uppercase outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    disabled={serverOnline === false}
                    className="flex-1 rounded-xl border border-zinc-700 bg-zinc-800 py-2.5 font-mono text-xs font-black uppercase tracking-wider text-white transition hover:bg-zinc-700 disabled:opacity-50"
                  >
                    JOIN →
                  </button>
                </div>
              </form>

              {error && (
                <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 font-mono text-xs text-red-300">
                  {error}
                </div>
              )}

              {serverOnline === false && (
                <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-mono text-[11px] text-amber-300">
                  Multiplayer server is offline locally. Start it with{" "}
                  <code className="text-white">npm run dev:server</code> or play Solo!
                </div>
              )}
            </div>

            <div className="mt-5 rounded-xl border border-white/5 bg-zinc-950/70 p-3 font-mono text-[11px] text-zinc-400">
              <div className="flex items-center justify-between text-zinc-300">
                <span>1. Create room</span>
                <span>→</span>
                <span>2. Share link</span>
                <span>→</span>
                <span>3. Race</span>
              </div>
            </div>
          </div>

          {/* CARD 3: DAILY CIRCUIT TIME TRIAL */}
          <div className="flex flex-col justify-between rounded-2xl border border-amber-400/30 bg-gradient-to-b from-[#1a1710] to-[#101218] p-6 shadow-2xl lg:col-span-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded bg-amber-400/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-amber-300">
                  Daily Ghost
                </span>
                <span className="font-mono text-[10px] font-bold text-zinc-400">
                  {dailyCountdown}
                </span>
              </div>

              <h2 className={`${displayFont.className} mt-2.5 text-3xl font-bold text-white`}>
                Daily Circuit
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Same track &amp; weather for everyone for 24h. Race the #1 global ghost.
              </p>

              <div className="mt-4 rounded-xl border border-white/5 bg-zinc-950/75 px-3 py-2.5">
                <div className="font-mono text-[11px] font-bold text-amber-300">
                  {dailyTrackInfo.shortLabel}
                </div>
                <MiniTrackSvg
                  trackId={dailyTrackId}
                  accent="#facc15"
                  className="mt-1 h-28 w-full"
                />
              </div>

              <div className="mt-3 rounded-xl border border-white/5 bg-zinc-950/80 px-3.5 py-2.5 font-mono">
                <div className="text-[10px] uppercase text-zinc-500">Today&apos;s #1 Benchmark</div>
                {dailyLeader ? (
                  <div className="mt-0.5 flex items-baseline justify-between">
                    <span className="truncate text-xs font-bold text-white">
                      {dailyLeader.displayName}
                    </span>
                    <span className="text-sm font-black text-amber-300">
                      {formatLapTime(dailyLeader.lapTimeMs)}
                    </span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-xs font-bold text-zinc-300">
                    Unclaimed — set P1 today!
                  </div>
                )}
              </div>
            </div>

            <Link
              href="/daily"
              className="mt-5 block w-full rounded-xl bg-amber-400 py-3.5 text-center font-mono text-xs font-black uppercase tracking-widest text-zinc-950 shadow-lg shadow-amber-400/20 transition hover:bg-amber-300"
            >
              CHASE TODAY&apos;S GHOST →
            </Link>
          </div>
        </section>
      </main>

      {/* Clean Visual Controls Strip for First-Time Players */}
      <footer className="border-t border-white/10 bg-[#0b0d13]/90">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="flex items-center gap-1.5">
              <KeyCap>W</KeyCap>
              <KeyCap>A</KeyCap>
              <KeyCap>S</KeyCap>
              <KeyCap>D</KeyCap>
              <span className="ml-0.5">or Gamepad to Drive</span>
            </span>
            <span className="flex items-center gap-1.5">
              <KeyCap>SPACE</KeyCap>
              <span>ERS Boost</span>
            </span>
            <span className="flex items-center gap-1.5">
              <KeyCap>C</KeyCap>
              <span>Camera</span>
            </span>
            <span className="flex items-center gap-1.5">
              <KeyCap>L</KeyCap>
              <span>Braking Line</span>
            </span>
            <span className="flex items-center gap-1.5">
              <KeyCap>ESC</KeyCap>
              <span>Assists &amp; Pause</span>
            </span>
          </div>

          <span className="font-mono text-[11px] text-zinc-500">
            Pit Stop: Stop inside your <strong className="text-amber-300">Yellow Pit Box</strong>
          </span>
        </div>
      </footer>
    </div>
  );
}