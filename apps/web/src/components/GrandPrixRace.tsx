// apps/web/src/components/GrandPrixRace.tsx
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Saira_Semi_Condensed } from "next/font/google";
import {
  SIMULATION,
  type CarHitPayload,
  type CarNetSnapshot,
  type DrivingAssists,
  type GhostFrame,
  type GraphicsPreset,
  type LapCompleteReport,
  type PitCompleteReport,
  type RemoteCarBroadcast,
  type TyreCompound,
} from "@apex/shared";
import {
  buildTrackById,
  getPitBoxForSlot,
  type TrackId,
} from "@/engine/tracks/circuits";
import { GameLoop } from "@/engine/gameLoop";
import { InputManager, type TouchControlState } from "@/engine/input";
import {
  RaceRenderer3D,
  type CameraMode,
  type RenderRival3DState,
} from "@/engine/renderer3d";
import { CarPhysics } from "@/engine/carPhysics";
import { solveCarOBBCollision } from "@/engine/carCollision";
import { RaceControlController } from "@/engine/raceControl";
import { RaceAudioEngine } from "@/engine/audio";
import {
  AiRivalManager,
  type AiDifficulty,
  type RaceStanding,
  type SafetyCarPhase,
} from "@/engine/aiRivals";
import { detectSurface } from "@/engine/surface";
import { WeatherSystem } from "@/engine/weather";
import { GhostPlayer, GhostRecorder } from "@/engine/ghostRecorder";
import { HudStore } from "@/engine/hudStore";
import {
  getSavedGraphicsPreset,
  isTouchPrimaryDevice,
  saveGraphicsPreset,
} from "@/engine/graphicsConfig";
import {
  enterMobileFullscreenLandscape,
  exitMobileFullscreen,
  isCurrentlyFullscreen,
  isMobilePhone,
} from "@/lib/mobileDisplay";
import {
  DEFAULT_MOBILE_CONTROLS,
  getSavedMobileControlsConfig,
  saveMobileControlsConfig,
  type MobileControlsConfig,
} from "@/lib/mobileControlsConfig";
import { trackFunnel } from "@/lib/analytics";
import { RaceHudLayer } from "@/components/RaceHud";
import { RaceModals } from "@/components/RaceModals";
import { TouchControls } from "@/components/TouchControls";
import type { MinimapMode } from "@/components/AssettoMinimap";
import type { ProximityBlip } from "@/components/ProximityArrows";

