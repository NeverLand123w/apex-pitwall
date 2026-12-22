"use client";

import { useEffect, useRef, useState } from "react";
import {
  SIMULATION,
  type EngineMode,
  type EngineerCommand,
  type PitReleasedPayload,
  type PitStopPhase,
  type TelemetrySnapshot,
  type TyreCompound,
} from "@apex/shared";
import { buildTrack } from "@/engine/tracks/apexCircuit";
import { GameLoop } from "@/engine/gameLoop";
import { InputManager } from "@/engine/input";
import { RaceRenderer3D, type CameraMode } from "@/engine/renderer3d";
import { CarPhysics } from "@/engine/carPhysics";
import { formatLapTime, LapTimer, type LapTimerState } from "@/engine/lapTimer";
import { RaceAudioEngine } from "@/engine/audio";
import { AiRivalManager, type RaceStanding } from "@/engine/aiRivals";
import { detectSurface } from "@/engine/surface";
import { WeatherSystem } from "@/engine/weather";

export interface RaceCanvasProps {
  multiplayerMode?: boolean;
  roomCode?: string;
  pitPhase?: PitStopPhase;
  onTelemetry?: (snapshot: TelemetrySnapshot) => void;
  onPitRequest?: (requested: boolean) => void;
  onEnterPitBox?: () => void;
  onRegisterCommandHandler?: (handler: (cmd: EngineerCommand) => void) => void;
  onRegisterPitReleaseHandler?: (handler: (payload: PitReleasedPayload) => void) => void;
}

interface DriverHudState {
  speedKmh: number;
  gear: number;
  rpmRatio: number;
  steerRatio: number;
  ers: number;
  visorGrime: number;
  inPitLane: boolean;
  inPitBox: boolean;
  warnings: { temp: boolean; fuel: boolean; grip: boolean };
  lapState: LapTimerState;
  telemetry: TelemetrySnapshot | null;
  standings: RaceStanding[];
  playerPosition: number;
}

