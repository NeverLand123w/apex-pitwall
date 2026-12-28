// apps/web/src/app/solo/page.tsx
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Saira_Semi_Condensed } from "next/font/google";
import { RACE_DEFAULTS, type GraphicsPreset } from "@apex/shared";
import { TRACK_LIST, type TrackId } from "@/engine/tracks/circuits";
import type { AiDifficulty } from "@/engine/aiRivals";
import { getSavedGraphicsPreset, saveGraphicsPreset } from "@/engine/graphicsConfig";
import { getStoredDisplayName, setStoredDisplayName } from "@/lib/socket";
import { CircuitOutline } from "@/components/CircuitOutline";
import { GrandPrixRace } from "@/components/GrandPrixRace";

const displayFont = Saira_Semi_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const VALID_TRACKS = new Set<TrackId>(["apex-gp", "veloce-ring", "azure-harbor"]);
const VALID_DIFFS = new Set<AiDifficulty>(["CLUB", "PRO", "ACE"]);

const DIFF_LABELS: Record<AiDifficulty, { name: string; sub: string }> = {
  CLUB: { name: "CLUB", sub: "Beginner" },
  PRO: { name: "PRO", sub: "Balanced" },
  ACE: { name: "ACE", sub: "Fast AI" },
};

function SoloGrandPrixContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawTrack = searchParams.get("track") as TrackId | null;
  const initialTrack: TrackId = rawTrack && VALID_TRACKS.has(rawTrack) ? rawTrack : "apex-gp";
  const initialLaps = Math.max(
    1,
    Math.min(20, Number(searchParams.get("laps")) || RACE_DEFAULTS.DEFAULT_LAPS)
  );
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
  const [displayName, setDisplayName] = useState("Racer");
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>("MEDIUM");

  useEffect(() => {
    const saved = getStoredDisplayName();
    if (saved) setDisplayName(saved);
    setGraphicsPreset(getSavedGraphicsPreset());
  }, []);

  const selectedTrackObj = useMemo(
    () => TRACK_LIST.find((t) => t.id === trackId) ?? TRACK_LIST[0],
    [trackId]
  );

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
        playerName={displayName.trim() || "YOU"}
        gridSlot={activeAi === 0 ? 0 : Math.min(Math.floor(initialGrid / 2), initialGrid - 1)}
        onExitToLobby={exitToSetup}
      />
    );
  }

  return (
    <div
      className="min-h-screen bg-[#08090d] text-zinc-100"
      style={{
        backgroundImage:
          "radial-gradient(ellipse at 25% 0%, rgba(220, 38, 38, 0.14), transparent 50%), linear-gradient(rgba(255,255,255,0.02) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.02) 1px, transparent 1px)",
        backgroundSize: "100% 100%, 56px 56px, 56px 56px",
      }}
    >
      {/* Top Bar */}
      <header className="border-b border-white/10 bg-[#0b0d13]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="h-7 w-1.5 -skew-x-12 bg-red-600" />
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-red-400">
                Single-Player Custom Setup
              </p>
              <h1 className={`${displayFont.className} text-2xl font-bold text-white`}>
                BUILD YOUR GRAND PRIX
              </h1>
            </div>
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
                  className={`rounded px-2 py-1 font-bold ${
                    graphicsPreset === preset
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
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 font-mono text-xs font-bold text-zinc-300 transition hover:border-zinc-600 hover:text-white"
            >
              ← HOME
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-7">
        {/* Step 1: Visual Circuit Picker */}
        <section>
          <div className="flex items-baseline justify-between">
            <h2 className="font-mono text-xs font-bold uppercase tracking-widest text-zinc-400">
              Step 1 — Choose Circuit
            </h2>
            <span className="font-mono text-[11px] text-zinc-500">
              3 Original Circuits • Dynamic Weather
            </span>
          </div>

          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {TRACK_LIST.map((t) => {
              const selected = t.id === trackId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTrackId(t.id)}
                  className={`group flex flex-col justify-between rounded-2xl border-2 p-4 text-left transition ${
                    selected
                      ? "border-red-500 bg-red-600/12 shadow-lg shadow-red-600/10"
                      : "border-zinc-800 bg-[#11141c]/90 hover:border-zinc-600"
                  }`}
                >
                  <div>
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
                    <div className={`${displayFont.className} mt-0.5 text-xl font-bold text-white`}>
                      {t.name}
                    </div>
                  </div>

                  <div className="my-2.5 rounded-xl bg-zinc-950/80 px-3 py-2">
                    <CircuitOutline
                      trackId={t.id}
                      accent={selected ? "#ef4444" : "#71717a"}
                      animated={selected}
                      className="h-24 w-full"
                    />
                  </div>

                  <p className="text-[11px] leading-relaxed text-zinc-400">{t.description}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Simple Race Rules */}
        <section className="mt-6 rounded-2xl border border-white/10 bg-[#11141c]/90 p-5">
          <h2 className="font-mono text-xs font-bold uppercase tracking-widest text-zinc-400">
            Step 2 — Race Rules &amp; Driver
          </h2>

          <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="solo-name"
                className="block font-mono text-[11px] font-bold uppercase text-zinc-400"
              >
                Driver Name
              </label>
              <input
                id="solo-name"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  setStoredDisplayName(e.target.value.trim() || "Racer");
                }}
                maxLength={18}
                className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs font-bold text-white outline-none focus:border-red-500"
              />
            </div>

            <div>
              <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                Race Length
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono">
                {RACE_DEFAULTS.SPRINT_LAP_OPTIONS.map((laps) => (
                  <button
                    key={laps}
                    type="button"
                    onClick={() => setTotalLaps(laps)}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      totalLaps === laps
                        ? "bg-red-600 text-white"
                        : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                    }`}
                  >
                    {laps}L
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                Grid Size
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono">
                {[1, 6, 10, 12].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setGridSize(sz)}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      gridSize === sz
                        ? "bg-emerald-500 text-zinc-950"
                        : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                    }`}
                  >
                    {sz === 1 ? "Solo" : sz}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                Mandatory Pits
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono">
                {[0, 1, 2].map((stops) => (
                  <button
                    key={stops}
                    type="button"
                    onClick={() => setMandatoryPitStops(stops)}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      mandatoryPitStops === stops
                        ? "bg-amber-400 text-zinc-950"
                        : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                    }`}
                  >
                    {stops === 0 ? "OFF" : `${stops}x`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="font-mono text-[11px] font-bold uppercase text-zinc-400">
                AI Difficulty
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono">
                {(["CLUB", "PRO", "ACE"] as AiDifficulty[]).map((diff) => (
                  <button
                    key={diff}
                    type="button"
                    disabled={gridSize === 1}
                    onClick={() => setAiDifficulty(diff)}
                    className={`rounded-lg py-1.5 text-center transition disabled:opacity-40 ${
                      aiDifficulty === diff
                        ? "bg-sky-500 text-zinc-950"
                        : "bg-zinc-950 text-zinc-400 hover:bg-zinc-800 hover:text-white"
                    }`}
                  >
                    <div className="text-[11px] font-black">{DIFF_LABELS[diff].name}</div>
                    <div className="text-[9px] opacity-80">{DIFF_LABELS[diff].sub}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Step 3: Live Summary + Launch CTA */}
        <section className="mt-6 flex flex-col items-center justify-between gap-4 rounded-2xl border border-red-500/30 bg-gradient-to-r from-[#191217] to-[#11141c] p-5 sm:flex-row">
          <div>
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-red-400">
              Ready on the Grid
            </div>
            <div className={`${displayFont.className} text-2xl font-bold text-white`}>
              {selectedTrackObj.name} • {totalLaps} Laps
            </div>
            <div className="mt-0.5 font-mono text-xs text-zinc-400">
              {gridSize === 1
                ? "Solo Practice Session (No AI)"
                : `${gridSize} Cars (${aiDifficulty} AI)`}{" "}
              •{" "}
              {mandatoryPitStops === 0
                ? "No Mandatory Pit Stops"
                : `${mandatoryPitStops} Mandatory Pit Stop${mandatoryPitStops > 1 ? "s" : ""}`}
            </div>
          </div>

          <button
            type="button"
            onClick={launchRace}
            className="w-full rounded-xl bg-red-600 px-8 py-4 font-mono text-sm font-black uppercase tracking-widest text-white shadow-lg shadow-red-600/30 transition hover:bg-red-500 sm:w-auto"
          >
            START RACE →
          </button>
        </section>
      </main>
    </div>
  );
}

export default function SoloGrandPrixPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#08090d]" />}>
      <SoloGrandPrixContent />
    </Suspense>
  );
}