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
  weight: ["600", "700", "900"],
});

const focusRing =
  "focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-sky-500";
const startButton = `block w-full -skew-x-6 bg-yellow-300 px-6 py-4 text-center text-3xl font-black uppercase italic text-black shadow-[6px_6px_0_#000] transition hover:bg-yellow-200 active:translate-x-1 active:translate-y-1 active:shadow-none ${focusRing}`;

function formatCountdown(resetsAtMs: number): string {
  const diff = Math.max(0, Math.floor((resetsAtMs - Date.now()) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  return `${h}h ${m}m ${diff % 60}s`;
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
  const [countdown, setCountdown] = useState("");
  const [racing, setRacing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);

  const track = useMemo(
    () => buildTrackById(board.challenge.trackId),
    [board.challenge.trackId]
  );

  const loadBoard = useCallback(async () => {
    try {
      const res = await fetch("/api/daily", { cache: "no-store" });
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
        const res = await fetch("/api/daily", {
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
            ? `NEW PB! RANKED #${data.rank} TODAY`
            : `LAP SET (${formatLapTime(lapTimeMs)}) • RANK #${data.rank}`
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
          <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 border-2 border-black bg-yellow-300 px-4 py-1.5 text-xs font-black uppercase text-black shadow-[4px_4px_0_#000]">
            {statusMsg}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-black lg:grid lg:grid-cols-[minmax(22rem,2fr)_3fr]">
      {/* LEFT WHITE COLUMN */}
      <main className="flex flex-col gap-5 px-5 py-6 sm:px-10">
        <header className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-red-600">
              Daily Challenge • {board.challenge.dateKey}
            </p>
            <h1 className={`${displayFont.className} text-4xl font-black uppercase italic leading-none`}>
              Beat the Ghost
            </h1>
          </div>
          <Link
            href="/"
            className={`border-2 border-black bg-white px-4 py-2 text-xs font-black uppercase hover:bg-black hover:text-white ${focusRing}`}
          >
            ← Home
          </Link>
        </header>

        <label className="block text-sm font-bold">
          Leaderboard name
          <input
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              setStoredDisplayName(e.target.value.trim() || "Racer");
            }}
            maxLength={18}
            className={`mt-1 w-full border-2 border-black bg-white px-4 py-2.5 text-lg font-bold text-black ${focusRing}`}
          />
        </label>

        <button
          type="button"
          onClick={() => {
            setStatusMsg(null);
            setRacing(true);
          }}
          className={`${startButton} ${displayFont.className}`}
        >
          Start 3-lap run
        </button>

        <p className="text-center text-sm font-bold text-neutral-600">
          Same track &amp; weather for everyone • Resets in {countdown}
        </p>

        {/* Leaderboard */}
        <div className="border-2 border-black">
          <div className="flex items-center justify-between border-b-2 border-black bg-black px-3 py-2 text-white">
            <span className="text-xs font-black uppercase tracking-wider">Today’s Top 25</span>
            <button
              type="button"
              onClick={() => void loadBoard()}
              className="text-xs font-bold text-yellow-300 underline hover:text-yellow-200"
            >
              Refresh
            </button>
          </div>

          {board.entries.length === 0 ? (
            <div className="p-6 text-center text-sm font-bold text-neutral-600">
              No times set yet today. Hit <span className="text-black">Start 3-lap run</span> to set
              P1 and become today’s ghost!
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto">
              {board.entries.map((row) => (
                <div
                  key={row.playerId}
                  className={`flex items-center justify-between border-b border-neutral-200 px-3 py-2 text-sm font-bold ${row.rank === 1 ? "bg-yellow-300 text-black" : ""
                    }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <span className="w-7 font-black">#{row.rank}</span>
                    <span className="truncate">{row.displayName}</span>
                  </span>
                  <span className="font-mono text-sm font-black">{formatLapTime(row.lapTimeMs)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {offlineMode && (
          <p className="text-xs font-bold text-red-700">
            Leaderboard unavailable right now — your personal-best ghost still works locally!
          </p>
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
              }}
              className={`border-2 border-black px-3 py-1 text-xs font-black uppercase ${focusRing} ${graphicsPreset === preset ? "bg-black text-white" : "bg-white text-black"
                }`}
            >
              {preset.toLowerCase()}
            </button>
          ))}
        </footer>
      </main>

      {/* RIGHT RED TRACK STAGE */}
      <section
        aria-label="Daily Track"
        className="flex min-h-[34rem] flex-col gap-4 bg-red-600 p-5 text-white sm:p-10 lg:sticky lg:top-0 lg:h-screen"
      >
        <div>
          <p className="text-xs font-black uppercase tracking-widest text-yellow-300">
            Today’s fixed circuit • 3 laps
          </p>
          <h2
            className={`${displayFont.className} text-5xl font-black uppercase italic leading-none sm:text-7xl`}
          >
            {track.data.name}
          </h2>
          <p className="mt-2 text-lg font-bold">
            {board.leaderName
              ? `Leading ghost: ${board.leaderName} (${formatLapTime(board.entries[0]?.lapTimeMs ?? null)})`
              : "Unclaimed — set today’s ghost!"}
          </p>
        </div>

        <CircuitOutline
          trackId={board.challenge.trackId}
          accent="#ffffff"
          dotColor="#fde047"
          animated
          className="min-h-56 w-full flex-1"
        />

        <p className="max-w-xl text-sm font-medium text-white/95 sm:text-base">
          {track.data.description}
        </p>
      </section>
    </div>
  );
}