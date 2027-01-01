// apps/web/src/components/RaceHud.tsx
"use client";

import type { ReactNode } from "react";
import { Saira_Semi_Condensed } from "next/font/google";
import type { GraphicsPreset } from "@apex/shared";
import { formatLapTime, formatSectorTime } from "@/engine/raceControl";
import { useHudSnapshot, type HudStore, type HudSnapshot } from "@/engine/hudStore";
import { ProximityArrows } from "@/components/ProximityArrows";
import { AssettoMinimap, type MinimapMode } from "@/components/AssettoMinimap";
import type { BuiltTrack } from "@/engine/tracks/circuits";

const face = Saira_Semi_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"] });
const PANEL = "rounded-md bg-[#12161c]/90 ring-1 ring-white/10";
const MUTED = "text-[#8a94a3]";

export type NoticeTone = "info" | "warn" | "danger" | "good";
const TONE: Record<NoticeTone, string> = {
  info: "#4aa8ff",
  warn: "#f2b600",
  danger: "#e5383b",
  good: "#2fbf71",
};

export interface RaceNotice {
  title: string;
  detail?: string;
  tone: NoticeTone;
}

interface RaceHudLayerProps {
  store: HudStore;
  track: BuiltTrack;
  playerColor: string;
  personalPitBox: { x: number; y: number };
  stewardBanner: { title: string; detail: string; tone: "amber" | "red" | "emerald" } | null;
  pitMenuOpen: boolean;
  pitServicing: boolean;
  muted: boolean;
  camera: string;
  lineOn: boolean;
  minimapMode: MinimapMode;
  graphicsPreset: GraphicsPreset;
  paused: boolean;
  multiplayer: boolean;
  isTouchDevice?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onMute: () => void;
  onCamera: () => void;
  onLine: () => void;
  onCycleMinimap: () => void;
  onCycleGraphics: () => void;
  onMenu: () => void;
  onTow: () => void;
}

function deriveAlert(hud: HudSnapshot, pitMenuOpen: boolean, pitServicing: boolean): RaceNotice | null {
  const rc = hud.raceControl;
  if (rc.startPhase !== "GO" || rc.finished || hud.retiredDNF || pitMenuOpen || pitServicing) {
    return null;
  }

  const maxTemp = Math.max(...hud.tyreTemp);
  const maxWear = Math.max(...hud.tyreWear);
  const wetPct = Math.round(hud.trackWetness * 100);

  if (hud.scSpeedViolation) {
    return { tone: "danger", title: "SLOW DOWN — SAFETY CAR", detail: "Under 195 km/h!" };
  }
  if (hud.frontWingDamage >= 35 || hud.chassisDamage >= 35) {
    return {
      tone: "danger",
      title: `DAMAGE ${Math.max(hud.frontWingDamage, hud.chassisDamage)}%`,
      detail: "Box or Tow to repair",
    };
  }
  if (hud.trackWetness > 0.22 && hud.compound !== "WET") {
    return { tone: "danger", title: `WET ${wetPct}% — BOX FOR WETS`, detail: "Slicks sliding" };
  }
  if (hud.trackWetness < 0.12 && hud.compound === "WET") {
    return { tone: "warn", title: "DRY — BOX FOR SLICKS", detail: "Wets overheating" };
  }
  if (hud.surface === "GRASS" && hud.speedKmh > 25) {
    return { tone: "warn", title: `OFF-TRACK (${rc.trackLimitStrikes}/3)`, detail: "Stay on track" };
  }
  if (hud.warnings.grip) {
    return { tone: "danger", title: `TYRES ${maxWear}% — BOX`, detail: "Low grip" };
  }
  if (hud.warnings.temp) {
    return { tone: "warn", title: `TYRES ${maxTemp}°C`, detail: "Cool tyres" };
  }
  if (hud.warnings.fuel) {
    return { tone: "danger", title: `FUEL ${hud.fuelPct}% — BOX`, detail: "Low fuel" };
  }
  return null;
}

