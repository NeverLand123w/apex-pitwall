// apps/web/src/lib/mobileDisplay.ts
import { isTouchPrimaryDevice } from "@/engine/graphicsConfig";

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

type OrientationLockable = ScreenOrientation & {
  lock?: (orientation: "portrait" | "landscape" | "landscape-primary") => Promise<void>;
};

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

/** Requests fullscreen and locks orientation to LANDSCAPE (must run inside a tap/click gesture) */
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
    // Some mobile browsers (e.g. iOS Safari) restrict fullscreen API — continue gracefully
  }

  try {
    const orientation = window.screen?.orientation as OrientationLockable | undefined;
    if (orientation?.lock) {
      await orientation.lock("landscape");
    }
  } catch {
    // Orientation lock works in fullscreen on Android Chrome; iOS falls back to rotate prompt
  }

  return isCurrentlyFullscreen();
}

export async function exitMobileFullscreen(): Promise<void> {
  if (typeof document === "undefined") return;
  try {
    const orientation = window.screen?.orientation as OrientationLockable | undefined;
    if (typeof orientation?.unlock === "function") {
      orientation.unlock();
    }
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