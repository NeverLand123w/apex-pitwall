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

const face = Saira_Semi_Condensed({ subsets: ["latin"], weight: ["600", "700", "900"] });
const POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

const TYRE_CHOICES: {
  id: TyreCompound | "KEEP";
  label: string;
  desc: string;
  badge: string;
}[] = [
    { id: "KEEP", label: "KEEP", desc: "+0.0s • Skip swap", badge: "bg-neutral-200 text-black" },
    { id: "SOFT", label: "SOFT", desc: "+2.2s • Fastest", badge: "bg-red-600 text-white" },
    { id: "MEDIUM", label: "MEDIUM", desc: "+2.2s • Balanced", badge: "bg-yellow-300 text-black" },
    { id: "HARD", label: "HARD", desc: "+2.2s • Durable", badge: "bg-white text-black border border-black" },
    { id: "WET", label: "WET", desc: "+2.2s • Rain", badge: "bg-sky-500 text-white" },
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
          className={`pointer-events-none absolute top-20 left-1/2 z-40 w-72 max-w-[90vw] -translate-x-1/2 border-2 border-black bg-white px-5 py-3 text-center text-black shadow-[6px_6px_0_#000] ${face.className} md:top-24 md:w-80`}
        >
          <div className="text-sm font-black uppercase italic">
            {p.pitServiceLabel} — {p.pitRemainingSec.toFixed(1)}s
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden border border-black bg-neutral-200">
            <div
              className="h-full bg-red-600 transition-all duration-75"
              style={{
                width: `${Math.min(100, ((p.pitTotalSec - p.pitRemainingSec) / Math.max(0.1, p.pitTotalSec)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {p.pitMenuOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-3">
          <div
            className={`max-h-[92dvh] w-full max-w-lg overflow-y-auto border-4 border-black bg-white p-5 text-black shadow-[10px_10px_0_#000] ${face.className}`}
          >
            <div className="flex items-end justify-between border-b-2 border-black pb-3">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-red-600">
                  Pit box service
                </p>
                <h2 className="text-3xl font-black uppercase italic leading-none">
                  Choose your stop
                </h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-black uppercase text-neutral-500">Est. time</div>
                <div className="text-3xl font-black leading-none text-red-600">
                  {pitEstimate.totalSec.toFixed(1)}s
                </div>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex justify-between text-xs font-black uppercase">
                <span>Tyres (Current: {hud.compound})</span>
                <span>+{pitEstimate.tyreSec.toFixed(1)}s</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {TYRE_CHOICES.map((c) => {
                  const active = p.pitTyreChoice === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => p.onChangePitTyre(c.id)}
                      className={`border-2 border-black px-2.5 py-2 text-left transition ${active
                          ? "bg-black text-white shadow-[3px_3px_0_#dc2626]"
                          : "bg-white hover:bg-neutral-100"
                        }`}
                    >
                      <span className={`inline-block px-1.5 py-0.5 text-[10px] font-black ${c.badge}`}>
                        {c.label}
                      </span>
                      <div className={`mt-1 text-[11px] font-bold ${active ? "text-neutral-300" : "text-neutral-600"}`}>
                        {c.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t-2 border-black pt-4">
              <label className="flex cursor-pointer items-center justify-between border-2 border-black bg-neutral-50 px-3.5 py-2.5 hover:bg-neutral-100">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={p.pitDoRefuel}
                    onChange={(e) => p.onChangePitRefuel(e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                  <div>
                    <div className="text-sm font-black uppercase">
                      Refuel ({hud.fuelPct}% → 100%)
                    </div>
                  </div>
                </div>
                <span className="text-xs font-black">+{pitEstimate.refuelSec.toFixed(1)}s</span>
              </label>

              <label className="flex cursor-pointer items-center justify-between border-2 border-black bg-neutral-50 px-3.5 py-2.5 hover:bg-neutral-100">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={p.pitDoRepair}
                    onChange={(e) => p.onChangePitRepair(e.target.checked)}
                    className="h-4 w-4 accent-red-600"
                  />
                  <div>
                    <div className="text-sm font-black uppercase">
                      Repair (Wing {hud.frontWingDamage}% • Body {hud.chassisDamage}%)
                    </div>
                  </div>
                </div>
                <span className="text-xs font-black">+{pitEstimate.repairSec.toFixed(1)}s</span>
              </label>
            </div>

            <button
              onClick={() => p.onConfirmPitStop(pitEstimate.totalSec)}
              className="mt-5 w-full -skew-x-6 bg-yellow-300 py-3.5 text-2xl font-black uppercase italic text-black shadow-[5px_5px_0_#000] transition hover:bg-yellow-200"
            >
              Confirm stop ({pitEstimate.totalSec.toFixed(1)}s)
            </button>
          </div>
        </div>
      )}

      {hud.retiredDNF && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3">
          <div
            className={`max-h-[92dvh] w-full max-w-md overflow-y-auto border-4 border-black bg-white p-6 text-center text-black shadow-[10px_10px_0_#dc2626] ${face.className}`}
          >
            <p className="text-xs font-black uppercase tracking-widest text-red-600">
              Race control
            </p>
            <h2 className="mt-1 text-4xl font-black uppercase italic leading-none">
              Car wrecked
            </h2>
            <p className="mt-2 text-sm font-medium text-neutral-600">
              100% damage. Tow back to the garage for a 5.5s rebuild and rejoin!
            </p>
            <button
              onClick={p.onTowToGarage}
              className="mt-5 w-full -skew-x-6 bg-yellow-300 py-3.5 text-2xl font-black uppercase italic text-black shadow-[5px_5px_0_#000] hover:bg-yellow-200"
            >
              Tow to garage (5.5s)
            </button>
            <div className="mt-4 flex gap-2">
              {!p.isMultiplayer && (
                <button
                  onClick={p.onRestart}
                  className="flex-1 border-2 border-black bg-black py-2 text-xs font-black uppercase text-white"
                >
                  Restart
                </button>
              )}
              {p.onExitToLobby && (
                <button
                  onClick={p.onExitToLobby}
                  className="flex-1 border-2 border-black bg-white py-2 text-xs font-black uppercase text-black"
                >
                  {p.isMultiplayer ? "Lobby" : "Exit"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {p.paused && !rc.finished && !hud.retiredDNF && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-3">
          <div
            className={`max-h-[90dvh] w-full max-w-sm overflow-y-auto border-4 border-black bg-white p-4 text-black shadow-[10px_10px_0_#000] sm:max-w-md sm:p-5 ${face.className}`}
          >
            <h2 className="text-center text-3xl font-black uppercase italic leading-none">
              {p.isMultiplayer ? "Live menu" : "Paused"}
            </h2>

            <div className="mt-3 space-y-2 border-2 border-black bg-neutral-50 p-3 text-xs font-bold">
              <div className="flex items-center justify-between">
                <span>Steering Assist</span>
                <button
                  onClick={() => p.onToggleAssist("steeringAssist")}
                  className={`border-2 border-black px-2.5 py-0.5 text-[11px] font-black uppercase ${p.assists.steeringAssist ? "bg-black text-yellow-300" : "bg-white"
                    }`}
                >
                  {p.assists.steeringAssist ? "ON" : "OFF"}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span>Traction Control</span>
                <button
                  onClick={() => p.onToggleAssist("tractionControl")}
                  className={`border-2 border-black px-2.5 py-0.5 text-[11px] font-black uppercase ${p.assists.tractionControl ? "bg-black text-yellow-300" : "bg-white"
                    }`}
                >
                  {p.assists.tractionControl ? "ON" : "OFF"}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span>Sound &amp; Line</span>
                <div className="flex gap-1.5">
                  <button
                    onClick={p.onToggleMute}
                    className={`border-2 border-black px-2 py-0.5 text-[11px] font-black uppercase ${!p.muted ? "bg-black text-yellow-300" : "bg-white"
                      }`}
                  >
                    {p.muted ? "Muted" : "Sound"}
                  </button>
                  <button
                    onClick={p.onToggleRacingLine}
                    className={`border-2 border-black px-2 py-0.5 text-[11px] font-black uppercase ${p.racingLineOn ? "bg-black text-yellow-300" : "bg-white"
                      }`}
                  >
                    Line
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span>Graphics</span>
                <div className="flex gap-1">
                  {(["LOW", "MEDIUM", "HIGH"] as GraphicsPreset[]).map((preset) => (
                    <button
                      key={preset}
                      onClick={() => p.onSetGraphicsPreset(preset)}
                      className={`border-2 border-black px-2 py-0.5 text-[11px] font-black uppercase ${p.graphicsPreset === preset ? "bg-black text-yellow-300" : "bg-white"
                        }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t-2 border-black pt-2">
                <div className="flex items-center justify-between">
                  <span>Touch Controls</span>
                  <div className="flex gap-1.5">
                    {p.touchControlsOn && (
                      <button
                        type="button"
                        onClick={() => setShowTouchEditor((v) => !v)}
                        className={`border-2 border-black px-2 py-0.5 text-[11px] font-black uppercase ${showTouchEditor ? "bg-red-600 text-white" : "bg-yellow-300 text-black"
                          }`}
                      >
                        {showTouchEditor ? "Done" : "Customize"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (p.touchControlsOn) setShowTouchEditor(false);
                        p.onToggleTouchControls();
                      }}
                      className={`border-2 border-black px-2.5 py-0.5 text-[11px] font-black uppercase ${p.touchControlsOn ? "bg-black text-yellow-300" : "bg-white"
                        }`}
                    >
                      {p.touchControlsOn ? "ON" : "OFF"}
                    </button>
                  </div>
                </div>

                {p.touchControlsOn && showTouchEditor && (
                  <div className="mt-2.5 space-y-2.5 border-2 border-black bg-white p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] uppercase">Size</span>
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
                            className={`border-2 border-black px-2 py-0.5 text-[11px] font-black ${p.touchConfig.size === opt.id ? "bg-yellow-300 text-black" : "bg-white"
                              }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[11px] uppercase">Layout</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => p.onChangeTouchConfig({ layout: "STANDARD" })}
                          className={`border-2 border-black px-2 py-0.5 text-[10px] font-black uppercase ${p.touchConfig.layout === "STANDARD" ? "bg-black text-yellow-300" : "bg-white"
                            }`}
                        >
                          Steer Left
                        </button>
                        <button
                          type="button"
                          onClick={() => p.onChangeTouchConfig({ layout: "SWAP" })}
                          className={`border-2 border-black px-2 py-0.5 text-[10px] font-black uppercase ${p.touchConfig.layout === "SWAP" ? "bg-black text-yellow-300" : "bg-white"
                            }`}
                        >
                          Steer Right
                        </button>
                      </div>
                    </div>

                    <label className="block">
                      <div className="flex justify-between text-[11px] uppercase">
                        <span>Opacity</span>
                        <span>{p.touchConfig.opacity}%</span>
                      </div>
                      <input
                        type="range"
                        min={30}
                        max={95}
                        value={p.touchConfig.opacity}
                        onChange={(e) => p.onChangeTouchConfig({ opacity: Number(e.target.value) })}
                        className="mt-1 w-full accent-red-600"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] uppercase">
                        <span>Spacing</span>
                        <span>{p.touchConfig.gap}px</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={24}
                        value={p.touchConfig.gap}
                        onChange={(e) => p.onChangeTouchConfig({ gap: Number(e.target.value) })}
                        className="mt-1 w-full accent-red-600"
                      />
                    </label>

                    <label className="block">
                      <div className="flex justify-between text-[11px] uppercase">
                        <span>Edge offset</span>
                        <span>{p.touchConfig.edgeOffset}px</span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={44}
                        value={p.touchConfig.edgeOffset}
                        onChange={(e) =>
                          p.onChangeTouchConfig({ edgeOffset: Number(e.target.value) })
                        }
                        className="mt-1 w-full accent-red-600"
                      />
                    </label>

                    <div className="flex items-center justify-between">
                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] uppercase">
                        <input
                          type="checkbox"
                          checked={p.touchConfig.showErs}
                          onChange={(e) => p.onChangeTouchConfig({ showErs: e.target.checked })}
                          className="h-3.5 w-3.5 accent-red-600"
                        />
                        Show ERS
                      </label>
                      <button
                        type="button"
                        onClick={p.onResetTouchConfig}
                        className="text-[11px] font-black underline"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {!showTouchEditor && (
              <div className="mt-3 max-h-32 overflow-y-auto border-2 border-black bg-white text-xs font-bold">
                {hud.standings.map((row) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between border-b border-neutral-200 px-2.5 py-1 ${row.isPlayer ? "bg-yellow-300 font-black" : ""
                      }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-5">P{row.position}</span>
                      <span className="h-2.5 w-2" style={{ backgroundColor: row.color }} />
                      <span>{row.name}</span>
                    </span>
                    <span className="font-mono text-[11px]">
                      {row.position === 1 ? "LEAD" : `+${row.gapSec.toFixed(1)}s`}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {canTowNow && !showTouchEditor && (
              <button
                onClick={p.onTowToGarage}
                className="mt-2.5 w-full border-2 border-black bg-red-600 py-2 text-xs font-black uppercase text-white hover:bg-red-700"
              >
                Tow to garage &amp; repair
              </button>
            )}

            <div className="mt-3 flex gap-2">
              <button
                onClick={() => {
                  setShowTouchEditor(false);
                  p.onResume();
                }}
                className="flex-1 -skew-x-6 bg-yellow-300 py-2.5 text-lg font-black uppercase italic text-black shadow-[4px_4px_0_#000] hover:bg-yellow-200"
              >
                Resume
              </button>
              {!p.isMultiplayer && (
                <button
                  onClick={p.onRestart}
                  className="flex-1 border-2 border-black bg-black py-2.5 text-xs font-black uppercase text-white"
                >
                  Restart
                </button>
              )}
              {p.onExitToLobby && (
                <button
                  onClick={p.onExitToLobby}
                  className="flex-1 border-2 border-black bg-white py-2.5 text-xs font-black uppercase text-black"
                >
                  {p.isMultiplayer ? "Lobby" : p.isDaily ? "Board" : "Tracks"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {rc.finished && !hud.retiredDNF && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-red-600/95 p-3">
          <div
            className={`max-h-[92dvh] w-full max-w-2xl overflow-y-auto border-4 border-black bg-white p-5 text-black shadow-[10px_10px_0_#000] sm:p-6 ${face.className}`}
          >
            <div className="flex flex-wrap items-end justify-between gap-2 border-b-4 border-black pb-3">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-red-600">
                  {p.isDaily ? "Daily time trial complete" : "Official race results"}
                </p>
                <h2 className="text-4xl font-black uppercase italic leading-none">
                  {p.isDaily
                    ? `Best ${formatLapTime(rc.bestLapMs)}`
                    : `Finished P${hud.position}`}
                </h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-black uppercase text-neutral-500">Fastest lap</div>
                <div className="font-mono text-lg font-black text-red-600">
                  {formatLapTime(rc.bestLapMs)}
                </div>
              </div>
            </div>

            {!p.isDaily && (
              <div className="mt-4 grid grid-cols-3 items-end gap-2 px-1 sm:gap-3 sm:px-4">
                {[
                  { idx: 1, medal: "2ND", height: "h-20 sm:h-24", bg: "bg-neutral-200 text-black" },
                  { idx: 0, medal: "1ST 🏆", height: "h-24 sm:h-32", bg: "bg-yellow-300 text-black" },
                  { idx: 2, medal: "3RD", height: "h-16 sm:h-20", bg: "bg-red-600 text-white" },
                ].map((step) => {
                  const driver = hud.standings[step.idx];
                  if (!driver) return <div key={step.idx} />;
                  return (
                    <div key={step.idx} className="flex flex-col items-center">
                      <div className="mb-1 flex items-center gap-1 text-xs font-black uppercase sm:text-sm">
                        <span className="h-3 w-2 border border-black" style={{ background: driver.color }} />
                        <span className="truncate">{driver.name}</span>
                      </div>
                      <div
                        className={`flex w-full flex-col items-center justify-center border-2 border-b-0 border-black ${step.height} ${step.bg}`}
                      >
                        <div className="text-lg font-black italic sm:text-2xl">{step.medal}</div>
                        <div className="font-mono text-[11px] font-bold">
                          {driver.position === 1 ? "WIN" : `+${driver.gapSec.toFixed(1)}s`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-4 max-h-48 overflow-y-auto border-2 border-black">
              <div className="grid grid-cols-12 bg-black px-3 py-1.5 text-[11px] font-black uppercase text-yellow-300">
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
                    className={`grid grid-cols-12 items-center border-b border-neutral-200 px-3 py-1.5 text-xs font-bold sm:text-sm ${row.isPlayer ? "bg-yellow-300 font-black" : ""
                      }`}
                  >
                    <span className="col-span-2">P{row.position}</span>
                    <span className="col-span-4 flex items-center gap-1.5 truncate">
                      <span className="h-3 w-2 border border-black" style={{ background: row.color }} />
                      <span className="truncate">{row.name}</span>
                    </span>
                    <span className="col-span-2 text-center font-mono">{row.pitStopsDone}</span>
                    <span className="col-span-2 text-right font-mono text-xs">
                      {row.position === 1 ? "WIN" : `+${row.gapSec.toFixed(1)}s`}
                    </span>
                    <span className="col-span-2 text-right font-black text-red-600">
                      {pts > 0 ? `+${pts}` : "—"}
                    </span>
                  </div>
                );
              })}
            </div>

            {rc.penaltySec > 0 && (
              <div className="mt-3 border-2 border-black bg-red-600 px-3 py-2 text-xs font-bold text-white">
                Penalties applied: <strong>+{rc.penaltySec}s</strong> (
                {rc.stewardPenalties.map((pen) => `${pen.ruleCode} +${pen.seconds}s`).join(" • ")})
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                onClick={handleDownloadCard}
                className="border-2 border-black bg-white py-2.5 text-xs font-black uppercase shadow-[3px_3px_0_#000] hover:bg-neutral-100"
              >
                Download podium card (PNG)
              </button>
              <button
                onClick={() => void handleCopyBeatMyTime()}
                className="border-2 border-black bg-black py-2.5 text-xs font-black uppercase text-yellow-300 shadow-[3px_3px_0_#dc2626] hover:bg-neutral-800"
              >
                {copiedChallenge ? "✓ Challenge link copied" : 'Copy "Beat my time" link'}
              </button>
            </div>

            <div className="mt-4 flex gap-3">
              {!p.isMultiplayer && (
                <button
                  onClick={p.onRestart}
                  className="flex-1 -skew-x-6 bg-yellow-300 py-3 text-2xl font-black uppercase italic text-black shadow-[5px_5px_0_#000] hover:bg-yellow-200"
                >
                  Race again
                </button>
              )}
              {p.onExitToLobby && (
                <button
                  onClick={p.onExitToLobby}
                  className="flex-1 border-2 border-black bg-white py-3 text-sm font-black uppercase text-black hover:bg-neutral-100"
                >
                  {p.isMultiplayer
                    ? "Back to lobby"
                    : p.isDaily
                      ? "Leaderboard"
                      : "Change track"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}