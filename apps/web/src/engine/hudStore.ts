import { useSyncExternalStore } from "react";
import type { TyreCompound } from "@apex/shared";
import type { RaceControlState } from "./raceControl";
import type { RaceStanding, SafetyCarPhase } from "./aiRivals";
import type { MinimapDot } from "@/components/AssettoMinimap";
import type { ProximityBlip } from "@/components/ProximityArrows";

export interface HudSnapshot {
  fps: number;
  speedKmh: number;
  gear: number;
  rpmRatio: number;
  steerRatio: number;
  ers: number;
  fuelPct: number;
  fuelLapsRemaining: number;
  compound: TyreCompound;
  tyreWear: [number, number, number, number];
  tyreTemp: [number, number, number, number];
  frontWingDamage: number;
  chassisDamage: number;
  retiredDNF: boolean;
  hydroplaning: boolean;
  tcActive: boolean;
  gamepadConnected: boolean;
  pitGhosted: boolean;
  surface: string;
  inPitLane: boolean;
  inPitBox: boolean;
  rainIntensity: number;
  trackWetness: number;
  forecastLabel: string;
  warnings: { temp: boolean; fuel: boolean; grip: boolean; damage: boolean };
  raceControl: RaceControlState;
  standings: RaceStanding[];
  position: number;
  totalCars: number;
  localYellowFlag: boolean;
  safetyCarPhase: SafetyCarPhase;
  safetyCarReason: string;
  scSpeedViolation: boolean;
  carX: number;
  carY: number;
  carAngle: number;
  nearestSampleIndex: number;
  rivalDots: MinimapDot[];
  proximityBlips: ProximityBlip[];
}

export class HudStore {
  private snapshot: HudSnapshot | null = null;
  private listeners = new Set<() => void>();

  setSnapshot(next: HudSnapshot | null): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  getSnapshot = (): HudSnapshot | null => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export function useHudSnapshot(store: HudStore): HudSnapshot | null {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => null);
}