export function RaceHudLayer(props: RaceHudLayerProps) {
  const hud = useHudSnapshot(props.store);
  if (!hud) return null;

  const rc = hud.raceControl;
  const canTow = rc.startPhase === "GO" && !props.pitServicing && !rc.finished;
  const activeAlert = deriveAlert(hud, props.pitMenuOpen, props.pitServicing);
  const compact = Boolean(props.isTouchDevice);

  const notice: RaceNotice | null = props.pitServicing
    ? null
    : props.stewardBanner
      ? {
        title: props.stewardBanner.title,
        detail: props.stewardBanner.detail,
        tone: ({ red: "danger", amber: "warn", emerald: "good" } as const)[
          props.stewardBanner.tone
        ],
      }
      : hud.safetyCarPhase !== "NONE"
        ? {
          tone: "warn",
          title:
            hud.safetyCarPhase === "IN_THIS_LAP"
              ? "SC IN THIS LAP"
              : "SAFETY CAR (<195 km/h)",
          detail: "No overtaking",
        }
        : hud.inPitLane && !props.pitMenuOpen && !hud.retiredDNF
          ? {
            tone: "info",
            title: hud.inPitBox ? "STOP FOR PIT MENU" : "PIT LANE — YELLOW BOX",
          }
          : !hud.inPitLane && hud.pitGhosted && !hud.retiredDNF
            ? { tone: "info", title: "PIT EXIT (GHOSTED)" }
            : activeAlert
              ? activeAlert
              : hud.localYellowFlag
                ? { tone: "warn", title: "YELLOW FLAG" }
                : rc.lightsOutFlash
                  ? { tone: "good", title: "GO!" }
                  : rc.startPhase === "LIGHTS"
                    ? { tone: "info", title: hud.forecastLabel }
                    : null;

  return (
    <>
      {rc.startPhase === "GO" && !rc.finished && !hud.retiredDNF && (
        <ProximityArrows blips={hud.proximityBlips} isCompact={compact} />
      )}

      {compact ? (
        /* MOBILE LANDSCAPE ULTRA-SLIM HUD (works at 844x390, 932x430, etc. with ZERO clutter!) */
        <div className={`${face.className} tabular-nums text-[#e8ecf1]`}>
          <MobileMicroHud
            hud={hud}
            camera={props.camera}
            paused={props.paused}
            isFullscreen={Boolean(props.isFullscreen)}
            onToggleFullscreen={props.onToggleFullscreen}
            onCamera={props.onCamera}
            onMenu={props.onMenu}
            onTow={canTow ? props.onTow : undefined}
          />
          <MobileMicroMessages hud={hud} notice={notice} />
        </div>
      ) : (
        /* DESKTOP FULL HUD */
        <div className={`${face.className} tabular-nums text-[#e8ecf1]`}>
          <Tower hud={hud} />
          <Toolbar
            fps={hud.fps}
            muted={props.muted}
            camera={props.camera}
            lineOn={props.lineOn}
            graphicsPreset={props.graphicsPreset}
            paused={props.paused}
            multiplayer={props.multiplayer}
            gamepadConnected={hud.gamepadConnected}
            onMute={props.onMute}
            onCamera={props.onCamera}
            onLine={props.onLine}
            onCycleGraphics={props.onCycleGraphics}
            onMenu={props.onMenu}
            onTow={canTow ? props.onTow : undefined}
          />
          <Messages hud={hud} notice={notice} />
          <Cockpit hud={hud} />
        </div>
      )}

      <AssettoMinimap
        track={props.track}
        carX={hud.carX}
        carY={hud.carY}
        carAngle={hud.carAngle}
        nearestSampleIndex={hud.nearestSampleIndex}
        playerColor={props.playerColor}
        rivals={hud.rivalDots}
        pitBoxPoint={props.personalPitBox}
        mode={props.minimapMode}
        isCompact={compact}
        onCycleMode={props.onCycleMinimap}
      />
    </>
  );
}

