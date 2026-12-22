"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  PIT_STOP,
  type BrakeBias,
  type EngineMode,
  type EngineerCommand,
  type PitStopState,
  type TelemetrySnapshot,
  type TyreCompound,
} from "@apex/shared";
import { buildTrack } from "@/engine/tracks/apexCircuit";
import gsap from "gsap";
import { RaceAudioEngine } from "@/engine/audio";

interface EngineerPitWallProps {
  roomCode: string;
  pitStop: PitStopState;
  telemetry: TelemetrySnapshot | null;
  notice: string | null;
  lastPitSummary: string | null;
  onSendCommand: (cmd: EngineerCommand) => Promise<{ ok: boolean; error?: string }>;
}

const WHEEL_META = [
  { idx: 0 as const, label: "FL", key: "Q", code: "KeyQ" },
  { idx: 1 as const, label: "FR", key: "W", code: "KeyW" },
  { idx: 2 as const, label: "RL", key: "A", code: "KeyA" },
  { idx: 3 as const, label: "RR", key: "S", code: "KeyS" },
];

const COMPOUNDS: { id: TyreCompound; color: string; ring: string }[] = [
  { id: "SOFT", color: "text-red-400", ring: "border-red-500 bg-red-600/20" },
  { id: "MEDIUM", color: "text-amber-300", ring: "border-amber-400 bg-amber-500/20" },
  { id: "HARD", color: "text-zinc-100", ring: "border-zinc-200 bg-zinc-200/15" },
  { id: "WET", color: "text-sky-400", ring: "border-sky-400 bg-sky-500/20" },
];

/**
 * Live 2D Track Radar built directly from apexCircuit.ts coordinates (W2-6)
 */
