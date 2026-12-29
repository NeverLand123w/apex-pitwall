// apps/web/src/lib/mobileDisplay.ts
import { isTouchPrimaryDevice } from "@/engine/graphicsConfig";

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface OrientationLockable extends ScreenOrientation {
  lock?: (orientation: "landscape" | "landscape-primary" | "portrait") => Promise<void>;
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

/** Enters fullscreen and locks phone to horizontal (landscape) mode (must run on user tap) */
export async function enterMobileFullscreenLandscape(): Promise<boolean> {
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
    // Fallback gracefully on browsers without Fullscreen API (e.g. iOS Safari)
  }

  try {
    const orientation = window.screen?.orientation as OrientationLockable | undefined;
    if (orientation?.lock) {
      await orientation.lock("landscape");
    }
  } catch {
    // Orientation lock is enforced on Android Chrome; iOS uses the rotate prompt overlay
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