/* ---------------- MOBILE LANDSCAPE ULTRA-COMPACT HUD ---------------- */

function MobileMicroHud({
  hud,
  camera,
  paused,
  isFullscreen,
  onToggleFullscreen,
  onCamera,
  onMenu,
  onTow,
}: {
  hud: HudSnapshot;
  camera: string;
  paused: boolean;
  isFullscreen: boolean;
  onToggleFullscreen?: () => void;
  onCamera: () => void;
  onMenu: () => void;
  onTow?: () => void;
}) {
  const rc = hud.raceControl;
  const maxWear = Math.max(...hud.tyreWear);
  const fuelTone = hud.fuelPct <= 16 ? TONE.danger : hud.fuelPct <= 30 ? TONE.warn : "#2fbf71";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between px-3 pt-1.5"
      style={{
        paddingTop: "max(6px, env(safe-area-inset-top))",
        paddingLeft: "max(12px, env(safe-area-inset-left))",
        paddingRight: "max(12px, env(safe-area-inset-right))",
      }}
    >
      {/* Top-Left: Tiny Position, Lap & Lap Time */}
      <div className="flex items-center gap-1.5 rounded bg-black/45 px-2 py-0.5 text-[11px] ring-1 ring-white/10">
        <span className="font-bold text-white">
          P{hud.position}
          <span className="text-[9px] text-zinc-400">/{hud.totalCars}</span>
        </span>
        <span className="text-zinc-500">•</span>
        <span className="text-[10px] font-semibold text-zinc-200">
          L{rc.lap}/{rc.totalLaps}
        </span>
        <span className="text-zinc-500">•</span>
        <span className="text-[10px] text-zinc-300">{formatLapTime(rc.currentLapMs)}</span>
        {rc.mandatoryPitStops > 0 && !rc.pitRuleCompliant && (
          <span className="rounded bg-amber-400/20 px-1 text-[9px] font-bold text-amber-300">
            PIT
          </span>
        )}
      </div>

      {/* Top-Center: Micro Speed / Gear / Fuel+ERS Bars */}
      <div className="flex flex-col items-center rounded bg-black/45 px-2.5 py-0.5 ring-1 ring-white/10">
        <div className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[11px] font-bold text-amber-300">G{hud.gear}</span>
          <span className="text-sm font-bold text-white">{hud.speedKmh}</span>
          <span className="text-[9px] text-zinc-400">km/h</span>
          <span className={`text-[9px] font-bold ${maxWear >= 75 ? "text-red-400" : "text-zinc-400"}`}>
            {hud.compound[0]}{maxWear}%
          </span>
        </div>
        <div className="mt-1 flex w-44 flex-col gap-1 text-[11px] font-bold leading-none">
          {[
            { label: "FUEL", value: hud.fuelPct, color: fuelTone },
            { label: "ERS", value: hud.ers, color: "#4aa8ff" },
          ].map((bar) => (
            <div key={bar.label} className="flex items-center gap-1.5">
              <span className="w-8 text-zinc-200">{bar.label}</span>
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/20">
                <div className="h-full" style={{ width: `${bar.value}%`, background: bar.color }} />
              </div>
              <span className="w-9 text-right text-white">{Math.round(bar.value)}%</span>
            </div>
          ))}
        </div>
      </div>

      {/* Top-Right: Tiny Translucent Action Buttons */}
      <div className="pointer-events-auto flex items-center gap-1">
        {onTow && (hud.frontWingDamage >= 35 || hud.chassisDamage >= 35) && (
          <button
            type="button"
            onClick={onTow}
            className="flex h-6 items-center rounded bg-amber-400/25 px-1.5 text-[10px] font-bold text-amber-200 ring-1 ring-amber-400/40"
          >
            TOW
          </button>
        )}
        {onToggleFullscreen && !isFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label="Fullscreen"
            className="flex h-6 w-6 items-center justify-center rounded bg-black/50 text-[11px] text-zinc-200 ring-1 ring-white/15"
          >
            ⛶
          </button>
        )}
        <button
          type="button"
          onClick={onCamera}
          className="flex h-6 items-center rounded bg-black/50 px-1.5 text-[10px] font-bold text-zinc-200 ring-1 ring-white/15"
        >
          {camera === "CHASE" ? "C1" : "C2"}
        </button>
        <button
          type="button"
          onClick={onMenu}
          aria-label="Pause"
          className="flex h-6 w-7 items-center justify-center rounded bg-red-600/80 text-[10px] font-bold text-white"
        >
          {paused ? "▶" : "❚❚"}
        </button>
      </div>
    </div>
  );
}

