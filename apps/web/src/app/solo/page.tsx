"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { TRACK_LIST, type TrackId } from "@/engine/tracks/circuits";
import type { AiDifficulty } from "@/engine/aiRivals";
import { GrandPrixRace } from "@/components/GrandPrixRace";

const VALID_TRACKS = new Set<TrackId>(["apex-gp", "monza-temple", "harbor-street"]);
const VALID_DIFFS = new Set<AiDifficulty>(["CLUB", "PRO", "ACE"]);

function SoloGrandPrixContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Read live race configuration directly from URL so F5 / Reload NEVER kicks you out!
  const rawTrack = searchParams.get("track") as TrackId | null;
  const initialTrack: TrackId = rawTrack && VALID_TRACKS.has(rawTrack) ? rawTrack : "apex-gp";
  const initialLaps = Math.max(1, Math.min(30, Number(searchParams.get("laps")) || 10));
  const initialPits = Math.max(0, Math.min(3, Number(searchParams.get("pits") ?? 1)));
  const initialGrid = Math.max(1, Math.min(12, Number(searchParams.get("grid")) || 10));
  const rawDiff = searchParams.get("diff") as AiDifficulty | null;
  const initialDiff: AiDifficulty = rawDiff && VALID_DIFFS.has(rawDiff) ? rawDiff : "PRO";
  const isRacingUrl = searchParams.get("go") === "1";

  const [trackId, setTrackId] = useState<TrackId>(initialTrack);
  const [totalLaps, setTotalLaps] = useState(initialLaps);
  const [mandatoryPitStops, setMandatoryPitStops] = useState(initialPits);
  const [gridSize, setGridSize] = useState(initialGrid);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>(initialDiff);

  const launchRace = () => {
    const qs = new URLSearchParams({
      go: "1",
      track: trackId,
      laps: String(totalLaps),
      grid: String(gridSize),
      pits: String(mandatoryPitStops),
      diff: aiDifficulty,
    });
    router.replace(`/solo?${qs.toString()}`);
  };

  const exitToSetup = () => {
    const qs = new URLSearchParams({
      track: trackId,
      laps: String(totalLaps),
      grid: String(gridSize),
      pits: String(mandatoryPitStops),
      diff: aiDifficulty,
    });
    router.replace(`/solo?${qs.toString()}`);
  };

  if (isRacingUrl) {
    const activeAi = Math.max(0, initialGrid - 1);
    return (
      <GrandPrixRace
        trackId={initialTrack}
        totalLaps={initialLaps}
        mandatoryPitStops={initialPits}
        aiCount={activeAi}
        aiDifficulty={initialDiff}
        gridSlot={activeAi === 0 ? 0 : Math.min(Math.floor(initialGrid / 2), initialGrid - 1)}
        onExitToLobby={exitToSetup}
      />
    );
  }

  return (
    <main className="min-h-screen bg-[#09090c] p-6 text-zinc-100">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="h-8 w-1.5 -skew-x-12 bg-red-600" />
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.25em] text-red-500">
                Single-Player Grand Prix
              </p>
              <h1 className="text-2xl font-black tracking-tight text-white">
                RACE WEEKEND SETUP
              </h1>
            </div>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 font-mono text-xs font-bold text-zinc-300 hover:border-zinc-600 hover:text-white"
          >
            ← MAIN MENU
          </Link>
        </div>

        {/* 3 Huge Technical Circuits */}
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {TRACK_LIST.map((t) => {
            const selected = t.id === trackId;
            return (
              <button
                key={t.id}
                onClick={() => setTrackId(t.id)}
                className={`rounded-xl border-2 p-4 text-left transition ${
                  selected
                    ? "border-red-500 bg-red-600/15"
                    : "border-zinc-800 bg-zinc-900/80 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider">
                  <span className="text-zinc-400">{t.country}</span>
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
                <div className="mt-1 text-lg font-black text-white">{t.name}</div>
                <p className="mt-1.5 text-xs text-zinc-400">{t.description}</p>
              </button>
            );
          })}
        </div>

        {/* FIA Race Settings */}
        <div className="mt-6 grid gap-4 rounded-xl border border-zinc-800 bg-zinc-900/80 p-5 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Race Laps
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono">
              {[5, 10, 15, 20].map((laps) => (
                <button
                  key={laps}
                  onClick={() => setTotalLaps(laps)}
                  className={`rounded-lg py-2 text-xs font-bold ${
                    totalLaps === laps
                      ? "bg-red-600 text-white"
                      : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                  }`}
                >
                  {laps}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Grid Size (Cars)
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono">
              {[1, 6, 10, 12].map((sz) => (
                <button
                  key={sz}
                  onClick={() => setGridSize(sz)}
                  className={`rounded-lg py-2 text-xs font-bold ${
                    gridSize === sz
                      ? "bg-emerald-500 text-zinc-950"
                      : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                  }`}
                >
                  {sz === 1 ? "TT" : sz}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              Mandatory Pits
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono">
              {[0, 1, 2].map((stops) => (
                <button
                  key={stops}
                  onClick={() => setMandatoryPitStops(stops)}
                  className={`rounded-lg py-2 text-xs font-bold ${
                    mandatoryPitStops === stops
                      ? "bg-amber-500 text-zinc-950"
                      : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                  }`}
                >
                  {stops === 0 ? "OFF" : `${stops}x`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-zinc-400">
              AI Pace
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono">
              {(["CLUB", "PRO", "ACE"] as AiDifficulty[]).map((diff) => (
                <button
                  key={diff}
                  onClick={() => setAiDifficulty(diff)}
                  className={`rounded-lg py-2 text-xs font-bold ${
                    aiDifficulty === diff
                      ? "bg-sky-500 text-zinc-950"
                      : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                  }`}
                >
                  {diff}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          onClick={launchRace}
          className="mt-6 w-full rounded-xl bg-red-600 py-4 font-mono text-sm font-black uppercase tracking-widest text-white transition hover:bg-red-500"
        >
          START {totalLaps}-LAP {gridSize === 1 ? "TIME TRIAL" : `GRAND PRIX (${gridSize} CARS)`} →
        </button>
      </div>
    </main>
  );
}

export default function SoloGrandPrixPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#09090c]" />}>
      <SoloGrandPrixContent />
    </Suspense>
  );
}