import type { GeraTramModelId } from '../vehicles/tramCatalog';

export interface TramSoundFrameInput {
  /** Current tram speed in m/s */
  readonly speedMps: number;
  /** Instantaneous signed longitudinal acceleration in m/s² (+ accelerating, - braking) */
  readonly accelMps2: number;
  /** Absolute yaw rate in rad/s (triggers subtle flange squeal on tight curves) */
  readonly yawRateRadPerSec: number;
  /** Current tram rolling stock model (modern IGBT vs classic Tatra chopper) */
  readonly modelId: GeraTramModelId;
  /** True when the emergency magnetic track brake is engaged */
  readonly emergencyBrakeActive: boolean;
  /** True when doors are currently open / opening / closing */
  readonly doorsNotClosed: boolean;
  /** True when the player is in Driver Mode (slightly fuller cab presence) */
  readonly isDriverMode: boolean;
  /** Effective simulation time multiplier (0 when paused) */
  readonly simSpeedMultiplier: number;
  /** Distance traveled since last audio frame in meters (for rail joint clacks) */
  readonly distanceDeltaMeters: number;
}

export interface ComputedTramSoundParams {
  /** Overall active audio gain (0 when paused/muted) */
  readonly masterActive: boolean;
  /** Traction motor / IGBT inverter primary frequency (Hz) */
  readonly motorFreqHz: number;
  /** Traction inverter secondary harmonic frequency (Hz) */
  readonly motorHarmonicHz: number;
  /** Traction inverter audible gain (0..0.18) */
  readonly motorGain: number;
  /** Low-pass filter cutoff for traction timbre (Hz) */
  readonly motorFilterHz: number;
  /** Steel-wheel rolling bogie rumble gain (0..0.22) */
  readonly railRumbleGain: number;
  /** Rolling bogie bandpass center frequency (Hz) */
  readonly railRumbleFreqHz: number;
  /** Higher steel-rail rolling hiss gain (0..0.08) */
  readonly railHissGain: number;
  /** Tight-curve wheel flange squeal gain (0..0.06) */
  readonly flangeSquealGain: number;
  /** Flange squeal pitch (Hz) */
  readonly flangeSquealFreqHz: number;
  /** Idle auxiliary inverter / HVAC low hum gain (0..0.03) */
  readonly idleHumGain: number;
  /** Regenerative electric brake whine accent (0..1) */
  readonly regenBrakeFactor: number;
  /** Emergency magnetic track brake scrape gain (0..0.24) */
  readonly emergencyScrapeGain: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Pure, deterministic acoustics synthesizer parameter mapper for European/German trams:
 * - Modern IGBT trams (Stadler TINA, Alstom NGT8G): characteristic musical stepped PWM whine
 *   during acceleration and descending regenerative braking.
 * - Classic Tatra trams (KTNF8, KT4DMC): lower resonant DC thyristor chopper growl & hum.
 * - Speed-proportional steel-on-steel bogie rumble, rail sheen, and tight-curve flange squeal.
 */
export function computeTramSoundParams(input: TramSoundFrameInput): ComputedTramSoundParams {
  if (input.simSpeedMultiplier <= 0.001) {
    return {
      masterActive: false,
      motorFreqHz: 120,
      motorHarmonicHz: 240,
      motorGain: 0,
      motorFilterHz: 600,
      railRumbleGain: 0,
      railRumbleFreqHz: 85,
      railHissGain: 0,
      flangeSquealGain: 0,
      flangeSquealFreqHz: 2650,
      idleHumGain: 0,
      regenBrakeFactor: 0,
      emergencyScrapeGain: 0,
    };
  }

  const speed = Math.max(0, input.speedMps);
  const speedNorm = clamp(speed / 15.0, 0, 1.15);
  const isTatra =
    input.modelId === 'tatra_ktnf8' ||
    input.modelId === 'tatra_kt4d_double' ||
    input.modelId === 'gotha_tw16' ||
    input.modelId === 'gera_tw12' ||
    input.modelId === 'gera_tw29';
  const presence = input.isDriverMode ? 1.18 : 0.88;

  // Traction effort (accelerating) vs regenerative electric braking (decelerating)
  const accelEffort = clamp((input.accelMps2 - 0.08) / 1.15, 0, 1);
  const brakeEffort = clamp((-input.accelMps2 - 0.12) / 1.35, 0, 1);
  const motorDrive = Math.max(accelEffort, brakeEffort * 0.88);
  const movingFade = clamp((speed - 0.08) / 0.9, 0, 1);

  // Characteristic tram traction inverter pitch curve
  let motorFreqHz: number;
  let motorHarmonicHz: number;
  let motorFilterHz: number;

  if (isTatra) {
    // Classic ČKD Tatra thyristor / DC motor pitch sweep: deeper warm growl
    motorFreqHz = 98 + speed * 34 + accelEffort * 26;
    motorHarmonicHz = motorFreqHz * 2.01;
    motorFilterHz = 420 + speed * 85 + motorDrive * 380;
  } else {
    // Modern German IGBT tram (NGT8G / Stadler TINA): smooth sweep with iconic PWM gear-step shift
    const pwmStep = speed < 3.2 ? 0 : speed < 7.2 ? 55 : 105;
    motorFreqHz = 148 + speed * 52 + pwmStep - brakeEffort * 18;
    // Slight musical fifth/octave upper inverter sideband
    motorHarmonicHz = motorFreqHz * (speed < 5.5 ? 1.5 : 2.0);
    motorFilterHz = 650 + speed * 145 + motorDrive * 620;
  }

  // Motor is loudest when actively accelerating or regen-braking, soft coasting hum at steady speed
  const coastHum = speed > 0.4 ? 0.24 : 0;
  const motorGain =
    movingFade * (coastHum + motorDrive * 0.76) * (isTatra ? 0.105 : 0.088) * presence;

  // Steel-wheel-on-steel-rail bogie rumble & high-frequency rail sheen
  const railRumbleGain = clamp(Math.pow(speedNorm, 0.85) * 0.19 * presence, 0, 0.22);
  const railRumbleFreqHz = 72 + speed * 7.8;
  const railHissGain = clamp(Math.pow(speedNorm, 1.35) * 0.068 * presence, 0, 0.08);

  // Tight-curve steel flange squeal (only when turning sharply above ~2.5 m/s)
  const curveIntensity = clamp((Math.abs(input.yawRateRadPerSec) - 0.16) / 0.45, 0, 1);
  const squealSpeedGate = clamp((speed - 2.2) / 3.5, 0, 1);
  const flangeSquealGain = curveIntensity * squealSpeedGate * 0.048 * presence;
  const flangeSquealFreqHz = 2480 + clamp(speed * 35, 0, 480);

  // Subtle energized auxiliary converter / cab HVAC hum at standstill & low speed
  const idleHumGain = (input.isDriverMode ? 0.022 : 0.011) * (1 - clamp(speedNorm * 0.5, 0, 0.5));

  // Heavy magnetic track brake rail scrape when emergency brake is active while moving
  const emergencyScrapeGain =
    input.emergencyBrakeActive && speed > 0.25
      ? clamp((speed / 8.0) * 0.22 * presence, 0.05, 0.24)
      : 0;

  return {
    masterActive: true,
    motorFreqHz,
    motorHarmonicHz,
    motorGain,
    motorFilterHz,
    railRumbleGain,
    railRumbleFreqHz,
    railHissGain,
    flangeSquealGain,
    flangeSquealFreqHz,
    idleHumGain,
    regenBrakeFactor: brakeEffort * movingFade,
    emergencyScrapeGain,
  };
}

/**
 * Full Web Audio procedural tram sound engine for Gera Tram Simulator:
 * 1. Authentic brass European streetcar bell (metallic striker impact + inharmonic shell partials + rapid clapper cadence)
 * 2. Continuous real-time traction inverter / Tatra chopper whine (acceleration + regenerative braking)
 * 3. Steel-on-steel bogie rolling rumble, periodic twin-axle rail-joint clack-clack, and tight-curve flange squeal
 * 4. Pneumatic holding-brake stop hiss & emergency magnetic track brake clank/scrape
 * 5. Realistic door opening (latch + electric sliding motor + end-stop) and door closing (German 3-beep Warnton + motor + seal)
 * 6. Cab switch / master controller notch tactile clicks
 *
 * Zero external audio files required; lazily unlocks on first user gesture and respects mute & pause.
 */
export class TramSoundEngine {
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous loop nodes (created once when unlocked)
  private loopInitialized = false;
  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;
  private motorGainNode: GainNode | null = null;

