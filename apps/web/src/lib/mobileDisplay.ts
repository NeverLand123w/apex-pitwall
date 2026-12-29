// apps/web/src/lib/mobileDisplay.ts
import { isTouchPrimaryDevice } from "@/engine/graphicsConfig";

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface OrientationLockable extends ScreenOrientation {
  lock?: (orientation: "portrait" | "portrait-primary" | "landscape") => Promise<void>;
  unlock?: () => void;
}

export function isMobilePhone(): boolean {
  if (typeof window === "undefined") return false;
  return isTouchPrimaryDevice() && Math.min(window.innerWidth, window.innerHeight) < 640;
}

export function isCurrentlyFullscreen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.fullscreenElement ||
      (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement
  );
}

/** Must be invoked inside a user gesture (tap/click) per browser security rules */
export async function enterMobileFullscreenPortrait(): Promise<boolean> {
  if (typeof document === "undefined") return false;
  try {
    const el = document.documentElement as FullscreenElement;
    if (!isCurrentlyFullscreen()) {
      if (el.requestFullscreen) {
        await el.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions);
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
  } catch {
    // Some browsers (e.g. iOS Safari) restrict fullscreen API — continue gracefully
  }

  try {
    const orientation = window.screen?.orientation as OrientationLockable | undefined;
    if (orientation?.lock) {
      await orientation.lock("portrait");
    }
  } catch {
    // Orientation lock requires fullscreen on Android Chrome and is unsupported on iOS
  }

  return isCurrentlyFullscreen();
}

export async function exitMobileFullscreen(): Promise<void> {
  if (typeof document === "undefined") return;
  try {
    const orientation = window.screen?.orientation as OrientationLockable | undefined;
    orientation?.unlock?.();
  } catch {
    // ignore
  }
  try {
    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch {
    // ignore
  }
}