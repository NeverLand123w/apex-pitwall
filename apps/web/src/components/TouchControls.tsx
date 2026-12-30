// apps/web/src/components/TouchControls.tsx
"use client";

import { useEffect, useState } from "react";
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

function EdgePad({
  label,
  style,
  baseClass,
  activeClass,
  previewMode,
  onActiveChange,
}: {
  label: string;
  style: React.CSSProperties;
  baseClass: string;
  activeClass: string;
  previewMode?: boolean;
  onActiveChange: (pressed: boolean) => void;
}) {
  const [pressed, setPressed] = useState(false);

  const release = () => {
    setPressed(false);
    onActiveChange(false);
  };

  return (
    <button
      type="button"
      style={style}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (previewMode) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setPressed(true);
        onActiveChange(true);
      }}
      onPointerUp={(e) => {
        if (previewMode) return;
        e.preventDefault();
        release();
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className={`touch-none select-none flex items-center justify-center rounded-xl border font-mono font-black transition-transform ${
        pressed ? `${activeClass} scale-95` : baseClass
      }`}
    >
      {label}
    </button>
  );
}

export function TouchControls({
  visible,
  previewMode = false,
  config,
  onChange,
}: TouchControlsProps) {
  useEffect(() => {
    if (!visible || previewMode) {
      onChange({
        steerLeft: false,
        steerRight: false,
        throttle: false,
        brake: false,
        ersBoost: false,
      });
    }
  }, [visible, previewMode, onChange]);

  if (!visible && !previewMode) return null;

  const scale = TOUCH_SIZE_SCALE[config.size];
  const steerSize = Math.round(64 * scale);
  const pedalW = Math.round(62 * scale);
  const brakeH = Math.round(64 * scale);
  const gasH = Math.round(74 * scale); // Slightly taller for easier thumb feel
  const ersW = Math.round(72 * scale);
  const ersH = Math.round(38 * scale);
  const alpha = Math.max(0.3, Math.min(0.95, config.opacity / 100));

  const steerGroup = (
    <div className="flex items-end" style={{ gap: `${config.gap}px` }}>
      <EdgePad
        label="◀"
        previewMode={previewMode}
        style={{ width: `${steerSize}px`, height: `${steerSize}px`, fontSize: `${Math.round(20 * scale)}px` }}
        baseClass="border-white/30 bg-black/40 text-white"
        activeClass="border-sky-400 bg-sky-500/55 text-white"
        onActiveChange={(v) => onChange({ steerLeft: v })}
      />
      <EdgePad
        label="▶"
        previewMode={previewMode}
        style={{ width: `${steerSize}px`, height: `${steerSize}px`, fontSize: `${Math.round(20 * scale)}px` }}
        baseClass="border-white/30 bg-black/40 text-white"
        activeClass="border-sky-400 bg-sky-500/55 text-white"
        onActiveChange={(v) => onChange({ steerRight: v })}
      />
    </div>
  );

  const pedalGroup = (
    <div
      className={`flex flex-col ${config.layout === "SWAP" ? "items-start" : "items-end"}`}
      style={{ gap: `${Math.max(6, config.gap - 2)}px` }}
    >
      {config.showErs && (
        <EdgePad
          label="ERS"
          previewMode={previewMode}
          style={{ width: `${ersW}px`, height: `${ersH}px`, fontSize: `${Math.round(11 * scale)}px` }}
          baseClass="border-sky-400/55 bg-sky-500/25 text-sky-200"
          activeClass="border-sky-300 bg-sky-400/75 text-zinc-950"
          onActiveChange={(v) => onChange({ ersBoost: v })}
        />
      )}

      <div className="flex items-end" style={{ gap: `${config.gap}px` }}>
        <EdgePad
          label="BRK"
          previewMode={previewMode}
          style={{ width: `${pedalW}px`, height: `${brakeH}px`, fontSize: `${Math.round(11 * scale)}px` }}
          baseClass="border-red-500/55 bg-red-600/30 text-red-100"
          activeClass="border-red-400 bg-red-600/80 text-white"
          onActiveChange={(v) => onChange({ brake: v })}
        />
        <EdgePad
          label="GAS"
          previewMode={previewMode}
          style={{ width: `${pedalW}px`, height: `${gasH}px`, fontSize: `${Math.round(12 * scale)}px` }}
          baseClass="border-emerald-400/60 bg-emerald-500/30 text-emerald-100"
          activeClass="border-emerald-300 bg-emerald-500/85 text-zinc-950"
          onActiveChange={(v) => onChange({ throttle: v })}
        />
      </div>
    </div>
  );

  const leftCluster = config.layout === "SWAP" ? pedalGroup : steerGroup;
  const rightCluster = config.layout === "SWAP" ? steerGroup : pedalGroup;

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