  private idleOsc: OscillatorNode | null = null;
  private idleGainNode: GainNode | null = null;

  private railRumbleFilter: BiquadFilterNode | null = null;
  private railRumbleGainNode: GainNode | null = null;
  private railHissGainNode: GainNode | null = null;

  private flangeOsc: OscillatorNode | null = null;
  private flangeFilter: BiquadFilterNode | null = null;
  private flangeGainNode: GainNode | null = null;

  private emergencyGainNode: GainNode | null = null;

  private enabled = true;
  private unlockedByGesture = false;
  private currentModelId: GeraTramModelId = 'ngt8g';
  private railJointAccumMeters = 0;
  private wasMovingForBrakeHiss = false;
  private wasEmergencyActive = false;

  public constructor() {
    if (typeof window !== 'undefined') {
      const unlock = (): void => {
        this.unlockedByGesture = true;
        if (this.enabled) {
          this.ensureContextAndLoops();
        }
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      };
      window.addEventListener('pointerdown', unlock, { passive: true });
      window.addEventListener('keydown', unlock, { passive: true });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      this.masterGain.gain.setTargetAtTime(enabled ? 0.88 : 0.0, now, 0.04);
    }
    if (enabled && this.unlockedByGesture) {
      this.ensureContextAndLoops();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Realistic European streetcar brass warning bell (Straßenbahnglocke):
   * Sharp steel clapper impact transient + true inharmonic brass dome modal partials
   * with slight acoustic beating and rapid double-strike cadence ("DING-DING!").
   */
  public ring(modelId: GeraTramModelId = this.currentModelId): void {
    this.unlockedByGesture = true;
    if (!this.enabled) return;
    const ctx = this.ensureContextAndLoops();
    if (!ctx || !this.masterGain) return;

    const isTatra =
      modelId === 'tatra_ktnf8' ||
      modelId === 'tatra_kt4d_double' ||
      modelId === 'gotha_tw16' ||
      modelId === 'gera_tw12' ||
      modelId === 'gera_tw29';
    const baseFreq = isTatra ? 588 : 642;
    const cadenceSec = isTatra ? 0.135 : 0.118;
    const now = ctx.currentTime + 0.004;

    // Double-strike authentic streetcar clapper cadence (second strike slightly brighter & trailing ring)
    this.triggerRealisticBrassBellStrike(ctx, now, baseFreq, 0.34, 0.72);
    this.triggerRealisticBrassBellStrike(ctx, now + cadenceSec, baseFreq * 1.003, 0.38, 1.35);
  }

  /**
   * Plays realistic tram door opening sequence:
   * pneumatic unlock latch -> smooth electric plug-sliding door motor whir -> soft end-stop.
   */
  public playDoorOpen(): void {
    this.unlockedByGesture = true;
    if (!this.enabled) return;
    const ctx = this.ensureContextAndLoops();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime + 0.004;
    // 1. Soft pneumatic/electric release latch clack + brief air puff
    this.triggerShortNoiseBurst(ctx, now, 0.045, 1650, 2.2, 0.14);
    this.triggerShortNoiseBurst(ctx, now + 0.025, 0.16, 3200, 1.4, 0.065);

    // 2. Electric sliding door motor & track slide (0.06s .. 1.02s)
    const motor = ctx.createOscillator();
    const motorGain = ctx.createGain();
    const motorFilter = ctx.createBiquadFilter();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(215, now + 0.06);
    motor.frequency.exponentialRampToValueAtTime(340, now + 0.25);
    motor.frequency.setValueAtTime(335, now + 0.82);
    motor.frequency.exponentialRampToValueAtTime(190, now + 1.05);

    motorFilter.type = 'bandpass';
    motorFilter.frequency.setValueAtTime(760, now + 0.06);
    motorFilter.Q.setValueAtTime(2.6, now + 0.06);

    motorGain.gain.setValueAtTime(0.0001, now + 0.06);
    motorGain.gain.linearRampToValueAtTime(0.055, now + 0.14);
    motorGain.gain.setValueAtTime(0.05, now + 0.84);
    motorGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.08);

    motor.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(this.masterGain);
    motor.start(now + 0.06);
    motor.stop(now + 1.12);

    // Subtle sliding track friction whisper
    this.triggerShortNoiseBurst(ctx, now + 0.08, 0.92, 1150, 1.8, 0.032);
    // 3. Soft mechanical rubber end-stop thud
    this.triggerLowThud(ctx, now + 1.02, 115, 0.075, 0.09);
  }

  /**
   * Plays realistic German tram door closing sequence:
   * 3-pulse Warnton (warning chime beeps) -> electric closing motor slide -> pneumatic rubber seal thump & hiss.
   */
  public playDoorClose(): void {
    this.unlockedByGesture = true;
    if (!this.enabled) return;
    const ctx = this.ensureContextAndLoops();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime + 0.004;

    // 1. Authentic German tram door-closing warning tones (3 crisp rhythmic pulses)
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.19;
      this.playWarmBeep(ctx, 1046.5, t, 0.105, 0.062);
      this.playWarmBeep(ctx, 1567.98, t, 0.085, 0.018);
    }

    // 2. Electric door closing motor (0.42s .. 1.32s)
    const motor = ctx.createOscillator();
    const motorGain = ctx.createGain();
    const motorFilter = ctx.createBiquadFilter();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(310, now + 0.42);
    motor.frequency.exponentialRampToValueAtTime(245, now + 1.24);
    motor.frequency.exponentialRampToValueAtTime(160, now + 1.36);

    motorFilter.type = 'bandpass';
    motorFilter.frequency.setValueAtTime(680, now + 0.42);
    motorFilter.Q.setValueAtTime(2.5, now + 0.42);

    motorGain.gain.setValueAtTime(0.0001, now + 0.42);
    motorGain.gain.linearRampToValueAtTime(0.052, now + 0.5);
    motorGain.gain.setValueAtTime(0.048, now + 1.18);
    motorGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.36);

