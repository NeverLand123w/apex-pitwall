"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  SIMULATION,
  type CarHitPayload,
  type RemoteCarBroadcast,
  type TyreCompound,
} from "@apex/shared";
import { buildTrackById, type TrackId } from "@/engine/tracks/circuits";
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
    if (isMultiplayer) {
      setPaused((prev) => !prev);
    } else if (loopRef.current) {
      setPaused(loopRef.current.togglePause());
    }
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
    const triggerImpactFlash = () => {
      setImpactFlash(true);
      setTimeout(() => setImpactFlash(false), 260);
    };

    // React physically when another human friend slams into our car!
    onRegisterGotHitHandler?.((hit) => {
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
      else if (e.code === "KeyY" && (!isMultiplayer || Boolean(onHostAiEmit))) {
        const surf = detectSurface(physics.x, physics.y, track);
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
        if (isMultiplayer) {
          setPaused((prev) => !prev);
        } else if (loopRef.current) {
          setPaused(loopRef.current.togglePause());
        }
      },
    });
    input.attach();

    let hudTick = 0;
    let netTick = 0;
    let wasOnGrass = false;
    let wasInPitLane = false;
    let lastStrikeAt = 0;
    let scSpeedViolationSec = 0;
    let prevScPhase: SafetyCarPhase = "NONE";
    const lastRemoteHitAt = new Map<string, number>();

    const loop = new GameLoop(
      (dt) => {
        const rawCtrl = input.getInput();
        const ctrl =
          isMultiplayer && pausedRef.current
            ? {
                throttle: false,
                brake: Math.abs(physics.speed) > 15,
                steerLeft: false,
                steerRight: false,
                ersBoost: false,
                pitRequest: false,
              }
            : rawCtrl;

        const fiaPre = fia.getState();
        const raceStarted = fiaPre.startPhase === "GO";

        impactShake = Math.max(0, impactShake - dt * 2.8);

        if (!fiaPre.finished) {
          if (raceStarted) weather.step(dt);

          // 1. Local AI Rival Collisions
          const carCollisions = rivals.step(physics, dt, raceStarted, weather.trackWetness);
          for (const col of carCollisions) {
            const dmg = physics.applyImpactDamage(col.impactSpeed, Math.random() > 0.5 ? 1 : -1);
            impactShake = Math.min(1, col.impactSpeed / 120);
            audio.playCrashImpact(col.impactSpeed / 180);
            triggerImpactFlash();

            if (col.impactSpeed > 130) {
              fia.addStewardPenalty(`CAUSING COLLISION (${col.otherName})`, 5);
              showStewardMessage(
                "FIA STEWARDS: +5s PENALTY",
                `Heavy collision with ${col.otherName} • Wing +${dmg}% damage!`,
                "red"
              );
              const surf = detectSurface(physics.x, physics.y, track);
              rivals.deploySafetyCar("MULTI-CAR COLLISION", surf.nearestSampleIndex);
            }
          }

          // 2. Solid Two-Way Collisions Against Remote Friends & Host-Synced AI Cars!
          if (raceStarted && !pitLockedRef.current && !physics.retiredDNF) {
            const nowMs = Date.now();
            for (const remote of remoteRacersRef.current) {
              if (remote.inPit && !physics.inPitLane) continue;
              const dx = physics.x - remote.x;
              const dy = physics.y - remote.y;
              const dist = Math.hypot(dx, dy);
              const minDist = 31;

              if (dist > 0.05 && dist < minDist) {
                const nx = dx / dist;
                const ny = dy / dist;
                const overlap = minDist - dist;

                // Physically push our car outside the remote car (never ghost through!)
                physics.x += nx * overlap;
                physics.y += ny * overlap;

                const rVx = Math.cos(remote.angle) * remote.speed;
                const rVy = Math.sin(remote.angle) * remote.speed;
                const relVx = physics.vx - rVx;
                const relVy = physics.vy - rVy;
                const closingSpeed = -(relVx * nx + relVy * ny);
                const impactEnergy = Math.max(closingSpeed, Math.hypot(relVx, relVy) * 0.55);

                const prevHit = lastRemoteHitAt.get(remote.id) ?? 0;
                if (impactEnergy > 14 && nowMs - prevHit > 240) {
                  lastRemoteHitAt.set(remote.id, nowMs);

                  const rightX = -Math.sin(physics.angle);
                  const rightY = Math.cos(physics.angle);
                  const sideSign = nx * rightX + ny * rightY >= 0 ? 1 : -1;

                  const bounce = Math.min(260, impactEnergy * 1.1 + 55);
                  physics.vx *= 0.56;
                  physics.vy *= 0.56;
                  physics.applyCollisionImpulse(
                    nx * bounce,
                    ny * bounce,
                    -sideSign * Math.min(5.8, impactEnergy * 0.032),
                    Math.min(0.7, 0.18 + impactEnergy / 240)
                  );
                  const dmg = physics.applyImpactDamage(impactEnergy, sideSign);
                  impactShake = Math.min(1, impactEnergy / 120);
                  audio.playCrashImpact(impactEnergy / 180);
                  triggerImpactFlash();

                  if (impactEnergy > 130) {
                    fia.addStewardPenalty(`COLLISION (${remote.name ?? "RIVAL"})`, 5);
                    showStewardMessage(
                      "FIA STEWARDS: +5s PENALTY",
                      `Heavy collision with ${remote.name ?? "RIVAL"} • Wing +${dmg}% damage!`,
                      "red"
                    );
                  }

                  // Send physical knockback & spin to our friend's browser!
                  onHitRemoteCar?.({
                    targetPlayerId: remote.id,
                    attackerName: playerName,
                    pushVx: -nx * Math.min(310, impactEnergy * 1.3 + 70),
                    pushVy: -ny * Math.min(310, impactEnergy * 1.3 + 70),
                    spinKick: sideSign * Math.min(7.0, 2.2 + impactEnergy * 0.045),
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
            const preSpeed = Math.abs(physics.speed);
            physics.step(ctrl, fiaPre.lap, dt, weather.trackWetness);

            if (physics.inPitLane && !wasInPitLane && preSpeed > 250) {
              fia.addStewardPenalty("PIT LANE SPEEDING", 5);
              audio.playWarningBeep();
              showStewardMessage(
                "FIA STEWARDS: +5s PIT LANE SPEEDING",
                "Brake down below 150 km/h before entering the pit lane!",
                "red"
              );
            }
            wasInPitLane = physics.inPitLane;

            if (physics.lastImpact) {
              impactShake = Math.min(1, physics.lastImpact.impactSpeed / 110);
              audio.playCrashImpact(physics.lastImpact.impactSpeed / 170);
              triggerImpactFlash();

              if (physics.lastImpact.impactSpeed > 145) {
                const surf = detectSurface(physics.x, physics.y, track);
                rivals.deploySafetyCar("BARRIER IMPACT", surf.nearestSampleIndex);
                showStewardMessage(
                  "HEAVY WALL IMPACT — SAFETY CAR DEPLOYED",
                  `Wing damage +${physics.lastImpact.damageAdded}% • Car crippled, box for repairs!`,
                  "red"
                );
              }
            }

            const onGrassFast = physics.surface === "GRASS" && Math.abs(physics.speed) > 120;
            if (onGrassFast && !wasOnGrass && Date.now() - lastStrikeAt > 4000) {
              lastStrikeAt = Date.now();
              const res = fia.recordTrackLimitStrike();
              audio.playWarningBeep();
              if (res.penaltyGiven) {
                showStewardMessage(
                  "FIA STEWARDS: +5s TRACK LIMITS PENALTY",
                  `Violation #${res.strikes} — Keep all wheels inside white lines!`,
                  "red"
                );
              } else if (res.strikes === 3) {
                showStewardMessage(
                  "BLACK & WHITE FLAG (STRIKE 3/3)",
                  "Final Track Limits warning — next off-track is +5s penalty!",
                  "amber"
                );
              }
            }
            wasOnGrass = onGrassFast;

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
                fia.addStewardPenalty("SPEEDING UNDER SAFETY CAR", 5);
                audio.playWarningBeep();
                showStewardMessage(
                  "FIA STEWARDS: +5s SPEEDING UNDER SC",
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
              dt
            );
            if (completedLap) physics.onLapCompleted();

            if (
              !physics.retiredDNF &&
              physics.inPitBox &&
              Math.abs(physics.speed) < 25 &&
              ctrl.brake &&
              Date.now() > pitCooldownUntilRef.current
            ) {
              pitCooldownUntilRef.current = Date.now() + 2500;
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
            const surf = detectSurface(physics.x, physics.y, track);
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
              inPit: physics.inPitLane,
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
            if (rivals.safetyCar.phase !== "NONE") {
              const sc = rivals.safetyCar;
              aiPayload.push({
                playerId: "safety-car",
                displayName: "FIA SC",
                color: "#d4d4d8",
                x: sc.x,
                y: sc.y,
                angle: sc.angle,
                speed: sc.speed,
                steerAngle: 0,
                braking: false,
                lap: 1,
                progressScore: -99999,
                pitStopsDone: 0,
                inPit: false,
                finished: false,
                totalRaceMs: 0,
              });
            }
            onHostAiEmit(aiPayload);
          }
        }

        hudTick++;
        if (hudTick >= 6) {
          hudTick = 0;
          const surf = detectSurface(physics.x, physics.y, track);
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
            ...(rivals.safetyCar.phase !== "NONE"
              ? [
                  {
                    id: "safety-car",
                    name: "SC",
                    color: "#f59e0b",
                    x: rivals.safetyCar.x,
                    y: rivals.safetyCar.y,
                  },
                ]
              : []),
            ...remoteRacersRef.current.map((r) => ({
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
    if (hud.frontWingDamage >= 30 || hud.chassisDamage >= 30) {
      return {
        key: "WING_DMG",
        level: "critical" as const,
        title: `CAR DAMAGED (WING ${hud.frontWingDamage}% • BODY ${hud.chassisDamage}%)`,
        detail: "Heavy understeer & speed loss — BOX FOR REPAIRS!",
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
    if (hud.surface === "GRASS") {
      return {
        key: "GRASS",
        level: "warn" as const,
        title: `OFF-TRACK (STRIKE ${fia.trackLimitStrikes}/3)`,
        detail: "Stay inside the white lines — 4th strike triggers a +5s FIA penalty!",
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

  const wetPct = Math.round((hud?.trackWetness ?? 0) * 100);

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

      {hud && hud.safetyCarPhase !== "NONE" && (
        <div className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-xl border-2 border-amber-400 bg-amber-400 px-6 py-2 text-center font-mono text-zinc-950 shadow-2xl">
          <div className="text-sm font-black tracking-widest">
            {hud.safetyCarPhase === "IN_THIS_LAP"
              ? "SAFETY CAR IN THIS LAP"
              : `SAFETY CAR DEPLOYED • ${hud.safetyCarReason}`}
          </div>
          <div className="text-[11px] font-bold">
            MAX 195 KM/H DELTA • NO OVERTAKING • CHEAP PIT WINDOW OPEN
          </div>
        </div>
      )}

      {activeAlert && !hud?.inPitLane && hud?.safetyCarPhase === "NONE" && (
        <div
          className={`pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-xl border-2 px-5 py-2.5 text-center font-mono shadow-2xl backdrop-blur-md ${
            activeAlert.level === "critical"
              ? "border-red-500 bg-red-950/90 text-red-100"
              : "border-amber-400 bg-amber-950/90 text-amber-100"
          }`}
        >
          <div className="text-xs font-black tracking-wider">⚠ {activeAlert.title}</div>
          <div className="mt-0.5 text-[11px] opacity-90">{activeAlert.detail}</div>
        </div>
      )}

      {stewardBanner && (
        <div
          className={`pointer-events-none absolute top-24 left-1/2 z-30 -translate-x-1/2 rounded-xl border-2 px-6 py-2.5 text-center font-mono shadow-2xl backdrop-blur-md ${
            stewardBanner.tone === "red"
              ? "border-red-500 bg-red-950/95 text-red-100"
              : stewardBanner.tone === "emerald"
                ? "border-emerald-400 bg-emerald-950/95 text-emerald-100"
                : "border-amber-400 bg-zinc-950/95 text-amber-200"
          }`}
        >
          <div className="text-xs font-black tracking-wider">{stewardBanner.title}</div>
          <div className="mt-0.5 text-[11px] opacity-90">{stewardBanner.detail}</div>
        </div>
      )}

      {fia && fia.startPhase === "LIGHTS" && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 rounded-2xl border border-zinc-700 bg-zinc-950/90 px-8 py-4 text-center shadow-2xl">
          <div className="flex gap-4">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className={`h-9 w-9 rounded-full border-2 ${
                  idx < fia.redLightsLit
                    ? "border-red-300 bg-red-600 shadow-lg shadow-red-600/70"
                    : "border-zinc-700 bg-zinc-900"
                }`}
              />
            ))}
          </div>
          <div className="mt-2 font-mono text-xs font-bold tracking-widest text-zinc-400">
            FIA START SEQUENCE • FORECAST: {hud?.forecastLabel ?? "CLEAR SKIES"}
          </div>
        </div>
      )}

      {fia?.lightsOutFlash && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded-xl border-2 border-emerald-400 bg-emerald-500/25 px-7 py-2.5 font-mono text-lg font-black tracking-widest text-emerald-200 backdrop-blur-sm">
          LIGHTS OUT AND AWAY WE GO!
        </div>
      )}

      {/* Top-Left: Clean Uncluttered FIA Position (2/10), Lap & Rules Badge */}
      {hud && fia && (
        <div className="pointer-events-none absolute top-4 left-4 w-64 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-3 font-mono backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                POSITION
              </div>
              <div className="text-2xl font-black leading-none text-amber-400">
                {hud.position}
                <span className="text-sm font-bold text-zinc-500">/{hud.totalCars}</span>
              </div>
            </div>
            <div className="text-center">
              <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">
                LAP
              </div>
              <div className="text-lg font-black leading-none text-white">
                {fia.lap}
                <span className="text-xs font-normal text-zinc-500">/{fia.totalLaps}</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-bold text-emerald-400">
                {formatLapTime(fia.currentLapMs)}
              </div>
              <div className="text-[10px] text-zinc-400">
                BEST {formatLapTime(fia.bestLapMs)}
              </div>
            </div>
          </div>

          <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[10px]">
            {([0, 1, 2] as const).map((sIdx) => {
              const col = fia.sectorColors[sIdx];
              const cls =
                col === "PURPLE"
                  ? "border-purple-500 bg-purple-600/25 text-purple-200"
                  : col === "GREEN"
                    ? "border-emerald-500 bg-emerald-600/20 text-emerald-300"
                    : col === "YELLOW"
                      ? "border-amber-500 bg-amber-500/15 text-amber-300"
                      : "border-zinc-800 bg-zinc-900 text-zinc-500";
              return (
                <div key={sIdx} className={`rounded border py-1 ${cls}`}>
                  S{sIdx + 1} {formatSectorTime(fia.sectorTimesMs[sIdx])}
                </div>
              );
            })}
          </div>

          {hud.localYellowFlag && hud.safetyCarPhase === "NONE" && (
            <div className="mt-2 animate-pulse rounded border border-amber-400 bg-amber-400/25 px-2 py-1 text-center text-[10px] font-black text-amber-300">
              ⚠ LOCAL YELLOW FLAG — INCIDENT AHEAD
            </div>
          )}

          {fia.mandatoryPitStops > 0 && (
            <div
              className={`mt-2 rounded border px-2 py-1 text-center text-[10px] font-bold ${
                fia.fiaPitCompliant
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                  : "border-amber-500/50 bg-amber-500/15 text-amber-300"
              }`}
            >
              {fia.fiaPitCompliant
                ? `FIA MANDATORY PIT OK ✓ (${fia.compoundsUsed.join("→")})`
                : `FIA RULE: ${fia.mandatoryPitStops} PIT + 2ND COMPOUND REQ`}
            </div>
          )}

          <div className="mt-1.5 flex justify-between text-[10px] text-zinc-400">
            <span>
              TRACK LIMITS:{" "}
              <strong className={fia.trackLimitStrikes >= 3 ? "text-red-400" : "text-zinc-200"}>
                {fia.trackLimitStrikes}/3
              </strong>
            </span>
            {fia.fiaPenaltySec > 0 && (
              <span className="font-bold text-red-400">PEN +{fia.fiaPenaltySec}s</span>
            )}
          </div>
        </div>
      )}

      {/* Top-Right Controls & Car Status */}
      <div className="absolute top-4 right-4 flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          {hud?.inPitLane && (
            <div className="rounded-md border border-sky-500/50 bg-sky-500/20 px-2.5 py-1.5 font-mono text-xs font-bold text-sky-300">
              PIT LIMITER
            </div>
          )}
          <button
            onClick={() => audioRef.current && setMuted(audioRef.current.toggleMute())}
            className="rounded-md border border-zinc-700 bg-zinc-900/85 px-2.5 py-1.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800"
          >
            {muted ? "Muted (M)" : "Audio (M)"}
          </button>
          <button
            onClick={() =>
              rendererRef.current && setCameraMode(rendererRef.current.toggleCameraMode())
            }
            className="rounded-md border border-zinc-700 bg-zinc-900/85 px-2.5 py-1.5 font-mono text-xs text-zinc-200 hover:bg-zinc-800"
          >
            {cameraMode === "CHASE" ? "Chase" : "T-Cam"} (C)
          </button>
          <button
            onClick={() =>
              rendererRef.current && setRacingLineOn(rendererRef.current.toggleRacingLine())
            }
            className={`rounded-md border px-2.5 py-1.5 font-mono text-xs ${
              racingLineOn
                ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                : "border-zinc-700 bg-zinc-900/85 text-zinc-400"
            }`}
          >
            Line: {racingLineOn ? "ON" : "OFF"} (L)
          </button>
          <div className="rounded-md border border-zinc-800 bg-zinc-950/80 px-2.5 py-1.5 font-mono text-xs text-emerald-400">
            {hud?.fps ?? 60} FPS
          </div>
          <button
            onClick={handleToggleMenu}
            className="rounded-md border border-zinc-700 bg-zinc-900/85 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            {paused ? "Resume" : isMultiplayer ? "Menu" : "Pause"}
          </button>
        </div>

        {hud && (
          <div className="w-56 space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-3 font-mono text-xs backdrop-blur-md">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold text-zinc-400">TYRES ({hud.compound})</span>
              <span
                className={
                  hud.rainIntensity > 0.05
                    ? "font-bold text-sky-400"
                    : wetPct > 10
                      ? "font-bold text-cyan-300"
                      : "text-zinc-500"
                }
              >
                {hud.rainIntensity > 0.05
                  ? `RAIN • ${wetPct}% WET`
                  : wetPct > 10
                    ? `DAMP • ${wetPct}% WET`
                    : "DRY TRACK"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1 text-[10px]">
              {(["FL", "FR", "RL", "RR"] as const).map((c, idx) => (
                <div key={c} className="rounded bg-zinc-900 px-2 py-1">
                  <span className="text-zinc-500">{c}</span>{" "}
                  <span className={hud.tyreWear[idx] >= 75 ? "text-red-400" : "text-white"}>
                    {hud.tyreWear[idx]}%
                  </span>{" "}
                  <span className="text-amber-300">{hud.tyreTemp[idx]}°</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1 border-t border-zinc-800 pt-2 text-[10px]">
              <div className="rounded bg-zinc-900 px-2 py-1">
                <span className="text-zinc-500">WING </span>
                <span
                  className={
                    hud.frontWingDamage >= 30
                      ? "font-bold text-red-400"
                      : hud.frontWingDamage > 0
                        ? "text-amber-300"
                        : "text-emerald-400"
                  }
                >
                  {hud.frontWingDamage}%
                </span>
              </div>
              <div className="rounded bg-zinc-900 px-2 py-1">
                <span className="text-zinc-500">BODY </span>
                <span
                  className={
                    hud.chassisDamage >= 30
                      ? "font-bold text-red-400"
                      : hud.chassisDamage > 0
                        ? "text-amber-300"
                        : "text-emerald-400"
                  }
                >
                  {hud.chassisDamage}%
                </span>
              </div>
            </div>

            <div className="border-t border-zinc-800 pt-2">
              <div className="flex justify-between text-[10px]">
                <span className="text-zinc-400">FUEL {hud.fuelPct}%</span>
                <span
                  className={
                    hud.fuelPct <= 16
                      ? "font-bold text-red-400"
                      : hud.fuelPct <= 30
                        ? "text-amber-300"
                        : "text-emerald-400"
                  }
                >
                  ~{hud.fuelLapsRemaining} LAPS
                </span>
              </div>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full transition-all duration-200 ${
                    hud.fuelPct <= 16
                      ? "bg-red-500"
                      : hud.fuelPct <= 30
                        ? "bg-amber-400"
                        : "bg-emerald-400"
                  }`}
                  style={{ width: `${hud.fuelPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {hud && (
        <AssettoMinimap
          track={minimapTrack}
          carX={hud.carX}
          carY={hud.carY}
          carAngle={hud.carAngle}
          nearestSampleIndex={hud.nearestSampleIndex}
          playerColor={playerColor}
          rivals={hud.rivalDots}
          mode={minimapMode}
          onCycleMode={cycleMinimapMode}
        />
      )}

      {hud?.inPitLane && !pitMenuOpen && !pitServicing && !hud.retiredDNF && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded-xl border border-sky-400 bg-zinc-950/90 px-5 py-2 font-mono text-xs font-bold text-sky-300">
          {hud.inPitBox
            ? "IN YELLOW PIT BOX — HOLD BRAKE (S) TO OPEN PIT SERVICE!"
            : "PIT LIMITER ON — STOP INSIDE THE YELLOW PIT BOX"}
        </div>
      )}

      {pitServicing && (
        <div className="pointer-events-none absolute top-24 left-1/2 w-80 -translate-x-1/2 rounded-xl border-2 border-amber-400 bg-zinc-950/95 px-6 py-3 text-center font-mono shadow-2xl">
          <div className="text-sm font-black text-amber-300">
            PIT CREW WORKING — {pitRemainingSec.toFixed(1)}s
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
          <div className="w-full max-w-lg rounded-2xl border-2 border-amber-400 bg-zinc-900 p-6 font-mono text-zinc-100 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                  Pit Box Strategy Menu
                </div>
                <h2 className="text-xl font-black text-white">CONFIGURE PIT SERVICE</h2>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-zinc-400">EST. STOP TIME</div>
                <div className="text-2xl font-black text-emerald-400">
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
                      className={`rounded-xl border-2 px-2.5 py-2 text-left transition ${
                        selected
                          ? `${c.border} bg-zinc-800`
                          : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700"
                      }`}
                    >
                      <div className="text-xs font-black">{c.label}</div>
                      <div className="mt-0.5 text-[9px] text-zinc-400">{c.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-zinc-800 pt-4">
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 hover:border-zinc-700">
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

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 hover:border-zinc-700">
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
              className="mt-5 w-full rounded-xl bg-emerald-500 py-3.5 text-sm font-black tracking-wider text-zinc-950 hover:bg-emerald-400"
            >
              CONFIRM SERVICE ({pitEstimate.totalSec.toFixed(1)}s STOP) →
            </button>
          </div>
        </div>
      )}

      {hud && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 w-[360px] -translate-x-1/2 rounded-2xl border border-zinc-800/90 bg-zinc-950/85 px-5 py-3 backdrop-blur-md">
          <div className="mb-2.5 flex gap-1">
            {Array.from({ length: 15 }).map((_, i) => {
              const lit = hud.rpmRatio >= (i + 1) / 15;
              const color = i < 6 ? "bg-emerald-400" : i < 11 ? "bg-amber-400" : "bg-red-500";
              return (
                <div
                  key={i}
                  className={`h-1.5 flex-1 rounded-full ${lit ? color : "bg-zinc-800"}`}
                />
              );
            })}
          </div>
          <div className="grid grid-cols-3 items-center gap-3 font-mono">
            <div className="flex flex-col gap-1">
              {(
                [
                  { label: "TEMP", active: hud.warnings.temp },
                  { label: "FUEL", active: hud.warnings.fuel },
                  {
                    label: "GRIP",
                    active: hud.warnings.grip || hud.warnings.damage || hud.hydroplaning,
                  },
                ] as const
              ).map((w) => (
                <div
                  key={w.label}
                  className={`rounded border px-2 py-0.5 text-center text-[10px] font-bold ${
                    w.active
                      ? "animate-pulse border-red-500 bg-red-600/30 text-red-200"
                      : "border-zinc-800 bg-zinc-900/60 text-zinc-600"
                  }`}
                >
                  {w.label}
                </div>
              ))}
            </div>
            <div className="text-center">
              <div className="text-3xl font-black leading-none text-white">G{hud.gear}</div>
              <div className="mt-1 text-lg font-bold leading-none text-zinc-200">
                {hud.speedKmh}
                <span className="ml-1 text-[10px] text-zinc-500">km/h</span>
              </div>
            </div>
            <div className="flex flex-col items-end">
              <div className="text-[10px] font-bold text-sky-400">ERS {hud.ers}%</div>
              <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div className="h-full bg-sky-400" style={{ width: `${hud.ers}%` }} />
              </div>
              <div className="mt-2 relative h-1.5 w-full rounded-full bg-zinc-800">
                <div
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
                  style={{ left: `${50 + hud.steerRatio * 42}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {hud?.retiredDNF && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border-2 border-red-600 bg-zinc-900 p-6 text-center font-mono">
            <p className="text-xs font-black uppercase tracking-widest text-red-500">
              FIA Race Control • Retired
            </p>
            <h2 className="mt-1 text-3xl font-black text-white">TERMINAL DAMAGE (DNF)</h2>
            <p className="mt-2 text-xs text-zinc-400">
              Your chassis sustained 100% structural damage and cannot continue.
            </p>
            <div className="mt-5 flex gap-2">
              {!isMultiplayer && (
                <button
                  onClick={handleRestart}
                  className="flex-1 rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-500"
                >
                  Restart Grand Prix
                </button>
              )}
              {onExitToLobby && (
                <button
                  onClick={onExitToLobby}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 py-2.5 text-sm font-bold text-zinc-200 hover:bg-zinc-700"
                >
                  {isMultiplayer ? "Return Lobby (Host)" : "Change Track"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {paused && !fia?.finished && !hud?.retiredDNF && hud && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 font-mono text-zinc-100">
            <h2 className="text-center text-xl font-black text-white">
              {isMultiplayer ? "ONLINE RACE MENU (LIVE)" : "RACE PAUSED"}
            </h2>
            <p className="mt-1 text-center text-[11px] text-zinc-400">
              {isMultiplayer
                ? "Online race clock stays live — your car is coasting safely."
                : "WASD: Drive • Space: ERS • C: Cam • L: Line • N: Map • M: Audio"}
            </p>

            <div className="mt-4 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-xs">
              {hud.standings.map((row) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between rounded px-2 py-1 ${
                    row.isPlayer ? "bg-red-600/30 font-bold text-white" : "text-zinc-300"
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

            <div className="mt-4 flex justify-center gap-2">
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

      {fia?.finished && hud && !hud.retiredDNF && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 font-mono text-zinc-100">
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">
              FIA Official Classification • P{hud.position} / {hud.totalCars}
            </p>
            <h2 className="mt-1 text-2xl font-black">GRAND PRIX COMPLETE</h2>

            {fia.fiaPenaltySec > 0 && (
              <div className="mt-3 rounded-lg border border-red-500/50 bg-red-500/15 px-3 py-2 text-xs text-red-300">
                TOTAL FIA PENALTIES: +{fia.fiaPenaltySec}s
                {fia.stewardPenalties.map((p, i) => (
                  <div key={i} className="text-[10px] opacity-90">
                    • +{p.seconds}s {p.reason}
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-zinc-950 p-3">
                <div className="text-[10px] text-zinc-500">CLASSIFIED TIME</div>
                <div className="mt-1 font-bold text-white">{formatLapTime(fia.totalRaceMs)}</div>
              </div>
              <div className="rounded-lg bg-zinc-950 p-3">
                <div className="text-[10px] text-zinc-500">FASTEST LAP</div>
                <div className="mt-1 font-bold text-purple-400">
                  {formatLapTime(fia.bestLapMs)}
                </div>
              </div>
            </div>

            <div className="mt-3 max-h-44 space-y-1 overflow-y-auto rounded-lg bg-zinc-950 p-2 text-xs">
              {hud.standings.map((row) => (
                <div
                  key={row.id}
                  className={`flex justify-between rounded px-2 py-1 ${
                    row.isPlayer ? "bg-red-600/30 font-bold text-white" : "text-zinc-300"
                  }`}
                >
                  <span>
                    P{row.position} {row.name}
                  </span>
                  <span className="text-zinc-400">
                    {row.position === 1 ? "WINNER" : `+${row.gapSec.toFixed(1)}s`}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex gap-2">
              {!isMultiplayer && (
                <button
                  onClick={handleRestart}
                  className="flex-1 rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-500"
                >
                  Race Again
                </button>
              )}
              {onExitToLobby && (
                <button
                  onClick={onExitToLobby}
                  className="flex-1 rounded-lg border border-zinc-700 bg-zinc-800 py-2.5 text-sm font-bold text-zinc-200 hover:bg-zinc-700"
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