function MobileMicroMessages({ hud, notice }: { hud: HudSnapshot; notice: RaceNotice | null }) {
  const lights = hud.raceControl.startPhase === "LIGHTS";
  return (
    <div
      className="pointer-events-none fixed left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1"
      style={{ top: "calc(env(safe-area-inset-top, 0px) + 76px)" }}
    >      {lights && (
      <div className="flex gap-1.5 rounded-full bg-black/65 px-3 py-1 ring-1 ring-white/15">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={`h-3.5 w-3.5 rounded-full ${i < hud.raceControl.redLightsLit
                ? "bg-[#e5383b] shadow-[0_0_8px_#e5383b]"
                : "bg-[#262c35]"
              }`}
          />
        ))}
      </div>
    )}
      {notice && (
        <div
          role="status"
          className="max-w-[70vw] truncate rounded-full bg-black/60 px-2.5 py-0.5 text-[10px] font-bold tracking-wide ring-1 ring-white/10"
          style={{ color: TONE[notice.tone] }}
        >
          {notice.title}
        </div>
      )}
    </div>
  );
}

/* ---------------- DESKTOP FULL HUD ---------------- */

function Tower({ hud }: { hud: HudSnapshot }) {
  const { raceControl: rc, standings } = hud;
  const me = standings.findIndex((s) => s.isPlayer);
  const start = Math.max(0, Math.min(me - 1, standings.length - 3));
  const sector = { PURPLE: "#a855f7", GREEN: "#2fbf71", YELLOW: "#f2b600" } as Record<
    string,
    string
  >;

  return (
    <div className={`${PANEL} pointer-events-none absolute left-4 top-4 w-60 overflow-hidden`}>
      <div className="flex items-end justify-between px-3 py-2">
        <div className="text-4xl font-bold leading-none">
          P{hud.position}
          <span className={`text-base ${MUTED}`}> / {hud.totalCars}</span>
        </div>
        <div className={`text-sm ${MUTED}`}>
          Lap <span className="text-lg font-bold text-white">{rc.lap}</span> / {rc.totalLaps}
        </div>
      </div>

      <div className="border-t border-white/10 px-3 py-2">
        <div
          className={`text-2xl font-semibold ${rc.currentLapInvalidated ? "text-[#e5383b] line-through" : ""
            }`}
        >
          {formatLapTime(rc.currentLapMs)}
        </div>
        <div className={`text-xs ${MUTED}`}>Best {formatLapTime(rc.bestLapMs)}</div>
        <div className="mt-2 grid grid-cols-3 gap-1">
          {([0, 1, 2] as const).map((i) => (
            <div key={i}>
              <div
                className="h-1"
                style={{ background: sector[rc.sectorColors[i] as string] ?? "#2a313b" }}
              />
              <div className={`mt-0.5 text-[11px] ${MUTED}`}>
                {formatSectorTime(rc.sectorTimesMs[i])}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-white/10 py-1">
        {standings.slice(start, start + 3).map((s) => (
          <div
            key={s.id}
            className={`flex items-center gap-2 px-3 py-0.5 text-sm ${s.isPlayer ? "bg-white/10 font-bold" : ""
              }`}
          >
            <span className={`w-5 ${MUTED}`}>{s.position}</span>
            <span className="h-3.5 w-1" style={{ background: s.color }} />
            <span className="flex-1 truncate">{s.name}</span>
            <span className={MUTED}>
              {s.position === 1 ? "Leader" : `+${s.gapSec.toFixed(1)}`}
            </span>
          </div>
        ))}
      </div>

      <div className="flex justify-between border-t border-white/10 px-3 py-1.5 text-xs">
        <span className={rc.trackLimitStrikes >= 3 ? "text-[#e5383b]" : MUTED}>
          Limits {rc.trackLimitStrikes}/3
        </span>
        {rc.penaltySec > 0 && <span className="text-[#e5383b]">+{rc.penaltySec}s</span>}
        {rc.mandatoryPitStops > 0 && (
          <span className={rc.pitRuleCompliant ? "text-[#2fbf71]" : "text-[#f2b600]"}>
            {rc.pitRuleCompliant ? "Pit OK" : "Pit req"}
          </span>
        )}
      </div>
    </div>
  );
}

const Btn = ({
  onClick,
  children,
  k,
  off,
}: {
  onClick: () => void;
  children: ReactNode;
  k?: string;
  off?: boolean;
}) => (
  <button
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`flex h-9 items-center gap-1.5 px-2.5 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 ${off ? MUTED : ""
      }`}
  >
    {children}
    {k && <kbd className={`font-sans text-[10px] ${MUTED}`}>{k}</kbd>}
  </button>
);

function Toolbar(p: {
  fps: number;
  muted: boolean;
  camera: string;
  lineOn: boolean;
  graphicsPreset: GraphicsPreset;
  paused: boolean;
  multiplayer: boolean;
  gamepadConnected: boolean;
  onMute: () => void;
  onCamera: () => void;
  onLine: () => void;
  onCycleGraphics: () => void;
  onMenu: () => void;
  onTow?: () => void;
}) {
  return (
    <div className="absolute right-4 top-4 flex items-center gap-2">
      {p.gamepadConnected && (
        <span className={`${PANEL} px-2.5 py-1.5 text-xs font-bold text-[#2fbf71]`}>PAD</span>
      )}
      {p.onTow && (
        <div className={`${PANEL} text-[#f2b600]`}>
          <Btn onClick={p.onTow}>Tow</Btn>
        </div>
      )}
      <div className={`${PANEL} flex divide-x divide-white/10`}>
        <Btn onClick={p.onCycleGraphics}>{p.graphicsPreset}</Btn>
        <Btn onClick={p.onMute} k="M" off={p.muted}>
          {p.muted ? "Muted" : "Sound"}
        </Btn>
        <Btn onClick={p.onCamera} k="C">
          {p.camera === "CHASE" ? "Chase" : "T-cam"}
        </Btn>
        <Btn onClick={p.onLine} k="L" off={!p.lineOn}>
          Line
        </Btn>
        <Btn onClick={p.onMenu}>{p.paused ? "Resume" : p.multiplayer ? "Menu" : "Pause"}</Btn>
        <span className={`flex h-9 items-center px-2.5 text-xs ${MUTED}`}>{p.fps} FPS</span>
      </div>
    </div>
  );
}

function Messages({ hud, notice }: { hud: HudSnapshot; notice: RaceNotice | null }) {
  const lights = hud.raceControl.startPhase === "LIGHTS";
  return (
    <div className="pointer-events-none absolute left-1/2 top-16 z-30 flex -translate-x-1/2 flex-col items-center gap-2">
      {lights && (
        <div className={`${PANEL} flex gap-3 px-5 py-3`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className={`h-8 w-8 rounded-full ${i < hud.raceControl.redLightsLit
                  ? "bg-[#e5383b] shadow-[0_0_16px_#e5383b]"
                  : "bg-[#262c35]"
                }`}
            />
          ))}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className={`${PANEL} w-[26rem] max-w-[92vw] border-l-4 px-4 py-2`}
          style={{ borderColor: TONE[notice.tone] }}
        >
          <div className="text-base font-bold leading-tight" style={{ color: TONE[notice.tone] }}>
            {notice.title}
          </div>
          {notice.detail && <div className="text-sm text-[#c3cad4]">{notice.detail}</div>}
        </div>
      )}
    </div>
  );
}