    motor.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(this.masterGain);
    motor.start(now + 0.42);
    motor.stop(now + 1.4);

    // 3. Heavy rubber seal lock thump + short air lock hiss
    this.triggerLowThud(ctx, now + 1.32, 92, 0.115, 0.12);
    this.triggerShortNoiseBurst(ctx, now + 1.34, 0.14, 2400, 1.5, 0.045);
  }

  /** Backward-compatible door chime trigger */
  public playDoorChime(): void {
    this.playDoorOpen();
  }

  /** Crisp mechanical cab switch / master controller notch detent click */
  public playCabSwitchClick(heavy = false): void {
    this.unlockedByGesture = true;
    if (!this.enabled) return;
    const ctx = this.ensureContextAndLoops();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime + 0.002;
    this.triggerShortNoiseBurst(ctx, now, heavy ? 0.032 : 0.018, heavy ? 1400 : 2600, 3.0, heavy ? 0.11 : 0.055);
    if (heavy) {
      this.triggerLowThud(ctx, now, 130, 0.08, 0.07);
    }
  }

  /**
   * Realistic metallic coupler bump / tram collision impact sound scaled by impact speed.
   */
  public playCollisionImpact(impactSpeedMps: number): void {
    this.unlockedByGesture = true;
    if (!this.enabled) return;
    const ctx = this.ensureContextAndLoops();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime + 0.003;
    const intensity = clamp(impactSpeedMps / 8.0, 0.28, 1.0);

    // Heavy structural steel thud + coupler metallic clank
    this.triggerLowThud(ctx, now, 88, 0.34 * intensity, 0.28);
    this.triggerShortNoiseBurst(ctx, now, 0.12 + intensity * 0.24, 920, 1.4, 0.32 * intensity);
    this.triggerShortNoiseBurst(ctx, now + 0.015, 0.18 + intensity * 0.26, 2350, 2.2, 0.24 * intensity);
    // Secondary chassis recoil clunk
    if (intensity > 0.45) {
      this.triggerLowThud(ctx, now + 0.11, 64, 0.22 * intensity, 0.22);
    }
  }

