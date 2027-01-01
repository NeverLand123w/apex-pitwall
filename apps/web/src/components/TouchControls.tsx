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

const WHEEL_DRAG_RANGE_PX = 68;
const BOOST_SPLIT_RATIO = 0.36; // Top 36% = BOOST, Bottom 64% = larger BRAKE

function FormulaWheelSvg({ angleDeg }: { angleDeg: number }) {
  return (
    <svg
      viewBox="0 0 180 120"
      className="h-full w-full drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)]"
      style={{
        transform: `rotate(${angleDeg}deg)`,
        transition: angleDeg === 0 ? "transform 90ms ease-out" : "none",
      }}
      aria-hidden="true"
    >
      {/* Left & Right Sculpted Ergonomic Grips */}
      <path
        d="M18 26 C8 38, 6 78, 18 96 C26 108, 42 106, 44 92 L46 34 C46 20, 28 16, 18 26 Z"
        fill="#181b22"
        stroke="#000000"
        strokeWidth="4"
      />
      <path
        d="M162 26 C172 38, 174 78, 162 96 C154 108, 138 106, 136 92 L134 34 C134 20, 152 16, 162 26 Z"
        fill="#181b22"
        stroke="#000000"
        strokeWidth="4"
      />

      {/* Main Flat-Top / Flat-Bottom Carbon Frame */}
      <path
        d="M36 22 Q90 8 144 22 L148 92 Q90 108 32 92 Z"
        fill="#111318"
        stroke="#000000"
        strokeWidth="4"
        strokeLinejoin="round"
      />

      {/* Top Yellow Centering Stripe Marker */}
      <rect x="85" y="13" width="10" height="10" rx="2" fill="#fde047" />

      {/* Central Telemetry Screen */}
      <rect x="64" y="34" width="52" height="24" rx="4" fill="#090a0d" stroke="#3f3f46" strokeWidth="2" />
      <text
        x="90"
        y="50"
        textAnchor="middle"
        fill="#fde047"
        fontFamily="monospace"
        fontSize="11"
        fontWeight="900"
      >
        APEX
      </text>

      {/* Shift LED Strip */}
      <circle cx="72" cy="27" r="2.6" fill="#22c55e" />
      <circle cx="81" cy="27" r="2.6" fill="#22c55e" />
      <circle cx="90" cy="27" r="2.6" fill="#fde047" />
      <circle cx="99" cy="27" r="2.6" fill="#ef4444" />
      <circle cx="108" cy="27" r="2.6" fill="#ef4444" />

      {/* Rotary Dials & Tactile Buttons */}
      <circle cx="58" cy="70" r="6" fill="#ef4444" stroke="#000" strokeWidth="2" />
      <circle cx="122" cy="70" r="6" fill="#38bdf8" stroke="#000" strokeWidth="2" />
      <circle cx="78" cy="80" r="7" fill="#27272a" stroke="#71717a" strokeWidth="2" />
      <circle cx="102" cy="80" r="7" fill="#27272a" stroke="#71717a" strokeWidth="2" />

      {/* Rubber Grip Texture Ribs */}
      <line x1="18" y1="45" x2="34" y2="45" stroke="#52525b" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="16" y1="58" x2="34" y2="58" stroke="#52525b" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="18" y1="71" x2="34" y2="71" stroke="#52525b" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="146" y1="45" x2="162" y2="45" stroke="#52525b" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="146" y1="58" x2="164" y2="58" stroke="#52525b" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="146" y1="71" x2="162" y2="71" stroke="#52525b" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function TouchControls({
  visible,
  previewMode = false,
  config,
  onChange,
}: TouchControlsProps) {
  const [steerValue, setSteerValue] = useState(0);
  const [brakeActive, setBrakeActive] = useState(false);
  const [boostActive, setBoostActive] = useState(false);

  const steerPointerIdRef = useRef<number | null>(null);
  const steerStartXRef = useRef<number>(0);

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
      steerPointerIdRef.current = null;
      padPointersRef.current.clear();
      setSteerValue(0);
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
  const wheelW = Math.round(168 * scale);
  const wheelH = Math.round(112 * scale);
  const padW = Math.round(92 * scale);
  const padH = Math.round(176 * scale);
  const alpha = Math.max(0.3, Math.min(0.95, config.opacity / 100));

  const updateSteerFromX = (clientX: number) => {
    const dx = clientX - steerStartXRef.current;
    const norm = Math.max(-1, Math.min(1, dx / (WHEEL_DRAG_RANGE_PX * scale)));
    setSteerValue(norm);
    onChange({
      analogSteer: norm,
      steerLeft: norm < -0.05,
      steerRight: norm > 0.05,
    });
  };

  const releaseSteer = () => {
    steerPointerIdRef.current = null;
    setSteerValue(0);
    onChange({
      analogSteer: 0,
      steerLeft: false,
      steerRight: false,
    });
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

  const wheelControl = (
    <div
      role="slider"
      aria-label="Formula steering wheel"
      aria-valuemin={-100}
      aria-valuemax={100}
      aria-valuenow={Math.round(steerValue * 100)}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (previewMode) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        steerPointerIdRef.current = e.pointerId;
        steerStartXRef.current = e.clientX;
      }}
      onPointerMove={(e) => {
        if (previewMode || steerPointerIdRef.current !== e.pointerId) return;
        updateSteerFromX(e.clientX);
      }}
      onPointerUp={(e) => {
        if (steerPointerIdRef.current !== e.pointerId) return;
        releaseSteer();
      }}
      onPointerCancel={releaseSteer}
      onLostPointerCapture={releaseSteer}
      style={{ width: `${wheelW}px`, height: `${wheelH}px` }}
      className="touch-none select-none flex items-center justify-center"
    >
      <FormulaWheelSvg angleDeg={steerValue * 72} />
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

  const leftCluster = config.layout === "SWAP" ? tallPadControl : wheelControl;
  const rightCluster = config.layout === "SWAP" ? wheelControl : tallPadControl;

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