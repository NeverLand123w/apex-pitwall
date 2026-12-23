"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Saira_Semi_Condensed } from "next/font/google";
import {
  SIMULATION,
  type CarHitPayload,
  type RemoteCarBroadcast,
  type TyreCompound,
} from "@apex/shared";
import {
  buildTrackById,
  getPitBoxForSlot,
  type TrackId,
} from "@/engine/tracks/circuits";
import { GameLoop } from "@/engine/gameLoop";
import { InputManager } from "@/engine/input";
import {
  RaceRenderer3D,
  type CameraMode,
  type RenderRival3DState,
} from "@/engine/renderer3d";
import { CarPhysics } from "@/engine/carPhysics";
import {
  FiaRaceController,
  formatLapTime,
  formatSectorTime,
  type FiaRaceState,
} from "@/engine/fiaTimer";
import { RaceAudioEngine } from "@/engine/audio";
import {
  AiRivalManager,
  type AiDifficulty,
  type RaceStanding,
  type SafetyCarPhase,
} from "@/engine/aiRivals";
import { detectSurface } from "@/engine/surface";
import { WeatherSystem } from "@/engine/weather";
import { ProximityArrows, type ProximityBlip } from "@/components/ProximityArrows";
import {
  AssettoMinimap,
  type MinimapDot,
  type MinimapMode,
} from "@/components/AssettoMinimap";

export interface RemoteRacerState extends RenderRival3DState {
  lap: number;
  progressScore: number;
  pitStopsDone: number;
  inPit: boolean;
  finished: boolean;
  totalRaceMs: number;
}

export interface GrandPrixRaceProps {
  trackId: TrackId;
  totalLaps: number;
  mandatoryPitStops: number;
  aiCount: number;
  aiDifficulty: AiDifficulty;
  playerName?: string;
  playerColor?: string;
  gridSlot?: number;
  isMultiplayer?: boolean;
  raceSeed?: number;
  syncedLightsOutAt?: number | null;
  remoteRacers?: RemoteRacerState[];
  onLocalStateEmit?: (state: {
    x: number;
    y: number;
    angle: number;
    speed: number;
    steerAngle: number;
    braking: boolean;
    lap: number;
    progressScore: number;
    pitStopsDone: number;
    inPit: boolean;
    finished: boolean;
    totalRaceMs: number;
  }) => void;
  onHostAiEmit?: (aiCars: RemoteCarBroadcast[]) => void;
  onHitRemoteCar?: (hit: CarHitPayload) => void;
  onRegisterGotHitHandler?: (handler: (hit: CarHitPayload) => void) => void;
  onExitToLobby?: () => void;
}

interface HudSnapshot {
  fps: number;
  speedKmh: number;
  gear: number;
  rpmRatio: number;
  steerRatio: number;
  ers: number;
  fuelPct: number;
  fuelLapsRemaining: number;
  compound: TyreCompound;
  tyreWear: [number, number, number, number];
  tyreTemp: [number, number, number, number];
  frontWingDamage: number;
  chassisDamage: number;
  retiredDNF: boolean;
  hydroplaning: boolean;
  pitGhosted: boolean;
  surface: string;
  inPitLane: boolean;
  inPitBox: boolean;
  rainIntensity: number;
  trackWetness: number;
  forecastLabel: string;
  warnings: { temp: boolean; fuel: boolean; grip: boolean; damage: boolean };
  fia: FiaRaceState;
  standings: RaceStanding[];
  position: number;
  totalCars: number;
  localYellowFlag: boolean;
  safetyCarPhase: SafetyCarPhase;
  safetyCarReason: string;
  scSpeedViolation: boolean;
  carX: number;
  carY: number;
  carAngle: number;
  nearestSampleIndex: number;
  rivalDots: MinimapDot[];
  proximityBlips: ProximityBlip[];
}

const TYRE_CHOICES: { id: TyreCompound | "KEEP"; label: string; desc: string; border: string }[] = [
  { id: "KEEP", label: "KEEP CURRENT", desc: "+0.0s • Skip tyre change", border: "border-zinc-500 text-zinc-200" },
  { id: "SOFT", label: "SOFT", desc: "+2.2s • Fastest (4-5 Laps)", border: "border-red-500 text-red-300" },
  { id: "MEDIUM", label: "MEDIUM", desc: "+2.2s • Balanced (7-8 Laps)", border: "border-amber-400 text-amber-300" },
  { id: "HARD", label: "HARD", desc: "+2.2s • Endurance (12+ Laps)", border: "border-zinc-200 text-zinc-100" },
  { id: "WET", label: "WET", desc: "+2.2s • Full Rain & Standing Water", border: "border-sky-400 text-sky-300" },
];

const FIA_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

const face = Saira_Semi_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"] });
const PANEL = "rounded-md bg-[#12161c]/90 ring-1 ring-white/10";
const MUTED = "text-[#8a94a3]";

type Tone = "info" | "warn" | "danger" | "good";
const TONE: Record<Tone, string> = {
  info: "#4aa8ff",
  warn: "#f2b600",
  danger: "#e5383b",
  good: "#2fbf71",
};

interface Notice {
  title: string;
  detail?: string;
  tone: Tone;
}

interface RaceHudProps {
  hud: HudSnapshot;
  notice: Notice | null;
  muted: boolean;
  camera: string;
  lineOn: boolean;
  paused: boolean;
  multiplayer: boolean;
  onMute: () => void;
  onCamera: () => void;
  onLine: () => void;
  onMenu: () => void;
  onTow?: () => void;
}

function RaceHud(props: RaceHudProps) {
  return (
    <div className={`${face.className} tabular-nums text-[#e8ecf1]`}>
      <Tower hud={props.hud} />
      <Toolbar {...props} />
      <Messages hud={props.hud} notice={props.notice} />
      <Cockpit hud={props.hud} />
    </div>
  );
}

