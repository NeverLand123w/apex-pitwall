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
  weight: ["600", "700", "900"],
});

const VALID_TRACKS = new Set<TrackId>([
  "apex-gp",
  "veloce-ring",
  "azure-harbor",
  "jade-snail",
  "dune-bay",
  "solaris-gp",
  "lotus-crown",
  "monarch-gp",
]);
const VALID_DIFFS = new Set<AiDifficulty>(["CLUB", "PRO", "ACE"]);

const focusRing =
  "focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-sky-500";
const startButton = `block w-full -skew-x-6 bg-yellow-300 px-6 py-5 text-center text-3xl font-black uppercase italic text-black shadow-[6px_6px_0_#000] transition hover:bg-yellow-200 active:translate-x-1 active:translate-y-1 active:shadow-none ${focusRing}`;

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

  const activeIdx = Math.max(
    0,
    TRACK_LIST.findIndex((t) => t.id === trackId)
  );
  const selectedTrackObj = useMemo(() => TRACK_LIST[activeIdx] ?? TRACK_LIST[0], [activeIdx]);

  const cycleTrack = (delta: number) => {
    const nextIdx = (activeIdx + delta + TRACK_LIST.length) % TRACK_LIST.length;
    setTrackId(TRACK_LIST[nextIdx].id);
  };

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
    <div className="min-h-screen bg-white text-black lg:grid lg:grid-cols-[minmax(22rem,2fr)_3fr]">
      <main className="flex flex-col gap-6 px-5 py-6 sm:px-10">
        <header className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-red-600">
              Custom Race Setup
            </p>
            <h1 className={`${displayFont.className} text-4xl font-black uppercase italic leading-none`}>
              Build Your Race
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
          Your driver name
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

        {/* Laps */}
        <div>
          <p className="mb-1.5 text-sm font-bold">Race length (laps)</p>
          <div className="grid grid-cols-4 gap-2">
            {RACE_DEFAULTS.SPRINT_LAP_OPTIONS.map((laps) => (
              <button
                key={laps}
                type="button"
                aria-pressed={totalLaps === laps}
                onClick={() => setTotalLaps(laps)}
                className={`border-2 border-black py-2.5 text-lg font-black uppercase ${focusRing} ${totalLaps === laps ? "bg-black text-yellow-300" : "bg-white hover:bg-neutral-100"
                  }`}
              >
                {laps}
              </button>
            ))}
          </div>
        </div>

        {/* Grid Size */}
        <div>
          <p className="mb-1.5 text-sm font-bold">Cars on grid</p>
          <div className="grid grid-cols-4 gap-2">
            {[1, 6, 10, 12].map((sz) => (
              <button
                key={sz}
                type="button"
                aria-pressed={gridSize === sz}
                onClick={() => setGridSize(sz)}
                className={`border-2 border-black py-2.5 text-sm font-black uppercase ${focusRing} ${gridSize === sz ? "bg-black text-yellow-300" : "bg-white hover:bg-neutral-100"
                  }`}
              >
                {sz === 1 ? "Solo" : `${sz} cars`}
              </button>
            ))}
          </div>
        </div>

        {/* Mandatory Pits */}
        <div>
          <p className="mb-1.5 text-sm font-bold">Mandatory pit stops</p>
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((stops) => (
              <button
                key={stops}
                type="button"
                aria-pressed={mandatoryPitStops === stops}
                onClick={() => setMandatoryPitStops(stops)}
                className={`border-2 border-black py-2.5 text-sm font-black uppercase ${focusRing} ${mandatoryPitStops === stops
                    ? "bg-black text-yellow-300"
                    : "bg-white hover:bg-neutral-100"
                  }`}
              >
                {stops === 0 ? "Off" : `${stops} stop${stops > 1 ? "s" : ""}`}
              </button>
            ))}
          </div>
        </div>

        {/* AI Difficulty */}
        <div>
          <p className="mb-1.5 text-sm font-bold">AI speed</p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "CLUB", sub: "Easy" },
                { id: "PRO", sub: "Balanced" },
                { id: "ACE", sub: "Fast" },
              ] as { id: AiDifficulty; sub: string }[]
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                disabled={gridSize === 1}
                aria-pressed={aiDifficulty === d.id}
                onClick={() => setAiDifficulty(d.id)}
                className={`border-2 border-black py-2 text-center disabled:opacity-40 ${focusRing} ${aiDifficulty === d.id
                    ? "bg-black text-yellow-300"
                    : "bg-white hover:bg-neutral-100"
                  }`}
              >
                <span className="block text-sm font-black uppercase">{d.id}</span>
                <span className="block text-[11px] opacity-80">{d.sub}</span>
              </button>
            ))}
          </div>
        </div>

        <button type="button" onClick={launchRace} className={`${startButton} ${displayFont.className}`}>
          Start {totalLaps}-lap race
        </button>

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
              className={`border-2 border-black px-3 py-1 text-xs font-black uppercase ${focusRing} ${graphicsPreset === preset ? "bg-black text-white" : "bg-white text-black hover:bg-neutral-100"
                }`}
            >
              {preset.toLowerCase()}
            </button>
          ))}
        </footer>
      </main>

      {/* Right Red Track Stage */}
      <section
        aria-label="Track"
        className="flex min-h-[34rem] flex-col gap-4 bg-red-600 p-5 text-white sm:p-10 lg:sticky lg:top-0 lg:h-screen"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-yellow-300">
              Track {activeIdx + 1} of {TRACK_LIST.length}
            </p>
            <h2
              className={`${displayFont.className} text-5xl font-black uppercase italic leading-none sm:text-6xl`}
            >
              {selectedTrackObj.name}
            </h2>
            <p className="mt-1.5 text-base font-bold text-white/90">
              {selectedTrackObj.difficulty} • {gridSize === 1 ? "Solo practice" : `${gridSize} cars`} •{" "}
              {totalLaps} laps
            </p>
          </div>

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
        </div>

        <CircuitOutline
          trackId={trackId}
          accent="#ffffff"
          dotColor="#fde047"
          animated
          className="min-h-48 w-full flex-1"
        />

        <p className="max-w-xl text-sm font-medium text-white/95 sm:text-base">
          {selectedTrackObj.description}
        </p>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {TRACK_LIST.map((t, i) => {
            const active = trackId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => setTrackId(t.id)}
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
      </section>
    </div>
  );
}

export default function SoloGrandPrixPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <SoloGrandPrixContent />
    </Suspense>
  );
}