// apps/web/src/components/RaceModals.tsx
"use client";

import { useMemo, useState } from "react";
import { Saira_Semi_Condensed } from "next/font/google";
import type { DrivingAssists, GraphicsPreset, TyreCompound } from "@apex/shared";
import { formatLapTime } from "@/engine/raceControl";
import { useHudSnapshot, type HudStore } from "@/engine/hudStore";
import { downloadRaceShareCard } from "@/lib/shareCard";
import type {
  MobileControlsConfig,
  TouchButtonSize,
} from "@/lib/mobileControlsConfig";

const face = Saira_Semi_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"] });
const POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

const TYRE_CHOICES: {
  id: TyreCompound | "KEEP";
  label: string;
  desc: string;
  border: string;
}[] = [
  { id: "KEEP", label: "KEEP CURRENT", desc: "+0.0s • Skip tyre change", border: "border-zinc-500 text-zinc-200" },
  { id: "SOFT", label: "SOFT", desc: "+2.2s • Fastest (2-3 Laps)", border: "border-red-500 text-red-300" },
  { id: "MEDIUM", label: "MEDIUM", desc: "+2.2s • Balanced (4-5 Laps)", border: "border-amber-400 text-amber-300" },
  { id: "HARD", label: "HARD", desc: "+2.2s • Endurance (No-Stop)", border: "border-zinc-200 text-zinc-100" },
  { id: "WET", label: "WET", desc: "+2.2s • Rain & Standing Water", border: "border-sky-400 text-sky-300" },
];

interface RaceModalsProps {
  store: HudStore;
  trackName: string;
  playerName: string;
  isMultiplayer: boolean;
  isDaily?: boolean;
  paused: boolean;
  muted: boolean;
  racingLineOn: boolean;
  touchControlsOn: boolean;
  touchConfig: MobileControlsConfig;
  pitMenuOpen: boolean;
  pitTyreChoice: TyreCompound | "KEEP";
  pitDoRefuel: boolean;
  pitDoRepair: boolean;
  pitServicing: boolean;
  pitRemainingSec: number;
  pitTotalSec: number;
  pitServiceLabel: string;
  assists: DrivingAssists;
  graphicsPreset: GraphicsPreset;
  onChangePitTyre: (c: TyreCompound | "KEEP") => void;
  onChangePitRefuel: (v: boolean) => void;
  onChangePitRepair: (v: boolean) => void;
  onConfirmPitStop: (totalSec: number) => void;
  onToggleAssist: (key: keyof DrivingAssists) => void;
  onSetGraphicsPreset: (p: GraphicsPreset) => void;
  onToggleMute: () => void;
  onToggleRacingLine: () => void;
  onToggleTouchControls: () => void;
  onChangeTouchConfig: (partial: Partial<MobileControlsConfig>) => void;
  onResetTouchConfig: () => void;
  onResume: () => void;
  onRestart: () => void;
  onTowToGarage: () => void;
  onExitToLobby?: () => void;
}

