interface SpeedEnvelope {
  readonly minimumKt: number;
  readonly cruiseKt: number;
  readonly maximumKt: number;
}

interface AttitudeResponse {
  readonly rate: number;
  readonly acceleration: number;
  readonly ramp: number;
  readonly gain: number;
  readonly lag: number;
  readonly autopilot: number;
}

/** Assisted flying parameters. Angles are in degrees and time constants in seconds. */
export interface FixedWingProfile extends SpeedEnvelope {
  readonly model: 'fixed-wing';
  readonly fullFlaps: SpeedEnvelope;
  readonly speedResponse: number;
  readonly turbulence: number;
  readonly throttle: {
    readonly idle: number;
    readonly range: number;
    readonly trim?: number;
    readonly reference: 'clean' | 'flap-limited';
  };
  readonly rpm: {
    readonly initial: number;
    readonly base: number;
    readonly throttleGain: number;
    readonly climbGain: number;
    readonly speedGain: number;
    readonly minimum: number;
    readonly maximum: number;
  };
  readonly pitch:
    | { readonly curve: 'path'; readonly trimRad: number }
    | {
        readonly curve: 'assisted';
        readonly climbDeg: number;
        readonly descentDeg: number;
        readonly exponent: number;
      };
  readonly longitudinal: AttitudeResponse & {
    readonly noseUp: number;
    readonly noseDown: number;
  };
  readonly lateral: AttitudeResponse & {
    readonly bank: number;
    readonly pedal: number;
    /** Arcade turn coupling: speed above this cap no longer widens the turn. */
    readonly turnSpeedCapMps: number;
  };
}

export type FlightProfile = FixedWingProfile;

export const LIGHT_CRUISE = {
  model: 'fixed-wing',
  minimumKt: 165,
  cruiseKt: 213,
  maximumKt: 240,
  fullFlaps: { minimumKt: 143, cruiseKt: 181, maximumKt: 202 },
  speedResponse: 0.95,
  turbulence: 1,
  throttle: { idle: 0.32, range: 0.64, reference: 'clean' },
  rpm: {
    initial: 2500,
    base: 1980,
    throttleGain: 540,
    climbGain: 1050,
    speedGain: 0.35,
    minimum: 1820,
    maximum: 2700,
  },
  pitch: { curve: 'assisted', climbDeg: 8.5, descentDeg: 6.2, exponent: 0.55 },
  longitudinal: {
    noseUp: 27,
    noseDown: 35,
    rate: 22,
    acceleration: 76,
    ramp: 0.48,
    gain: 3.4,
    lag: 0.075,
    autopilot: 9,
  },
  lateral: {
    bank: 48,
    rate: 42,
    acceleration: 160,
    ramp: 0.28,
    gain: 4.2,
    lag: 0.045,
    pedal: 3.5,
    autopilot: 10,
    turnSpeedCapMps: 105,
  },
} as const satisfies FlightProfile;

export const HEAVY_CRUISE = {
  model: 'fixed-wing',
  minimumKt: 295,
  cruiseKt: 488,
  maximumKt: 522,
  fullFlaps: { minimumKt: 235, cruiseKt: 295, maximumKt: 310 },
  speedResponse: 0.083,
  turbulence: 0.48,
  throttle: { idle: 0.24, range: 0.76, trim: 0.886, reference: 'flap-limited' },
  rpm: {
    initial: 2500,
    base: 708,
    throttleGain: 1810,
    climbGain: 0,
    speedGain: 0,
    minimum: 708,
    maximum: 2518,
  },
  pitch: { curve: 'path', trimRad: 0.024 },
  longitudinal: {
    noseUp: 16,
    noseDown: 30,
    rate: 8,
    acceleration: 24,
    ramp: 0.72,
    gain: 2.3,
    lag: 0.11,
    autopilot: 5,
  },
  lateral: {
    bank: 38,
    rate: 26,
    acceleration: 90,
    ramp: 0.34,
    gain: 3.6,
    lag: 0.055,
    pedal: 2,
    autopilot: 7,
    turnSpeedCapMps: 190,
  },
} as const satisfies FlightProfile;

export const SUPER_HEAVY_CRUISE = {
  ...HEAVY_CRUISE,
  minimumKt: 203,
  cruiseKt: 432,
  maximumKt: 459,
  fullFlaps: { minimumKt: 143, cruiseKt: 173, maximumKt: 205 },
  speedResponse: 0.072,
  turbulence: 0.39,
  throttle: { ...HEAVY_CRUISE.throttle, trim: 0.904 },
  pitch: { curve: 'path', trimRad: 0.029 },
  longitudinal: {
    ...HEAVY_CRUISE.longitudinal,
    rate: 6.4,
    acceleration: 16,
    noseUp: 14,
    ramp: 0.89,
  },
  lateral: { ...HEAVY_CRUISE.lateral, bank: 34, rate: 21, acceleration: 70, ramp: 0.42, turnSpeedCapMps: 205 },
} as const satisfies FlightProfile;

export const TRANSPORT_CRUISE = {
  ...HEAVY_CRUISE,
  minimumKt: 185,
  cruiseKt: 450,
  maximumKt: 490,
  fullFlaps: { minimumKt: 125, cruiseKt: 175, maximumKt: 212 },
  speedResponse: 0.119,
  turbulence: 0.57,
  throttle: { ...HEAVY_CRUISE.throttle, trim: 0.868 },
  longitudinal: { ...HEAVY_CRUISE.longitudinal, rate: 10.5, acceleration: 29, noseUp: 18 },
  lateral: { ...HEAVY_CRUISE.lateral, bank: 42, rate: 30, acceleration: 105, ramp: 0.3, turnSpeedCapMps: 180 },
} as const satisfies FlightProfile;


/** Mirage 2000: high-thrust delta-wing fighter with a supersonic cruise envelope. */
export const SUPERSONIC_CRUISE = {
  ...HEAVY_CRUISE,
  minimumKt: 245,
  cruiseKt: 520,
  maximumKt: 1_250,
  fullFlaps: { minimumKt: 170, cruiseKt: 230, maximumKt: 285 },
  speedResponse: 0.34,
  turbulence: 0.28,
  throttle: { idle: 0.24, range: 0.76, trim: 0.5, reference: 'flap-limited' },
  rpm: {
    initial: 6_800,
    base: 4_800,
    throttleGain: 4_100,
    climbGain: 0,
    speedGain: 0,
    minimum: 4_800,
    maximum: 10_000,
  },
  pitch: { curve: 'path', trimRad: 0.018 },
  longitudinal: {
    ...HEAVY_CRUISE.longitudinal,
    noseUp: 28,
    noseDown: 32,
    rate: 17,
    acceleration: 48,
    ramp: 0.52,
    gain: 3.1,
    lag: 0.065,
    autopilot: 7,
  },
  lateral: {
    ...HEAVY_CRUISE.lateral,
    bank: 68,
    rate: 55,
    acceleration: 190,
    ramp: 0.22,
    gain: 4.8,
    lag: 0.038,
    pedal: 4,
    autopilot: 10,
    turnSpeedCapMps: 150,
  },
} as const satisfies FlightProfile;