const displayFont = Saira_Semi_Condensed({
  subsets: ["latin"],
  weight: ["600", "700", "900"],
});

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
  isDaily?: boolean;
  waitForAllPlayersReady?: boolean;
  loadingStatusText?: string;
  raceSeed?: number;
  syncedLightsOutAt?: number | null;
  restoreState?: CarNetSnapshot | null;
  ghostFrames?: GhostFrame[];
  ghostLabel?: string;
  remoteRacers?: RemoteRacerState[];
  onSceneReady?: () => void;
  onLocalStateEmit?: (state: CarNetSnapshot) => void;
  onHostAiEmit?: (aiCars: RemoteCarBroadcast[]) => void;
  onHitRemoteCar?: (hit: CarHitPayload) => void;
  onRegisterGotHitHandler?: (handler: (hit: CarHitPayload) => void) => void;
  onLapComplete?: (report: LapCompleteReport) => void;
  onPitComplete?: (report: PitCompleteReport) => void;
  onGhostLapComplete?: (
    lapTimeMs: number,
    sectorTimesMs: [number, number, number],
    compound: TyreCompound,
    frames: GhostFrame[]
  ) => void;
  onExitToLobby?: () => void;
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
  isDaily = false,
  waitForAllPlayersReady = false,
  loadingStatusText,
  raceSeed,
  syncedLightsOutAt = null,
  restoreState = null,
  ghostFrames,
  ghostLabel = "GHOST",
  remoteRacers = [],
  onSceneReady,
  onLocalStateEmit,
  onHostAiEmit,
  onHitRemoteCar,
  onRegisterGotHitHandler,
  onLapComplete,
  onPitComplete,
  onGhostLapComplete,
  onExitToLobby,
}: GrandPrixRaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const loopRef = useRef<GameLoop | null>(null);
  const inputRef = useRef<InputManager | null>(null);
  const rendererRef = useRef<RaceRenderer3D | null>(null);
  const physicsRef = useRef<CarPhysics | null>(null);
  const rcRef = useRef<RaceControlController | null>(null);
  const rivalsRef = useRef<AiRivalManager | null>(null);
  const audioRef = useRef<RaceAudioEngine | null>(null);
  const weatherRef = useRef<WeatherSystem | null>(null);
  const hudStore = useMemo(() => new HudStore(), []);

  const remoteRacersRef = useRef<RemoteRacerState[]>(remoteRacers);
  remoteRacersRef.current = remoteRacers;
  const restoreStateRef = useRef<CarNetSnapshot | null>(restoreState);
  restoreStateRef.current = restoreState;
  const ghostFramesRef = useRef<GhostFrame[] | undefined>(ghostFrames);
  ghostFramesRef.current = ghostFrames;
  const initialLightsOutRef = useRef<number | null>(syncedLightsOutAt);
  const sceneReadySentRef = useRef(false);

  const [loadProgress, setLoadProgress] = useState(0);
  const [contextLost, setContextLost] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [portraitBlocked, setPortraitBlocked] = useState(false);
  const portraitBlockedRef = useRef(false);
  portraitBlockedRef.current = portraitBlocked;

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
  const [touchControlsOn, setTouchControlsOn] = useState(false);
  const [touchConfig, setTouchConfig] = useState<MobileControlsConfig>(DEFAULT_MOBILE_CONTROLS);
  const [graphicsPreset, setGraphicsPresetState] = useState<GraphicsPreset>("MEDIUM");
  const [assists, setAssists] = useState<DrivingAssists>({
    steeringAssist: true,
    tractionControl: true,
  });

  const [impactFlash, setImpactFlash] = useState(false);
  const [stewardBanner, setStewardBanner] = useState<{
    title: string;
    detail: string;
    tone: "amber" | "red" | "emerald";
  } | null>(null);

  const latestFpsRef = useRef(60);

  const minimapTrack = useMemo(() => buildTrackById(trackId), [trackId]);
  const personalPitBox = useMemo(
    () => getPitBoxForSlot(minimapTrack, gridSlot),
    [minimapTrack, gridSlot]
  );

  // Sync live server lightsOutAt WITHOUT restarting the 3D scene!
  useEffect(() => {
    if (syncedLightsOutAt !== null) {
      rcRef.current?.setSyncedLightsOutAt(syncedLightsOutAt);
    }
  }, [syncedLightsOutAt]);

  // Notify multiplayer server the instant our RAM-cached assets & 3D scene are ready
  useEffect(() => {
    if (!onSceneReady || sceneReadySentRef.current) return;
    if (loadProgress >= 1) {
      sceneReadySentRef.current = true;
      onSceneReady();
    }
  }, [loadProgress, onSceneReady]);

  // Safety fallback so a slow network never traps a player in LOADING forever
  useEffect(() => {
    if (!onSceneReady) return;
    const t = setTimeout(() => {
      if (!sceneReadySentRef.current) {
        sceneReadySentRef.current = true;
        onSceneReady();
      }
    }, 3500);
    return () => clearTimeout(t);
  }, [onSceneReady]);

  useEffect(() => {
    const touch = isTouchPrimaryDevice();
    setTouchControlsOn(touch);
    setTouchConfig(getSavedMobileControlsConfig());
    setGraphicsPresetState(getSavedGraphicsPreset());
    if (touch) setMinimapMode("HIDDEN");

    const syncOrientationAndFs = () => {
      setIsFullscreen(isCurrentlyFullscreen());
      const phoneInPortrait = isMobilePhone() && window.innerHeight > window.innerWidth;
      setPortraitBlocked(phoneInPortrait);
    };

    syncOrientationAndFs();
    window.addEventListener("resize", syncOrientationAndFs);
    window.addEventListener("orientationchange", syncOrientationAndFs);
    document.addEventListener("fullscreenchange", syncOrientationAndFs);

    return () => {
      window.removeEventListener("resize", syncOrientationAndFs);
      window.removeEventListener("orientationchange", syncOrientationAndFs);
      document.removeEventListener("fullscreenchange", syncOrientationAndFs);
      if (isMobilePhone()) void exitMobileFullscreen();
    };
  }, []);

  const handleEnterFullscreenLandscape = useCallback(() => {
    if (!isMobilePhone() || isCurrentlyFullscreen()) return;
    void enterMobileFullscreenLandscape().then((fs) => setIsFullscreen(fs));
  }, []);

  const handleForceLandscapeFullscreen = useCallback(() => {
    void enterMobileFullscreenLandscape().then((fs) => setIsFullscreen(fs));
  }, []);

  const handleTouchChange = useCallback((partial: Partial<TouchControlState>) => {
    inputRef.current?.setTouchState(partial);
  }, []);

  const handleChangeTouchConfig = useCallback((partial: Partial<MobileControlsConfig>) => {
    setTouchConfig((prev) => {
      const next = { ...prev, ...partial };
      saveMobileControlsConfig(next);
      return next;
    });
  }, []);

  const handleResetTouchConfig = useCallback(() => {
    setTouchConfig(DEFAULT_MOBILE_CONTROLS);
    saveMobileControlsConfig(DEFAULT_MOBILE_CONTROLS);
  }, []);

  const cycleMinimapMode = () =>
    setMinimapMode((m) => (m === "FOLLOW" ? "FULL" : m === "FULL" ? "HIDDEN" : "FOLLOW"));

  const applyGraphicsPreset = (next: GraphicsPreset) => {
    setGraphicsPresetState(next);
    saveGraphicsPreset(next);
    rendererRef.current?.setGraphicsPreset(next);
  };

  const cycleGraphicsPreset = () => {
    const next: GraphicsPreset =
      graphicsPreset === "LOW" ? "MEDIUM" : graphicsPreset === "MEDIUM" ? "HIGH" : "LOW";
    applyGraphicsPreset(next);
  };

  const handleToggleAssist = (key: keyof DrivingAssists) => {
    setAssists((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      physicsRef.current?.setAssists(next);
      return next;
    });
  };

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

  const handleTowToGarage = () => {
    const rcState = rcRef.current?.getState();
    if (!physicsRef.current || !rcState || rcState.startPhase !== "GO") return;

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
        rcRef.current?.recordPitStop(freshCompound);
        onPitComplete?.({ stopDurationMs: rebuildSec * 1000, compound: freshCompound });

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

    trackFunnel("race_started", { trackId, totalLaps, isMultiplayer, isDaily });

    const track = minimapTrack;
    const initialPreset = getSavedGraphicsPreset();
    const renderer3d = new RaceRenderer3D(
      container,
      track,
      playerColor,
      gridSlot,
      initialPreset,
      (progress) => setLoadProgress(progress),
      (lost) => {
        setContextLost(lost);
        if (lost) trackFunnel("webgl_context_lost", { trackId });
      }
    );

    const physics = new CarPhysics(track, totalLaps, gridSlot);
    physics.setAssists(assists);

    const raceControl = new RaceControlController(
      track.data.checkpoints,
      track.sectorIndices,
      totalLaps,
      mandatoryPitStops,
      "SOFT",
      initialLightsOutRef.current,
      isMultiplayer && initialLightsOutRef.current === null
    );

    if (restoreStateRef.current) {
      physics.restoreFromSnapshot(restoreStateRef.current);
      raceControl.restoreFromSnapshot(restoreStateRef.current);
    }

    const rivals = new AiRivalManager(
      track,
      aiDifficulty,
      aiCount,
      totalLaps,
      gridSlot,
      mandatoryPitStops
    );
    const audio = new RaceAudioEngine();
    const weather = new WeatherSystem(raceSeed);
    const ghostRecorder = new GhostRecorder();
    const ghostPlayer = new GhostPlayer(ghostFramesRef.current ?? []);
    let sessionBestLapMs = Infinity;

    rendererRef.current = renderer3d;
    physicsRef.current = physics;
    rcRef.current = raceControl;
    rivalsRef.current = rivals;
    audioRef.current = audio;
    weatherRef.current = weather;

    let impactShake = 0;
    let pitExitGhostUntil = 0;
    let lap1Tracked = false;
    let finishTracked = false;

    const triggerImpactFlash = () => {
      setImpactFlash(true);
      setTimeout(() => setImpactFlash(false), 260);
    };

    onRegisterGotHitHandler?.((hit) => {
      const menuOpenMp = isMultiplayer && (pausedRef.current || portraitBlockedRef.current);
      if (physics.inPitLane || pitLockedRef.current || menuOpenMp || Date.now() < pitExitGhostUntil) {
        return;
      }
      if (hit.impactSpeed < 16) return;
      const stunSec = hit.impactSpeed > 105 ? Math.min(0.32, (hit.impactSpeed - 105) / 300) : 0;
      physics.applyCollisionImpulse(hit.pushVx, hit.pushVy, hit.spinKick, stunSec);
      if (hit.impactSpeed > 65) {
        const dmg = physics.applyImpactDamage(hit.impactSpeed, hit.spinKick >= 0 ? 1 : -1);
        impactShake = Math.min(0.75, hit.impactSpeed / 170);
        audio.playCrashImpact(hit.impactSpeed / 220);
        triggerImpactFlash();
        if (dmg > 0) {
          showStewardMessage(
            `COLLISION WITH ${hit.attackerName.toUpperCase()}`,
            `Wing +${dmg}% damage!`,
            "red"
          );
        }
      } else if (hit.impactSpeed > 28) {
        audio.playCrashImpact(0.18);
      }
    });

    const handleResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      renderer3d.resize(w, h);
    };
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);

    const unlockAudio = () => audio.unlock();
    window.addEventListener("keydown", unlockAudio, { once: true });
    window.addEventListener("pointerdown", unlockAudio, { once: true });

    const handleKeys = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "KeyC") setCameraMode(renderer3d.toggleCameraMode());
      else if (e.code === "KeyM") setMuted(audio.toggleMute());
      else if (e.code === "KeyL") setRacingLineOn(renderer3d.toggleRacingLine());
      else if (e.code === "KeyN") cycleMinimapMode();
      else if (e.code === "KeyY" && !isMultiplayer && !isDaily) {
        const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
        rivals.deploySafetyCar("TRACK INCIDENT", surf.nearestSampleIndex);
        audio.playWarningBeep();
        showStewardMessage(
          "SAFETY CAR DEPLOYED",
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
      onCameraPressed: () => setCameraMode(renderer3d.toggleCameraMode()),
    });
    input.attach();
    inputRef.current = input;

    let hudTick = 0;
    let netTick = 0;
    let offTrackDurationSec = 0;
    let pitLaneTimeSec = 0;
    let pitSpeedPenIssued = false;
    let lastStrikeAt = 0;
    let scSpeedViolationSec = 0;
    let prevScPhase: SafetyCarPhase = "NONE";
    const lastRemoteHitAt = new Map<string, number>();
    const lastAiHitAt = new Map<string, number>();

    const loop = new GameLoop(
      (dt) => {
        if (!isMultiplayer && portraitBlockedRef.current) {
          audio.update({
            rpm: 0,
            speed: 0,
            throttle: false,
            ersActive: false,
            slipAngle: 0,
            surface: physics.surface,
            paused: true,
          });
          return;
        }

        const rawCtrl = input.getInput();
        const rcPre = raceControl.getState();
        const raceHalted = rcPre.finished;
        const mpMenuActive = isMultiplayer && (pausedRef.current || portraitBlockedRef.current);

        const ctrl = raceHalted
          ? {
            throttle: false,
            brake: Math.abs(physics.speed) > 15,
            steerLeft: false,
            steerRight: false,
            ersBoost: false,
            pitRequest: false,
          }
          : mpMenuActive
            ? {
              throttle: false,
              brake: false,
              steerLeft: false,
              steerRight: false,
              ersBoost: false,
              pitRequest: false,
            }
            : rawCtrl;

        const raceStarted = rcPre.startPhase === "GO";
        impactShake = Math.max(0, impactShake - dt * 2.8);

        const inPitNow = physics.inPitLane || pitLockedRef.current;
        if (inPitNow || mpMenuActive) pitExitGhostUntil = Date.now() + 3500;

        let overlappingAnyCar = false;
        if (!inPitNow && !mpMenuActive && Date.now() < pitExitGhostUntil) {
          for (const r of remoteRacersRef.current) {
            if (r.id !== "safety-car" && Math.hypot(physics.x - r.x, physics.y - r.y) < 54) {
              overlappingAnyCar = true;
            }
          }
          for (const a of rivals.cars) {
            if (a.pitState === "ON_TRACK" && Math.hypot(physics.x - a.x, physics.y - a.y) < 54) {
              overlappingAnyCar = true;
            }
          }
          if (overlappingAnyCar) pitExitGhostUntil = Date.now() + 800;
        }
        const playerGhosted = inPitNow || mpMenuActive || Date.now() < pitExitGhostUntil;

        if (!raceHalted) {
          if (raceStarted) weather.step(dt);

          const carCollisions = rivals.step(
            physics,
            dt,
            raceStarted,
            weather.trackWetness,
            playerGhosted
          );
          for (const col of carCollisions) {
            const nowMs = Date.now();
            const prevAiHit = lastAiHitAt.get(col.otherName) ?? 0;
            if (nowMs - prevAiHit < 380) continue;
            lastAiHitAt.set(col.otherName, nowMs);

            if (col.impactSpeed > 65) {
              const dmg = physics.applyImpactDamage(col.impactSpeed, col.sideSign);
              impactShake = Math.min(0.75, col.impactSpeed / 170);
              audio.playCrashImpact(col.impactSpeed / 220);
              triggerImpactFlash();

              if (col.impactSpeed > 165) {
                raceControl.addStewardPenalty("RC-38", `CAUSING COLLISION (${col.otherName})`, 5);
                showStewardMessage(
                  "RACE CONTROL: +5s COLLISION PENALTY",
                  `Heavy impact with ${col.otherName} • Wing +${dmg}% damage!`,
                  "red"
                );
                if (!isMultiplayer && !isDaily) {
                  const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
                  rivals.deploySafetyCar("MULTI-CAR COLLISION", surf.nearestSampleIndex);
                }
              }
            } else if (col.impactSpeed > 28) {
              impactShake = Math.min(0.18, col.impactSpeed / 240);
              audio.playCrashImpact(0.18);
            }
          }

          if (raceStarted && !playerGhosted && !physics.retiredDNF) {
            const nowMs = Date.now();
            for (const remote of remoteRacersRef.current) {
              if (remote.id === "safety-car" || remote.inPit) continue;
              const contact = solveCarOBBCollision(
                {
                  x: physics.x,
                  y: physics.y,
                  vx: physics.vx,
                  vy: physics.vy,
                  angle: physics.angle,
                },
                {
                  x: remote.x,
                  y: remote.y,
                  vx: Math.cos(remote.angle) * remote.speed,
                  vy: Math.sin(remote.angle) * remote.speed,
                  angle: remote.angle,
                }
              );

              if (contact) {
                const sep = contact.overlap + 0.15;
                physics.x += contact.nx * sep;
                physics.y += contact.ny * sep;

                const prevHit = lastRemoteHitAt.get(remote.id) ?? 0;
                if (contact.closingSpeed > 14 && nowMs - prevHit > 380) {
                  lastRemoteHitAt.set(remote.id, nowMs);
                  const stunSec =
                    contact.closingSpeed > 105
                      ? Math.min(0.32, (contact.closingSpeed - 105) / 300)
                      : 0;
                  physics.applyCollisionImpulse(
                    contact.dvAx,
                    contact.dvAy,
                    contact.spinA,
                    stunSec
                  );

                  if (contact.closingSpeed > 65) {
                    const dmg = physics.applyImpactDamage(contact.closingSpeed, contact.sideSignA);
                    impactShake = Math.min(0.75, contact.closingSpeed / 170);
                    audio.playCrashImpact(contact.closingSpeed / 220);
                    triggerImpactFlash();

                    if (contact.closingSpeed > 165) {
                      raceControl.addStewardPenalty(
                        "RC-38",
                        `COLLISION (${remote.name ?? "RIVAL"})`,
                        5
                      );
                      showStewardMessage(
                        "RACE CONTROL: +5s COLLISION PENALTY",
                        `Heavy collision with ${remote.name ?? "RIVAL"} • Wing +${dmg}% damage!`,
                        "red"
                      );
                    }
                  } else if (contact.closingSpeed > 28) {
                    audio.playCrashImpact(0.18);
                  }

                  onHitRemoteCar?.({
                    targetPlayerId: remote.id,
                    attackerName: playerName,
                    pushVx: contact.dvBx,
                    pushVy: contact.dvBy,
                    spinKick: contact.spinB,
                    impactSpeed: contact.closingSpeed,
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
            raceControl.update({ x: physics.x, y: physics.y }, { x: physics.x, y: physics.y }, dt);
          } else {
            physics.step(ctrl, rcPre.lap, dt, weather.trackWetness);

            if (isDaily || ghostFramesRef.current) {
              ghostRecorder.record(
                rcPre.currentLapMs,
                physics.x,
                physics.y,
                physics.angle,
                physics.speed
              );
            }

            if (physics.inPitLane) {
              pitLaneTimeSec += dt;
              if (pitLaneTimeSec > 1.5 && !pitSpeedPenIssued && Math.abs(physics.speed) > 255) {
                pitSpeedPenIssued = true;
                raceControl.addStewardPenalty("RC-34", "PIT LANE SPEEDING", 5);
                audio.playWarningBeep();
                showStewardMessage(
                  "RACE CONTROL: +5s PIT LANE SPEEDING",
                  "Slow down to pit limiter speed inside the pit lane!",
                  "red"
                );
              }
            } else {
              pitLaneTimeSec = 0;
              pitSpeedPenIssued = false;
            }

            if (physics.lastImpact) {
              impactShake = Math.min(0.85, physics.lastImpact.impactSpeed / 145);
              audio.playCrashImpact(physics.lastImpact.impactSpeed / 200);
              triggerImpactFlash();

              if (!isMultiplayer && !isDaily && physics.lastImpact.impactSpeed > 165) {
                const surf = detectSurface(physics.x, physics.y, track, physics.personalPitBox);
                rivals.deploySafetyCar("BARRIER IMPACT", surf.nearestSampleIndex);
                showStewardMessage(
                  "HEAVY WALL IMPACT — SAFETY CAR DEPLOYED",
                  `Wing +${physics.lastImpact.damageAdded}% • Tap Tow if crippled!`,
                  "red"
                );
              }
            }

            const surfNow = physics.lastSurfaceQuery;
            const absSpd = Math.abs(physics.speed);
            const nearPit = Boolean(surfNow?.inPitLane || physics.inPitLane || playerGhosted);
            const cuttingCorner =
              !nearPit && Boolean(surfNow?.isCuttingInsideCorner) && absSpd > 75;

            if (cuttingCorner && Date.now() - lastStrikeAt > 4500) {
              lastStrikeAt = Date.now();
              offTrackDurationSec = 0;
              raceControl.invalidateCurrentLap();
              raceControl.addStewardPenalty("RC-33", "CORNER CUTTING", 5);
              audio.playWarningBeep();
              showStewardMessage(
                "RACE CONTROL: +5s CORNER CUTTING",
                "Lap time deleted — do not cut inside corner apexes!",
                "red"
              );
            } else if (!nearPit && physics.surface === "GRASS" && absSpd > 75) {
              offTrackDurationSec += dt;
              if (offTrackDurationSec >= 0.45 && Date.now() - lastStrikeAt > 5000) {
                lastStrikeAt = Date.now();
                offTrackDurationSec = 0;
                const res = raceControl.recordTrackLimitStrike();
                audio.playWarningBeep();
                if (res.penaltySec > 0) {
                  showStewardMessage(
                    `RACE CONTROL: +${res.penaltySec}s TRACK LIMITS`,
                    `Strike ${res.strikes} • Current lap time deleted!`,
                    "red"
                  );
                } else if (res.warningFlag) {
                  showStewardMessage(
                    "OFFICIAL WARNING FLAG (3/3)",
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
                showStewardMessage("SAFETY CAR IN THIS LAP", "Prepare for Green Flag!", "amber");
              } else if (scNow === "NONE" && prevScPhase !== "NONE") {
                showStewardMessage("GREEN FLAG — RACE RESUMED!", "Track clear — push!", "emerald");
              }
              prevScPhase = scNow;
            }

            if (scNow !== "NONE" && Math.abs(physics.speed) > 320 && !physics.inPitLane) {
              scSpeedViolationSec += dt;
              if (scSpeedViolationSec >= 3.2) {
                scSpeedViolationSec = 0;
                raceControl.addStewardPenalty("RC-55", "SPEEDING UNDER SAFETY CAR", 5);
                audio.playWarningBeep();
                showStewardMessage(
                  "RACE CONTROL: +5s SPEEDING UNDER SC",
                  "Keep speed under 195 km/h while Safety Car is deployed!",
                  "red"
                );
              }
            } else {
              scSpeedViolationSec = Math.max(0, scSpeedViolationSec - dt);
            }

            const lapSummary = raceControl.update(
              { x: physics.prevX, y: physics.prevY },
              { x: physics.x, y: physics.y },
              dt,
              physics.inPitLane
            );
            if (lapSummary) {
              physics.onLapCompleted();
              onLapComplete?.(lapSummary);

              const recordedFrames = ghostRecorder.finishLap();
              if (!lapSummary.invalidated && recordedFrames.length >= 2) {
                if (lapSummary.lapTimeMs < sessionBestLapMs) {
                  sessionBestLapMs = lapSummary.lapTimeMs;
                  if (!ghostPlayer.hasGhost()) {
                    ghostPlayer.setFrames(recordedFrames);
                  }
                }
                onGhostLapComplete?.(
                  lapSummary.lapTimeMs,
                  lapSummary.sectorTimesMs,
                  physics.compound,
                  recordedFrames
                );
              }

              if (!lap1Tracked && lapSummary.lap === 1) {
                lap1Tracked = true;
                trackFunnel("lap_1_completed", {
                  trackId,
                  lapTimeMs: Math.round(lapSummary.lapTimeMs),
                  isMultiplayer,
                  isDaily,
                });
              }
            }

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
              } else if (maxWear < 28 && rcPre.pitRuleCompliant) {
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

        const rcNow = raceControl.getState();
        if (rcNow.finished && !finishTracked) {
          finishTracked = true;
          trackFunnel("race_finished", {
            trackId,
            totalLaps,
            isMultiplayer,
            isDaily,
          });
        }

        renderer3d.setStartLights(rcNow.redLightsLit, rcNow.startPhase === "GO");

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
            const progressScore = rcNow.finished
              ? totalLaps * n + (rel < n * 0.5 ? rel : 0)
              : !rcNow.hasCrossedStartLine && rel > n * 0.5
                ? rel - n
                : Math.max(0, rcNow.lap - 1) * n + rel;

            onLocalStateEmit({
              x: physics.x,
              y: physics.y,
              angle: physics.angle,
              speed: physics.speed,
              steerAngle: physics.steerAngle,
              braking: physics.braking,
              lap: rcNow.lap,
              progressScore,
              pitStopsDone: rcNow.pitStopsDone,
              inPit: playerGhosted,
              finished: rcNow.finished,
              totalRaceMs: rcNow.totalRaceMs,
            });
          }

          if (onHostAiEmit) {
            const aiPayload: RemoteCarBroadcast[] = rivals.cars.map((ai) => ({
              playerId: ai.id,
              displayName: ai.retiredDNF
                ? `${ai.name} (OUT)`
                : ai.finished
                  ? `${ai.name} (FIN)`
                  : ai.name,
              color: ai.color,
              x: ai.x,
              y: ai.y,
              angle: ai.angle,
              speed: ai.speed,
              steerAngle: ai.steerAngle,
              braking: ai.braking,
              lap: Math.min(totalLaps, Math.max(1, ai.lap)),
              progressScore: ai.retiredDNF ? -9999 : ai.progressSamples,
              pitStopsDone: ai.pitStopsDone,
              inPit: ai.pitState !== "ON_TRACK",
              finished: ai.finished,
              totalRaceMs: rcNow.totalRaceMs,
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
            rcNow.lap,
            surf.nearestSampleIndex,
            rcNow.pitStopsDone,
            physics.inPitLane,
            rcNow.hasCrossedStartLine,
            playerName,
            rcNow.finished,
            rcNow.penaltySec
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
                finished: r.finished,
              })),
          ];
          mergedRaw.sort((a, b) => {
            if (Boolean(a.finished) !== Boolean(b.finished)) return a.finished ? -1 : 1;
            return b.progressScore - a.progressScore;
          });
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

          const ghostSample =
            rcNow.startPhase === "GO" && ghostPlayer.hasGhost()
              ? ghostPlayer.sample(rcNow.currentLapMs)
              : null;

          hudStore.setSnapshot({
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
            tcActive: physics.tcActive,
            gamepadConnected: input.isGamepadConnected(),
            pitGhosted: playerGhosted,
            surface: physics.surface,
            inPitLane: physics.inPitLane,
            inPitBox: physics.inPitBox,
            rainIntensity: weather.rainIntensity,
            trackWetness: weather.trackWetness,
            forecastLabel: weather.forecastLabel,
            warnings: physics.getWarnings(),
            raceControl: rcNow,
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
              ...(ghostSample
                ? [
                  {
                    id: "daily-ghost",
                    name: ghostLabel,
                    x: ghostSample.x,
                    y: ghostSample.y,
                    color: "#22d3ee",
                  },
                ]
                : []),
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
            name: "SAFETY CAR",
            color: "#d4d4d8",
            x: sc.prevX + (sc.x - sc.prevX) * alpha,
            y: sc.prevY + (sc.y - sc.prevY) * alpha,
            angle: sc.prevAngle + (sc.angle - sc.prevAngle) * alpha,
            speed: sc.speed,
            steerAngle: 0,
            braking: false,
          });
        }

        const rcLive = raceControl.getState();
        if (rcLive.startPhase === "GO" && ghostPlayer.hasGhost()) {
          const g = ghostPlayer.sample(rcLive.currentLapMs);
          if (g) {
            aiList.push({
              id: "daily-ghost",
              name: ghostLabel,
              color: "#22d3ee",
              x: g.x,
              y: g.y,
              angle: g.angle,
              speed: g.speed,
              steerAngle: 0,
              braking: false,
            });
          }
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
      },
      isMultiplayer
    );

    loopRef.current = loop;
    loop.start();

    return () => {
      loop.stop();
      input.detach();
      inputRef.current = null;
      audio.dispose();
      hudStore.setSnapshot(null);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
      window.removeEventListener("keydown", handleKeys);
      window.removeEventListener("keydown", unlockAudio);
      window.removeEventListener("pointerdown", unlockAudio);
      renderer3d.dispose();
    };
  }, [
    minimapTrack,
    trackId,
    totalLaps,
    mandatoryPitStops,
    aiCount,
    aiDifficulty,
    gridSlot,
    playerColor,
    playerName,
    isMultiplayer,
    isDaily,
    raceSeed,
    ghostLabel,
    hudStore,
    onLocalStateEmit,
    onHostAiEmit,
    onHitRemoteCar,
    onRegisterGotHitHandler,
    onLapComplete,
    onPitComplete,
    onGhostLapComplete,
  ]);

  const handleConfirmPitStop = (totalSec: number) => {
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
          rcRef.current?.recordPitStop(chosenTyre);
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
        onPitComplete?.({ stopDurationMs: totalSec * 1000, compound: chosenTyre });

        pitCooldownUntilRef.current = Date.now() + 4500;
        setPitServicing(false);
        showStewardMessage(
          `PIT COMPLETE (${totalSec.toFixed(1)}s)`,
          actions.length > 0 ? `Completed: ${actions.join(" • ")}` : "Quick check complete!",
          "emerald"
        );
      }
    }, 50);
  };

  const handleRestart = () => {
    physicsRef.current?.reset();
    rcRef.current?.reset(totalLaps, mandatoryPitStops, "SOFT");
    rivalsRef.current?.reset(aiCount, aiDifficulty, totalLaps, gridSlot, mandatoryPitStops);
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

  const toggleMute = () => audioRef.current && setMuted(audioRef.current.toggleMute());
  const toggleLine = () =>
    rendererRef.current && setRacingLineOn(rendererRef.current.toggleRacingLine());

  const showBlockingLoader = waitForAllPlayersReady || loadProgress < 1;

  return (
    <div
      onPointerDown={handleEnterFullscreenLandscape}
      className="relative h-[100dvh] w-[100dvw] overflow-hidden bg-zinc-950 touch-none select-none"
    >
      <div ref={containerRef} className="h-full w-full" />

      {/* Bold High-Contrast Loading & Synced Grid Barrier Overlay */}
      {showBlockingLoader && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-red-600 p-6 text-white">
          <div className="w-full max-w-sm border-4 border-black bg-white p-6 text-black shadow-[8px_8px_0_#000]">
            <p className="text-xs font-black uppercase tracking-widest text-red-600">
              {waitForAllPlayersReady ? "Synchronizing starting grid" : "Loading circuit"}
            </p>
            <h2 className={`${displayFont.className} mt-1 text-3xl font-black uppercase italic`}>
              {minimapTrack.data.name}
            </h2>
            <p className="mt-2 text-sm font-bold text-neutral-700">
              {loadingStatusText ??
                (loadProgress < 1 ? "Preparing assets in memory…" : "Ready on grid!")}
            </p>
            <div className="mt-4 h-4 w-full overflow-hidden border-2 border-black bg-neutral-200">
              <div
                className="h-full bg-yellow-300 transition-all duration-150"
                style={{ width: `${Math.round(loadProgress * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-right font-mono text-xs font-black">
              {Math.round(loadProgress * 100)}%
            </p>
          </div>
        </div>
      )}

      {portraitBlocked && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#08090d]/95 p-6 text-center font-mono">
          <div className="text-4xl text-amber-400">📱↻</div>
          <h2 className="mt-3 text-base font-black uppercase tracking-wider text-white">
            Landscape Mode Required
          </h2>
          <p className="mt-1.5 max-w-xs text-xs text-zinc-400">
            Rotate your phone sideways to race in fullscreen landscape.
          </p>
          <button
            type="button"
            onClick={handleForceLandscapeFullscreen}
            className="mt-5 rounded-xl bg-red-600 px-5 py-3 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-red-600/30 hover:bg-red-500"
          >
            Enter Fullscreen Landscape
          </button>
        </div>
      )}

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 font-mono">
          <div className="max-w-sm rounded-lg border border-amber-500/60 bg-zinc-900 p-5 text-center text-zinc-100">
            <h2 className="text-lg font-bold text-amber-400">GRAPHICS CONTEXT INTERRUPTED</h2>
            <p className="mt-2 text-xs text-zinc-400">
              Your GPU driver reset WebGL. Trying to recover automatically — or lower Graphics to
              LOW for smoother performance.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 w-full rounded bg-amber-400 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
            >
              Reload Circuit
            </button>
          </div>
        </div>
      )}

      {impactFlash && (
        <div
          className="pointer-events-none absolute inset-0 z-40"
          style={{
            background:
              "radial-gradient(circle at center, transparent 35%, rgba(220, 38, 38, 0.72) 100%)",
          }}
        />
      )}

      <RaceHudLayer
        store={hudStore}
        track={minimapTrack}
        playerColor={playerColor}
        personalPitBox={personalPitBox}
        stewardBanner={stewardBanner}
        pitMenuOpen={pitMenuOpen}
        pitServicing={pitServicing}
        muted={muted}
        camera={cameraMode}
        lineOn={racingLineOn}
        minimapMode={minimapMode}
        graphicsPreset={graphicsPreset}
        paused={paused}
        multiplayer={isMultiplayer}
        isTouchDevice={touchControlsOn}
        isFullscreen={isFullscreen}
        onToggleFullscreen={handleForceLandscapeFullscreen}
        onMute={toggleMute}
        onCamera={() => rendererRef.current && setCameraMode(rendererRef.current.toggleCameraMode())}
        onLine={toggleLine}
        onCycleMinimap={cycleMinimapMode}
        onCycleGraphics={cycleGraphicsPreset}
        onMenu={handleToggleMenu}
        onTow={handleTowToGarage}
      />

      <TouchControls
        visible={
          touchControlsOn &&
          !showBlockingLoader &&
          !paused &&
          !pitMenuOpen &&
          !pitServicing &&
          !portraitBlocked
        }
        previewMode={touchControlsOn && paused && !pitMenuOpen && !pitServicing && !portraitBlocked}
        config={touchConfig}
        onChange={handleTouchChange}
      />

      <RaceModals
        store={hudStore}
        trackName={minimapTrack.data.name}
        playerName={playerName}
        isMultiplayer={isMultiplayer}
        isDaily={isDaily}
        paused={paused}
        muted={muted}
        racingLineOn={racingLineOn}
        touchControlsOn={touchControlsOn}
        touchConfig={touchConfig}
        pitMenuOpen={pitMenuOpen}
        pitTyreChoice={pitTyreChoice}
        pitDoRefuel={pitDoRefuel}
        pitDoRepair={pitDoRepair}
        pitServicing={pitServicing}
        pitRemainingSec={pitRemainingSec}
        pitTotalSec={pitTotalSec}
        pitServiceLabel={pitServiceLabel}
        assists={assists}
        graphicsPreset={graphicsPreset}
        onChangePitTyre={setPitTyreChoice}
        onChangePitRefuel={setPitDoRefuel}
        onChangePitRepair={setPitDoRepair}
        onConfirmPitStop={handleConfirmPitStop}
        onToggleAssist={handleToggleAssist}
        onSetGraphicsPreset={applyGraphicsPreset}
        onToggleMute={toggleMute}
        onToggleRacingLine={toggleLine}
        onToggleTouchControls={() => setTouchControlsOn((prev) => !prev)}
        onChangeTouchConfig={handleChangeTouchConfig}
        onResetTouchConfig={handleResetTouchConfig}
        onResume={handleToggleMenu}
        onRestart={handleRestart}
        onTowToGarage={handleTowToGarage}
        onExitToLobby={onExitToLobby}
      />
    </div>
  );
}