function TrackRadar({ telemetry }: { telemetry: TelemetrySnapshot | null }) {
  const track = useMemo(() => buildTrack(), []);

  // Precompute SVG polyline paths & viewBox bounds
  const { mainPath, pitPath, sfPt, pitBoxPt } = useMemo(() => {
    const main = track.samples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" ");
    const pit = track.pitSamples.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`).join(" ");
    const sf = track.samples[track.startFinishIndex];
    return { mainPath: main, pitPath: pit, sfPt: sf, pitBoxPt: track.pitBoxPoint };
  }, [track]);

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-400">
        <span>Live Track Radar</span>
        <span className="text-[10px] text-emerald-400">
          {telemetry?.inPitLane ? "IN PIT LANE" : telemetry?.surface ?? "TRACK"}
        </span>
      </div>

      <svg
        viewBox="-1450 -760 2800 1680"
        className="h-52 w-full rounded-lg border border-zinc-800/80 bg-zinc-950"
      >
        {/* Pit lane */}
        <polyline
          points={pitPath}
          fill="none"
          stroke="#52525b"
          strokeWidth="42"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Pit box highlight */}
        <circle cx={pitBoxPt.x} cy={pitBoxPt.y} r="36" fill="#facc15" opacity="0.85" />

        {/* Main circuit outline */}
        <polygon
          points={mainPath}
          fill="none"
          stroke="#27272a"
          strokeWidth="120"
          strokeLinejoin="round"
        />
        <polygon
          points={mainPath}
          fill="none"
          stroke="#71717a"
          strokeWidth="22"
          strokeLinejoin="round"
        />

        {/* Start / Finish marker */}
        <circle cx={sfPt.x} cy={sfPt.y} r="30" fill="#ffffff" />

        {/* Live Driver Car Dot + Heading Pointer */}
        {telemetry && (
          <g
            transform={`translate(${telemetry.x}, ${telemetry.y}) rotate(${(telemetry.angle * 180) / Math.PI
              })`}
          >
            <circle r="58" fill="#ef4444" opacity="0.25" />
            <polygon points="62,0 -36,-32 -20,0 -36,32" fill="#ef4444" stroke="#fff" strokeWidth="10" />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * Interactive Pit-Stop Action Station (W2-9):
 * 1. Compound Lock-In  2. 2x2 Q-W-A-S Shrinking Ring QTE  3. Visor Swipe & GREEN LIGHT
 */
function PitCrewStation({
  pitStop,
  onSendCommand,
}: {
  pitStop: PitStopState;
  onSendCommand: (cmd: EngineerCommand) => Promise<{ ok: boolean; error?: string }>;
}) {
  // 4 shrinking rings: progress goes 1.0 (outer) -> 0.0 (center)
  // Green hit window is [0.22 .. 0.46]
  const [rings, setRings] = useState<[number, number, number, number]>([1, 1, 1, 1]);
  const [results, setResults] = useState<("PENDING" | "HIT" | "MISS")[]>([
    "PENDING",
    "PENDING",
    "PENDING",
    "PENDING",
  ]);
  const [visorSlider, setVisorSlider] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(PIT_STOP.BASE_STOP_SECONDS);
  const [statusError, setStatusError] = useState<string | null>(null);

  const ringsRef = useRef(rings);
  ringsRef.current = rings;
  const resultsRef = useRef(results);
  resultsRef.current = results;

  const stationRef = useRef<HTMLDivElement | null>(null);
  const wheelBtnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const sfxRef = useRef<RaceAudioEngine | null>(null);

  // GSAP Pit-Wall -> Pit-Crew Station Transform Timeline (W3-4)
  useEffect(() => {
    sfxRef.current = new RaceAudioEngine();
    if (stationRef.current) {
      gsap.fromTo(
        stationRef.current,
        { opacity: 0, scale: 0.95, y: 24 },
        { opacity: 1, scale: 1, y: 0, duration: 0.38, ease: "back.out(1.4)" }
      );
    }
    return () => sfxRef.current?.dispose();
  }, []);

  // GSAP Pit-Wall -> Pit-Crew Station Transform Timeline (W3-4)
  useEffect(() => {
    sfxRef.current = new RaceAudioEngine();
    if (stationRef.current) {
      gsap.fromTo(
        stationRef.current,
        { opacity: 0, scale: 0.95, y: 24 },
        { opacity: 1, scale: 1, y: 0, duration: 0.38, ease: "back.out(1.4)" }
      );
    }
    return () => sfxRef.current?.dispose();
  }, []);

  // Staggered ring speeds so the Engineer hits Q -> W -> A -> S in a rapid rhythm
  const ringDelaysMs = useMemo(() => [150, 550, 950, 1350], []);
  const ringDurationMs = 1550;

  // Animate shrinking target rings & countdown timer at 60 FPS
  useEffect(() => {
    const startMs = pitStop.startedAt ?? Date.now();
    let rafId = 0;

    const tick = () => {
      const now = Date.now();
      const elapsed = now - startMs;

      const nextRings: [number, number, number, number] = [1, 1, 1, 1];
      for (let i = 0; i < 4; i++) {
        if (pitStop.wheelsDone[i] || resultsRef.current[i] !== "PENDING") {
          nextRings[i] = 0;
          continue;
        }
        const localElapsed = elapsed - ringDelaysMs[i];
        if (localElapsed <= 0) {
          nextRings[i] = 1;
        } else {
          const prog = 1 - localElapsed / ringDurationMs;
          if (prog <= 0.05) {
            // Timed out without pressing -> auto-miss (+1.2s penalty)
            nextRings[i] = 0;
            triggerWheel(i as 0 | 1 | 2 | 3, true);
          } else {
            nextRings[i] = prog;
          }
        }
      }
      setRings(nextRings);

      if (pitStop.minReleaseAt) {
        setRemainingSec(Math.max(0, (pitStop.minReleaseAt - now) / 1000));
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pitStop.startedAt, pitStop.minReleaseAt, pitStop.wheelsDone]);

  const triggerWheel = (wheelIndex: 0 | 1 | 2 | 3, forceMiss = false) => {
    if (resultsRef.current[wheelIndex] !== "PENDING" || pitStop.wheelsDone[wheelIndex]) return;

    const prog = ringsRef.current[wheelIndex];
    // Green timing zone: ring between 20% and 52% radius
    const isHit = !forceMiss && prog >= 0.2 && prog <= 0.52;

    sfxRef.current?.playWheelGun(isHit);
    const btn = wheelBtnRefs.current[wheelIndex];
    if (btn) {
      gsap.fromTo(
        btn,
        { scale: 1.12 },
        { scale: 1, duration: 0.25, ease: "power2.out" }
      );
    }

    setResults((prev) => {
      const copy = [...prev];
      copy[wheelIndex] = isHit ? "HIT" : "MISS";
      return copy;
    });

    void onSendCommand({ type: "PIT_WHEEL_HIT", wheelIndex, hit: isHit });
  };

  // Keyboard listener for 2x2 Q/W/A/S wheel guns + Space/Enter Green Light
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const match = WHEEL_META.find((w) => w.code === e.code);
      if (match) {
        e.preventDefault();
        triggerWheel(match.idx);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pitStop.wheelsDone]);

  const handleVisorSwipe = (val: number) => {
    setVisorSlider(val);
    if (val >= 95 && !pitStop.visorCleared) {
      void onSendCommand({ type: "VISOR_TEAR_OFF" });
    }
  };

  const allWheelsDone = pitStop.wheelsDone.every(Boolean);
  const canRelease =
    allWheelsDone && pitStop.selectedCompound !== null && remainingSec <= 0.01;

  const handleGreenLight = async () => {
    setStatusError(null);
    const res = await onSendCommand({ type: "PIT_GREEN_LIGHT" });
    if (!res.ok && res.error) setStatusError(res.error);
  };

  return (
    <div className="mt-6 rounded-2xl border-2 border-amber-500/80 bg-zinc-900 p-6 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <span className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-black text-zinc-950">
            PIT CREW ACTION PHASE
          </span>
          <h2 className="mt-1 text-2xl font-black text-white">CAR IN PIT BOX!</h2>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">
            Min Stop Timer {pitStop.penaltySeconds > 0 && `(+${pitStop.penaltySeconds}s pen)`}
          </div>
          <div
            className={`text-3xl font-black ${remainingSec <= 0.01 ? "text-emerald-400" : "text-amber-400"
              }`}
          >
            {remainingSec.toFixed(1)}s
          </div>
        </div>
      </div>

      {/* Step 1: Compound Lock-In */}
      <div className="mt-4">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider">
          <span className="text-zinc-400">1. Compound Lock-In</span>
          {pitStop.compoundLockedBeforeStop ? (
            <span className="text-emerald-400">PRE-LOCKED (0.0s PENALTY)</span>
          ) : (
            <span className="text-red-400">LATE SELECTION (+2.0s CREW SCRAMBLE)</span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {COMPOUNDS.map((c) => {
            const active = pitStop.selectedCompound === c.id;
            return (
              <button
                key={c.id}
                onClick={() => onSendCommand({ type: "PRE_SELECT_COMPOUND", compound: c.id })}
                className={`rounded-lg border py-2 text-xs font-black transition ${active
                  ? `${c.ring} ${c.color}`
                  : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                  }`}
              >
                {c.id}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: 4-Wheel Gun QTE (2x2 Mirror Layout: Q=FL, W=FR, A=RL, S=RR) */}
      <div className="mt-5">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-400">
          <span>2. 4-Wheel Gun QTE — Hit Q / W / A / S or Click in Green Ring</span>
          <span className="text-zinc-500">Miss = +1.2s</span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-4">
          {WHEEL_META.map((w) => {
            const prog = rings[w.idx];
            const res = pitStop.wheelsDone[w.idx]
              ? results[w.idx] === "PENDING"
                ? "HIT"
                : results[w.idx]
              : results[w.idx];
            const inGreen = res === "PENDING" && prog >= 0.2 && prog <= 0.52;

            return (
              <button
                key={w.label}
                onClick={() => triggerWheel(w.idx)}
                disabled={res !== "PENDING"}
                className={`relative flex h-32 flex-col items-center justify-center overflow-hidden rounded-xl border-2 transition ${res === "HIT"
                  ? "border-emerald-500 bg-emerald-500/15"
                  : res === "MISS"
                    ? "border-red-500 bg-red-500/15"
                    : inGreen
                      ? "border-emerald-400 bg-emerald-500/10"
                      : "border-zinc-700 bg-zinc-950 hover:border-zinc-500"
                  }`}
              >
                {/* Static Green Target Ring */}
                <div className="pointer-events-none absolute h-16 w-16 rounded-full border-4 border-emerald-500/50" />

                {/* Shrinking Timing Ring */}
                {res === "PENDING" && (
                  <div
                    className={`pointer-events-none absolute rounded-full border-4 ${inGreen ? "border-emerald-300" : "border-amber-400"
                      }`}
                    style={{
                      width: `${Math.max(16, prog * 124)}px`,
                      height: `${Math.max(16, prog * 124)}px`,
                    }}
                  />
                )}

                <div className="relative z-10 text-center">
                  <div className="text-xs font-bold text-zinc-400">{w.label}</div>
                  <div className="text-2xl font-black text-white">
                    {res === "HIT" ? "OK!" : res === "MISS" ? "+1.2s" : w.key}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 3: Visor Tear-Off Swipe & GREEN LIGHT Release */}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase text-zinc-400">
            <span>3a. Visor Tear-Off</span>
            <span className={pitStop.visorCleared ? "text-emerald-400" : "text-amber-400"}>
              {pitStop.visorCleared ? "VISOR CLEAN!" : "SWIPE RIGHT →"}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={pitStop.visorCleared ? 100 : visorSlider}
            disabled={pitStop.visorCleared}
            onChange={(e) => handleVisorSwipe(Number(e.target.value))}
            className="mt-3 w-full cursor-pointer accent-emerald-400"
          />
        </div>

        <button
          onClick={handleGreenLight}
          disabled={!canRelease}
          className={`rounded-xl py-4 text-lg font-black tracking-wider transition ${canRelease
            ? "animate-pulse bg-emerald-500 text-zinc-950 shadow-lg shadow-emerald-500/30 hover:bg-emerald-400"
            : "cursor-not-allowed border border-zinc-800 bg-zinc-950 text-zinc-600"
            }`}
        >
          {canRelease ? "SLAM GREEN LIGHT — RELEASE!" : "HOLD CAR (FINISHING SERVICE)"}
        </button>
      </div>

      {statusError && (
        <div className="mt-3 text-center text-xs font-bold text-red-400">{statusError}</div>
      )}
    </div>
  );
}

export function EngineerPitWall({
  roomCode,
  pitStop,
  telemetry,
  notice,
  lastPitSummary,
  onSendCommand,
}: EngineerPitWallProps) {
  const inPitBox = pitStop.phase === "SERVICING" || pitStop.phase === "READY_TO_RELEASE";

  return (
    <main className="min-h-screen bg-zinc-950 p-5 font-mono text-zinc-100">
      <div className="mx-auto max-w-5xl">
        {/* Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-red-500">
              Pit-Wall Live Telemetry • Room {roomCode}
            </p>
            <h1 className="text-xl font-black text-white">RACE ENGINEER DASHBOARD</h1>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {pitStop.phase === "REQUESTED" && (
              <span className="animate-pulse rounded-md border border-amber-400 bg-amber-500/20 px-3 py-1 font-bold text-amber-300">
                DRIVER REQUESTED BOX — PRE-SELECT TYRES!
              </span>
            )}
            <span className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1 text-emerald-400">
              {telemetry ? `LIVE 20 Hz • LAP ${telemetry.lap}` : "Waiting for Driver..."}
            </span>
          </div>
        </header>

        {notice && (
          <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs text-amber-300">
            {notice}
          </div>
        )}

        {lastPitSummary && !inPitBox && (
          <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs text-emerald-300">
            {lastPitSummary}
          </div>
        )}

        {/* Transform Dashboard into Interactive Pit-Crew Action Station when Car Stops in Box */}
        {inPitBox ? (
          <PitCrewStation pitStop={pitStop} onSendCommand={onSendCommand} />
        ) : (
          <div className="mt-5 grid gap-4 lg:grid-cols-3">
            {/* Column 1: 4-Corner Tyre Matrix & Visor Grime */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                4-Corner Tyre Matrix ({telemetry?.compound ?? "SOFT"})
              </h2>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {(["FL", "FR", "RL", "RR"] as const).map((corner, i) => {
                  const wear = telemetry?.tyreWear[i] ?? 0;
                  const temp = telemetry?.tyreTemp[i] ?? 80;
                  return (
                    <div key={corner} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                      <div className="flex justify-between text-xs text-zinc-400">
                        <span>{corner}</span>
                        <span className={temp >= 115 ? "font-bold text-red-400" : "text-amber-300"}>
                          {temp}°C
                        </span>
                      </div>
                      <div className="mt-1 text-lg font-bold text-white">{wear}%</div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className={`h-full ${wear >= 75
                            ? "bg-red-500"
                            : wear >= 45
                              ? "bg-amber-400"
                              : "bg-emerald-400"
                            }`}
                          style={{ width: `${wear}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Driver Visor Grime Gauge */}
              <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>DRIVER VISOR GRIME</span>
                  <span className="text-amber-300">{telemetry?.visorGrime ?? 0}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full bg-amber-500"
                    style={{ width: `${telemetry?.visorGrime ?? 0}%` }}
                  />
                </div>
              </div>
            </section>

            {/* Column 2: Live 2D Track Radar & Fuel/Speed */}
            <section className="space-y-4">
              <TrackRadar telemetry={telemetry} />

              {/* 60-Second Weather Radar (Engineer-Only Advantage!) */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-400">
                  <span>60s Weather Radar</span>
                  <span className="text-[11px] text-sky-400">
                    WETNESS {Math.round((telemetry?.trackWetness ?? 0) * 100)}%
                  </span>
                </div>
                <div className="mt-3 flex h-14 items-end gap-1 rounded-lg bg-zinc-950 p-2">
                  {(telemetry?.weatherForecast ?? Array(12).fill(0)).map((val, idx) => (
                    <div key={idx} className="flex h-full flex-1 flex-col items-center justify-end">
                      <div
                        className={`w-full rounded-t ${val > 0.55
                            ? "bg-sky-400"
                            : val > 0.15
                              ? "bg-sky-600/80"
                              : "bg-zinc-800"
                          }`}
                        style={{ height: `${Math.max(8, val * 100)}%` }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                  <span>+5s</span>
                  <span>+30s</span>
                  <span>+60s</span>
                </div>
              </div>
            </section>

            {/* Column 3: Remote Overrides & Next Pit Compound Pre-Select */}
            <section className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Remote Engine Mode
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(["LEAN", "RACE", "PUSH"] as EngineMode[]).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => onSendCommand({ type: "SET_ENGINE_MODE", mode })}
                      className={`rounded-lg py-2.5 text-xs font-bold transition ${telemetry?.engineMode === mode
                        ? "bg-red-600 text-white"
                        : "border border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                        }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Remote Brake Bias
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(["FRONT", "BALANCED", "REAR"] as BrakeBias[]).map((bias) => (
                    <button
                      key={bias}
                      onClick={() => onSendCommand({ type: "SET_BRAKE_BIAS", bias })}
                      className={`rounded-lg py-2 text-xs font-bold transition ${telemetry?.brakeBias === bias
                        ? "bg-sky-600 text-white"
                        : "border border-zinc-700 bg-zinc-950 text-zinc-300 hover:bg-zinc-800"
                        }`}
                    >
                      {bias}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-zinc-800 pt-4">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-zinc-400">
                  <span>Pre-Select Pit Tyres</span>
                  {pitStop.selectedCompound && (
                    <span className="text-emerald-400">LOCKED</span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Lock in before the Driver stops in the pit box to avoid a +2.0s penalty.
                </p>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  {COMPOUNDS.map((c) => {
                    const active = pitStop.selectedCompound === c.id;
                    return (
                      <button
                        key={c.id}
                        onClick={() =>
                          onSendCommand({ type: "PRE_SELECT_COMPOUND", compound: c.id })
                        }
                        className={`rounded-lg border py-2 text-xs font-bold transition ${active
                          ? `${c.ring} ${c.color}`
                          : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:bg-zinc-800"
                          }`}
                      >
                        {c.id}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}