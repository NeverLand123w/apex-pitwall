// apps/web/src/engine/weather.ts
export type WeatherScenario = "DRY" | "SHOWER" | "STORM";

function makePrng(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) % 2147483647;
  if (s <= 0) s = 1337;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class WeatherSystem {
  private elapsedSec = 0;
  scenario: WeatherScenario = "DRY";
  forecastLabel: "CLEAR SKIES" | "SHOWER POSSIBLE" | "STORM WARNING" = "CLEAR SKIES";

  rainIntensity = 0;
  trackWetness = 0;

  private stormStartSec = 99999;
  private stormPeakSec = 99999;
  private stormEndSec = 99999;
  private peakIntensity = 0;

  constructor(seed?: number) {
    this.reset(seed);
  }

  reset(seed?: number): void {
    this.elapsedSec = 0;
    this.rainIntensity = 0;
    this.trackWetness = 0;

    const rand = seed ? makePrng(seed) : Math.random;
    const roll = rand();

    if (roll < 0.48) {
      this.scenario = "DRY";
      this.forecastLabel = "CLEAR SKIES";
      this.stormStartSec = 99999;
      this.stormPeakSec = 99999;
      this.stormEndSec = 99999;
      this.peakIntensity = 0;
    } else if (roll < 0.82) {
      // Hits around Lap 2-3 of a 3-5 lap sprint
      this.scenario = "SHOWER";
      this.forecastLabel = "SHOWER POSSIBLE";
      this.stormStartSec = 32 + rand() * 38;
      this.stormPeakSec = this.stormStartSec + 22;
      this.stormEndSec = this.stormPeakSec + 36;
      this.peakIntensity = 0.68;
    } else {
      this.scenario = "STORM";
      this.forecastLabel = "STORM WARNING";
      this.stormStartSec = 26 + rand() * 32;
      this.stormPeakSec = this.stormStartSec + 24;
      this.stormEndSec = this.stormPeakSec + 52;
      this.peakIntensity = 1.0;
    }
  }

  private sampleRainAt(tSec: number): number {
    if (this.peakIntensity <= 0 || tSec <= this.stormStartSec || tSec >= this.stormEndSec) {
      return 0;
    }
    if (tSec < this.stormPeakSec) {
      const p = (tSec - this.stormStartSec) / (this.stormPeakSec - this.stormStartSec);
      return Math.sin(p * Math.PI * 0.5) * this.peakIntensity;
    }
    const p = (tSec - this.stormPeakSec) / (this.stormEndSec - this.stormPeakSec);
    return Math.cos(p * Math.PI * 0.5) * this.peakIntensity;
  }

  step(dt: number): void {
    this.elapsedSec += dt;
    this.rainIntensity = this.sampleRainAt(this.elapsedSec);

    if (this.rainIntensity > 0.04) {
      // Track saturates quickly enough for sprint pit decisions
      this.trackWetness = Math.min(1, this.trackWetness + this.rainIntensity * 0.11 * dt);
    } else if (this.trackWetness > 0) {
      this.trackWetness = Math.max(0, this.trackWetness - 0.025 * dt);
    }
  }

  getForecast60s(): number[] {
    const buckets: number[] = [];
    for (let i = 1; i <= 12; i++) {
      buckets.push(Number(this.sampleRainAt(this.elapsedSec + i * 5).toFixed(2)));
    }
    return buckets;
  }
}