  /**
   * Updates all continuous real-time tram sound layers (traction motor, regen braking,
   * steel rail rumble, periodic bogie rail-joint clack-clack, curve flange squeal,
   * stop pneumatic holding-brake hiss, and emergency magnetic track brake clank).
   */
  public updateContinuous(input: TramSoundFrameInput): void {
    this.currentModelId = input.modelId;

    if (!this.enabled || !this.unlockedByGesture || !this.audioCtx || !this.loopInitialized) {
      return;
    }

    if (this.audioCtx.state === 'suspended') {
      return;
    }

    const now = this.audioCtx.currentTime;
    const params = computeTramSoundParams(input);

    // Smoothly adjust oscillator waveforms for Tatra vs Modern IGBT trams
    const isTatra =
    input.modelId === 'tatra_ktnf8' ||
    input.modelId === 'tatra_kt4d_double' ||
    input.modelId === 'gotha_tw16' ||
    input.modelId === 'gera_tw12' ||
    input.modelId === 'gera_tw29';
    if (this.motorOsc1 && this.motorOsc2) {
      const targetType: OscillatorType = isTatra ? 'sawtooth' : 'triangle';
      if (this.motorOsc1.type !== targetType) {
        this.motorOsc1.type = targetType;
      }
      this.motorOsc1.frequency.setTargetAtTime(params.motorFreqHz, now, 0.05);
      this.motorOsc2.frequency.setTargetAtTime(params.motorHarmonicHz, now, 0.05);
    }
    this.motorFilter?.frequency.setTargetAtTime(params.motorFilterHz, now, 0.06);
    this.motorGainNode?.gain.setTargetAtTime(params.motorGain, now, 0.07);

    this.idleGainNode?.gain.setTargetAtTime(params.idleHumGain, now, 0.12);

    this.railRumbleFilter?.frequency.setTargetAtTime(params.railRumbleFreqHz, now, 0.08);
    this.railRumbleGainNode?.gain.setTargetAtTime(params.railRumbleGain, now, 0.08);
    this.railHissGainNode?.gain.setTargetAtTime(params.railHissGain, now, 0.08);

    this.flangeOsc?.frequency.setTargetAtTime(params.flangeSquealFreqHz, now, 0.06);
    this.flangeFilter?.frequency.setTargetAtTime(params.flangeSquealFreqHz, now, 0.06);
    this.flangeGainNode?.gain.setTargetAtTime(params.flangeSquealGain, now, 0.09);

    this.emergencyGainNode?.gain.setTargetAtTime(params.emergencyScrapeGain, now, 0.04);

    if (!params.masterActive) {
      return;
    }

    // Emergency magnetic track brake engagement heavy steel CLANK onto the rails!
    if (input.emergencyBrakeActive && !this.wasEmergencyActive && input.speedMps > 0.3) {
      this.triggerLowThud(this.audioCtx, now, 78, 0.24, 0.16);
      this.triggerShortNoiseBurst(this.audioCtx, now, 0.07, 1950, 2.5, 0.2);
    }
    this.wasEmergencyActive = input.emergencyBrakeActive;

    // Pneumatic spring-brake / air-release hiss when coming to a halt
    if (input.speedMps > 1.2) {
      this.wasMovingForBrakeHiss = true;
    } else if (this.wasMovingForBrakeHiss && input.speedMps < 0.18) {
      this.wasMovingForBrakeHiss = false;
      // Crisp holding-brake grab + short pneumatic exhaust sigh
      this.triggerLowThud(this.audioCtx, now, 95, 0.085, 0.09);
      this.triggerShortNoiseBurst(this.audioCtx, now + 0.04, 0.28, 2850, 1.2, 0.065);
    }

    // Periodic steel rail-joint / switch-frog twin-axle "clack-clack" every ~18.5 m
    if (input.speedMps > 1.4 && input.distanceDeltaMeters > 0) {
      this.railJointAccumMeters += input.distanceDeltaMeters;
      const jointSpacingMeters = 18.5;
      if (this.railJointAccumMeters >= jointSpacingMeters) {
        this.railJointAccumMeters %= jointSpacingMeters;
        const clackVol = clamp((input.speedMps / 14.0) * 0.12, 0.025, 0.12) * (input.isDriverMode ? 1.15 : 0.85);
        const axleDelay = clamp(1.85 / Math.max(1.8, input.speedMps), 0.08, 0.42);
        this.triggerRailClack(this.audioCtx, now + 0.004, clackVol);
        this.triggerRailClack(this.audioCtx, now + 0.004 + axleDelay, clackVol * 0.84);
      }
    }
  }

