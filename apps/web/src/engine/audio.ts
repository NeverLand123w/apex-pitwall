import type { SurfaceType } from "@apex/shared";

/**
 * Procedural Web Audio API sound engine (zero external audio files):
 * - Dual-oscillator RPM-pitched F1 engine synth
 * - Bandpass noise tyre squeal triggered by slip angle
 * - Low-frequency kerb rumble vibration
 * - Pneumatic wheel-gun chirp for pit-stop QTE hits
 */
export class RaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine synth nodes
  private oscMain: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Tyre squeal nodes
  private squealGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;

  // Kerb rumble nodes
  private kerbOsc: OscillatorNode | null = null;
  private kerbGain: GainNode | null = null;

  private muted = false;
  private initialized = false;

  /** Must be called after any user keypress or click (browser autoplay policy) */
  unlock(): void {
    if (typeof window === "undefined") return;

    if (!this.initialized) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.22;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Engine Synth (Sawtooth primary + Triangle harmonic -> Lowpass Filter)
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = "lowpass";
      engineFilter.frequency.value = 420;
      engineFilter.Q.value = 3.2;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.01;

      const oscMain = ctx.createOscillator();
      oscMain.type = "sawtooth";
      oscMain.frequency.value = 95;

      const oscSub = ctx.createOscillator();
      oscSub.type = "triangle";
      oscSub.frequency.value = 190;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.45;

      oscMain.connect(engineFilter);
      oscSub.connect(subGain);
      subGain.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      oscMain.start();
      oscSub.start();

      this.oscMain = oscMain;
      this.oscSub = oscSub;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;

      // 2. Tyre Squeal (Looping white noise -> High-Q Bandpass Filter)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const squealFilter = ctx.createBiquadFilter();
      squealFilter.type = "bandpass";
      squealFilter.frequency.value = 1350;
      squealFilter.Q.value = 9;

      const squealGain = ctx.createGain();
      squealGain.gain.value = 0;

      noise.connect(squealFilter);
      squealFilter.connect(squealGain);
      squealGain.connect(master);
      noise.start();

      this.squealFilter = squealFilter;
      this.squealGain = squealGain;

      // 3. Kerb Rumble (Low rhythmic buzz)
      const kerbOsc = ctx.createOscillator();
      kerbOsc.type = "square";
      kerbOsc.frequency.value = 46;

      const kerbFilter = ctx.createBiquadFilter();
      kerbFilter.type = "lowpass";
      kerbFilter.frequency.value = 140;

      const kerbGain = ctx.createGain();
      kerbGain.gain.value = 0;

      kerbOsc.connect(kerbFilter);
      kerbFilter.connect(kerbGain);
      kerbGain.connect(master);
      kerbOsc.start();

      this.kerbOsc = kerbOsc;
      this.kerbGain = kerbGain;

      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.22, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Called every frame to smoothly modulate engine pitch, squeal, and kerb rumble */
  update(params: {
    rpm: number;
    speed: number;
    throttle: boolean;
    ersActive: boolean;
    slipAngle: number;
    surface: SurfaceType;
    paused: boolean;
  }): void {
    if (!this.initialized || !this.ctx || !this.oscMain || !this.oscSub) return;

    const now = this.ctx.currentTime;
    if (params.paused) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
      this.squealGain?.gain.setTargetAtTime(0, now, 0.05);
      this.kerbGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // Map RPM (4200..13000) to high-revving formula pitch (85..310 Hz fundamental)
    const rpmNorm = Math.max(0, Math.min(1, (params.rpm - 4000) / 9000));
    const baseFreq = 85 + rpmNorm * 225 + (params.ersActive ? 28 : 0);

    this.oscMain.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.oscSub.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.03);

    const filterCutoff = 320 + rpmNorm * 1650 + (params.throttle ? 400 : 0);
    this.engineFilter?.frequency.setTargetAtTime(filterCutoff, now, 0.04);

    const engineVol = params.throttle ? 0.36 + rpmNorm * 0.22 : 0.16 + rpmNorm * 0.1;
    this.engineGain?.gain.setTargetAtTime(engineVol, now, 0.05);

    // Tyre squeal when sliding on asphalt/kerbs at speed
    const absSpeed = Math.abs(params.speed);
    const absSlip = Math.abs(params.slipAngle);
    const squealIntensity =
      params.surface !== "GRASS" && absSpeed > 130 && absSlip > 0.075
        ? Math.min(0.28, (absSlip - 0.075) * 1.6)
        : 0;
    this.squealGain?.gain.setTargetAtTime(squealIntensity, now, 0.04);
    this.squealFilter?.frequency.setTargetAtTime(1200 + rpmNorm * 450, now, 0.05);

    // Kerb rumble buzz when riding over corner kerbs
    const kerbVol = params.surface === "KERB" && absSpeed > 55 ? 0.35 : 0;
    this.kerbGain?.gain.setTargetAtTime(kerbVol, now, 0.03);
    this.kerbOsc?.frequency.setTargetAtTime(36 + (absSpeed / 520) * 32, now, 0.04);
  }

  /** Crisp pneumatic F1 wheel-gun impact sound (used in Pit-Stop QTE!) */
  playWheelGun(hit: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (hit) {
      // High-pitched pneumatic wrench zip: "bzzzz-t!"
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(1450, now + 0.09);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.18);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
    } else {
      // Missed wheel clunk
      osc.type = "triangle";
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.22);
      gain.gain.setValueAtTime(0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.24);
    }

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  /** Subtle dual-tone F1 cockpit warning chime */
  playWarningBeep(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(660, now + 0.09);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  /** Heavy low-end crunch + metallic thud when hitting a wall or another car */
  playCrashImpact(intensity = 0.7): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;

    const now = this.ctx.currentTime;
    const clamped = Math.max(0.2, Math.min(1, intensity));

    // Deep body thud
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(140 * clamped + 40, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.25);
    oscGain.gain.setValueAtTime(0.75 * clamped, now);
    oscGain.gain.exponentialRampToValueAtTime(0.01, now + 0.28);
    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);

    // Carbon-fiber crunch noise burst
    const len = Math.floor(this.ctx.sampleRate * 0.22);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 950;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.65 * clamped, now);
    nGain.gain.exponentialRampToValueAtTime(0.01, now + 0.22);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.initialized = false;
    }
  }
}