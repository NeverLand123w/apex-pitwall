// apps/web/src/engine/input.ts
import type { DriverInput } from "@apex/shared";

export interface KeyBindings {
  throttle: string[];
  brake: string[];
  steerLeft: string[];
  steerRight: string[];
  ersBoost: string[];
  pitRequest: string[];
  pause: string[];
}

export interface TouchControlState {
  throttle: boolean;
  brake: boolean;
  steerLeft: boolean;
  steerRight: boolean;
  ersBoost: boolean;
}

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  throttle: ["KeyW", "ArrowUp"],
  brake: ["KeyS", "ArrowDown"],
  steerLeft: ["KeyA", "ArrowLeft"],
  steerRight: ["KeyD", "ArrowRight"],
  ersBoost: ["Space"],
  pitRequest: ["KeyP"],
  pause: ["Escape"],
};

const PREVENT_SCROLL_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
]);

function applyDeadzoneCurve(raw: number, deadzone = 0.12): number {
  const abs = Math.abs(raw);
  if (abs <= deadzone) return 0;
  const norm = (abs - deadzone) / (1 - deadzone);
  const shaped = Math.pow(Math.min(1, norm), 1.45);
  return Math.sign(raw) * shaped;
}

export class InputManager {
  private pressed = new Set<string>();
  private touch: TouchControlState = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    ersBoost: false,
  };
  private bindings: KeyBindings;
  private onPausePressed?: () => void;
  private onPitTogglePressed?: () => void;
  private onCameraPressed?: () => void;

  private prevGamepadPause = false;
  private prevGamepadCam = false;
  private gamepadConnected = false;

  constructor(options?: {
    bindings?: KeyBindings;
    onPausePressed?: () => void;
    onPitTogglePressed?: () => void;
    onCameraPressed?: () => void;
  }) {
    this.bindings = options?.bindings ?? DEFAULT_KEY_BINDINGS;
    this.onPausePressed = options?.onPausePressed;
    this.onPitTogglePressed = options?.onPitTogglePressed;
    this.onCameraPressed = options?.onCameraPressed;
  }

  setBindings(next: Partial<KeyBindings>): void {
    this.bindings = { ...this.bindings, ...next };
  }

  setTouchState(partial: Partial<TouchControlState>): void {
    this.touch = { ...this.touch, ...partial };
  }

  resetTouch(): void {
    this.touch = {
      throttle: false,
      brake: false,
      steerLeft: false,
      steerRight: false,
      ersBoost: false,
    };
  }

  isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  attach(): void {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
    window.addEventListener("gamepadconnected", this.handleGamepadStatus);
    window.addEventListener("gamepaddisconnected", this.handleGamepadStatus);
    this.handleGamepadStatus();
  }

  detach(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
    window.removeEventListener("gamepadconnected", this.handleGamepadStatus);
    window.removeEventListener("gamepaddisconnected", this.handleGamepadStatus);
    this.pressed.clear();
    this.resetTouch();
  }

  getInput(): DriverInput {
    const kbThrottle = this.isAnyPressed(this.bindings.throttle) || this.touch.throttle;
    const kbBrake = this.isAnyPressed(this.bindings.brake) || this.touch.brake;
    const kbLeft = this.isAnyPressed(this.bindings.steerLeft) || this.touch.steerLeft;
    const kbRight = this.isAnyPressed(this.bindings.steerRight) || this.touch.steerRight;
    const kbErs = this.isAnyPressed(this.bindings.ersBoost) || this.touch.ersBoost;
    const kbPit = this.isAnyPressed(this.bindings.pitRequest);

    const gp = this.pollGamepad();
    if (!gp) {
      return {
        throttle: kbThrottle,
        brake: kbBrake,
        steerLeft: kbLeft,
        steerRight: kbRight,
        ersBoost: kbErs,
        pitRequest: kbPit,
      };
    }

    const kbSteer = (kbRight ? 1 : 0) - (kbLeft ? 1 : 0);
    const analogSteer = kbSteer !== 0 ? kbSteer : gp.steer;
    const analogThrottle = kbThrottle ? 1 : gp.throttle;
    const analogBrake = kbBrake ? 1 : gp.brake;

    return {
      throttle: analogThrottle > 0.08,
      brake: analogBrake > 0.08,
      steerLeft: analogSteer < -0.05,
      steerRight: analogSteer > 0.05,
      analogSteer,
      analogThrottle,
      analogBrake,
      ersBoost: kbErs || gp.ers,
      pitRequest: kbPit,
    };
  }

  private pollGamepad(): {
    steer: number;
    throttle: number;
    brake: number;
    ers: boolean;
  } | null {
    if (typeof navigator === "undefined" || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    let pad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i]!.connected) {
        pad = pads[i];
        break;
      }
    }
    this.gamepadConnected = pad !== null;
    if (!pad) return null;

    const steer = applyDeadzoneCurve(pad.axes[0] ?? 0, 0.12);
    const rt = pad.buttons[7]?.value ?? 0;
    const lt = pad.buttons[6]?.value ?? 0;
    const ers = Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed);

    const pauseNow = Boolean(pad.buttons[9]?.pressed);
    if (pauseNow && !this.prevGamepadPause) {
      this.onPausePressed?.();
    }
    this.prevGamepadPause = pauseNow;

    const camNow = Boolean(pad.buttons[3]?.pressed);
    if (camNow && !this.prevGamepadCam) {
      this.onCameraPressed?.();
    }
    this.prevGamepadCam = camNow;

    return {
      steer,
      throttle: rt > 0.05 ? rt : 0,
      brake: lt > 0.05 ? lt : 0,
      ers,
    };
  }

  private handleGamepadStatus = (): void => {
    if (typeof navigator === "undefined" || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    this.gamepadConnected = Array.from(pads).some((p) => p && p.connected);
  };

  private isAnyPressed(codes: string[]): boolean {
    for (const code of codes) {
      if (this.pressed.has(code)) return true;
    }
    return false;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (PREVENT_SCROLL_CODES.has(e.code)) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (this.bindings.pause.includes(e.code)) {
        this.onPausePressed?.();
      }
      if (this.bindings.pitRequest.includes(e.code)) {
        this.onPitTogglePressed?.();
      }
    }

    this.pressed.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressed.delete(e.code);
  };

  private handleBlur = (): void => {
    this.pressed.clear();
    this.resetTouch();
  };
}