export function RaceCanvas({
  multiplayerMode = false,
  roomCode,
  pitPhase = "NONE",
  onTelemetry,
  onPitRequest,
  onEnterPitBox,
  onRegisterCommandHandler,
  onRegisterPitReleaseHandler,
}: RaceCanvasProps = {}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const loopRef = useRef<GameLoop | null>(null);
  const rendererRef = useRef<RaceRenderer3D | null>(null);
  const physicsRef = useRef<CarPhysics | null>(null);
  const lapTimerRef = useRef<LapTimer | null>(null);
  const rivalsRef = useRef<AiRivalManager | null>(null);
  const audioRef = useRef<RaceAudioEngine | null>(null);
  const weatherRef = useRef<WeatherSystem | null>(null);

  const pitPhaseRef = useRef<PitStopPhase>(pitPhase);
  pitPhaseRef.current = pitPhase;
  const pitCooldownUntilRef = useRef<number>(0);

  // Solo Owner-Driver simplified pit-stop state
  const [soloPitOpen, setSoloPitOpen] = useState(false);
  const soloPitOpenRef = useRef(false);
  soloPitOpenRef.current = soloPitOpen;

  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [fps, setFps] = useState(60);
  const [pitRequested, setPitRequested] = useState(false);
  const [pitReleaseBanner, setPitReleaseBanner] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>("CHASE");

  const [hud, setHud] = useState<DriverHudState>({
    speedKmh: 0,
    gear: 1,
    rpmRatio: 0,
    steerRatio: 0,
    ers: 100,
    visorGrime: 0,
    inPitLane: false,
    inPitBox: false,
    warnings: { temp: false, fuel: false, grip: false },
    lapState: {
      lap: 0,
      totalLaps: 5,
      nextCheckpoint: 0,
      currentLapMs: 0,
      lastLapMs: null,
      bestLapMs: null,
      totalRaceMs: 0,
      lapTimesMs: [],
      finished: false,
    },
    telemetry: null,
    standings: [],
    playerPosition: 3,
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const track = buildTrack();
    const renderer3d = new RaceRenderer3D(container, track);
    const physics = new CarPhysics(track, track.data.totalLapsDefault);
    const lapTimer = new LapTimer(track.data.checkpoints, track.data.totalLapsDefault);
    const rivals = new AiRivalManager(track);
    const audio = new RaceAudioEngine();

    const weather = new WeatherSystem();
    weatherRef.current = weather;

    rendererRef.current = renderer3d;
    physicsRef.current = physics;
    lapTimerRef.current = lapTimer;
    rivalsRef.current = rivals;
    audioRef.current = audio;

    onRegisterCommandHandler?.((cmd) => {
      if (cmd.type === "SET_ENGINE_MODE") {
        physics.setEngineMode(cmd.mode);
      } else if (cmd.type === "SET_BRAKE_BIAS") {
        physics.setBrakeBias(cmd.bias);
      } else if (cmd.type === "VISOR_TEAR_OFF") {
        physics.visorGrime = 0;
      }
    });

    onRegisterPitReleaseHandler?.((payload) => {
      physics.fitFreshTyres(payload.compound);
      if (payload.visorCleared) physics.visorGrime = 0;
      pitCooldownUntilRef.current = Date.now() + 4500;
      setPitRequested(false);
      setPitReleaseBanner(
        `GREEN LIGHT! GO! (${payload.stopTimeSec.toFixed(2)}s • ${payload.compound})`
      );
      setTimeout(() => setPitReleaseBanner(null), 3500);
    });

    const handleResize = () => {
      renderer3d.resize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener("resize", handleResize);

    // Unlock Web Audio on first user interaction
    const unlockAudio = () => audio.unlock();
    window.addEventListener("keydown", unlockAudio, { once: true });
    window.addEventListener("pointerdown", unlockAudio, { once: true });

    const handleExtraKeys = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === "KeyC") {
        setCameraMode(renderer3d.toggleCameraMode());
      } else if (e.code === "KeyM") {
        setMuted(audio.toggleMute());
      } else if (!multiplayerMode) {
        // Solo Owner-Driver engine mode hotkeys (1-3)
        if (e.code === "Digit1") physics.setEngineMode("LEAN");
        else if (e.code === "Digit2") physics.setEngineMode("RACE");
        else if (e.code === "Digit3") physics.setEngineMode("PUSH");
      }
    };
    window.addEventListener("keydown", handleExtraKeys);

    const input = new InputManager({
      onPausePressed: () => {
        if (!loopRef.current) return;
        setPaused(loopRef.current.togglePause());
      },
      onPitTogglePressed: () => {
        setPitRequested((prev) => {
          const next = !prev;
          onPitRequest?.(next);
          return next;
        });
      },
    });
    input.attach();

    let hudTick = 0;
    let telemetryTick = 0;

    const loop = new GameLoop(
      (dt) => {
        const ctrl = input.getInput();
        const preLapState = lapTimer.getState();

        const isServicing =
          pitPhaseRef.current === "SERVICING" ||
          pitPhaseRef.current === "READY_TO_RELEASE" ||
          soloPitOpenRef.current;

        if (!preLapState.finished) {
          // Step AI rivals every physics tick
          rivals.step(physics, dt);

          if (isServicing) {
            physics.prevX = physics.x;
            physics.prevY = physics.y;
            physics.prevAngle = physics.angle;
            physics.vx = 0;
            physics.vy = 0;
            physics.speed = 0;
            physics.braking = true;
          } else {
            physics.step(ctrl, Math.max(1, preLapState.lap), dt);
            const completedLap = lapTimer.update(
              { x: physics.prevX, y: physics.prevY },
              { x: physics.x, y: physics.y },
              dt
            );
            if (completedLap) {
              physics.onLapCompleted();
            }

            // Enter Pit Box check (Duo multiplayer OR Solo Owner-Driver quick-pit)
            if (
              physics.inPitBox &&
              Math.abs(physics.speed) < 22 &&
              ctrl.brake &&
              Date.now() > pitCooldownUntilRef.current
            ) {
              pitCooldownUntilRef.current = Date.now() + 2000;
              if (multiplayerMode) {
                onEnterPitBox?.();
              } else {
                setSoloPitOpen(true);
              }
            }
          }
        }

        // Live Web Audio engine / tyre squeal / kerb synth update
        audio.update({
          rpm: physics.rpm,
          speed: physics.speed,
          throttle: ctrl.throttle && !isServicing,
          ersActive: physics.ersActive,
          slipAngle: physics.slipAngle,
          surface: physics.surface,
          paused: loopRef.current?.isPaused() ?? false,
        });

        // Emit 20 Hz telemetry to Socket.io in Duo mode
        telemetryTick++;
        if (onTelemetry && telemetryTick >= 3) {
          telemetryTick = 0;
          const snapLap = lapTimer.getState();
          onTelemetry({
            ...physics.getSnapshot(snapLap.lap, snapLap.nextCheckpoint),
            rainIntensity: weather.rainIntensity,
            trackWetness: weather.trackWetness,
            weatherForecast: weather.getForecast60s(),
          });
        }

        // Update HUD at ~15 Hz
        hudTick++;
        if (hudTick >= 4) {
          hudTick = 0;
          const lapState = lapTimer.getState();
          const surf = detectSurface(physics.x, physics.y, track);
          const standings = rivals.getStandings(lapState.lap, surf.nearestSampleIndex);
          const meRow = standings.find((s) => s.isPlayer);

          setHud({
            speedKmh: Math.round(Math.abs(physics.speed) * 0.62),
            gear: physics.gear,
            rpmRatio: Math.max(0, Math.min(1, (physics.rpm - 4200) / 8500)),
            steerRatio: physics.steerAngle / 0.55,
            ers: Math.round(physics.ers),
            visorGrime: Math.round(physics.visorGrime),
            inPitLane: physics.inPitLane,
            inPitBox: physics.inPitBox,
            warnings: physics.getWarnings(),
            lapState,
            telemetry: physics.getSnapshot(lapState.lap, lapState.nextCheckpoint),
            standings,
            playerPosition: meRow?.position ?? 1,
          });
        }
      },
      (alpha, currentFps) => {
        const renderX = physics.prevX + (physics.x - physics.prevX) * alpha;
        const renderY = physics.prevY + (physics.y - physics.prevY) * alpha;
        const renderAngle = physics.prevAngle + (physics.angle - physics.prevAngle) * alpha;

        const rivalRenderList = rivals.cars.map((ai) => ({
          id: ai.id,
          color: ai.color,
          x: ai.prevX + (ai.x - ai.prevX) * alpha,
          y: ai.prevY + (ai.y - ai.prevY) * alpha,
          angle: ai.prevAngle + (ai.angle - ai.prevAngle) * alpha,
          speed: ai.speed,
          steerAngle: ai.steerAngle,
          braking: ai.braking,
        }));

        renderer3d.render(
          {
            x: renderX,
            y: renderY,
            angle: renderAngle,
            speed: physics.speed,
            steerAngle: physics.steerAngle,
            ersActive: physics.ersActive,
            braking: physics.braking,
          },
          SIMULATION.FIXED_DT,
          rivalRenderList,
          physics.surface === "KERB",
          weather.rainIntensity
        );

        setFps(currentFps);
      }
    );

    loopRef.current = loop;
    loop.start();

    return () => {
      loop.stop();
      input.detach();
      audio.dispose();
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", handleExtraKeys);
      window.removeEventListener("keydown", unlockAudio);
      window.removeEventListener("pointerdown", unlockAudio);
      renderer3d.dispose();
    };
  }, [
    multiplayerMode,
    onEnterPitBox,
    onPitRequest,
    onRegisterCommandHandler,
    onRegisterPitReleaseHandler,
    onTelemetry,
  ]);

  const handleTogglePause = () => {
    if (!loopRef.current) return;
    setPaused(loopRef.current.togglePause());
  };

  const handleToggleMute = () => {
    if (!audioRef.current) return;
    setMuted(audioRef.current.toggleMute());
  };

  const handleToggleCamera = () => {
    if (!rendererRef.current) return;
    setCameraMode(rendererRef.current.toggleCameraMode());
  };

  const handleRestart = () => {
    physicsRef.current?.reset();
    lapTimerRef.current?.reset();
    rivalsRef.current?.reset();
    setSoloPitOpen(false);
    setPitRequested(false);
    if (loopRef.current?.isPaused()) {
      setPaused(loopRef.current.togglePause());
    }
  };

  const handleEngineMode = (mode: EngineMode) => {
    physicsRef.current?.setEngineMode(mode);
  };

  /** Simplified 2-button Solo Owner-Driver Pit Stop (W3-7) */
  const handleSoloQuickPit = (compound: TyreCompound) => {
    audioRef.current?.playWheelGun(true);
    setTimeout(() => {
      physicsRef.current?.fitFreshTyres(compound);
      if (physicsRef.current) physicsRef.current.visorGrime = 0;
      pitCooldownUntilRef.current = Date.now() + 4500;
      setSoloPitOpen(false);
      setPitRequested(false);
      setPitReleaseBanner(`SOLO PIT COMPLETE • FRESH ${compound} TYRES & CLEAN VISOR`);
      setTimeout(() => setPitReleaseBanner(null), 3000);
    }, 1800);
  };

  const { lapState, warnings, telemetry } = hud;
  const isServicing = pitPhase === "SERVICING" || pitPhase === "READY_TO_RELEASE";
  const grimeOpacity = Math.min(0.75, (hud.visorGrime / 100) * 0.75);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-zinc-950 select-none">
      {/* 3D WebGL Viewport */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Visor Grime Vignette */}
      {grimeOpacity > 0.04 && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: grimeOpacity,
            background:
              "radial-gradient(circle at center, transparent 48%, rgba(28, 22, 16, 0.85) 88%, rgba(12, 10, 8, 0.96) 100%)",
          }}
        />
      )}

      {/* Top-left: Position, Lap Counter & Timing */}
      <div className="pointer-events-none absolute top-4 left-4 rounded-xl border border-zinc-800/80 bg-zinc-950/80 px-4 py-3 backdrop-blur-sm">
        <div className="flex items-center gap-5">
          <div className="border-r border-zinc-800 pr-4 font-mono">
            <div className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">POS</div>
            <div className="text-2xl font-black text-amber-400">
              P{hud.playerPosition}
              <span className="text-xs font-normal text-zinc-500">/6</span>
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-red-500">
              {roomCode ? `ROOM ${roomCode} • DRIVER` : "SOLO OWNER-DRIVER"}
            </div>
            <div className="font-mono text-lg font-bold text-white">
              LAP {Math.max(1, lapState.lap)} / {lapState.totalLaps}
            </div>
          </div>

          <div className="text-right font-mono">
            <div className="text-base font-bold text-emerald-400">
              {formatLapTime(lapState.currentLapMs)}
            </div>
            <div className="text-[11px] text-zinc-400">
              BEST {formatLapTime(lapState.bestLapMs)}
            </div>
          </div>
        </div>
      </div>

      {/* Center Pit Prompts */}
      {isServicing && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded-xl border-2 border-amber-400 bg-zinc-950/90 px-6 py-3 text-center font-mono shadow-xl">
          <div className="text-sm font-black text-amber-400">
            PIT CREW SERVICING — HOLD BRAKE
          </div>
          <div className="mt-0.5 text-xs text-zinc-300">
            Waiting for Engineer&apos;s GREEN LIGHT...
          </div>
        </div>
      )}

      {!isServicing && !soloPitOpen && hud.inPitLane && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded-xl border border-sky-400/70 bg-zinc-950/85 px-5 py-2 text-center font-mono text-xs font-bold text-sky-300">
          {hud.inPitBox
            ? "IN PIT BOX — HOLD BRAKE (S) TO PIT!"
            : "PIT LIMITER ON — DRIVE INTO YELLOW PIT BOX"}
        </div>
      )}

      {pitReleaseBanner && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded-xl border-2 border-emerald-400 bg-emerald-500/25 px-6 py-3 font-mono text-sm font-black text-emerald-200 backdrop-blur-sm">
          {pitReleaseBanner}
        </div>
      )}

      {/* Top-right Controls */}
      <div className="absolute top-4 right-4 flex items-center gap-2">
        {hud.inPitLane && (
          <div className="rounded-md border border-sky-500/50 bg-sky-500/20 px-2.5 py-1.5 font-mono text-xs font-bold text-sky-300 backdrop-blur-sm">
            PIT LIMITER
          </div>
        )}
        {pitRequested && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/20 px-2.5 py-1.5 font-mono text-xs font-bold text-amber-300 backdrop-blur-sm">
            BOX
          </div>
        )}
        <button
          onClick={handleToggleMute}
          className="rounded-md border border-zinc-700 bg-zinc-900/85 px-2.5 py-1.5 font-mono text-xs text-zinc-200 backdrop-blur-sm hover:bg-zinc-800"
        >
          {muted ? "Muted (M)" : "Audio On (M)"}
        </button>
        <button
          onClick={handleToggleCamera}
          className="rounded-md border border-zinc-700 bg-zinc-900/85 px-2.5 py-1.5 font-mono text-xs text-zinc-200 backdrop-blur-sm hover:bg-zinc-800"
        >
          {cameraMode === "CHASE" ? "Chase" : "T-Cam"} (C)
        </button>
        <div className="rounded-md border border-zinc-800 bg-zinc-950/80 px-2.5 py-1.5 font-mono text-xs text-emerald-400 backdrop-blur-sm">
          {fps} FPS
        </div>
        <button
          onClick={handleTogglePause}
          className="rounded-md border border-zinc-700 bg-zinc-900/85 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 backdrop-blur-sm hover:bg-zinc-800"
        >
          {paused ? "Resume" : "Pause"}
        </button>
      </div>

      {/* Solo Owner-Driver Condensed Sidebar HUD (W3-7) — hidden in Duo Co-Op! */}
      {!multiplayerMode && telemetry && (
        <aside className="absolute top-20 right-4 w-56 space-y-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-3 font-mono text-xs backdrop-blur-md">
          <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
            Owner-Driver Strategy
          </div>

          {/* Live 6-Car Standings Tower */}
          <div className="space-y-1 border-b border-zinc-800 pb-2 text-[11px]">
            {hud.standings.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between rounded px-2 py-0.5 ${s.isPlayer ? "bg-red-600/25 font-bold text-white" : "text-zinc-400"
                  }`}
              >
                <span className="flex items-center gap-1.5">
                  <span className="w-4 text-zinc-500">P{s.position}</span>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: s.color }}
                  />
                  <span>{s.name}</span>
                </span>
                <span className="text-[10px] text-zinc-500">L{s.lap}</span>
              </div>
            ))}
          </div>

          {/* Condensed 4-Corner Tyres */}
          <div className="grid grid-cols-2 gap-1 text-[10px]">
            {(["FL", "FR", "RL", "RR"] as const).map((label, idx) => (
              <div key={label} className="rounded bg-zinc-900 px-2 py-1">
                <span className="text-zinc-500">{label}</span>{" "}
                <span className="text-white">{telemetry.tyreWear[idx]}%</span>{" "}
                <span className="text-amber-300">{telemetry.tyreTemp[idx]}°</span>
              </div>
            ))}
          </div>

          {/* Fuel Delta */}
          <div className="flex justify-between text-[11px]">
            <span className="text-zinc-400">FUEL DELTA</span>
            <span
              className={
                telemetry.fuelDeltaLaps >= 0 ? "text-emerald-400" : "text-red-400"
              }
            >
              {telemetry.fuelDeltaLaps >= 0 ? "+" : ""}
              {telemetry.fuelDeltaLaps}L
            </span>
          </div>

          {/* Engine Mode Quick-Keys 1-3 */}
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { mode: "LEAN", key: "1" },
                { mode: "RACE", key: "2" },
                { mode: "PUSH", key: "3" },
              ] as const
            ).map((item) => (
              <button
                key={item.mode}
                onClick={() => handleEngineMode(item.mode)}
                className={`rounded py-1 text-[10px] font-bold ${telemetry.engineMode === item.mode
                  ? "bg-red-600 text-white"
                  : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"
                  }`}
              >
                {item.key}:{item.mode}
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* Solo Owner-Driver 2-Button Quick Pit Select (W3-7) */}
      {soloPitOpen && !multiplayerMode && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/65 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border-2 border-amber-400 bg-zinc-900 p-6 text-center font-mono">
            <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
              Solo Quick Pit Stop
            </div>
            <h2 className="mt-1 text-xl font-black text-white">SELECT FRESH TYRES</h2>
            <p className="mt-1 text-xs text-zinc-400">
              Crew will fit fresh tyres & clear your visor in 1.8s
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                onClick={() => handleSoloQuickPit("SOFT")}
                className="rounded-xl border-2 border-red-500 bg-red-600/20 py-4 text-sm font-black text-red-300 hover:bg-red-600/35"
              >
                SOFT
                <div className="mt-0.5 text-[10px] font-normal text-zinc-400">Peak Grip</div>
              </button>
              <button
                onClick={() => handleSoloQuickPit("MEDIUM")}
                className="rounded-xl border-2 border-amber-400 bg-amber-500/20 py-4 text-sm font-black text-amber-300 hover:bg-amber-500/35"
              >
                MEDIUM
                <div className="mt-0.5 text-[10px] font-normal text-zinc-400">Balanced Wear</div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-center: Minimal Driver HUD */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 w-[360px] -translate-x-1/2 rounded-2xl border border-zinc-800/90 bg-zinc-950/85 px-5 py-3 backdrop-blur-md">
        <div className="mb-2.5 flex gap-1">
          {Array.from({ length: 15 }).map((_, i) => {
            const lit = hud.rpmRatio >= (i + 1) / 15;
            const color =
              i < 6 ? "bg-emerald-400" : i < 11 ? "bg-amber-400" : "bg-red-500";
            return (
              <div
                key={i}
                className={`h-1.5 flex-1 rounded-full ${lit ? color : "bg-zinc-800"}`}
              />
            );
          })}
        </div>

        <div className="grid grid-cols-3 items-center gap-3">
          <div className="flex flex-col gap-1.5">
            {(
              [
                { label: "TEMP", active: warnings.temp },
                { label: "FUEL", active: warnings.fuel },
                { label: "GRIP", active: warnings.grip },
              ] as const
            ).map((w) => (
              <div
                key={w.label}
                className={`rounded border px-2 py-0.5 text-center font-mono text-[10px] font-bold tracking-wider ${w.active
                  ? "animate-pulse border-red-500 bg-red-600/30 text-red-200"
                  : "border-zinc-800 bg-zinc-900/60 text-zinc-600"
                  }`}
              >
                {w.label}
              </div>
            ))}
          </div>

          <div className="text-center font-mono">
            <div className="text-3xl font-black leading-none text-white">G{hud.gear}</div>
            <div className="mt-1 text-lg font-bold leading-none text-zinc-200">
              {hud.speedKmh}
              <span className="ml-1 text-[10px] font-normal text-zinc-500">km/h</span>
            </div>
          </div>

          <div className="flex flex-col items-end">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
              ERS {hud.ers}%
            </div>
            <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-sky-400 transition-all duration-75"
                style={{ width: `${hud.ers}%` }}
              />
            </div>
            <div className="mt-2 w-full">
              <div className="relative h-1.5 w-full rounded-full bg-zinc-800">
                <div
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
                  style={{ left: `${50 + hud.steerRatio * 42}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Pause Modal */}
      {paused && !lapState.finished && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-xs">
          <div className="rounded-xl border border-zinc-700 bg-zinc-900 px-8 py-6 text-center">
            <h2 className="text-xl font-bold tracking-tight text-white">PAUSED</h2>
            <p className="mt-1 text-xs text-zinc-400">
              WASD: Drive • Space: ERS • C: Camera • M: Audio • 1-3: Engine (Solo)
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <button
                onClick={handleTogglePause}
                className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-500"
              >
                Resume
              </button>
              <button
                onClick={handleRestart}
                className="rounded-lg border border-zinc-700 bg-zinc-800 px-5 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700"
              >
                Restart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Race Finished Summary */}
      {lapState.finished && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-6 text-zinc-100">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Chequered Flag • Finished P{hud.playerPosition}
            </p>
            <h2 className="mt-1 text-2xl font-bold">5-Lap Sprint Complete</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 font-mono text-sm">
              <div className="rounded-lg bg-zinc-950 p-3">
                <div className="text-[10px] text-zinc-500">TOTAL TIME</div>
                <div className="mt-1 font-bold text-white">
                  {formatLapTime(lapState.totalRaceMs)}
                </div>
              </div>
              <div className="rounded-lg bg-zinc-950 p-3">
                <div className="text-[10px] text-zinc-500">BEST LAP</div>
                <div className="mt-1 font-bold text-emerald-400">
                  {formatLapTime(lapState.bestLapMs)}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-1 font-mono text-xs">
              {lapState.lapTimesMs.map((t, idx) => (
                <div
                  key={idx}
                  className="flex justify-between rounded bg-zinc-950/70 px-3 py-1.5"
                >
                  <span className="text-zinc-400">Lap {idx + 1}</span>
                  <span className="text-zinc-100">{formatLapTime(t)}</span>
                </div>
              ))}
            </div>

            <button
              onClick={handleRestart}
              className="mt-5 w-full rounded-lg bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-500"
            >
              Race Again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}