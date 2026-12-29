// apps/web/src/engine/graphicsConfig.ts
import type { GraphicsPreset } from "@apex/shared";

export interface GraphicsPresetConfig {
  label: string;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  normalMaps: boolean;
  bloom: boolean;
  rainVisible: boolean;
}

export const GRAPHICS_PRESETS: Record<GraphicsPreset, GraphicsPresetConfig> = {
  LOW: {
    label: "Low (Fast)",
    maxDpr: 1.0,
    shadows: false,
    shadowMapSize: 512,
    normalMaps: false,
    bloom: false,
    rainVisible: false,
  },
  MEDIUM: {
    label: "Medium",
    maxDpr: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    normalMaps: true,
    bloom: false,
    rainVisible: true,
  },
  HIGH: {
    label: "High",
    maxDpr: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    normalMaps: true,
    bloom: true,
    rainVisible: true,
  },
};

const STORAGE_KEY = "apex_pitwall_graphics_preset";

export function isTouchPrimaryDevice(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(pointer: coarse)").matches ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0
  );
}

export function getSavedGraphicsPreset(): GraphicsPreset {
  if (typeof window === "undefined") return "MEDIUM";
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "LOW" || saved === "MEDIUM" || saved === "HIGH") return saved;
  return isTouchPrimaryDevice() ? "LOW" : "MEDIUM";
}

export function saveGraphicsPreset(preset: GraphicsPreset): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, preset);
}