  public dispose(): void {
    this.loopInitialized = false;
    try {
      this.motorOsc1?.stop();
      this.motorOsc2?.stop();
      this.idleOsc?.stop();
      this.flangeOsc?.stop();
    } catch {
      // ignore already stopped
    }
    this.motorOsc1 = null;
    this.motorOsc2 = null;
    this.idleOsc = null;
    this.flangeOsc = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
  }

  private ensureContextAndLoops(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return null;

    if (!this.audioCtx) {
      this.audioCtx = new AudioCtxCtor();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }

    if (!this.loopInitialized && this.audioCtx) {
      this.initAudioGraph(this.audioCtx);
    }

    return this.audioCtx;
  }

  private initAudioGraph(ctx: AudioContext): void {
    this.loopInitialized = true;

    const master = ctx.createGain();
    master.gain.setValueAtTime(this.enabled ? 0.88 : 0.0, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;

    // Generate 2-second pink-ish noise buffer once for rolling rumble, brakes, doors & clapper transient
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 2;
    const buf = ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = clamp((b0 + b1 + b2 + white * 0.18) * 1.4, -1, 1);
    }
    this.noiseBuffer = buf;

    // 1. Traction Motor / Inverter continuous dual-oscillator layer
    const motorOsc1 = ctx.createOscillator();
    const motorOsc2 = ctx.createOscillator();
    const motorSubGain = ctx.createGain();
    const motorFilter = ctx.createBiquadFilter();
    const motorGain = ctx.createGain();

    motorOsc1.type = 'triangle';
    motorOsc2.type = 'sine';
    motorOsc1.frequency.setValueAtTime(148, ctx.currentTime);
    motorOsc2.frequency.setValueAtTime(222, ctx.currentTime);
    motorSubGain.gain.setValueAtTime(0.42, ctx.currentTime);

    motorFilter.type = 'lowpass';
    motorFilter.frequency.setValueAtTime(700, ctx.currentTime);
    motorFilter.Q.setValueAtTime(2.8, ctx.currentTime);

    motorGain.gain.setValueAtTime(0.0, ctx.currentTime);

    motorOsc1.connect(motorFilter);
    motorOsc2.connect(motorSubGain);
    motorSubGain.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(master);

    motorOsc1.start();
    motorOsc2.start();
    this.motorOsc1 = motorOsc1;
    this.motorOsc2 = motorOsc2;
    this.motorFilter = motorFilter;
    this.motorGainNode = motorGain;

    // 2. Idle Auxiliary Converter / HVAC low hum (100 Hz European 50 Hz mains second harmonic)
    const idleOsc = ctx.createOscillator();
    const idleFilter = ctx.createBiquadFilter();
    const idleGain = ctx.createGain();
    idleOsc.type = 'sawtooth';
    idleOsc.frequency.setValueAtTime(100, ctx.currentTime);
    idleFilter.type = 'lowpass';
    idleFilter.frequency.setValueAtTime(210, ctx.currentTime);
    idleGain.gain.setValueAtTime(0.0, ctx.currentTime);

    idleOsc.connect(idleFilter);
    idleFilter.connect(idleGain);
    idleGain.connect(master);
    idleOsc.start();
    this.idleOsc = idleOsc;
    this.idleGainNode = idleGain;

    // 3. Continuous looping noise source driving bogie rumble, rail sheen & emergency brake scrape
    const noiseLoop = ctx.createBufferSource();
    noiseLoop.buffer = buf;
    noiseLoop.loop = true;

    const railRumbleFilter = ctx.createBiquadFilter();
    railRumbleFilter.type = 'bandpass';
    railRumbleFilter.frequency.setValueAtTime(90, ctx.currentTime);
    railRumbleFilter.Q.setValueAtTime(1.15, ctx.currentTime);
    const railRumbleGain = ctx.createGain();
    railRumbleGain.gain.setValueAtTime(0.0, ctx.currentTime);

    const railHissFilter = ctx.createBiquadFilter();
    railHissFilter.type = 'bandpass';
    railHissFilter.frequency.setValueAtTime(920, ctx.currentTime);
    railHissFilter.Q.setValueAtTime(0.9, ctx.currentTime);
    const railHissGain = ctx.createGain();
    railHissGain.gain.setValueAtTime(0.0, ctx.currentTime);

    const emergencyFilter = ctx.createBiquadFilter();
    emergencyFilter.type = 'bandpass';
    emergencyFilter.frequency.setValueAtTime(1350, ctx.currentTime);
    emergencyFilter.Q.setValueAtTime(3.2, ctx.currentTime);
    const emergencyGain = ctx.createGain();
    emergencyGain.gain.setValueAtTime(0.0, ctx.currentTime);

    noiseLoop.connect(railRumbleFilter);
    railRumbleFilter.connect(railRumbleGain);
    railRumbleGain.connect(master);

    noiseLoop.connect(railHissFilter);
    railHissFilter.connect(railHissGain);
    railHissGain.connect(master);

    noiseLoop.connect(emergencyFilter);
    emergencyFilter.connect(emergencyGain);
    emergencyGain.connect(master);

    noiseLoop.start();
    this.railRumbleFilter = railRumbleFilter;
    this.railRumbleGainNode = railRumbleGain;
    this.railHissGainNode = railHissGain;
    this.emergencyGainNode = emergencyGain;

    // 4. Subtle steel wheel flange squeal on tight curves
    const flangeOsc = ctx.createOscillator();
    const flangeFilter = ctx.createBiquadFilter();
    const flangeGain = ctx.createGain();
    flangeOsc.type = 'sawtooth';
    flangeOsc.frequency.setValueAtTime(2650, ctx.currentTime);
    flangeFilter.type = 'bandpass';
    flangeFilter.frequency.setValueAtTime(2650, ctx.currentTime);
    flangeFilter.Q.setValueAtTime(14.0, ctx.currentTime);
    flangeGain.gain.setValueAtTime(0.0, ctx.currentTime);

    flangeOsc.connect(flangeFilter);
    flangeFilter.connect(flangeGain);
    flangeGain.connect(master);
    flangeOsc.start();
    this.flangeOsc = flangeOsc;
    this.flangeFilter = flangeFilter;
    this.flangeGainNode = flangeGain;
  }

