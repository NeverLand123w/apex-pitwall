// apps/web/src/app/daily/page.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Saira_Semi_Condensed } from "next/font/google";
import {
  getDailyChallengeConfig,
  type DailyBoardResponse,
  type DailySubmitResponse,
  type GhostFrame,
  type GraphicsPreset,
  type TyreCompound,
} from "@apex/shared";
import { buildTrackById } from "@/engine/tracks/circuits";
import { formatLapTime } from "@/engine/raceControl";
import { getSavedGraphicsPreset, saveGraphicsPreset } from "@/engine/graphicsConfig";
import {
  getStoredDisplayName,
  getTabPlayerId,
  setStoredDisplayName,
} from "@/lib/socket";
import { CircuitOutline } from "@/components/CircuitOutline";
import { GrandPrixRace } from "@/components/GrandPrixRace";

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

export default function DailyTimeTrialPage() {
  const fallbackChallenge = useMemo(() => getDailyChallengeConfig(), []);
  const [board, setBoard] = useState<DailyBoardResponse>({
    challenge: fallbackChallenge,
    entries: [],
    leaderGhost: [],
    leaderName: null,
  });
  const [displayName, setDisplayName] = useState("Racer");
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>("MEDIUM");
  const [countdown, setCountdown] = useState("--:--:--");
  const [racing, setRacing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);

  const track = useMemo(
    () => buildTrackById(board.challenge.trackId),
    [board.challenge.trackId]
  );

  const loadBoard = useCallback(async () => {
    try {
      const res = await fetch(`${SERVER_URL}/api/daily`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as DailyBoardResponse;
      setBoard(data);
      setOfflineMode(false);
    } catch {
      setOfflineMode(true);
    }
  }, []);

  useEffect(() => {
    const saved = getStoredDisplayName();
    if (saved) setDisplayName(saved);
    setGraphicsPreset(getSavedGraphicsPreset());
    void loadBoard();
  }, [loadBoard]);

  useEffect(() => {
    const tick = () => setCountdown(formatCountdown(board.challenge.resetsAtMs));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [board.challenge.resetsAtMs]);

  const handleGhostLapComplete = useCallback(
    async (
      lapTimeMs: number,
      sectorTimesMs: [number, number, number],
      compound: TyreCompound,
      ghostFrames: GhostFrame[]
    ) => {
      try {
        const res = await fetch(`${SERVER_URL}/api/daily/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            playerId: getTabPlayerId(),
            displayName: displayName.trim() || "Racer",
            lapTimeMs,
            sectorTimesMs,
            compound,
            ghostFrames,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as DailySubmitResponse;
        setBoard(data.board);
        setStatusMsg(
          data.improved
            ? `NEW DAILY PB! Ranked #${data.rank} on today's global leaderboard!`
            : `Lap recorded (${formatLapTime(lapTimeMs)}) • Current Rank: #${data.rank}`
        );
      } catch {
        // Offline personal-best ghost still works
      }
    },
    [displayName]
  );

  if (racing) {
    return (
      <div className="relative">
        <GrandPrixRace
          isDaily
          trackId={board.challenge.trackId}
          raceSeed={board.challenge.weatherSeed}
          totalLaps={3}
          mandatoryPitStops={0}
          aiCount={0}
          aiDifficulty="PRO"
          playerName={displayName.trim() || "Racer"}
          gridSlot={0}
          ghostFrames={board.leaderGhost}
          ghostLabel={board.leaderName ? `GHOST: ${board.leaderName}` : "GHOST"}
          onGhostLapComplete={handleGhostLapComplete}
          onExitToLobby={() => {
            setRacing(false);
            void loadBoard();
          }}
        />
        {statusMsg && (
          <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-emerald-500/50 bg-zinc-950/90 px-4 py-2 font-mono text-xs text-emerald-300">
            {statusMsg}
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
          "radial-gradient(ellipse at 20% 0%, rgba(250, 204, 21, 0.14), transparent 50%), linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 56px 56px, 56px 56px",
      }}
    >
      {/* Top Bar */}
      <header className="border-b border-white/10 bg-[#0b0d13]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="h-8 w-1.5 -skew-x-12 bg-amber-400" />
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-amber-400">
                Daily Circuit Challenge • {board.challenge.dateKey} UTC
              </p>
              <h1 className={`${displayFont.className} text-2xl font-bold text-white`}>
                {track.data.name}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 font-mono text-xs">
              <span className="text-zinc-400">RESETS IN </span>
              <span className="font-black text-amber-300">{countdown}</span>
            </div>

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
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 font-mono text-xs font-bold text-zinc-300 hover:text-white"
            >
              ← HOME
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-7">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* LEFT: Visual Track Card + Launch */}
          <section className="flex flex-col justify-between space-y-5 rounded-2xl border border-amber-400/30 bg-[#11141c]/95 p-6 shadow-2xl lg:col-span-5">
            <div className="space-y-4">
              <div className="rounded-xl border border-white/5 bg-zinc-950/80 p-4">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="font-bold text-amber-300">{track.data.shortLabel}</span>
                  <span className="text-zinc-500">3-Lap Hotlap Shootout</span>
                </div>
                <CircuitOutline
                  trackId={board.challenge.trackId}
                  accent="#facc15"
                  animated
                  className="mt-2 h-36 w-full"
                />
              </div>

              {/* Simple 3-step explanation for new players */}
              <div className="space-y-2 rounded-xl border border-white/5 bg-zinc-950/70 p-3.5 text-xs text-zinc-300">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-amber-400">01</span>
                  <span>Identical track &amp; weather seed for every driver for 24 hours.</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-cyan-400">02</span>
                  <span>
                    {board.leaderName
                      ? `Chase ${board.leaderName}'s glowing cyan #1 Ghost Car on track.`
                      : "Set a clean lap to become today's #1 Ghost Car!"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-emerald-400">03</span>
                  <span>Stay within white lines — valid laps post automatically.</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="daily-name"
                  className="block font-mono text-[10px] font-bold uppercase tracking-widest text-zinc-400"
                >
                  Your Leaderboard Name
                </label>
                <input
                  id="daily-name"
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    setStoredDisplayName(e.target.value.trim() || "Racer");
                  }}
                  maxLength={18}
                  className="mt-1.5 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 font-mono text-sm font-bold text-white outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => {
                  setStatusMsg(null);
                  setRacing(true);
                }}
                className="w-full rounded-xl bg-amber-400 py-4 font-mono text-sm font-black uppercase tracking-widest text-zinc-950 shadow-lg shadow-amber-400/25 transition hover:bg-amber-300"
              >
                START DAILY TIME TRIAL →
              </button>

              {offlineMode && (
                <p className="mt-2.5 font-mono text-[11px] text-amber-300/80">
                  Leaderboard server is offline — you can still practice and race your own
                  personal-best ghost locally.
                </p>
              )}
            </div>
          </section>

          {/* RIGHT: Global 24-Hour Leaderboard */}
          <section className="rounded-2xl border border-white/10 bg-[#11141c]/95 p-6 shadow-2xl lg:col-span-7">
            <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
              <div>
                <h2 className={`${displayFont.className} text-2xl font-bold text-white`}>
                  24-Hour Global Leaderboard
                </h2>
                <p className="font-mono text-[11px] text-zinc-500">
                  Top 25 Clean Laps • Weather Seed #{board.challenge.weatherSeed}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadBoard()}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-xs font-bold text-sky-400 transition hover:border-zinc-600 hover:text-sky-300"
              >
                Refresh
              </button>
            </div>

            {board.entries.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="rounded-full border border-amber-400/30 bg-amber-400/10 px-4 py-1.5 font-mono text-xs font-bold text-amber-300">
                  P1 IS WIDE OPEN
                </div>
                <p className="mt-3 max-w-sm text-sm text-zinc-400">
                  No clean laps have been posted yet today. Hit{" "}
                  <strong className="text-white">Start Daily Time Trial</strong> to claim the top
                  spot and set today&apos;s Ghost!
                </p>
              </div>
            ) : (
              <div className="mt-4 max-h-[28rem] overflow-y-auto font-mono text-xs">
                <div className="grid grid-cols-12 border-b border-white/10 px-3 py-2 text-[10px] font-bold uppercase text-zinc-500">
                  <span className="col-span-2">Rank</span>
                  <span className="col-span-5">Driver</span>
                  <span className="col-span-2 text-center">Tyre</span>
                  <span className="col-span-3 text-right">Best Lap</span>
                </div>
                {board.entries.map((row) => {
                  const medalStyle =
                    row.rank === 1
                      ? "bg-amber-400/12 text-amber-300 font-bold"
                      : row.rank === 2
                        ? "bg-zinc-400/10 text-zinc-100 font-semibold"
                        : row.rank === 3
                          ? "bg-orange-500/10 text-orange-300 font-semibold"
                          : "text-zinc-300";

                  return (
                    <div
                      key={row.playerId}
                      className={`grid grid-cols-12 items-center border-b border-white/5 px-3 py-2.5 ${medalStyle}`}
                    >
                      <span className="col-span-2">
                        {row.rank === 1 ? "🏆 #1" : `#${row.rank}`}
                      </span>
                      <span className="col-span-5 truncate">{row.displayName}</span>
                      <span className="col-span-2 text-center text-[10px] text-zinc-400">
                        {row.compound}
                      </span>
                      <span className="col-span-3 text-right font-bold">
                        {formatLapTime(row.lapTimeMs)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}