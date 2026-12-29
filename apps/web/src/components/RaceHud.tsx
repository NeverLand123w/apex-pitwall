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
    return {
      tone: "danger",
      title: "SLOW DOWN — SAFETY CAR DELTA!",
      detail: "Drop below 195 km/h immediately or receive a +5s penalty!",
    };
  }
  if (hud.frontWingDamage >= 35 || hud.chassisDamage >= 35) {
    return {
      tone: "danger",
      title: `CAR DAMAGED (${Math.max(hud.frontWingDamage, hud.chassisDamage)}%)`,
      detail: "Box for repairs or tap Tow!",
    };
  }
  if (hud.trackWetness > 0.22 && hud.compound !== "WET") {
    return {
      tone: "danger",
      title: `HYDROPLANING (${wetPct}% WET)`,
      detail: "Box for WET tyres!",
    };
  }
  if (hud.trackWetness < 0.12 && hud.compound === "WET") {
    return {
      tone: "warn",
      title: "TRACK DRY — WETS OVERHEATING",
      detail: "Box for slicks (SOFT / MEDIUM / HARD)!",
    };
  }
  if (hud.surface === "GRASS" && hud.speedKmh > 25) {
    return {
      tone: "warn",
      title: `OFF-TRACK • LIMITS (${rc.trackLimitStrikes}/3)`,
      detail: "Return to asphalt — Strike 4+ adds +5s penalty!",
    };
  }
  if (hud.warnings.grip) {
    return {
      tone: "danger",
      title: `TYRES CRITICALLY WORN (${maxWear}%)`,
      detail: "Pull into the Pit Lane for fresh tyres!",
    };
  }
  if (hud.warnings.temp) {
    return {
      tone: "warn",
      title: `TYRES OVERHEATING (${maxTemp}°C)`,
      detail: "Ease off slightly through fast corners!",
    };
  }
  if (hud.warnings.fuel) {
    return {
      tone: "danger",
      title: `LOW FUEL (${hud.fuelPct}% • ~${hud.fuelLapsRemaining}L)`,
      detail: "Pull into the Pit Lane this lap to refuel!",
    };
  }
  return null;
}

export function RaceHudLayer(props: RaceHudLayerProps) {
  const hud = useHudSnapshot(props.store);
  if (!hud) return null;

  const rc = hud.raceControl;
  const canTow = rc.startPhase === "GO" && !props.pitServicing && !rc.finished;
  const activeAlert = deriveAlert(hud, props.pitMenuOpen, props.pitServicing);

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
              ? "Safety car in this lap"
              : "Safety car deployed",
          detail: "Stay under 195 km/h. No overtaking.",
        }
        : hud.inPitLane && !props.pitMenuOpen && !hud.retiredDNF
          ? {
            tone: "info",
            title: "Pit lane (ghosted)",
            detail: hud.inPitBox
              ? "Slow to a stop to open pit service."
              : "Stop inside your yellow YOUR PIT box.",
          }
          : !hud.inPitLane && hud.pitGhosted && !hud.retiredDNF
            ? {
              tone: "info",
              title: "Safe pit exit (ghosted)",
              detail: "Rejoining safely.",
            }
            : activeAlert
              ? activeAlert
              : hud.localYellowFlag
                ? { tone: "warn", title: "Yellow flag", detail: "Incident ahead." }
                : rc.lightsOutFlash
                  ? { tone: "good", title: "Lights out — GO!" }
                  : rc.startPhase === "LIGHTS"
                    ? { tone: "info", title: `Forecast: ${hud.forecastLabel}` }
                    : null;

  return (
    <>
      {rc.startPhase === "GO" && !rc.finished && !hud.retiredDNF && (
        <ProximityArrows blips={hud.proximityBlips} />
      )}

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
        <Cockpit hud={hud} isTouchDevice={Boolean(props.isTouchDevice)} />
      </div>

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
        onCycleMode={props.onCycleMinimap}
      />
    </>
  );
}