  /**
   * Physically modeled brass tram dome bell strike:
   * - Steel clapper impact click (bandpassed noise burst ~3.8 kHz, 14 ms)
   * - True inharmonic circular-dome modal series (1.0, 2.02, 2.76, 4.07, 5.43, 6.81)
   * - Paired slightly detuned beating modes (±2.8 Hz) for authentic brass shimmer
   * - Warm street-cabinet resonance filter so it sounds like real metal, never a pure sine beep
   */
  private triggerRealisticBrassBellStrike(
    ctx: AudioContext,
    startTime: number,
    fundamentalHz: number,
    volume: number,
    ringDurationSec: number,
  ): void {
    if (!this.masterGain) return;

    // Warm resonant bus for the bell body
    const bellBus = ctx.createBiquadFilter();
    bellBus.type = 'peaking';
    bellBus.frequency.setValueAtTime(fundamentalHz * 2.1, startTime);
    bellBus.Q.setValueAtTime(1.4, startTime);
    bellBus.gain.setValueAtTime(3.5, startTime);
    bellBus.connect(this.masterGain);

    // 1. Metallic steel-on-brass striker impact click
    this.triggerShortNoiseBurst(ctx, startTime, 0.016, 3900, 2.4, volume * 0.65);
    this.triggerShortNoiseBurst(ctx, startTime, 0.03, 1850, 3.2, volume * 0.4);

    // 2. Inharmonic brass shell modal partials with realistic amplitude & decay scaling
    const modes: ReadonlyArray<{ ratio: number; gain: number; decayMul: number; detuneHz: number }> = [
      { ratio: 1.0, gain: 0.42, decayMul: 1.0, detuneHz: 0 },
      { ratio: 1.0, gain: 0.22, decayMul: 0.92, detuneHz: 3.1 }, // Brass shell shimmer beat!
      { ratio: 2.018, gain: 0.34, decayMul: 0.72, detuneHz: 0 },
      { ratio: 2.756, gain: 0.28, decayMul: 0.56, detuneHz: -2.4 }, // Classic tram gong minor-third overtone
      { ratio: 4.072, gain: 0.22, decayMul: 0.34, detuneHz: 0 },
      { ratio: 5.434, gain: 0.14, decayMul: 0.21, detuneHz: 4.2 },
      { ratio: 6.81, gain: 0.09, decayMul: 0.13, detuneHz: 0 },
    ];

    for (const m of modes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const decay = Math.max(0.08, ringDurationSec * m.decayMul);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fundamentalHz * m.ratio + m.detuneHz, startTime);
      // Tiny pitch drop right after strike impact (real metal bell transient!)
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, fundamentalHz * m.ratio + m.detuneHz - 2.2),
        startTime + 0.045,
      );

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(volume * m.gain, startTime + 0.0025);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

      osc.connect(gain);
      gain.connect(bellBus);
      osc.start(startTime);
      osc.stop(startTime + decay + 0.025);
    }
  }

  private triggerRailClack(ctx: AudioContext, startTime: number, volume: number): void {
    this.triggerLowThud(ctx, startTime, 125, volume * 0.95, 0.055);
    this.triggerShortNoiseBurst(ctx, startTime, 0.032, 820, 2.2, volume * 0.75);
  }

  private triggerLowThud(
    ctx: AudioContext,
    startTime: number,
    startFreqHz: number,
    volume: number,
    durationSec: number,
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreqHz, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(32, startFreqHz * 0.42), startTime + durationSec);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }

  private triggerShortNoiseBurst(
    ctx: AudioContext,
    startTime: number,
    durationSec: number,
    centerFreqHz: number,
    q: number,
    volume: number,
  ): void {
    if (!this.masterGain || !this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreqHz, startTime);
    filter.Q.setValueAtTime(q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + Math.min(0.012, durationSec * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(startTime, Math.random() * 1.2, durationSec + 0.03);
  }

  private playWarmBeep(
    ctx: AudioContext,
    freqHz: number,
    startTime: number,
    durationSec: number,
    volume: number,
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
    gain.gain.setValueAtTime(volume * 0.92, startTime + Math.max(0.01, durationSec - 0.02));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.02);
  }
}