function Tower({ hud }: { hud: HudSnapshot }) {
  const { fia, standings } = hud;
  const me = standings.findIndex((s) => s.isPlayer);
  const start = Math.max(0, Math.min(me - 1, standings.length - 3));
  const sector = { PURPLE: "#a855f7", GREEN: "#2fbf71", YELLOW: "#f2b600" } as Record<string, string>;

  return (
    <div className={`${PANEL} pointer-events-none absolute left-4 top-4 w-60 overflow-hidden`}>
      <div className="flex items-end justify-between px-3 py-2">
        <div className="text-4xl font-bold leading-none">
          P{hud.position}
          <span className={`text-base ${MUTED}`}> / {hud.totalCars}</span>
        </div>
        <div className={`text-sm ${MUTED}`}>
          Lap <span className="text-lg font-bold text-white">{fia.lap}</span> / {fia.totalLaps}
        </div>
      </div>

      <div className="border-t border-white/10 px-3 py-2">
        <div className={`text-2xl font-semibold ${fia.currentLapInvalidated ? "text-[#e5383b] line-through" : ""}`}>
          {formatLapTime(fia.currentLapMs)}
        </div>
        <div className={`text-xs ${MUTED}`}>Best {formatLapTime(fia.bestLapMs)}</div>
        <div className="mt-2 grid grid-cols-3 gap-1">
          {([0, 1, 2] as const).map((i) => (
            <div key={i}>
              <div className="h-1" style={{ background: sector[fia.sectorColors[i] as string] ?? "#2a313b" }} />
              <div className={`mt-0.5 text-[11px] ${MUTED}`}>{formatSectorTime(fia.sectorTimesMs[i])}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-white/10 py-1">
        {standings.slice(start, start + 3).map((s) => (
          <div key={s.id} className={`flex items-center gap-2 px-3 py-0.5 text-sm ${s.isPlayer ? "bg-white/10 font-bold" : ""}`}>
            <span className={`w-5 ${MUTED}`}>{s.position}</span>
            <span className="h-3.5 w-1" style={{ background: s.color }} />
            <span className="flex-1 truncate">{s.name}</span>
            <span className={MUTED}>{s.position === 1 ? "Leader" : `+${s.gapSec.toFixed(1)}`}</span>
          </div>
        ))}
      </div>

      <div className="flex justify-between border-t border-white/10 px-3 py-1.5 text-xs">
        <span className={fia.trackLimitStrikes >= 3 ? "text-[#e5383b]" : MUTED}>
          Limits {fia.trackLimitStrikes}/3
        </span>
        {fia.fiaPenaltySec > 0 && <span className="text-[#e5383b]">+{fia.fiaPenaltySec}s</span>}
        {fia.mandatoryPitStops > 0 && (
          <span className={fia.fiaPitCompliant ? "text-[#2fbf71]" : "text-[#f2b600]"}>
            {fia.fiaPitCompliant ? "Pit OK" : "Pit req"}
          </span>
        )}
      </div>
    </div>
  );
}

const Btn = ({ onClick, children, k, off }: { onClick: () => void; children: ReactNode; k?: string; off?: boolean }) => (
  <button
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
    className={`flex h-9 items-center gap-2 px-3 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 ${off ? MUTED : ""}`}
  >
    {children}
    {k && <kbd className={`font-sans text-[10px] ${MUTED}`}>{k}</kbd>}
  </button>
);

function Toolbar(p: RaceHudProps) {
  return (
    <div className="absolute right-4 top-4 flex items-center gap-3">
      {p.onTow && (
        <div className={`${PANEL} text-[#f2b600]`}>
          <Btn onClick={p.onTow}>Tow to garage</Btn>
        </div>
      )}
      <div className={`${PANEL} flex divide-x divide-white/10`}>
        <Btn onClick={p.onMute} k="M" off={p.muted}>{p.muted ? "Muted" : "Sound"}</Btn>
        <Btn onClick={p.onCamera} k="C">{p.camera === "CHASE" ? "Chase" : "T-cam"}</Btn>
        <Btn onClick={p.onLine} k="L" off={!p.lineOn}>Line</Btn>
        <Btn onClick={p.onMenu}>{p.paused ? "Resume" : p.multiplayer ? "Menu" : "Pause"}</Btn>
        <span className={`flex h-9 items-center px-3 text-xs ${MUTED}`}>{p.hud.fps} FPS</span>
      </div>
    </div>
  );
}

function Messages({ hud, notice }: { hud: HudSnapshot; notice: Notice | null }) {
  const lights = hud.fia.startPhase === "LIGHTS";
  return (
    <div className="pointer-events-none absolute left-1/2 top-16 z-30 flex -translate-x-1/2 flex-col items-center gap-2">
      {lights && (
        <div className={`${PANEL} flex gap-3 px-5 py-3`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={`h-8 w-8 rounded-full ${i < hud.fia.redLightsLit ? "bg-[#e5383b] shadow-[0_0_16px_#e5383b]" : "bg-[#262c35]"}`} />
          ))}
        </div>
      )}
      {notice && (
        <div role="status" className={`${PANEL} w-[26rem] max-w-[92vw] border-l-4 px-4 py-2`} style={{ borderColor: TONE[notice.tone] }}>
          <div className="text-base font-bold leading-tight" style={{ color: TONE[notice.tone] }}>{notice.title}</div>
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
    <div className={`${PANEL} pointer-events-none absolute bottom-3 left-1/2 w-[34rem] max-w-[96vw] -translate-x-1/2 px-4 pb-3 pt-2`}>
      <div className="mb-2 flex gap-[3px]">
        {Array.from({ length: 15 }, (_, i) => (
          <div
            key={i}
            className="h-1.5 flex-1"
            style={{ background: hud.rpmRatio >= (i + 1) / 15 ? (i < 9 ? TONE.good : i < 12 ? TONE.warn : TONE.danger) : "#262c35" }}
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
                style={{ borderColor: wear >= 75 ? TONE.danger : wear >= 45 ? TONE.warn : "#414a57" }}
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
            {hud.trackWetness > 0.1 && (
              <div className="text-xs text-[#4aa8ff]">Wet {Math.round(hud.trackWetness * 100)}%</div>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Bar
            label={<><span style={{ color: fuelTone }}>Fuel {hud.fuelPct}%</span><span className={MUTED}>{hud.fuelLapsRemaining} laps</span></>}
            value={hud.fuelPct}
            color={fuelTone}
          />
          <Bar label={<><span>ERS</span><span className={MUTED}>{hud.ers}%</span></>} value={hud.ers} color={TONE.info} />
        </div>
      </div>
    </div>
  );
}

export function GrandPrixRace({
  trackId,
  totalLaps,
  mandatoryPitStops,
  aiCount,
  aiDifficulty,
  playerName = "YOU",
  playerColor = "#dc2626",
  gridSlot = 5,
  isMultiplayer = false,
  raceSeed,
  syncedLightsOutAt = null,
  remoteRacers = [],
  onLocalStateEmit,
  onHostAiEmit,
  onHitRemoteCar,
  onRegisterGotHitHandler,
  onExitToLobby,
}: GrandPrixRaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const loopRef = useRef<GameLoop | null>(null);
  const rendererRef = useRef<RaceRenderer3D | null>(null);
  const physicsRef = useRef<CarPhysics | null>(null);
  const fiaRef = useRef<FiaRaceController | null>(null);
  const rivalsRef = useRef<AiRivalManager | null>(null);
  const audioRef = useRef<RaceAudioEngine | null>(null);
  const weatherRef = useRef<WeatherSystem | null>(null);

  const remoteRacersRef = useRef<RemoteRacerState[]>(remoteRacers);
  remoteRacersRef.current = remoteRacers;

  const [pitMenuOpen, setPitMenuOpen] = useState(false);
  const [pitTyreChoice, setPitTyreChoice] = useState<TyreCompound | "KEEP">("MEDIUM");
  const [pitDoRefuel, setPitDoRefuel] = useState(true);
  const [pitDoRepair, setPitDoRepair] = useState(false);
  const [pitServicing, setPitServicing] = useState(false);
  const [pitRemainingSec, setPitRemainingSec] = useState(0);
  const [pitTotalSec, setPitTotalSec] = useState(2.2);
  const [pitServiceLabel, setPitServiceLabel] = useState("PIT CREW WORKING");

  const pitLockedRef = useRef(false);
  pitLockedRef.current = pitMenuOpen || pitServicing;
  const pitCooldownUntilRef = useRef(0);

  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  const [muted, setMuted] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>("CHASE");
  const [racingLineOn, setRacingLineOn] = useState(true);
  const [minimapMode, setMinimapMode] = useState<MinimapMode>("FOLLOW");
  const [impactFlash, setImpactFlash] = useState(false);
  const [stewardBanner, setStewardBanner] = useState<{
    title: string;
    detail: string;
    tone: "amber" | "red" | "emerald";
  } | null>(null);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const latestFpsRef = useRef(60);

  const cycleMinimapMode = () =>
    setMinimapMode((m) => (m === "FOLLOW" ? "FULL" : m === "FULL" ? "HIDDEN" : "FOLLOW"));

  const handleToggleMenu = () => {
    if (isMultiplayer) setPaused((prev) => !prev);
    else if (loopRef.current) setPaused(loopRef.current.togglePause());
  };

  const showStewardMessage = (
    title: string,
    detail: string,
    tone: "amber" | "red" | "emerald" = "amber"
  ) => {
    setStewardBanner({ title, detail, tone });
    setTimeout(() => {
      setStewardBanner((curr) => (curr?.title === title ? null : curr));
    }, 4200);
  };

  const minimapTrack = useMemo(() => buildTrackById(trackId), [trackId]);
  const personalPitBox = useMemo(
    () => getPitBoxForSlot(minimapTrack, gridSlot),
    [minimapTrack, gridSlot]
  );

  const handleTowToGarage = () => {
    const fiaState = fiaRef.current?.getState();
    if (!physicsRef.current || !fiaState || fiaState.startPhase !== "GO") return;

    physicsRef.current.towToPitBox();
    setPitMenuOpen(false);
    if (!isMultiplayer && loopRef.current?.isPaused()) {
      setPaused(loopRef.current.togglePause());
    } else {
      setPaused(false);
    }

    const rebuildSec = 5.5;
    setPitServiceLabel("TOWED TO GARAGE — REBUILDING CAR");
    setPitTotalSec(rebuildSec);
    setPitRemainingSec(rebuildSec);
    setPitServicing(true);

    audioRef.current?.playWheelGun(true);
    setTimeout(() => audioRef.current?.playWheelGun(true), 1200);
    setTimeout(() => audioRef.current?.playWheelGun(true), 2400);

    const startTime = performance.now();
    const interval = setInterval(() => {
      const elapsed = (performance.now() - startTime) / 1000;
      const left = Math.max(0, rebuildSec - elapsed);
      setPitRemainingSec(left);
      if (left <= 0) {
        clearInterval(interval);
        const wet = (weatherRef.current?.trackWetness ?? 0) > 0.22;
        const freshCompound: TyreCompound = wet
          ? "WET"
          : physicsRef.current?.compound === "SOFT"
            ? "MEDIUM"
            : "SOFT";
        physicsRef.current?.repairDamage();
        physicsRef.current?.fitFreshTyres(freshCompound);
        physicsRef.current?.refuel();
        if (physicsRef.current) physicsRef.current.visorGrime = 0;
        fiaRef.current?.recordPitStop(freshCompound);

        pitCooldownUntilRef.current = Date.now() + 5000;
        setPitServicing(false);
        setPitServiceLabel("PIT CREW WORKING");
        showStewardMessage(
          "CAR REBUILT IN GARAGE!",
          `100% Repaired • 100% Fuel • Fresh ${freshCompound} Tyres — GO!`,
          "emerald"
        );
      }
    }, 50);
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const track = minimapTrack;
    const renderer3d = new RaceRenderer3D(container, track, playerColor, gridSlot);
    const physics = new CarPhysics(track, totalLaps, gridSlot);
    const fia = new FiaRaceController(
      track.data.checkpoints,
      track.sectorIndices,
      totalLaps,
      mandatoryPitStops,
      "SOFT",
      syncedLightsOutAt
    );
    const rivals = new AiRivalManager(track, aiDifficulty, aiCount, totalLaps, gridSlot);
    const audio = new RaceAudioEngine();
    const weather = new WeatherSystem(raceSeed);

    rendererRef.current = renderer3d;
    physicsRef.current = physics;
    fiaRef.current = fia;
    rivalsRef.current = rivals;
    audioRef.current = audio;
    weatherRef.current = weather;

    let impactShake = 0;
    let pitExitGhostUntil = 0;
    const triggerImpactFlash = () => {
      setImpactFlash(true);
      setTimeout(() => setImpactFlash(false), 260);
    };

    onRegisterGotHitHandler?.((hit) => {
      // Ignore incoming collision knocks while ghosted in pit lane / pit exit
      if (physics.inPitLane || pitLockedRef.current || Date.now() < pitExitGhostUntil) return;
      physics.vx *= 0.58;
      physics.vy *= 0.58;
      physics.applyCollisionImpulse(
        hit.pushVx,
        hit.pushVy,
        hit.spinKick,
        Math.min(0.75, 0.2 + hit.impactSpeed / 240)
      );
      const dmg = physics.applyImpactDamage(hit.impactSpeed, hit.spinKick >= 0 ? 1 : -1);
      impactShake = Math.min(1, hit.impactSpeed / 120);
      audio.playCrashImpact(hit.impactSpeed / 180);
      triggerImpactFlash();
      if (dmg > 0) {
        showStewardMessage(
          `COLLISION WITH ${hit.attackerName.toUpperCase()}`,
          `Wing +${dmg}% damage!`,
          "red"
        );
      }
    });

    const handleResize = () => renderer3d.resize(window.innerWidth, window.innerHeight);
    window.addEventListener("resize", handleResize);

    const unlockAudio = () => audio.unlock();
    window.addEventListener("keydown", unlockAudio, { once: true });
    window.addEventListener("pointerdown", unlockAudio, { once: true });

    const handleKeys = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "KeyC") setCameraMode(renderer3d.toggleCameraMode());
      else if (e.code === "KeyM") setMuted(audio.toggleMute());
      else if (e.code === "KeyL") setRacingLineOn(renderer3d.toggleRacingLine());
      else if (e.code === "KeyN") cycleMinimapMode();
      else if (e.code === "KeyY" && !isMultiplayer) {
        const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
        rivals.deploySafetyCar("TRACK INCIDENT", surf.nearestSampleIndex);
        audio.playWarningBeep();
        showStewardMessage(
          "FIA SAFETY CAR DEPLOYED",
          "Slow to 195 km/h delta • No overtaking!",
          "amber"
        );
      }
    };
    window.addEventListener("keydown", handleKeys);

    const input = new InputManager({
      onPausePressed: () => {
        if (isMultiplayer) setPaused((prev) => !prev);
        else if (loopRef.current) setPaused(loopRef.current.togglePause());
      },
    });
    input.attach();

    let hudTick = 0;
    let netTick = 0;
    let offTrackDurationSec = 0;
    let pitLaneTimeSec = 0;
    let pitSpeedPenIssued = false;
    let lastStrikeAt = 0;
    let scSpeedViolationSec = 0;
    let prevScPhase: SafetyCarPhase = "NONE";
    const lastRemoteHitAt = new Map<string, number>();

    const loop = new GameLoop(
      (dt) => {
        const rawCtrl = input.getInput();
        const fiaPre = fia.getState();
        const raceHalted = fiaPre.finished;

        const ctrl =
          (isMultiplayer && pausedRef.current) || raceHalted
            ? {
              throttle: false,
              brake: Math.abs(physics.speed) > 15,
              steerLeft: false,
              steerRight: false,
              ersBoost: false,
              pitRequest: false,
            }
            : rawCtrl;

        const raceStarted = fiaPre.startPhase === "GO";
        impactShake = Math.max(0, impactShake - dt * 2.8);

        // Pit ghosting + 3.5s safe pit-exit ghosting (extends if still overlapping another car!)
        const inPitNow = physics.inPitLane || pitLockedRef.current;
        if (inPitNow) {
          pitExitGhostUntil = Date.now() + 3500;
        }
        let overlappingAnyCar = false;
        if (!inPitNow && Date.now() < pitExitGhostUntil) {
          for (const r of remoteRacersRef.current) {
            if (r.id !== "safety-car" && Math.hypot(physics.x - r.x, physics.y - r.y) < 44) {
              overlappingAnyCar = true;
            }
          }
          for (const a of rivals.cars) {
            if (a.pitState === "ON_TRACK" && Math.hypot(physics.x - a.x, physics.y - a.y) < 44) {
              overlappingAnyCar = true;
            }
          }
          if (overlappingAnyCar) pitExitGhostUntil = Date.now() + 800;
        }
        const playerGhosted = inPitNow || Date.now() < pitExitGhostUntil;

        if (!raceHalted) {
          if (raceStarted) weather.step(dt);

          // 1. Local AI Collisions (skipped while playerGhosted in pit/exit!)
          const carCollisions = rivals.step(
            physics,
            dt,
            raceStarted,
            weather.trackWetness,
            playerGhosted
          );
          for (const col of carCollisions) {
            const dmg = physics.applyImpactDamage(col.impactSpeed, Math.random() > 0.5 ? 1 : -1);
            impactShake = Math.min(1, col.impactSpeed / 120);
            audio.playCrashImpact(col.impactSpeed / 180);
            triggerImpactFlash();

            if (col.impactSpeed > 135) {
              fia.addStewardPenalty("Art. 38.1", `CAUSING COLLISION (${col.otherName})`, 5);
              showStewardMessage(
                "FIA ART. 38.1: +5s COLLISION PENALTY",
                `Heavy impact with ${col.otherName} • Wing +${dmg}% damage!`,
                "red"
              );
              if (!isMultiplayer) {
                const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
                rivals.deploySafetyCar("MULTI-CAR COLLISION", surf.nearestSampleIndex);
              }
            }
          }

          // 2. Solid Collisions Against Remote Friends & Synced AI (skipped if either is ghosted!)
          if (raceStarted && !playerGhosted && !physics.retiredDNF) {
            const nowMs = Date.now();
            for (const remote of remoteRacersRef.current) {
              if (remote.id === "safety-car" || remote.inPit) continue;
              const dx = physics.x - remote.x;
              const dy = physics.y - remote.y;
              const dist = Math.hypot(dx, dy);
              const minDist = 31;

              if (dist > 0.05 && dist < minDist) {
                const nx = dx / dist;
                const ny = dy / dist;
                const overlap = minDist - dist;

                physics.x += nx * overlap;
                physics.y += ny * overlap;

                const rVx = Math.cos(remote.angle) * remote.speed;
                const rVy = Math.sin(remote.angle) * remote.speed;
                const relVx = physics.vx - rVx;
                const relVy = physics.vy - rVy;
                const closingSpeed = -(relVx * nx + relVy * ny);
                const impactEnergy = Math.max(closingSpeed, Math.hypot(relVx, relVy) * 0.55);

                const prevHit = lastRemoteHitAt.get(remote.id) ?? 0;
                if (impactEnergy > 16 && nowMs - prevHit > 280) {
                  lastRemoteHitAt.set(remote.id, nowMs);

                  const rightX = -Math.sin(physics.angle);
                  const rightY = Math.cos(physics.angle);
                  const sideSign = nx * rightX + ny * rightY >= 0 ? 1 : -1;

                  const bounce = Math.min(250, impactEnergy * 1.05 + 50);
                  physics.vx *= 0.58;
                  physics.vy *= 0.58;
                  physics.applyCollisionImpulse(
                    nx * bounce,
                    ny * bounce,
                    -sideSign * Math.min(5.5, impactEnergy * 0.03),
                    Math.min(0.65, 0.16 + impactEnergy / 240)
                  );
                  const dmg = physics.applyImpactDamage(impactEnergy, sideSign);
                  impactShake = Math.min(1, impactEnergy / 120);
                  audio.playCrashImpact(impactEnergy / 180);
                  triggerImpactFlash();

                  if (impactEnergy > 140) {
                    fia.addStewardPenalty("Art. 38.1", `COLLISION (${remote.name ?? "RIVAL"})`, 5);
                    showStewardMessage(
                      "FIA ART. 38.1: +5s COLLISION PENALTY",
                      `Heavy collision with ${remote.name ?? "RIVAL"} • Wing +${dmg}% damage!`,
                      "red"
                    );
                  }

                  onHitRemoteCar?.({
                    targetPlayerId: remote.id,
                    attackerName: playerName,
                    pushVx: -nx * Math.min(300, impactEnergy * 1.25 + 65),
                    pushVy: -ny * Math.min(300, impactEnergy * 1.25 + 65),
                    spinKick: sideSign * Math.min(6.5, 2.0 + impactEnergy * 0.042),
                    impactSpeed: impactEnergy,
                  });
                }
              }
            }
          }

          if (!raceStarted || pitLockedRef.current) {
            physics.prevX = physics.x;
            physics.prevY = physics.y;
            physics.prevAngle = physics.angle;
            physics.vx = 0;
            physics.vy = 0;
            physics.speed = 0;
            physics.rpm = ctrl.throttle ? 10200 : 4500;
            fia.update({ x: physics.x, y: physics.y }, { x: physics.x, y: physics.y }, dt);
          } else {
            physics.step(ctrl, fiaPre.lap, dt, weather.trackWetness);

            // 1.5s Braking Grace Period before checking Pit-Lane Speeding (no instant entry penalty!)
            if (physics.inPitLane) {
              pitLaneTimeSec += dt;
              if (pitLaneTimeSec > 1.5 && !pitSpeedPenIssued && Math.abs(physics.speed) > 255) {
                pitSpeedPenIssued = true;
                fia.addStewardPenalty("Art. 34.7", "PIT LANE SPEEDING", 5);
                audio.playWarningBeep();
                showStewardMessage(
                  "FIA ART. 34.7: +5s PIT LANE SPEEDING",
                  "Slow down to pit limiter speed inside the pit lane!",
                  "red"
                );
              }
            } else {
              pitLaneTimeSec = 0;
              pitSpeedPenIssued = false;
            }

            if (physics.lastImpact) {
              impactShake = Math.min(1, physics.lastImpact.impactSpeed / 110);
              audio.playCrashImpact(physics.lastImpact.impactSpeed / 170);
              triggerImpactFlash();

              if (!isMultiplayer && physics.lastImpact.impactSpeed > 155) {
                const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
                rivals.deploySafetyCar("BARRIER IMPACT", surf.nearestSampleIndex);
                showStewardMessage(
                  "HEAVY WALL IMPACT — SAFETY CAR DEPLOYED",
                  `Wing +${physics.lastImpact.damageAdded}% • Click Tow to garage if crippled!`,
                  "red"
                );
              }
            }

            // FIA Art. 33.3: Corner Cutting & Track Limits (penalties stack, no DSQ!)
            const surfNow = physics.lastSurfaceQuery;
            const absSpd = Math.abs(physics.speed);
            const cuttingCorner = Boolean(surfNow?.isCuttingInsideCorner) && absSpd > 65;

            if (cuttingCorner && Date.now() - lastStrikeAt > 4000) {
              lastStrikeAt = Date.now();
              offTrackDurationSec = 0;
              fia.invalidateCurrentLap();
              fia.addStewardPenalty("Art. 33.3", "CORNER CUTTING", 5);
              audio.playWarningBeep();
              showStewardMessage(
                "FIA ART. 33.3: +5s CORNER CUTTING",
                "Lap time deleted — do not cut inside corner apexes!",
                "red"
              );
            } else if (physics.surface === "GRASS" && absSpd > 65) {
              offTrackDurationSec += dt;
              if (offTrackDurationSec >= 0.45 && Date.now() - lastStrikeAt > 5000) {
                lastStrikeAt = Date.now();
                offTrackDurationSec = 0;
                const res = fia.recordTrackLimitStrike();
                audio.playWarningBeep();
                if (res.penaltySec > 0) {
                  showStewardMessage(
                    `FIA ART. 33.3: +${res.penaltySec}s TRACK LIMITS`,
                    `Strike ${res.strikes} • Current lap time deleted!`,
                    "red"
                  );
                } else if (res.blackWhiteFlag) {
                  showStewardMessage(
                    "OFFICIAL FIA BLACK & WHITE FLAG (3/3)",
                    "Final Track Limits warning — next violation is +5s penalty!",
                    "amber"
                  );
                } else {
                  showStewardMessage(
                    `TRACK LIMITS WARNING (${res.strikes}/3)`,
                    "Current lap time deleted — stay within white lines.",
                    "amber"
                  );
                }
              }
            } else {
              offTrackDurationSec = Math.max(0, offTrackDurationSec - dt * 2.5);
            }

            const scNow = rivals.safetyCar.phase;
            if (scNow !== prevScPhase) {
              if (scNow === "IN_THIS_LAP") {
                showStewardMessage(
                  "SAFETY CAR IN THIS LAP",
                  "Prepare for Green Flag restart!",
                  "amber"
                );
              } else if (scNow === "NONE" && prevScPhase !== "NONE") {
                showStewardMessage(
                  "GREEN FLAG — RACE RESUMED!",
                  "Track clear — push now!",
                  "emerald"
                );
              }
              prevScPhase = scNow;
            }

            if (scNow !== "NONE" && Math.abs(physics.speed) > 320 && !physics.inPitLane) {
              scSpeedViolationSec += dt;
              if (scSpeedViolationSec >= 3.2) {
                scSpeedViolationSec = 0;
                fia.addStewardPenalty("Art. 55.7", "SPEEDING UNDER SAFETY CAR", 5);
                audio.playWarningBeep();
                showStewardMessage(
                  "FIA ART. 55.7: +5s SPEEDING UNDER SC",
                  "Keep speed under 195 km/h while Safety Car is deployed!",
                  "red"
                );
              }
            } else {
              scSpeedViolationSec = Math.max(0, scSpeedViolationSec - dt);
            }

            const completedLap = fia.update(
              { x: physics.prevX, y: physics.prevY },
              { x: physics.x, y: physics.y },
              dt,
              physics.inPitLane
            );
            if (completedLap) physics.onLapCompleted();

            // AUTO-OPEN Pit Service menu the moment you slow to a stop inside YOUR yellow box
            // (no longer requires holding S while stopped!)
            if (
              !physics.retiredDNF &&
              physics.inPitBox &&
              Math.abs(physics.speed) < 35 &&
              Date.now() > pitCooldownUntilRef.current
            ) {
              pitCooldownUntilRef.current = Date.now() + 3000;
              const maxWear = Math.max(...physics.tyreWear);
              if (weather.trackWetness > 0.2 && physics.compound !== "WET") {
                setPitTyreChoice("WET");
              } else if (weather.trackWetness < 0.12 && physics.compound === "WET") {
                setPitTyreChoice("MEDIUM");
              } else if (maxWear < 28 && fiaPre.fiaPitCompliant) {
                setPitTyreChoice("KEEP");
              } else {
                setPitTyreChoice(physics.compound === "SOFT" ? "MEDIUM" : "SOFT");
              }
              setPitDoRefuel(physics.getFuelPercent() < 92);
              setPitDoRepair(physics.frontWingDamage >= 5 || physics.chassisDamage >= 5);
              setPitMenuOpen(true);
            }
          }
        }

        const fiaNow = fia.getState();
        renderer3d.setStartLights(fiaNow.redLightsLit, fiaNow.startPhase === "GO");

        audio.update({
          rpm: physics.rpm,
          speed: physics.speed,
          throttle: ctrl.throttle && !pitLockedRef.current && !physics.retiredDNF,
          ersActive: physics.ersActive,
          slipAngle: physics.slipAngle,
          surface: physics.surface,
          paused: (!isMultiplayer && (loopRef.current?.isPaused() ?? false)) || physics.retiredDNF,
        });

        netTick++;
        if ((onLocalStateEmit || onHostAiEmit) && netTick >= 3) {
          netTick = 0;

          if (onLocalStateEmit) {
            const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
            const n = track.samples.length;
            const rel = (surf.nearestSampleIndex - track.startFinishIndex + n) % n;
            const progressScore =
              !fiaNow.hasCrossedStartLine && rel > n * 0.5
                ? rel - n
                : Math.max(0, fiaNow.lap - 1) * n + rel;

            onLocalStateEmit({
              x: physics.x,
              y: physics.y,
              angle: physics.angle,
              speed: physics.speed,
              steerAngle: physics.steerAngle,
              braking: physics.braking,
              lap: fiaNow.lap,
              progressScore,
              pitStopsDone: fiaNow.pitStopsDone,
              inPit: playerGhosted, // Broadcast ghosted flag so friends never hit exiting pit cars!
              finished: fiaNow.finished,
              totalRaceMs: fiaNow.totalRaceMs,
            });
          }

          if (onHostAiEmit) {
            const aiPayload: RemoteCarBroadcast[] = rivals.cars.map((ai) => ({
              playerId: ai.id,
              displayName: ai.retiredDNF ? `${ai.name} (OUT)` : ai.name,
              color: ai.color,
              x: ai.x,
              y: ai.y,
              angle: ai.angle,
              speed: ai.speed,
              steerAngle: ai.steerAngle,
              braking: ai.braking,
              lap: Math.max(1, ai.lap),
              progressScore: ai.retiredDNF ? -9999 : ai.progressSamples,
              pitStopsDone: ai.pitted ? 1 : 0,
              inPit: ai.pitState !== "ON_TRACK",
              finished: false,
              totalRaceMs: fiaNow.totalRaceMs,
            }));
            onHostAiEmit(aiPayload);
          }
        }

        hudTick++;
        if (hudTick >= 6) {
          hudTick = 0;
          const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
          const n = track.samples.length;
          const avgUnitsPerSample = track.totalLength / Math.max(1, n);

          const baseStandings = rivals.getStandings(
            fiaNow.lap,
            surf.nearestSampleIndex,
            fiaNow.pitStopsDone,
            physics.inPitLane,
            fiaNow.hasCrossedStartLine,
            playerName
          );
          const mergedRaw = [
            ...baseStandings.map((s) => ({
              ...s,
              color: s.isPlayer ? playerColor : s.color,
            })),
            ...remoteRacersRef.current
              .filter((r) => r.id !== "safety-car")
              .map((r) => ({
                id: r.id,
                name: r.name ?? "FRIEND",
                color: r.color,
                isPlayer: false,
                position: 1,
                lap: r.lap,
                progressScore: r.progressScore,
                gapSec: 0,
                pitStopsDone: r.pitStopsDone,
                inPit: r.inPit,
              })),
          ];
          mergedRaw.sort((a, b) => b.progressScore - a.progressScore);
          const leaderScore = mergedRaw[0]?.progressScore ?? 0;
          const standings: RaceStanding[] = mergedRaw.map((row, i) => ({
            ...row,
            position: i + 1,
            gapSec: Number(
              (Math.max(0, (leaderScore - row.progressScore) * avgUnitsPerSample) / 460).toFixed(2)
            ),
          }));
          const me = standings.find((s) => s.isPlayer);

          const fx = Math.cos(physics.angle);
          const fy = Math.sin(physics.angle);
          const rx = -fy;
          const ry = fx;
          const allOtherCars = [
            ...rivals.cars
              .filter((a) => a.pitState === "ON_TRACK")
              .map((a) => ({ id: a.id, name: a.name, color: a.color, x: a.x, y: a.y })),
            ...remoteRacersRef.current
              .filter((r) => r.id !== "safety-car")
              .map((r) => ({
                id: r.id,
                name: r.name ?? "RIVAL",
                color: r.color,
                x: r.x,
                y: r.y,
              })),
          ];

          const proximityBlips: ProximityBlip[] = [];
          for (const o of allOtherCars) {
            const dx = o.x - physics.x;
            const dy = o.y - physics.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 185) {
              proximityBlips.push({
                id: o.id,
                name: o.name,
                color: o.color,
                forward: dx * fx + dy * fy,
                side: dx * rx + dy * ry,
                dist,
              });
            }
          }

          setHud({
            fps: latestFpsRef.current,
            speedKmh: Math.round(Math.abs(physics.speed) * 0.62),
            gear: physics.gear,
            rpmRatio: Math.max(0, Math.min(1, (physics.rpm - 4200) / 8500)),
            steerRatio: physics.steerAngle / 0.55,
            ers: Math.round(physics.ers),
            fuelPct: physics.getFuelPercent(),
            fuelLapsRemaining: physics.fuelLapsRemaining,
            compound: physics.compound,
            tyreWear: [
              Math.round(physics.tyreWear[0]),
              Math.round(physics.tyreWear[1]),
              Math.round(physics.tyreWear[2]),
              Math.round(physics.tyreWear[3]),
            ],
            tyreTemp: [
              Math.round(physics.tyreTemp[0]),
              Math.round(physics.tyreTemp[1]),
              Math.round(physics.tyreTemp[2]),
              Math.round(physics.tyreTemp[3]),
            ],
            frontWingDamage: Math.round(physics.frontWingDamage),
            chassisDamage: Math.round(physics.chassisDamage),
            retiredDNF: physics.retiredDNF,
            hydroplaning: physics.hydroplaning,
            pitGhosted: playerGhosted,
            surface: physics.surface,
            inPitLane: physics.inPitLane,
            inPitBox: physics.inPitBox,
            rainIntensity: weather.rainIntensity,
            trackWetness: weather.trackWetness,
            forecastLabel: weather.forecastLabel,
            warnings: physics.getWarnings(),
            fia: fiaNow,
            standings,
            position: me?.position ?? 1,
            totalCars: standings.length,
            localYellowFlag: rivals.localYellowFlag,
            safetyCarPhase: rivals.safetyCar.phase,
            safetyCarReason: rivals.safetyCar.reason,
            scSpeedViolation:
              rivals.safetyCar.phase !== "NONE" &&
              Math.abs(physics.speed) > 320 &&
              !physics.inPitLane,
            carX: physics.x,
            carY: physics.y,
            carAngle: physics.angle,
            nearestSampleIndex: surf.nearestSampleIndex,
            rivalDots: [
              ...rivals.cars.map((a) => ({
                id: a.id,
                name: a.name,
                x: a.x,
                y: a.y,
                color: a.color,
              })),
              ...(rivals.safetyCar.phase !== "NONE"
                ? [
                  {
                    id: "safety-car",
                    name: "SC",
                    x: rivals.safetyCar.x,
                    y: rivals.safetyCar.y,
                    color: "#f59e0b",
                  },
                ]
                : []),
              ...remoteRacersRef.current.map((r) => ({
                id: r.id,
                name: r.name ?? "RIVAL",
                x: r.x,
                y: r.y,
                color: r.color,
              })),
            ],
            proximityBlips,
          });
        }
      },
      (alpha, currentFps) => {
        latestFpsRef.current = currentFps;

        const rx = physics.prevX + (physics.x - physics.prevX) * alpha;
        const ry = physics.prevY + (physics.y - physics.prevY) * alpha;
        const ra = physics.prevAngle + (physics.angle - physics.prevAngle) * alpha;

        const aiList: RenderRival3DState[] = rivals.cars.map((ai) => ({
          id: ai.id,
          name: ai.name,
          color: ai.color,
          x: ai.prevX + (ai.x - ai.prevX) * alpha,
          y: ai.prevY + (ai.y - ai.prevY) * alpha,
          angle: ai.prevAngle + (ai.angle - ai.prevAngle) * alpha,
          speed: ai.speed,
          steerAngle: ai.steerAngle,
          braking: ai.braking,
          damage: ai.damage,
        }));

        if (rivals.safetyCar.phase !== "NONE") {
          const sc = rivals.safetyCar;
          aiList.push({
            id: "safety-car",
            name: "FIA SC",
            color: "#d4d4d8",
            x: sc.prevX + (sc.x - sc.prevX) * alpha,
            y: sc.prevY + (sc.y - sc.prevY) * alpha,
            angle: sc.prevAngle + (sc.angle - sc.prevAngle) * alpha,
            speed: sc.speed,
            steerAngle: 0,
            braking: false,
          });
        }

        renderer3d.render(
          {
            x: rx,
            y: ry,
            angle: ra,
            speed: physics.speed,
            steerAngle: physics.steerAngle,
            ersActive: physics.ersActive,
            braking: physics.braking,
            frontWingDamage: physics.frontWingDamage,
            chassisDamage: physics.chassisDamage,
            compound: physics.compound,
          },
          SIMULATION.FIXED_DT,
          [...aiList, ...remoteRacersRef.current],
          physics.surface === "KERB",
          weather.rainIntensity,
          impactShake,
          weather.trackWetness
        );
      }
    );

    loopRef.current = loop;
    loop.start();

    return () => {
      loop.stop();
      input.detach();
      audio.dispose();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", handleKeys);
      window.removeEventListener("keydown", unlockAudio);
      window.removeEventListener("pointerdown", unlockAudio);
      renderer3d.dispose();
    };
  }, [
    minimapTrack,
    totalLaps,
    mandatoryPitStops,
    aiCount,
    aiDifficulty,
    gridSlot,
    playerColor,
    playerName,
    isMultiplayer,
    raceSeed,
    syncedLightsOutAt,
    onLocalStateEmit,
    onHostAiEmit,
    onHitRemoteCar,
    onRegisterGotHitHandler,
  ]);

  const pitEstimate = useMemo(() => {
    const fuelMissingPct = Math.max(0, 100 - (hud?.fuelPct ?? 100));
    const wingDmg = hud?.frontWingDamage ?? 0;
    const bodyDmg = hud?.chassisDamage ?? 0;

    const tyreSec = pitTyreChoice === "KEEP" ? 0 : 2.2;
    const refuelSec = pitDoRefuel ? Number((fuelMissingPct * 0.045).toFixed(1)) : 0;
    const repairSec = pitDoRepair
      ? Number((wingDmg * 0.055 + bodyDmg * 0.045).toFixed(1))
      : 0;
    const jackSec = 0.6;
    const totalSec = Number(Math.max(0.8, jackSec + tyreSec + refuelSec + repairSec).toFixed(1));

    return { tyreSec, refuelSec, repairSec, totalSec };
  }, [hud?.fuelPct, hud?.frontWingDamage, hud?.chassisDamage, pitTyreChoice, pitDoRefuel, pitDoRepair]);

  const handleConfirmPitStop = () => {
    const { totalSec } = pitEstimate;
    const chosenTyre = pitTyreChoice;
    const doRefuel = pitDoRefuel;
    const doRepair = pitDoRepair;

    setPitMenuOpen(false);
    setPitServiceLabel("PIT CREW WORKING");
    setPitTotalSec(totalSec);
    setPitRemainingSec(totalSec);
    setPitServicing(true);

    if (chosenTyre !== "KEEP") {
      audioRef.current?.playWheelGun(true);
      setTimeout(() => audioRef.current?.playWheelGun(true), 450);
      setTimeout(() => audioRef.current?.playWheelGun(true), 900);
      setTimeout(() => audioRef.current?.playWheelGun(true), 1350);
    }

    const startTime = performance.now();
    const interval = setInterval(() => {
      const elapsed = (performance.now() - startTime) / 1000;
      const left = Math.max(0, totalSec - elapsed);
      setPitRemainingSec(left);
      if (left <= 0) {
        clearInterval(interval);
        const actions: string[] = [];
        if (chosenTyre !== "KEEP") {
          physicsRef.current?.fitFreshTyres(chosenTyre);
          fiaRef.current?.recordPitStop(chosenTyre);
          actions.push(`${chosenTyre} tyres`);
        }
        if (doRefuel) {
          physicsRef.current?.refuel();
          actions.push("100% fuel");
        }
        if (doRepair) {
          physicsRef.current?.repairDamage();
          actions.push("repaired wing/chassis");
        }
        if (physicsRef.current) physicsRef.current.visorGrime = 0;

        pitCooldownUntilRef.current = Date.now() + 4500;
        setPitServicing(false);
        showStewardMessage(
          `PIT COMPLETE (${totalSec.toFixed(1)}s)`,
          actions.length > 0 ? `Completed: ${actions.join(" • ")}` : "Quick drive-through check!",
          "emerald"
        );
      }
    }, 50);
  };

  const handleRestart = () => {
    physicsRef.current?.reset();
    fiaRef.current?.reset(totalLaps, mandatoryPitStops, "SOFT");
    rivalsRef.current?.reset(aiCount, aiDifficulty, totalLaps, gridSlot);
    weatherRef.current?.reset(raceSeed);
    setPitMenuOpen(false);
    setPitServicing(false);
    setStewardBanner(null);
    if (!isMultiplayer && loopRef.current?.isPaused()) {
      setPaused(loopRef.current.togglePause());
    } else {
      setPaused(false);
    }
  };

  const fia = hud?.fia;

  const activeAlert = useMemo(() => {
    if (
      !hud ||
      !fia ||
      fia.startPhase !== "GO" ||
      fia.finished ||
      hud.retiredDNF ||
      pitMenuOpen ||
      pitServicing
    ) {
      return null;
    }
    const maxTemp = Math.max(...hud.tyreTemp);
    const maxWear = Math.max(...hud.tyreWear);
    const wetPct = Math.round(hud.trackWetness * 100);

    if (hud.scSpeedViolation) {
      return {
        key: "SC_SPEED",
        level: "critical" as const,
        title: "SLOW DOWN — SAFETY CAR DELTA!",
        detail: "Drop below 195 km/h immediately or receive a +5s FIA penalty!",
      };
    }
    if (hud.frontWingDamage >= 35 || hud.chassisDamage >= 35) {
      return {
        key: "WING_DMG",
        level: "critical" as const,
        title: `CAR DAMAGED (WING ${hud.frontWingDamage}% • BODY ${hud.chassisDamage}%)`,
        detail: "Box for repairs or click Tow to garage!",
      };
    }
    if (hud.trackWetness > 0.22 && hud.compound !== "WET") {
      return {
        key: "WET_SLICKS",
        level: "critical" as const,
        title: `HYDROPLANING ON ${hud.compound} SLICKS (${wetPct}% WET)`,
        detail: "Slicks have zero grip in standing water — BOX FOR WET TYRES!",
      };
    }
    if (hud.trackWetness < 0.12 && hud.compound === "WET") {
      return {
        key: "DRY_WETS",
        level: "warn" as const,
        title: "TRACK IS DRY — WET TYRES OVERHEATING",
        detail: "Box to switch back onto slicks (SOFT / MEDIUM / HARD)!",
      };
    }
    if (hud.surface === "GRASS" && hud.speedKmh > 25) {
      return {
        key: "GRASS",
        level: "warn" as const,
        title: `OFF-TRACK • TRACK LIMITS (${fia.trackLimitStrikes}/3)`,
        detail: "Return to asphalt immediately — Strike 3 = B&W Flag, Strike 4+ = +5s penalty!",
      };
    }
    if (hud.warnings.grip) {
      return {
        key: "GRIP",
        level: "critical" as const,
        title: `TYRES CRITICALLY WORN (${maxWear}%)`,
        detail: "Grip cliff reached — pull into the Pit Lane for fresh tyres!",
      };
    }
    if (hud.warnings.temp) {
      return {
        key: "TEMP",
        level: "warn" as const,
        title: `TYRES OVERHEATING (${maxTemp}°C)`,
        detail: "Ease off slightly through high-speed corners to cool the tyres!",
      };
    }
    if (hud.warnings.fuel) {
      return {
        key: "FUEL",
        level: "critical" as const,
        title: `LOW FUEL (${hud.fuelPct}% • ~${hud.fuelLapsRemaining} LAPS)`,
        detail: "Pull into the Pit Lane this lap to refuel!",
      };
    }
    return null;
  }, [hud, fia, pitMenuOpen, pitServicing]);

  const lastAlertRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  useEffect(() => {
    if (!activeAlert) return;
    const now = Date.now();
    if (activeAlert.key !== lastAlertRef.current.key || now - lastAlertRef.current.at > 8000) {
      lastAlertRef.current = { key: activeAlert.key, at: now };
      audioRef.current?.playWarningBeep();
    }
  }, [activeAlert]);

  const canTowNow = fia?.startPhase === "GO" && !pitServicing && !fia.finished;

  const notice: Notice | null = stewardBanner
    ? {
      ...stewardBanner,
      tone: ({ red: "danger", amber: "warn", emerald: "good" } as const)[stewardBanner.tone],
    }
    : hud && hud.safetyCarPhase !== "NONE"
      ? {
        tone: "warn",
        title: hud.safetyCarPhase === "IN_THIS_LAP" ? "Safety car in this lap" : "Safety car deployed",
        detail: "Stay under 195 km/h. No overtaking.",
      }
      : hud?.inPitLane && !pitMenuOpen && !pitServicing && !hud.retiredDNF
        ? {
          tone: "info",
          title: "Pit lane (ghosted)",
          detail: hud.inPitBox
            ? "Slow to a stop to open pit service."
            : "Stop inside your yellow YOUR PIT box.",
        }
        : hud && !hud.inPitLane && hud.pitGhosted && !pitServicing && !hud.retiredDNF
          ? {
            tone: "info",
            title: "Safe pit exit (ghosted)",
            detail: "Rejoining safely — collisions re-enable when clear.",
          }
          : activeAlert
            ? { ...activeAlert, tone: activeAlert.level === "critical" ? "danger" : "warn" }
            : hud?.localYellowFlag
              ? { tone: "warn", title: "Yellow flag", detail: "Incident ahead." }
              : fia?.lightsOutFlash
                ? { tone: "good", title: "Lights out" }
                : fia?.startPhase === "LIGHTS"
                  ? { tone: "info", title: `Forecast: ${hud?.forecastLabel ?? "clear skies"}` }
                  : null;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-zinc-950 select-none">
      <div ref={containerRef} className="h-full w-full" />

      {impactFlash && (
        <div
          className="pointer-events-none absolute inset-0 z-40"
          style={{
            background:
              "radial-gradient(circle at center, transparent 35%, rgba(220, 38, 38, 0.72) 100%)",
          }}
        />
      )}

      {hud && fia?.startPhase === "GO" && !fia.finished && !hud.retiredDNF && (
        <ProximityArrows blips={hud.proximityBlips} />
      )}

      {hud && (
        <RaceHud
          hud={hud}
          notice={pitServicing ? null : notice}
          muted={muted}
          camera={cameraMode}
          lineOn={racingLineOn}
          paused={paused}
          multiplayer={isMultiplayer}
          onMute={() => audioRef.current && setMuted(audioRef.current.toggleMute())}
          onCamera={() => rendererRef.current && setCameraMode(rendererRef.current.toggleCameraMode())}
          onLine={() => rendererRef.current && setRacingLineOn(rendererRef.current.toggleRacingLine())}
          onMenu={handleToggleMenu}
          onTow={canTowNow ? handleTowToGarage : undefined}
        />
      )}

      {hud && (
        <AssettoMinimap
          track={minimapTrack}
          carX={hud.carX}
          carY={hud.carY}
          carAngle={hud.carAngle}
          nearestSampleIndex={hud.nearestSampleIndex}
          playerColor={playerColor}
          rivals={hud.rivalDots}
          pitBoxPoint={personalPitBox}
          mode={minimapMode}
          onCycleMode={cycleMinimapMode}
        />
      )}

      {pitServicing && (
        <div className={`pointer-events-none absolute top-24 left-1/2 w-80 -translate-x-1/2 rounded border border-white/10 bg-[#12161c]/95 px-6 py-3 text-center ${face.className} shadow-2xl`}>
          <div className="text-sm font-bold text-amber-300">
            {pitServiceLabel} — {pitRemainingSec.toFixed(1)}s
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-amber-400 transition-all duration-75"
              style={{
                width: `${Math.min(100, ((pitTotalSec - pitRemainingSec) / Math.max(0.1, pitTotalSec)) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {pitMenuOpen && hud && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-xs">
          <div className={`w-full max-w-lg rounded-md border border-white/10 bg-[#12161c] p-6 ${face.className} text-zinc-100 shadow-2xl`}>
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <div className="text-[10px] font-bold uppercase text-amber-400">
                  Pit Box Strategy Menu
                </div>
                <h2 className="text-xl font-bold text-white">CONFIGURE PIT SERVICE</h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-zinc-400">EST. STOP TIME</div>
                <div className="text-2xl font-bold text-emerald-400">
                  {pitEstimate.totalSec.toFixed(1)}s
                </div>
              </div>
            </div>

            <div className="mt-4">
              <div className="flex justify-between text-[11px] font-bold text-zinc-400">
                <span>1. TYRES (CURRENT: {hud.compound})</span>
                <span className="text-amber-300">+{pitEstimate.tyreSec.toFixed(1)}s</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {TYRE_CHOICES.map((c) => {
                  const selected = pitTyreChoice === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => setPitTyreChoice(c.id)}
                      className={`rounded border-2 px-2.5 py-2 text-left transition ${selected
                        ? `${c.border} bg-zinc-800`
                        : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700"
                        }`}
                    >
                      <div className="text-xs font-bold">{c.label}</div>
                      <div className="mt-0.5 text-[9px] text-zinc-400">{c.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-zinc-800 pt-4">
              <label className="flex cursor-pointer items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-4 py-3 hover:border-zinc-700">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={pitDoRefuel}
                    onChange={(e) => setPitDoRefuel(e.target.checked)}
                    className="h-4 w-4 accent-emerald-400"
                  />
                  <div>
                    <div className="text-xs font-bold text-white">
                      Refuel Tank ({hud.fuelPct}% → 100%)
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Time scales dynamically with missing fuel
                    </div>
                  </div>
                </div>
                <span className="text-xs font-bold text-amber-300">
                  +{pitEstimate.refuelSec.toFixed(1)}s
                </span>
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-4 py-3 hover:border-zinc-700">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={pitDoRepair}
                    onChange={(e) => setPitDoRepair(e.target.checked)}
                    className="h-4 w-4 accent-red-500"
                  />
                  <div>
                    <div className="text-xs font-bold text-white">
                      Repair Damage (Wing {hud.frontWingDamage}% • Body {hud.chassisDamage}%)
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Time scales dynamically with structural damage
                    </div>
                  </div>
                </div>
                <span className="text-xs font-bold text-amber-300">
                  +{pitEstimate.repairSec.toFixed(1)}s
                </span>
              </label>
            </div>

            <button
              onClick={handleConfirmPitStop}
              className="mt-5 w-full rounded bg-emerald-500 py-3.5 text-sm font-bold text-zinc-950 hover:bg-emerald-400"
            >
              CONFIRM SERVICE ({pitEstimate.totalSec.toFixed(1)}s STOP)
            </button>
          </div>
        </div>
      )}

      {/* Terminal Crash DNF Screen WITH Return to Garage Button */}
      {hud?.retiredDNF && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className={`w-full max-w-md rounded-md border border-red-500/60 bg-[#12161c] p-6 text-center ${face.className}`}>
            <p className="text-xs font-bold uppercase text-red-500">
              FIA Race Control • Car Wrecked
            </p>
            <h2 className="mt-1 text-3xl font-bold text-white">TERMINAL DAMAGE</h2>
            <p className="mt-2 text-xs text-zinc-400">
              Your chassis hit 100% structural damage. Tow back to the garage for a 5.5s rebuild
              and rejoin the race!
            </p>
            <button
              onClick={handleTowToGarage}
              className="mt-5 w-full rounded bg-amber-400 py-3.5 text-sm font-bold text-zinc-950 hover:bg-amber-300"
            >
              RETURN TO GARAGE (TOW TO PITS • 5.5s)
            </button>
            <div className="mt-3 flex gap-2">
              {!isMultiplayer && (
                <button
                  onClick={handleRestart}
                  className="flex-1 rounded-lg bg-red-600 py-2 text-xs font-bold text-white hover:bg-red-500"
                >
                  Restart Race
                </button>
              )}
              {onExitToLobby && (
                <button
                  onClick={onExitToLobby}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 py-2 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
                >
                  {isMultiplayer ? "Return Lobby (Host)" : "Change Track"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Menu / Pause Modal */}
      {paused && !fia?.finished && !hud?.retiredDNF && hud && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-xs">
          <div className={`w-full max-w-md rounded-md border border-zinc-700 bg-[#12161c] p-6 ${face.className} text-zinc-100`}>
            <h2 className="text-center text-xl font-bold text-white">
              {isMultiplayer ? "ONLINE RACE MENU (LIVE)" : "RACE PAUSED"}
            </h2>
            <p className="mt-1 text-center text-[11px] text-zinc-400">
              {isMultiplayer
                ? "Online race clock stays live — your car is coasting safely."
                : "WASD: Drive • Space: ERS • C: Cam • L: Line • N: Map • M: Audio"}
            </p>

            <div className="mt-4 max-h-52 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950 p-2.5 text-xs">
              {hud.standings.map((row) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between rounded px-2 py-1 ${row.isPlayer ? "bg-red-600/30 font-bold text-white" : "text-zinc-300"
                    }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-5 text-zinc-500">P{row.position}</span>
                    <span className="h-2.5 w-1 rounded-full" style={{ backgroundColor: row.color }} />
                    <span>{row.name}</span>
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    {row.position === 1 ? "LEADER" : `+${row.gapSec.toFixed(1)}s`}
                  </span>
                </div>
              ))}
            </div>

            {canTowNow && (
              <button
                onClick={handleTowToGarage}
                className="mt-4 w-full rounded border border-amber-400/60 bg-amber-500/20 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-500/30"
              >
                RETURN TO GARAGE (TOW TO PITS &amp; FULL REPAIR)
              </button>
            )}

            <div className="mt-2.5 flex justify-center gap-2">
              <button
                onClick={handleToggleMenu}
                className="flex-1 rounded-lg bg-red-600 py-2 text-xs font-bold text-white hover:bg-red-500"
              >
                Resume Driving
              </button>
              {!isMultiplayer && (
                <button
                  onClick={handleRestart}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 py-2 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
                >
                  Restart
                </button>
              )}
              {onExitToLobby && (
                <button
                  onClick={onExitToLobby}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 py-2 text-xs font-bold text-zinc-300 hover:bg-zinc-800"
                >
                  {isMultiplayer ? "Lobby (Host)" : "Tracks"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Official FIA Championship Podium & Points Table */}
      {fia?.finished && hud && !hud.retiredDNF && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div
            className={`w-full max-w-2xl rounded-xl border border-white/15 bg-[#12161c] p-6 ${face.className} tabular-nums text-[#e8ecf1] shadow-2xl`}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#2fbf71]">
                  Official FIA Race Classification
                </p>
                <h2 className="text-3xl font-bold text-white">
                  GRAND PRIX PODIUM • YOU FINISHED P{hud.position}
                </h2>
              </div>
              <div className="text-right">
                <div className="text-xs text-[#8a94a3]">FASTEST LAP</div>
                <div className="text-lg font-bold text-purple-400">
                  {formatLapTime(fia.bestLapMs)}
                </div>
              </div>
            </div>

            {/* 3-Step Visual Podium (2nd | 1st | 3rd) */}
            <div className="mt-5 grid grid-cols-3 items-end gap-3 px-4">
              {[
                { idx: 1, medal: "2ND", height: "h-24", accent: "border-zinc-300 bg-zinc-400/15 text-zinc-200" },
                { idx: 0, medal: "1ST 🏆", height: "h-32", accent: "border-amber-400 bg-amber-400/20 text-amber-300" },
                { idx: 2, medal: "3RD", height: "h-20", accent: "border-orange-500 bg-orange-500/15 text-orange-300" },
              ].map((step) => {
                const driver = hud.standings[step.idx];
                if (!driver) return <div key={step.idx} />;
                return (
                  <div key={step.idx} className="flex flex-col items-center">
                    <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-white">
                      <span className="h-3 w-1.5" style={{ background: driver.color }} />
                      <span className="truncate">{driver.name}</span>
                    </div>
                    <div
                      className={`flex w-full flex-col items-center justify-center rounded-t-md border-t-4 ${step.height} ${step.accent}`}
                    >
                      <div className="text-xl font-bold">{step.medal}</div>
                      <div className="text-xs text-[#c3cad4]">
                        {driver.position === 1 ? "WINNER" : `+${driver.gapSec.toFixed(1)}s`}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Full Classified Results + Official F1 Points */}
            <div className="mt-5 max-h-56 overflow-y-auto rounded-md border border-white/10 bg-[#0b0e12]">
              <div className="grid grid-cols-12 border-b border-white/10 px-3 py-1.5 text-[11px] font-bold uppercase text-[#8a94a3]">
                <span className="col-span-2">Pos</span>
                <span className="col-span-4">Driver</span>
                <span className="col-span-2 text-center">Pits</span>
                <span className="col-span-2 text-right">Gap</span>
                <span className="col-span-2 text-right">Pts</span>
              </div>
              {hud.standings.map((row) => {
                const pts = FIA_POINTS[row.position - 1] ?? 0;
                return (
                  <div
                    key={row.id}
                    className={`grid grid-cols-12 items-center border-b border-white/5 px-3 py-1.5 text-sm ${row.isPlayer ? "bg-red-600/25 font-bold text-white" : "text-[#d4dce6]"
                      }`}
                  >
                    <span className="col-span-2 font-bold text-[#8a94a3]">P{row.position}</span>
                    <span className="col-span-4 flex items-center gap-2 truncate">
                      <span className="h-3.5 w-1" style={{ background: row.color }} />
                      <span className="truncate">{row.name}</span>
                    </span>
                    <span className="col-span-2 text-center text-xs text-[#8a94a3]">
                      {row.pitStopsDone}
                    </span>
                    <span className="col-span-2 text-right text-xs text-[#8a94a3]">
                      {row.position === 1 ? "WINNER" : `+${row.gapSec.toFixed(1)}s`}
                    </span>
                    <span className="col-span-2 text-right font-bold text-[#2fbf71]">
                      {pts > 0 ? `+${pts}` : "—"}
                    </span>
                  </div>
                );
              })}
            </div>

            {fia.fiaPenaltySec > 0 && (
              <div className="mt-3 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                Your Applied Penalties: <strong>+{fia.fiaPenaltySec}s</strong> (
                {fia.stewardPenalties.map((p) => `${p.article} +${p.seconds}s`).join(" • ")})
              </div>
            )}

            <div className="mt-5 flex gap-3">
              {!isMultiplayer && (
                <button
                  onClick={handleRestart}
                  className="flex-1 rounded bg-red-600 py-3 text-sm font-bold text-white hover:bg-red-500"
                >
                  Race Again
                </button>
              )}
              {onExitToLobby && (
                <button
                  onClick={onExitToLobby}
                  className="flex-1 rounded border border-white/15 bg-zinc-800 py-3 text-sm font-bold text-zinc-100 hover:bg-zinc-700"
                >
                  {isMultiplayer ? "Back to Paddock (Host)" : "Tracks & Setup"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}