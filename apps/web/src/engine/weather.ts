export type WeatherScenario = "DRY" | "SHOWER" | "STORM";

/**
 * Randomized Dynamic Weather System:
 * - 55% Dry Clear Skies (no rain at all)
 * - 30% Passing Shower (random arrival time, moderate rain)
 * - 15% Heavy Storm (random arrival time, soaking wet track)
 * - Track stays wet & slippery for ~65s AFTER rain stops (realistic drying phase!)
 */
export class WeatherSystem {
  private elapsedSec = 0;
  scenario: WeatherScenario = "DRY";
  forecastLabel: "CLEAR SKIES" | "SHOWER POSSIBLE" | "STORM WARNING" = "CLEAR SKIES";

  rainIntensity = 0; // 0..1 active rainfall
  trackWetness = 0;  // 0..1 standing water on asphalt (lingers after rain stops!)

  private stormStartSec = 9999;
  private stormPeakSec = 9999;
  private stormEndSec = 9999;
  private peakIntensity = 0;

  constructor() {
    this.reset();
  }

  reset(): void {
    this.elapsedSec = 0;
    this.rainIntensity = 0;
    this.trackWetness = 0;

    const roll = Math.random();
    if (roll < 0.55) {
      // 55% completely dry race
      this.scenario = "DRY";
      this.forecastLabel = "CLEAR SKIES";
      this.stormStartSec = 99999;
      this.stormPeakSec = 99999;
      this.stormEndSec = 99999;
      this.peakIntensity = 0;
    } else if (roll < 0.85) {
      // 30% passing shower at a random point in the race (50s..150s)
      this.scenario = "SHOWER";
      this.forecastLabel = "SHOWER POSSIBLE";
      this.stormStartSec = 50 + Math.random() * 100;
      this.stormPeakSec = this.stormStartSec + 28;
      this.stormEndSec = this.stormPeakSec + 36;
      this.peakIntensity = 0.65;
    } else {
      // 15% heavy monsoon downpour (35s..115s)
      this.scenario = "STORM";
      this.forecastLabel = "STORM WARNING";
      this.stormStartSec = 35 + Math.random() * 80;
      this.stormPeakSec = this.stormStartSec + 32;
      this.stormEndSec = this.stormPeakSec + 55;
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
      // Standing water builds quickly during rain
      this.trackWetness = Math.min(1, this.trackWetness + this.rainIntensity * 0.08 * dt);
    } else if (this.trackWetness > 0) {
      // Realistic post-rain after-effect: track stays wet & dries slowly over ~65 seconds!
      this.trackWetness = Math.max(0, this.trackWetness - 0.015 * dt);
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