function Tower({ hud }: { hud: HudSnapshot }) {
  const { raceControl: rc, standings } = hud;
  const me = standings.findIndex((s) => s.isPlayer);
  const start = Math.max(0, Math.min(me - 1, standings.length - 3));
  const sector = { PURPLE: "#a855f7", GREEN: "#2fbf71", YELLOW: "#f2b600" } as Record<
    string,
    string
  >;

  return (
    <div
      className={`${PANEL} pointer-events-none absolute left-3 top-3 w-40 overflow-hidden md:left-4 md:top-4 md:w-60`}
    >
      <div className="flex items-end justify-between px-2.5 py-1.5 md:px-3 md:py-2">
        <div className="text-2xl font-bold leading-none md:text-4xl">
          P{hud.position}
          <span className={`text-xs md:text-base ${MUTED}`}> / {hud.totalCars}</span>
        </div>
        <div className={`text-xs md:text-sm ${MUTED}`}>
          L<span className="text-sm font-bold text-white md:text-lg">{rc.lap}</span>/{rc.totalLaps}
        </div>
      </div>

      <div className="border-t border-white/10 px-2.5 py-1.5 md:px-3 md:py-2">
        <div
          className={`text-lg font-semibold md:text-2xl ${rc.currentLapInvalidated ? "text-[#e5383b] line-through" : ""
            }`}
        >
          {formatLapTime(rc.currentLapMs)}
        </div>
        <div className={`hidden text-xs md:block ${MUTED}`}>
          Best {formatLapTime(rc.bestLapMs)}
        </div>
        <div className="mt-1.5 hidden grid-cols-3 gap-1 md:grid">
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

      <div className="hidden border-t border-white/10 py-1 md:block">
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

      <div className="flex justify-between border-t border-white/10 px-2.5 py-1 text-[10px] md:px-3 md:py-1.5 md:text-xs">
        <span className={rc.trackLimitStrikes >= 3 ? "text-[#e5383b]" : MUTED}>
          Lim {rc.trackLimitStrikes}/3
        </span>
        {rc.penaltySec > 0 && <span className="text-[#e5383b]">+{rc.penaltySec}s</span>}
        {rc.mandatoryPitStops > 0 && (
          <span className={rc.pitRuleCompliant ? "text-[#2fbf71]" : "text-[#f2b600]"}>
            {rc.pitRuleCompliant ? "Pit ✓" : "Pit req"}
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
  hideMobile,
}: {
  onClick: () => void;
  children: ReactNode;
  k?: string;
  off?: boolean;
  hideMobile?: boolean;
}) => (
  <button
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`${hideMobile ? "hidden md:flex" : "flex"} h-8 items-center gap-1.5 px-2 text-xs hover:bg-white/10 focus-visible:outline focus-visible:outline-2 md:h-9 md:px-2.5 md:text-sm ${off ? MUTED : ""
      }`}
  >
    {children}
    {k && <kbd className={`hidden font-sans text-[10px] md:inline ${MUTED}`}>{k}</kbd>}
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
    <div className="absolute right-3 top-3 flex items-center gap-1.5 md:right-4 md:top-4 md:gap-2">
      {p.gamepadConnected && (
        <span className={`${PANEL} px-2 py-1 text-[10px] font-bold text-[#2fbf71] md:px-2.5 md:py-1.5 md:text-xs`}>
          PAD
        </span>
      )}
      {p.onTow && (
        <div className={`${PANEL} text-[#f2b600]`}>
          <Btn onClick={p.onTow}>Tow</Btn>
        </div>
      )}
      <div className={`${PANEL} flex divide-x divide-white/10`}>
        <Btn onClick={p.onCycleGraphics} hideMobile>
          {p.graphicsPreset}
        </Btn>
        <Btn onClick={p.onMute} k="M" off={p.muted} hideMobile>
          {p.muted ? "Muted" : "Sound"}
        </Btn>
        <Btn onClick={p.onCamera} k="C">
          {p.camera === "CHASE" ? "Chase" : "T-cam"}
        </Btn>
        <Btn onClick={p.onLine} k="L" off={!p.lineOn} hideMobile>
          Line
        </Btn>
        <Btn onClick={p.onMenu}>{p.paused ? "Resume" : p.multiplayer ? "Menu" : "Pause"}</Btn>
        <span className={`hidden h-9 items-center px-2.5 text-xs md:flex ${MUTED}`}>
          {p.fps} FPS
        </span>
      </div>
    </div>
  );
}

function Messages({ hud, notice }: { hud: HudSnapshot; notice: RaceNotice | null }) {
  const lights = hud.raceControl.startPhase === "LIGHTS";
  return (
    <div className="pointer-events-none absolute left-1/2 top-14 z-30 flex -translate-x-1/2 flex-col items-center gap-2 md:top-16">
      {lights && (
        <div className={`${PANEL} flex gap-2 px-4 py-2 md:gap-3 md:px-5 md:py-3`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className={`h-6 w-6 rounded-full md:h-8 md:w-8 ${i < hud.raceControl.redLightsLit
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
          className={`${PANEL} w-72 max-w-[90vw] border-l-4 px-3 py-1.5 md:w-[26rem] md:px-4 md:py-2`}
          style={{ borderColor: TONE[notice.tone] }}
        >
          <div className="text-sm font-bold leading-tight md:text-base" style={{ color: TONE[notice.tone] }}>
            {notice.title}
          </div>
          {notice.detail && <div className="text-xs text-[#c3cad4] md:text-sm">{notice.detail}</div>}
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

function Cockpit({ hud, isTouchDevice }: { hud: HudSnapshot; isTouchDevice: boolean }) {
  const fuelTone = hud.fuelPct <= 16 ? TONE.danger : hud.fuelPct <= 30 ? TONE.warn : "#e8ecf1";
  const damage = Math.max(hud.frontWingDamage, hud.chassisDamage);
  const maxWear = Math.max(...hud.tyreWear);

  // Ultra-clean centered compact cluster on phones/touch devices so thumb controls stay 100% clear
  if (isTouchDevice) {
    return (
      <div
        className={`${PANEL} pointer-events-none absolute bottom-4 left-1/2 w-44 -translate-x-1/2 px-3 py-2 md:hidden`}
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mb-1.5 flex gap-[2px]">
          {Array.from({ length: 10 }, (_, i) => (
            <div
              key={i}
              className="h-1 flex-1"
              style={{
                background:
                  hud.rpmRatio >= (i + 1) / 10
                    ? i < 6
                      ? TONE.good
                      : i < 8
                        ? TONE.warn
                        : TONE.danger
                    : "#262c35",
              }}
            />
          ))}
        </div>
        <div className="flex items-center justify-between">
          <div className="text-4xl font-bold leading-none">{hud.gear}</div>
          <div className="text-center">
            <div className="text-2xl font-bold leading-none">{hud.speedKmh}</div>
            <div className={`text-[10px] ${MUTED}`}>km/h</div>
          </div>
          <div className="text-right text-[10px]">
            <div className="font-bold">{hud.compound.slice(0, 3)}</div>
            <div className={maxWear >= 75 ? "text-[#e5383b]" : MUTED}>{maxWear}%</div>
          </div>
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          <div className="h-1.5 bg-[#262c35]">
            <div className="h-full" style={{ width: `${hud.fuelPct}%`, background: fuelTone }} />
          </div>
          <div className="h-1.5 bg-[#262c35]">
            <div className="h-full" style={{ width: `${hud.ers}%`, background: TONE.info }} />
          </div>
        </div>
      </div>
    );
  }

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