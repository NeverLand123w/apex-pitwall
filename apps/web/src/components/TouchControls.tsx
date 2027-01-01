// apps/web/src/components/TouchControls.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TouchControlState } from "@/engine/input";
import {
  TOUCH_SIZE_SCALE,
  type MobileControlsConfig,
} from "@/lib/mobileControlsConfig";

interface TouchControlsProps {
  visible: boolean;
  previewMode?: boolean;
  config: MobileControlsConfig;
  onChange: (partial: Partial<TouchControlState>) => void;
}

const BOOST_SPLIT_RATIO = 0.36; // Top 36% = BOOST, Bottom 64% = larger BRAKE

type SteerDir = "LEFT" | "RIGHT";

function SteerArrow({ dir, active }: { dir: SteerDir; active: boolean }) {
  return (
    <div
      className={`flex h-full flex-1 items-center justify-center rounded-2xl border-2 border-black shadow-[4px_4px_0_rgba(0,0,0,0.6)] ${
        active ? "bg-yellow-300 text-black" : "bg-zinc-900/80 text-white"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="currentColor" aria-hidden="true">
        <path d={dir === "LEFT" ? "M17 3 5 12l12 9Z" : "M7 3l12 9-12 9Z"} />
      </svg>
    </div>
  );
}

export function TouchControls({
  visible,
  previewMode = false,
  config,
  onChange,
}: TouchControlsProps) {
  const [steerDir, setSteerDir] = useState<SteerDir | null>(null);
  const [brakeActive, setBrakeActive] = useState(false);
  const [boostActive, setBoostActive] = useState(false);

  // Insertion order matters: the most recently pressed thumb wins.
  const steerPointersRef = useRef<Map<number, SteerDir>>(new Map());

  const padRef = useRef<HTMLDivElement | null>(null);
  const padPointersRef = useRef<Map<number, "BOOST" | "BRAKE">>(new Map());

  const emitPedalState = useCallback(() => {
    let hasBrake = false;
    let hasBoost = false;
    for (const zone of padPointersRef.current.values()) {
      if (zone === "BRAKE") hasBrake = true;
      else if (zone === "BOOST") hasBoost = true;
    }

    // Strict spec: brake ALWAYS wins over boost; auto gas is ON whenever running and not braking!
    const brake = hasBrake;
    const ersBoost = !brake && config.showErs && hasBoost;
    const throttle = visible && !previewMode && !brake;

    setBrakeActive(brake);
    setBoostActive(ersBoost);
    onChange({ throttle, brake, ersBoost });
  }, [visible, previewMode, config.showErs, onChange]);

  // Reset cleanly whenever hidden, paused, in pit stop, or preview mode
  useEffect(() => {
    if (!visible || previewMode) {
      steerPointersRef.current.clear();
      padPointersRef.current.clear();
      setSteerDir(null);
      setBrakeActive(false);
      setBoostActive(false);
      onChange({
        steerLeft: false,
        steerRight: false,
        analogSteer: undefined,
        throttle: false,
        brake: false,
        ersBoost: false,
      });
      return;
    }

    // Engage auto-gas cleanly once visible (race running & not paused/pit)
    emitPedalState();
  }, [visible, previewMode, emitPedalState, onChange]);

  if (!visible && !previewMode) return null;

  const scale = TOUCH_SIZE_SCALE[config.size];
  const steerW = Math.round(196 * scale);
  const steerH = Math.round(112 * scale);
  const padW = Math.round(92 * scale);
  const padH = Math.round(176 * scale);
  const alpha = Math.max(0.3, Math.min(0.95, config.opacity / 100));

  // Digital steering, same signals as the keyboard arrows.
  const emitSteerState = () => {
    const dir = Array.from(steerPointersRef.current.values()).pop() ?? null;
    setSteerDir(dir);
    onChange({
      analogSteer: undefined,
      steerLeft: dir === "LEFT",
      steerRight: dir === "RIGHT",
    });
  };

  // One touch surface split down the middle, so a thumb can roll from
  // left to right without lifting.
  const classifySteer = (e: React.PointerEvent<HTMLDivElement>): SteerDir => {
    const rect = e.currentTarget.getBoundingClientRect();
    return e.clientX < rect.left + rect.width / 2 ? "LEFT" : "RIGHT";
  };

  const handleSteerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewMode) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    steerPointersRef.current.set(e.pointerId, classifySteer(e));
    emitSteerState();
  };

  const handleSteerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewMode || !steerPointersRef.current.has(e.pointerId)) return;
    const next = classifySteer(e);
    if (steerPointersRef.current.get(e.pointerId) !== next) {
      steerPointersRef.current.set(e.pointerId, next);
      emitSteerState();
    }
  };

  const handleSteerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!steerPointersRef.current.delete(e.pointerId)) return;
    emitSteerState();
  };

  const classifyPadZone = (clientY: number): "BOOST" | "BRAKE" => {
    const rect = padRef.current?.getBoundingClientRect();
    if (!rect || !config.showErs) return "BRAKE";
    const relY = (clientY - rect.top) / Math.max(1, rect.height);
    return relY < BOOST_SPLIT_RATIO ? "BOOST" : "BRAKE";
  };

  const handlePadDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewMode) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    padPointersRef.current.set(e.pointerId, classifyPadZone(e.clientY));
    emitPedalState();
  };

  const handlePadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewMode || !padPointersRef.current.has(e.pointerId)) return;
    const nextZone = classifyPadZone(e.clientY);
    if (padPointersRef.current.get(e.pointerId) !== nextZone) {
      padPointersRef.current.set(e.pointerId, nextZone);
      emitPedalState();
    }
  };

  const handlePadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!padPointersRef.current.has(e.pointerId)) return;
    padPointersRef.current.delete(e.pointerId);
    emitPedalState();
  };

  const steerControl = (
    <div
      role="group"
      aria-label="Steering buttons"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handleSteerDown}
      onPointerMove={handleSteerMove}
      onPointerUp={handleSteerUp}
      onPointerCancel={handleSteerUp}
      onLostPointerCapture={handleSteerUp}
      style={{ width: `${steerW}px`, height: `${steerH}px`, WebkitTouchCallout: "none" }}
      className="flex touch-none select-none gap-2"
    >
      <SteerArrow dir="LEFT" active={steerDir === "LEFT"} />
      <SteerArrow dir="RIGHT" active={steerDir === "RIGHT"} />
    </div>
  );

  const tallPadControl = (
    <div
      ref={padRef}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePadDown}
      onPointerMove={handlePadMove}
      onPointerUp={handlePadUp}
      onPointerCancel={handlePadUp}
      onLostPointerCapture={handlePadUp}
      style={{ width: `${padW}px`, height: `${padH}px` }}
      className="touch-none select-none flex flex-col overflow-hidden rounded-2xl border-2 border-black shadow-[4px_4px_0_rgba(0,0,0,0.6)]"
    >
      {config.showErs && (
        <div
          style={{ height: `${BOOST_SPLIT_RATIO * 100}%` }}
          className={`flex flex-col items-center justify-center border-b-2 border-black font-mono font-black transition-colors ${boostActive
              ? "bg-yellow-300 text-black"
              : "bg-sky-500/45 text-white"
            }`}
        >
          <span className="text-xs leading-none tracking-wider">▲</span>
          <span className="mt-0.5 text-xs tracking-widest">BOOST</span>
        </div>
      )}

      <div
        style={{ height: config.showErs ? `${(1 - BOOST_SPLIT_RATIO) * 100}%` : "100%" }}
        className={`flex flex-col items-center justify-center font-mono font-black transition-colors ${brakeActive
            ? "bg-red-600 text-white"
            : "bg-red-600/38 text-red-100"
          }`}
      >
        <span className="text-sm tracking-widest">BRAKE</span>
        <span className="mt-1 text-[9px] font-bold uppercase opacity-75">
          Hold: Rev
        </span>
      </div>
    </div>
  );

  const leftCluster = config.layout === "SWAP" ? tallPadControl : steerControl;
  const rightCluster = config.layout === "SWAP" ? steerControl : tallPadControl;

  return (
    <div
      className={`pointer-events-none fixed inset-0 select-none ${previewMode ? "z-50" : "z-30"}`}
      style={{ opacity: alpha }}
    >
      <div
        className={previewMode ? "pointer-events-none absolute" : "pointer-events-auto absolute"}
        style={{
          bottom: `calc(${config.edgeOffset}px + env(safe-area-inset-bottom))`,
          left: `calc(${config.edgeOffset}px + env(safe-area-inset-left))`,
        }}
      >
        {leftCluster}
      </div>

      <div
        className={previewMode ? "pointer-events-none absolute" : "pointer-events-auto absolute"}
        style={{
          bottom: `calc(${config.edgeOffset}px + env(safe-area-inset-bottom))`,
          right: `calc(${config.edgeOffset}px + env(safe-area-inset-right))`,
        }}
      >
        {rightCluster}
      </div>
    </div>
  );
}
