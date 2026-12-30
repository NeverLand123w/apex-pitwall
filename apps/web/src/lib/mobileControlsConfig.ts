// apps/web/src/lib/mobileControlsConfig.ts

export type TouchLayoutMode = "STANDARD" | "SWAP";
export type TouchButtonSize = "SM" | "MD" | "LG" | "XL";

export interface MobileControlsConfig {
  layout: TouchLayoutMode;
  size: TouchButtonSize;
  /** 30..95 (%) */
  opacity: number;
  /** 6..24 (px) */
  gap: number;
  /** 8..44 (px) extra inset from screen edges */
  edgeOffset: number;
  showErs: boolean;
}

export const DEFAULT_MOBILE_CONTROLS: MobileControlsConfig = {
  layout: "STANDARD",
  size: "MD",
  opacity: 68,
  gap: 10,
  edgeOffset: 12,
  showErs: true,
};

export const TOUCH_SIZE_SCALE: Record<TouchButtonSize, number> = {
  SM: 0.82,
  MD: 1.0,
  LG: 1.18,
  XL: 1.34,
};

const STORAGE_KEY = "apex_pitwall_mobile_controls_v1";

export function getSavedMobileControlsConfig(): MobileControlsConfig {
  if (typeof window === "undefined") return DEFAULT_MOBILE_CONTROLS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MOBILE_CONTROLS;
    const parsed = JSON.parse(raw) as Partial<MobileControlsConfig>;
    return {
      layout: parsed.layout === "SWAP" ? "SWAP" : "STANDARD",
      size:
        parsed.size === "SM" ||
        parsed.size === "MD" ||
        parsed.size === "LG" ||
        parsed.size === "XL"
          ? parsed.size
          : "MD",
      opacity:
        typeof parsed.opacity === "number"
          ? Math.max(30, Math.min(95, Math.round(parsed.opacity)))
          : DEFAULT_MOBILE_CONTROLS.opacity,
      gap:
        typeof parsed.gap === "number"
          ? Math.max(6, Math.min(24, Math.round(parsed.gap)))
          : DEFAULT_MOBILE_CONTROLS.gap,
      edgeOffset:
        typeof parsed.edgeOffset === "number"
          ? Math.max(8, Math.min(44, Math.round(parsed.edgeOffset)))
          : DEFAULT_MOBILE_CONTROLS.edgeOffset,
      showErs: typeof parsed.showErs === "boolean" ? parsed.showErs : true,
    };
  } catch {
    return DEFAULT_MOBILE_CONTROLS;
  }
}

export function saveMobileControlsConfig(config: MobileControlsConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore quota/private mode errors
  }
}