const Bar = ({ label, value, color }: { label: ReactNode; value: number; color: string }) => (
  <div>
    <div className="mb-1 flex justify-between text-xs">{label}</div>
    <div className="h-2 bg-[#262c35]">
      <div className="h-full" style={{ width: `${value}%`, background: color }} />
    </div>
  </div>
);

function Cockpit({ hud }: { hud: HudSnapshot }) {
  const fuelTone = hud.fuelPct <= 16 ? TONE.danger : hud.fuelPct <= 30 ? TONE.warn : "#e8ecf1";
  const damage = Math.max(hud.frontWingDamage, hud.chassisDamage);

  return (
    <div
      className={`${PANEL} pointer-events-none absolute bottom-3 left-1/2 w-[34rem] max-w-[96vw] -translate-x-1/2 px-4 pb-3 pt-2`}
    >
      <div className="mb-2 flex gap-[3px]">
        {Array.from({ length: 15 }, (_, i) => (
          <div
            key={i}
            className="h-1.5 flex-1"
            style={{
              background:
                hud.rpmRatio >= (i + 1) / 15
                  ? i < 9
                    ? TONE.good
                    : i < 12
                      ? TONE.warn
                      : TONE.danger
                  : "#262c35",
            }}
          />
        ))}
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-5">
        <div className="flex items-center gap-3">
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {hud.tyreWear.map((wear, i) => (
              <div
                key={i}
                className="flex h-8 w-10 items-center justify-center rounded-sm border-2 text-xs font-bold"
                style={{
                  borderColor: wear >= 75 ? TONE.danger : wear >= 45 ? TONE.warn : "#414a57",
                }}
                title={`${hud.tyreTemp[i]}°C`}
              >
                {wear}%
              </div>
            ))}
          </div>
          <div className="text-xs">
            <div className="font-bold">{hud.compound}</div>
            <div className={MUTED}>wear</div>
            <div className={damage >= 30 ? "text-[#e5383b]" : MUTED}>Damage {damage}%</div>
          </div>
        </div>

        <div className="flex items-center gap-4 border-x border-white/10 px-5">
          <div className="text-6xl font-bold leading-none">{hud.gear}</div>
          <div className="w-16 text-center">
            <div className="text-3xl font-semibold leading-none">{hud.speedKmh}</div>
            <div className={`text-xs ${MUTED}`}>km/h</div>
            {hud.tcActive ? (
              <div className="text-[11px] font-bold text-[#f2b600]">TC</div>
            ) : (
              hud.trackWetness > 0.1 && (
                <div className="text-xs text-[#4aa8ff]">
                  Wet {Math.round(hud.trackWetness * 100)}%
                </div>
              )
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Bar
            label={
              <>
                <span style={{ color: fuelTone }}>Fuel {hud.fuelPct}%</span>
                <span className={MUTED}>{hud.fuelLapsRemaining} laps</span>
              </>
            }
            value={hud.fuelPct}
            color={fuelTone}
          />
          <Bar
            label={
              <>
                <span>ERS</span>
                <span className={MUTED}>{hud.ers}%</span>
              </>
            }
            value={hud.ers}
            color={TONE.info}
          />
        </div>
      </div>
    </div>
  );
}