export function RaceModals(p: RaceModalsProps) {
  const hud = useHudSnapshot(p.store);
  const [copiedChallenge, setCopiedChallenge] = useState(false);
  const [showTouchEditor, setShowTouchEditor] = useState(false);

  const pitEstimate = useMemo(() => {
    const fuelMissingPct = Math.max(0, 100 - (hud?.fuelPct ?? 100));
    const wingDmg = hud?.frontWingDamage ?? 0;
    const bodyDmg = hud?.chassisDamage ?? 0;

    const tyreSec = p.pitTyreChoice === "KEEP" ? 0 : 2.2;
    const refuelSec = p.pitDoRefuel ? Number((fuelMissingPct * 0.045).toFixed(1)) : 0;
    const repairSec = p.pitDoRepair
      ? Number((wingDmg * 0.055 + bodyDmg * 0.045).toFixed(1))
      : 0;
    const totalSec = Number(Math.max(0.8, 0.6 + tyreSec + refuelSec + repairSec).toFixed(1));
    return { tyreSec, refuelSec, repairSec, totalSec };
  }, [
    hud?.fuelPct,
    hud?.frontWingDamage,
    hud?.chassisDamage,
    p.pitTyreChoice,
    p.pitDoRefuel,
    p.pitDoRepair,
  ]);

  if (!hud) return null;
  const rc = hud.raceControl;
  const canTowNow = rc.startPhase === "GO" && !p.pitServicing && !rc.finished;

  const getChallengeUrl = () => {
    if (typeof window === "undefined") return "";
    return p.isDaily ? `${window.location.origin}/daily` : window.location.href;
  };

  const handleDownloadCard = () => {
    downloadRaceShareCard({
      driverName: p.playerName,
      trackName: p.trackName,
      position: hud.position,
      totalCars: hud.totalCars,
      bestLapMs: rc.bestLapMs,
      totalRaceMs: rc.totalRaceMs,
      compoundsUsed: rc.compoundsUsed,
      penaltySec: rc.penaltySec,
      challengeUrl: getChallengeUrl(),
      isDaily: p.isDaily,
    });
  };

  const handleCopyBeatMyTime = async () => {
    const lapText = formatLapTime(rc.bestLapMs);
    const msg = p.isDaily
      ? `I just set ${lapText} on today's APEX PITWALL GP Daily Circuit (${p.trackName})! Beat my ghost: ${getChallengeUrl()}`
      : `I finished P${hud.position}/${hud.totalCars} on ${p.trackName} (Best Lap ${lapText}) in APEX PITWALL GP! Beat my time: ${getChallengeUrl()}`;
    await navigator.clipboard.writeText(msg);
    setCopiedChallenge(true);
    setTimeout(() => setCopiedChallenge(false), 2400);
  };

  return (
    <>
      {p.pitServicing && (
        <div
          className={`pointer-events-none absolute top-20 left-1/2 z-40 w-72 max-w-[90vw] -translate-x-1/2 rounded border border-white/10 bg-[#12161c]/95 px-5 py-3 text-center ${face.className} shadow-2xl md:top-24 md:w-80`}
        >
          <div className="text-sm font-bold text-amber-300">
            {p.pitServiceLabel} — {p.pitRemainingSec.toFixed(1)}s
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-amber-400 transition-all duration-75"
              style={{
                width: `${Math.min(100, ((p.pitTotalSec - p.pitRemainingSec) / Math.max(0.1, p.pitTotalSec)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {p.pitMenuOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs">
          <div
            className={`max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-md border border-white/10 bg-[#12161c] p-4 sm:p-6 ${face.className} text-zinc-100 shadow-2xl`}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <div className="text-[10px] font-bold uppercase text-amber-400">
                  Pit Box Strategy Menu
                </div>
                <h2 className="text-lg font-bold text-white sm:text-xl">CONFIGURE PIT SERVICE</h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-zinc-400">EST. STOP</div>
                <div className="text-xl font-bold text-emerald-400 sm:text-2xl">
                  {pitEstimate.totalSec.toFixed(1)}s
                </div>
              </div>
            </div>

            <div className="mt-3.5">
              <div className="flex justify-between text-[11px] font-bold text-zinc-400">
                <span>1. TYRES (CURRENT: {hud.compound})</span>
                <span className="text-amber-300">+{pitEstimate.tyreSec.toFixed(1)}s</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {TYRE_CHOICES.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => p.onChangePitTyre(c.id)}
                    className={`rounded border-2 px-2.5 py-2 text-left transition ${
                      p.pitTyreChoice === c.id
                        ? `${c.border} bg-zinc-800`
                        : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700"
                    }`}
                  >
                    <div className="text-xs font-bold">{c.label}</div>
                    <div className="mt-0.5 text-[9px] text-zinc-400">{c.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3.5 space-y-2 border-t border-zinc-800 pt-3.5">
              <label className="flex cursor-pointer items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 hover:border-zinc-700">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={p.pitDoRefuel}
                    onChange={(e) => p.onChangePitRefuel(e.target.checked)}
                    className="h-4 w-4 accent-emerald-400"
                  />
                  <div>
                    <div className="text-xs font-bold text-white">
                      Refuel Tank ({hud.fuelPct}% → 100%)
                    </div>
                    <div className="text-[10px] text-zinc-400">Time scales with missing fuel</div>
                  </div>
                </div>
                <span className="text-xs font-bold text-amber-300">
                  +{pitEstimate.refuelSec.toFixed(1)}s
                </span>
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 hover:border-zinc-700">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={p.pitDoRepair}
                    onChange={(e) => p.onChangePitRepair(e.target.checked)}
                    className="h-4 w-4 accent-red-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-white">
                      Repair Damage (Wing {hud.frontWingDamage}% • Body {hud.chassisDamage}%)
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Time scales with structural damage
                    </div>
                  </div>
                </div>
                <span className="text-xs font-bold text-amber-300">
                  +{pitEstimate.repairSec.toFixed(1)}s
                </span>
              </label>
            </div>

            <button
              onClick={() => p.onConfirmPitStop(pitEstimate.totalSec)}
              className="mt-4 w-full rounded bg-emerald-500 py-3 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
            >
              CONFIRM SERVICE ({pitEstimate.totalSec.toFixed(1)}s STOP)
            </button>
          </div>
        </div>
      )}

      {hud.retiredDNF && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm">
          <div
            className={`max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-md border border-red-500/60 bg-[#12161c] p-5 text-center sm:p-6 ${face.className}`}
          >
            <p className="text-xs font-bold uppercase text-red-500">Race Control • Car Wrecked</p>
            <h2 className="mt-1 text-2xl font-bold text-white sm:text-3xl">TERMINAL DAMAGE</h2>
            <p className="mt-2 text-xs text-zinc-400">
              Chassis reached 100% damage. Tow back to the garage for a 5.5s rebuild and rejoin!
            </p>
            <button
              onClick={p.onTowToGarage}
              className="mt-4 w-full rounded bg-amber-400 py-3 text-sm font-bold text-zinc-950 hover:bg-amber-300"
            >
              RETURN TO GARAGE (TOW TO PITS • 5.5s)
            </button>
            <div className="mt-3 flex gap-2">
              {!p.isMultiplayer && (
                <button
                  onClick={p.onRestart}
                  className="flex-1 rounded-lg bg-red-600 py-2 text-xs font-bold text-white hover:bg-red-500"
                >
                  Restart Race
                </button>
              )}
              {p.onExitToLobby && (
                <button
                  onClick={p.onExitToLobby}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 py-2 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
                >
                  {p.isMultiplayer ? "Return Lobby (Host)" : "Exit"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {p.paused && !rc.finished && !hud.retiredDNF && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3 backdrop-blur-xs">
          <div
            className={`max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-md border border-zinc-700 bg-[#12161c]/95 p-4 sm:max-w-md sm:p-5 ${face.className} text-zinc-100`}
          >
            <h2 className="text-center text-lg font-bold text-white sm:text-xl">
              {p.isMultiplayer ? "ONLINE RACE MENU (LIVE)" : "RACE PAUSED"}
            </h2>

            <div className="mt-3 space-y-2 rounded border border-zinc-800 bg-zinc-950 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-300">Steering Assist</span>
                <button
                  onClick={() => p.onToggleAssist("steeringAssist")}
                  className={`rounded px-2.5 py-1 font-bold ${
                    p.assists.steeringAssist
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {p.assists.steeringAssist ? "ON" : "OFF"}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-300">Traction Control (TC)</span>
                <button
                  onClick={() => p.onToggleAssist("tractionControl")}
                  className={`rounded px-2.5 py-1 font-bold ${
                    p.assists.tractionControl
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {p.assists.tractionControl ? "ON" : "OFF"}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-300">Audio &amp; Braking Line</span>
                <div className="flex gap-1.5">
                  <button
                    onClick={p.onToggleMute}
                    className={`rounded px-2 py-1 text-[11px] font-bold ${
                      !p.muted ? "bg-emerald-500/20 text-emerald-300" : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    {p.muted ? "Muted" : "Sound"}
                  </button>
                  <button
                    onClick={p.onToggleRacingLine}
                    className={`rounded px-2 py-1 text-[11px] font-bold ${
                      p.racingLineOn
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-zinc-800 text-zinc-400"
                    }`}
                  >
                    Line
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-300">Graphics</span>
                <div className="flex gap-1">
                  {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
                    <button
                      key={preset}
                      onClick={() => p.onSetGraphicsPreset(preset)}
                      className={`rounded px-2 py-1 text-[11px] font-bold ${
                        p.graphicsPreset === preset
                          ? "bg-sky-500 text-zinc-950"
                          : "bg-zinc-800 text-zinc-400 hover:text-white"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Touch Controls Toggle & Live Button Customizer */}
              <div className="border-t border-zinc-800 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-300">Touch Controls</span>
                  <div className="flex gap-1.5">
                    {p.touchControlsOn && (
                      <button
                        type="button"
                        onClick={() => setShowTouchEditor((v) => !v)}
                        className={`rounded px-2 py-1 text-[11px] font-bold ${
                          showTouchEditor
                            ? "bg-amber-400 text-zinc-950"
                            : "bg-zinc-800 text-amber-300 hover:bg-zinc-700"
                        }`}
                      >
                        {showTouchEditor ? "Hide Editor" : "Customize"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (p.touchControlsOn) setShowTouchEditor(false);
                        p.onToggleTouchControls();
                      }}
                      className={`rounded px-2.5 py-1 font-bold ${
                        p.touchControlsOn
                          ? "bg-sky-500/20 text-sky-300"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {p.touchControlsOn ? "ON" : "OFF"}
                    </button>
                  </div>
                </div>

                {p.touchControlsOn && showTouchEditor && (
                  <div className="mt-2.5 space-y-2.5 rounded border border-amber-400/25 bg-zinc-900/90 p-2.5">
                    {/* Button Size */}
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Button Size</span>
                      <div className="flex gap-1">
                        {(
                          [
                            { id: "SM", label: "S" },
                            { id: "MD", label: "M" },
                            { id: "LG", label: "L" },
                            { id: "XL", label: "XL" },
                          ] as { id: TouchButtonSize; label: string }[]
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => p.onChangeTouchConfig({ size: opt.id })}
                            className={`rounded px-2.5 py-1 text-[11px] font-bold ${
                              p.touchConfig.size === opt.id
                                ? "bg-amber-400 text-zinc-950"
                                : "bg-zinc-800 text-zinc-300"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Hand Layout */}
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">Hand Layout</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => p.onChangeTouchConfig({ layout: "STANDARD" })}
                          className={`rounded px-2 py-1 text-[10px] font-bold ${
                            p.touchConfig.layout === "STANDARD"
                              ? "bg-sky-500 text-zinc-950"
                              : "bg-zinc-800 text-zinc-300"
                          }`}
                        >
                          Steer Left
                        </button>
                        <button
                          type="button"
                          onClick={() => p.onChangeTouchConfig({ layout: "SWAP" })}
                          className={`rounded px-2 py-1 text-[10px] font-bold ${
                            p.touchConfig.layout === "SWAP"
                              ? "bg-sky-500 text-zinc-950"
                              : "bg-zinc-800 text-zinc-300"
                          }`}
                        >
                          Steer Right
                        </button>
                      </div>
                    </div>

                    {/* Opacity Slider */}
                    <label className="block">
                      <div className="flex justify-between text-[11px] text-zinc-400">
                        <span>Opacity</span>
                        <span className="text-zinc-200">{p.touchConfig.opacity}%</span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={95}
                        value={p.touchConfig.opacity}
                        onChange={(e) =>
                          p.onChangeTouchConfig({ opacity: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-amber-400"
                      />
                    </label>

                    {/* Gap Slider */}
                    <label className="block">
                      <div className="flex justify-between text-[11px] text-zinc-400">
                        <span>Button Spacing</span>
                        <span className="text-zinc-200">{p.touchConfig.gap}px</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={24}
                        value={p.touchConfig.gap}
                        onChange={(e) => p.onChangeTouchConfig({ gap: Number(e.target.value) })}
                        className="mt-1 w-full accent-amber-400"
                      />
                    </label>

                    {/* Edge Offset Slider */}
                    <label className="block">
                      <div className="flex justify-between text-[11px] text-zinc-400">
                        <span>Distance From Edge</span>
                        <span className="text-zinc-200">{p.touchConfig.edgeOffset}px</span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={44}
                        value={p.touchConfig.edgeOffset}
                        onChange={(e) =>
                          p.onChangeTouchConfig({ edgeOffset: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-amber-400"
                      />
                    </label>

                    {/* ERS Visibility & Reset */}
                    <div className="flex items-center justify-between pt-0.5">
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                        <input
                          type="checkbox"
                          checked={p.touchConfig.showErs}
                          onChange={(e) => p.onChangeTouchConfig({ showErs: e.target.checked })}
                          className="h-3.5 w-3.5 accent-sky-400"
                        />
                        Show ERS Button
                      </label>
                      <button
                        type="button"
                        onClick={p.onResetTouchConfig}
                        className="text-[11px] font-bold text-zinc-400 underline hover:text-white"
                      >
                        Reset
                      </button>
                    </div>
                    <p className="text-center text-[10px] text-amber-300/80">
                      Preview buttons update live behind this menu
                    </p>
                  </div>
                )}
              </div>
            </div>

            {!showTouchEditor && (
              <div className="mt-3 max-h-32 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2 text-xs">
                {hud.standings.map((row) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between rounded px-2 py-1 ${
                      row.isPlayer ? "bg-red-600/30 font-bold text-white" : "text-zinc-300"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-5 text-zinc-500">P{row.position}</span>
                      <span
                        className="h-2.5 w-1 rounded-full"
                        style={{ backgroundColor: row.color }}
                      />
                      <span>{row.name}</span>
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {row.position === 1 ? "LEADER" : `+${row.gapSec.toFixed(1)}s`}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {canTowNow && !showTouchEditor && (
              <button
                onClick={p.onTowToGarage}
                className="mt-2.5 w-full rounded border border-amber-400/60 bg-amber-500/20 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/30"
              >
                TOW TO GARAGE &amp; FULL REPAIR
              </button>
            )}

            <div className="mt-2.5 flex justify-center gap-2">
              <button
                onClick={() => {
                  setShowTouchEditor(false);
                  p.onResume();
                }}
                className="flex-1 rounded-lg bg-red-600 py-2.5 text-xs font-bold text-white hover:bg-red-500"
              >
                Resume
              </button>
              {!p.isMultiplayer && (
                <button
                  onClick={p.onRestart}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 py-2.5 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
                >
                  Restart
                </button>
              )}
              {p.onExitToLobby && (
                <button
                  onClick={p.onExitToLobby}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 py-2.5 text-xs font-bold text-zinc-300 hover:bg-zinc-800"
                >
                  {p.isMultiplayer ? "Lobby" : p.isDaily ? "Board" : "Tracks"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {rc.finished && !hud.retiredDNF && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm">
          <div
            className={`max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/15 bg-[#12161c] p-4 sm:p-6 ${face.className} tabular-nums text-[#e8ecf1] shadow-2xl`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#2fbf71]">
                  {p.isDaily
                    ? "Daily Circuit Time Trial Complete"
                    : "Official Race Control Classification"}
                </p>
                <h2 className="text-2xl font-bold text-white sm:text-3xl">
                  {p.isDaily
                    ? `BEST LAP: ${formatLapTime(rc.bestLapMs)}`
                    : `GRAND PRIX PODIUM • P${hud.position}`}
                </h2>
              </div>
              <div className="text-right">
                <div className="text-xs text-[#8a94a3]">FASTEST LAP</div>
                <div className="text-lg font-bold text-purple-400">
                  {formatLapTime(rc.bestLapMs)}
                </div>
              </div>
            </div>

            {!p.isDaily && (
              <div className="mt-4 grid grid-cols-3 items-end gap-2 px-1 sm:gap-3 sm:px-4">
                {[
                  { idx: 1, medal: "2ND", height: "h-20 sm:h-24", accent: "border-zinc-300 bg-zinc-400/15 text-zinc-200" },
                  { idx: 0, medal: "1ST 🏆", height: "h-24 sm:h-32", accent: "border-amber-400 bg-amber-400/20 text-amber-300" },
                  { idx: 2, medal: "3RD", height: "h-16 sm:h-20", accent: "border-orange-500 bg-orange-500/15 text-orange-300" },
                ].map((step) => {
                  const driver = hud.standings[step.idx];
                  if (!driver) return <div key={step.idx} />;
                  return (
                    <div key={step.idx} className="flex flex-col items-center">
                      <div className="mb-1 flex items-center gap-1 text-xs font-bold text-white sm:text-sm">
                        <span className="h-3 w-1.5" style={{ background: driver.color }} />
                        <span className="truncate">{driver.name}</span>
                      </div>
                      <div
                        className={`flex w-full flex-col items-center justify-center rounded-t-md border-t-4 ${step.height} ${step.accent}`}
                      >
                        <div className="text-base font-bold sm:text-xl">{step.medal}</div>
                        <div className="text-[11px] text-[#c3cad4] sm:text-xs">
                          {driver.position === 1 ? "WINNER" : `+${driver.gapSec.toFixed(1)}s`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-4 max-h-48 overflow-y-auto rounded-md border border-white/10 bg-[#0b0e12]">
              <div className="grid grid-cols-12 border-b border-white/10 px-3 py-1.5 text-[11px] font-bold uppercase text-[#8a94a3]">
                <span className="col-span-2">Pos</span>
                <span className="col-span-4">Driver</span>
                <span className="col-span-2 text-center">Pits</span>
                <span className="col-span-2 text-right">Gap</span>
                <span className="col-span-2 text-right">Pts</span>
              </div>
              {hud.standings.map((row) => {
                const pts = POINTS_TABLE[row.position - 1] ?? 0;
                return (
                  <div
                    key={row.id}
                    className={`grid grid-cols-12 items-center border-b border-white/5 px-3 py-1.5 text-xs sm:text-sm ${
                      row.isPlayer ? "bg-red-600/25 font-bold text-white" : "text-[#d4dce6]"
                    }`}
                  >
                    <span className="col-span-2 font-bold text-[#8a94a3]">P{row.position}</span>
                    <span className="col-span-4 flex items-center gap-1.5 truncate">
                      <span className="h-3.5 w-1" style={{ background: row.color }} />
                      <span className="truncate">{row.name}</span>
                    </span>
                    <span className="col-span-2 text-center text-xs text-[#8a94a3]">
                      {row.pitStopsDone}
                    </span>
                    <span className="col-span-2 text-right text-xs text-[#8a94a3]">
                      {row.position === 1 ? "WIN" : `+${row.gapSec.toFixed(1)}s`}
                    </span>
                    <span className="col-span-2 text-right font-bold text-[#2fbf71]">
                      {pts > 0 ? `+${pts}` : "—"}
                    </span>
                  </div>
                );
              })}
            </div>

            {rc.penaltySec > 0 && (
              <div className="mt-3 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                Your Applied Penalties: <strong>+{rc.penaltySec}s</strong> (
                {rc.stewardPenalties.map((pen) => `${pen.ruleCode} +${pen.seconds}s`).join(" • ")})
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                onClick={handleDownloadCard}
                className="rounded border border-sky-400/50 bg-sky-500/15 py-2.5 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
              >
                Download Podium Card (PNG)
              </button>
              <button
                onClick={() => void handleCopyBeatMyTime()}
                className="rounded border border-amber-400/50 bg-amber-500/15 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
              >
                {copiedChallenge ? "Challenge Link Copied ✓" : 'Copy "Beat My Time" Invite'}
              </button>
            </div>

            <div className="mt-3 flex gap-3">
              {!p.isMultiplayer && (
                <button
                  onClick={p.onRestart}
                  className="flex-1 rounded bg-red-600 py-3 text-sm font-bold text-white hover:bg-red-500"
                >
                  Race Again
                </button>
              )}
              {p.onExitToLobby && (
                <button
                  onClick={p.onExitToLobby}
                  className="flex-1 rounded border border-white/15 bg-zinc-800 py-3 text-sm font-bold text-zinc-100 hover:bg-zinc-700"
                >
                  {p.isMultiplayer
                    ? "Back to Paddock (Host)"
                    : p.isDaily
                      ? "Daily Leaderboard"
                      : "Tracks & Setup"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}