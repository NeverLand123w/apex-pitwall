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

export class InputManager {
  private pressed = new Set<string>();
  private bindings: KeyBindings;
  private onPausePressed?: () => void;
  private onPitTogglePressed?: () => void;

  constructor(
    options?: {
      bindings?: KeyBindings;
      onPausePressed?: () => void;
      onPitTogglePressed?: () => void;
    }
  ) {
    this.bindings = options?.bindings ?? DEFAULT_KEY_BINDINGS;
    this.onPausePressed = options?.onPausePressed;
    this.onPitTogglePressed = options?.onPitTogglePressed;
  }

  /** Hook for future custom key remapping UI */
  setBindings(next: Partial<KeyBindings>): void {
    this.bindings = { ...this.bindings, ...next };
  }

  attach(): void {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
  }

  detach(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
    this.pressed.clear();
  }

  getInput(): DriverInput {
    return {
      throttle: this.isAnyPressed(this.bindings.throttle),
      brake: this.isAnyPressed(this.bindings.brake),
      steerLeft: this.isAnyPressed(this.bindings.steerLeft),
      steerRight: this.isAnyPressed(this.bindings.steerRight),
      ersBoost: this.isAnyPressed(this.bindings.ersBoost),
      pitRequest: this.isAnyPressed(this.bindings.pitRequest),
    };
  }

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

    // Trigger edge-detected actions once per key press (ignore key repeat)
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
    // Release stuck keys if player alt-tabs
    this.pressed.clear();
  };
}