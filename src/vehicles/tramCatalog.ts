import type { TramVehicleSpec } from './tramKinematics';

export type GeraTramModelId =
  | 'stadler_tina'
  | 'ngt8g'
  | 'tatra_ktnf8'
  | 'tatra_kt4d_double'
  | 'gotha_tw16'
  | 'gera_tw12'
  | 'gera_tw29';

export type TramModuleAssetKey =
  | 'tina_end'
  | 'tina_mid'
  | 'tina_panto'
  | 'ngt8g_end'
  | 'ngt8g_center'
  | 'tatra_end'
  | 'tatra_rear'
  | 'tatra_lowmid'
  | 'gotha_tw16'
  | 'gotha_bw'
  | 'tw12'
  | 'tw29'
  | 'bellows'
  | 'coupler';

export const TRAM_MODULE_GLB_URLS: Record<TramModuleAssetKey, string> = {
  tina_end: './assets/trams/gera_tina_end.glb',
  tina_mid: './assets/trams/gera_tina_mid.glb',
  tina_panto: './assets/trams/gera_tina_panto.glb',
  ngt8g_end: './assets/trams/gera_ngt8g_end.glb',
  ngt8g_center: './assets/trams/gera_ngt8g_center.glb',
  tatra_end: './assets/trams/gera_tatra_end.glb',
  tatra_rear: './assets/trams/gera_tatra_rear.glb',
  tatra_lowmid: './assets/trams/gera_tatra_lowmid.glb',
  gotha_tw16: './assets/trams/gera_gotha_tw16.glb',
  gotha_bw: './assets/trams/gera_gotha_bw.glb',
  tw12: './assets/trams/gera_tw12.glb',
  tw29: './assets/trams/gera_tw29.glb',
  bellows: './assets/trams/gera_tram_bellows.glb',
  coupler: './assets/trams/gera_coupler.glb',
};

export interface TramModulePlacementSpec {
  readonly assetKey: TramModuleAssetKey;
  /** Offset in meters along the tram's route relative to tram center (+ = front, - = rear) */
  readonly offsetMeters: number;
  /** Flip 180 deg around Y (used for trailing cab ends) */
  readonly flipOrientation: boolean;
  /** Wheelbase half-span for terrain pitch sampling */
  readonly wheelbaseHalfMeters: number;
  /** Whether this module has animated doors & contact shadow */
  readonly isCarBody: boolean;
  /** Approximate body length for static contact shadow sizing */
  readonly shadowLengthMeters?: number;
  /** Mount the GVB roof line badge on this leading module */
  readonly mountRoofBadge?: boolean;
}

export interface GeraTramModelDefinition {
  readonly id: GeraTramModelId;
  readonly displayName: string;
  readonly shortLabel: string;
  readonly realWorldNotes: string;
  readonly vehicleSpec: TramVehicleSpec;
  readonly modules: readonly TramModulePlacementSpec[];
}

/**
 * Verified real-life GVB Gera tram fleet catalog (lengths & layouts cross-checked 2026-12-18).
 */
export const GERA_TRAM_MODELS: Record<GeraTramModelId, GeraTramModelDefinition> = {
  stadler_tina: {
    id: 'stadler_tina',
    displayName: 'Stadler TINA (NGT12G — 43,9 m, 5-teilig)',
    shortLabel: 'TINA 44m',
    realWorldNotes: 'GVB Gera 2026 flagship 5-section low-floor tram (43.9 m, 2.40 m wide)',
    vehicleSpec: {
      id: 'stadler_tina',
      modelName: 'Stadler TINA (NGT12G)',
      lengthMeters: 43.9,
      maxSpeedMps: 16.67, // 60 km/h (still clamped by track limits)
      accelerationMps2: 1.25,
      serviceBrakeMps2: 1.45,
      emergencyBrakeMps2: 2.9,
      passengerCapacity: 265,
    },
    modules: [
      { assetKey: 'tina_end', offsetMeters: 17.6, flipOrientation: false, wheelbaseHalfMeters: 3.6, isCarBody: true, shadowLengthMeters: 8.2, mountRoofBadge: true },
      { assetKey: 'bellows', offsetMeters: 13.2, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tina_panto', offsetMeters: 8.8, flipOrientation: false, wheelbaseHalfMeters: 3.4, isCarBody: true, shadowLengthMeters: 7.4 },
      { assetKey: 'bellows', offsetMeters: 4.4, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tina_mid', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 3.4, isCarBody: true, shadowLengthMeters: 7.4 },
      { assetKey: 'bellows', offsetMeters: -4.4, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tina_mid', offsetMeters: -8.8, flipOrientation: false, wheelbaseHalfMeters: 3.4, isCarBody: true, shadowLengthMeters: 7.4 },
      { assetKey: 'bellows', offsetMeters: -13.2, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tina_end', offsetMeters: -17.6, flipOrientation: true, wheelbaseHalfMeters: 3.6, isCarBody: true, shadowLengthMeters: 8.2 },
    ],
  },
  ngt8g: {
    id: 'ngt8g',
    displayName: 'Alstom / Bombardier NGT8G (27,6 m, 3-teilig)',
    shortLabel: 'NGT8G 28m',
    realWorldNotes: 'GVB Gera 3-section low-floor workhorse (27.6 m, 2.40 m wide)',
    vehicleSpec: {
      id: 'ngt8g',
      modelName: 'Alstom/Bombardier NGT8G',
      lengthMeters: 27.6,
      maxSpeedMps: 15.28, // 55 km/h
      accelerationMps2: 1.18,
      serviceBrakeMps2: 1.4,
      emergencyBrakeMps2: 2.8,
      passengerCapacity: 170,
    },
    modules: [
      { assetKey: 'ngt8g_end', offsetMeters: 9.15, flipOrientation: false, wheelbaseHalfMeters: 3.6, isCarBody: true, shadowLengthMeters: 8.5, mountRoofBadge: true },
      { assetKey: 'bellows', offsetMeters: 4.55, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'ngt8g_center', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 3.4, isCarBody: true, shadowLengthMeters: 7.6 },
      { assetKey: 'bellows', offsetMeters: -4.55, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'ngt8g_end', offsetMeters: -9.15, flipOrientation: true, wheelbaseHalfMeters: 3.6, isCarBody: true, shadowLengthMeters: 8.5 },
    ],
  },
  tatra_ktnf8: {
    id: 'tatra_ktnf8',
    displayName: 'ČKD Tatra KTNF8 (26,6 m, 3-teilig Retro)',
    shortLabel: 'KTNF8 27m',
    realWorldNotes: 'Classic Gera ČKD Tatra with lowered low-floor center insert (26.6 m, 2.20 m wide)',
    vehicleSpec: {
      id: 'tatra_ktnf8',
      modelName: 'ČKD Tatra KTNF8',
      lengthMeters: 26.6,
      maxSpeedMps: 13.89, // 50 km/h
      accelerationMps2: 1.08,
      serviceBrakeMps2: 1.35,
      emergencyBrakeMps2: 2.7,
      passengerCapacity: 155,
    },
    modules: [
      { assetKey: 'tatra_end', offsetMeters: 8.75, flipOrientation: false, wheelbaseHalfMeters: 3.5, isCarBody: true, shadowLengthMeters: 8.1, mountRoofBadge: true },
      { assetKey: 'bellows', offsetMeters: 4.15, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tatra_lowmid', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 3.1, isCarBody: true, shadowLengthMeters: 6.8 },
      { assetKey: 'bellows', offsetMeters: -4.15, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tatra_rear', offsetMeters: -8.75, flipOrientation: true, wheelbaseHalfMeters: 3.5, isCarBody: true, shadowLengthMeters: 8.1 },
    ],
  },
  tatra_kt4d_double: {
    id: 'tatra_kt4d_double',
    displayName: 'ČKD Tatra KT4DMC Doppeltraktion (38,0 m, 4-teilig)',
    shortLabel: 'KT4D×2 38m',
    realWorldNotes: 'Coupled twin Tatra KT4DMC set (2 × 19.0 m, 2.20 m wide, dual pantographs)',
    vehicleSpec: {
      id: 'tatra_kt4d_double',
      modelName: 'ČKD Tatra KT4DMC Doppeltraktion',
      lengthMeters: 38.0,
      maxSpeedMps: 13.89, // 50 km/h
      accelerationMps2: 1.12,
      serviceBrakeMps2: 1.35,
      emergencyBrakeMps2: 2.75,
      passengerCapacity: 210,
    },
    modules: [
      { assetKey: 'tatra_end', offsetMeters: 14.4, flipOrientation: false, wheelbaseHalfMeters: 3.5, isCarBody: true, shadowLengthMeters: 8.1, mountRoofBadge: true },
      { assetKey: 'bellows', offsetMeters: 9.8, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tatra_rear', offsetMeters: 5.2, flipOrientation: true, wheelbaseHalfMeters: 3.5, isCarBody: true, shadowLengthMeters: 8.1 },
      { assetKey: 'coupler', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 0.8, isCarBody: false },
      { assetKey: 'tatra_end', offsetMeters: -5.2, flipOrientation: false, wheelbaseHalfMeters: 3.5, isCarBody: true, shadowLengthMeters: 8.1 },
      { assetKey: 'bellows', offsetMeters: -9.8, flipOrientation: false, wheelbaseHalfMeters: 1.0, isCarBody: false },
      { assetKey: 'tatra_rear', offsetMeters: -14.4, flipOrientation: true, wheelbaseHalfMeters: 3.5, isCarBody: true, shadowLengthMeters: 8.1 },
    ],
  },
  gotha_tw16: {
    id: 'gotha_tw16',
    displayName: 'Gothawagen Tw 16 + Beiwagen (1957 · 22,8 m, Historisch)',
    shortLabel: 'Gotha Tw 16',
    realWorldNotes: 'Classic DDR Gera Gotha T57 motor car #16 + matching trailer in ivory/red livery',
    vehicleSpec: {
      id: 'gotha_tw16',
      modelName: 'Gothawagen Tw 16 + Bw (1957)',
      lengthMeters: 22.8,
      maxSpeedMps: 13.89, // 50 km/h
      accelerationMps2: 0.96,
      serviceBrakeMps2: 1.22,
      emergencyBrakeMps2: 2.45,
      passengerCapacity: 135,
    },
    modules: [
      { assetKey: 'gotha_tw16', offsetMeters: 6.1, flipOrientation: false, wheelbaseHalfMeters: 2.6, isCarBody: true, shadowLengthMeters: 10.6, mountRoofBadge: true },
      { assetKey: 'coupler', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 0.8, isCarBody: false },
      { assetKey: 'gotha_bw', offsetMeters: -6.1, flipOrientation: false, wheelbaseHalfMeters: 2.6, isCarBody: true, shadowLengthMeters: 10.6 },
    ],
  },
  gera_tw12: {
    id: 'gera_tw12',
    displayName: 'Historischer Tw 12 (1928 · 10,0 m, Grün/Creme)',
    shortLabel: 'Tw 12 (1928)',
    realWorldNotes: 'Historic 1928 Waggonfabrik Gotha 2-axle tram #12 in Gera heritage green/ivory livery',
    vehicleSpec: {
      id: 'gera_tw12',
      modelName: 'Historischer Tw 12 (1928)',
      lengthMeters: 10.0,
      maxSpeedMps: 11.11, // 40 km/h
      accelerationMps2: 0.85,
      serviceBrakeMps2: 1.15,
      emergencyBrakeMps2: 2.25,
      passengerCapacity: 58,
    },
    modules: [
      { assetKey: 'tw12', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 2.2, isCarBody: true, shadowLengthMeters: 9.8, mountRoofBadge: true },
    ],
  },
  gera_tw29: {
    id: 'gera_tw29',
    displayName: 'Historischer Tw 29 (1906 · 8,6 m, Oberlichtwagen)',
    shortLabel: 'Tw 29 (1906)',
    realWorldNotes: 'Historic 1906 Geraer Straßenbahn #29 with clerestory roof, forest green livery & lyre bow pantograph',
    vehicleSpec: {
      id: 'gera_tw29',
      modelName: 'Historischer Tw 29 (1906)',
      lengthMeters: 8.6,
      maxSpeedMps: 9.72, // 35 km/h
      accelerationMps2: 0.78,
      serviceBrakeMps2: 1.08,
      emergencyBrakeMps2: 2.1,
      passengerCapacity: 44,
    },
    modules: [
      { assetKey: 'tw29', offsetMeters: 0.0, flipOrientation: false, wheelbaseHalfMeters: 1.9, isCarBody: true, shadowLengthMeters: 8.4, mountRoofBadge: true },
    ],
  },
};

export const GERA_TRAM_MODEL_LIST: readonly GeraTramModelDefinition[] = [
  GERA_TRAM_MODELS.stadler_tina,
  GERA_TRAM_MODELS.ngt8g,
  GERA_TRAM_MODELS.tatra_ktnf8,
  GERA_TRAM_MODELS.tatra_kt4d_double,
  GERA_TRAM_MODELS.gotha_tw16,
  GERA_TRAM_MODELS.gera_tw12,
  GERA_TRAM_MODELS.gera_tw29,
];

export function getTramModelDefinition(modelId: GeraTramModelId): GeraTramModelDefinition {
  return GERA_TRAM_MODELS[modelId] ?? GERA_TRAM_MODELS.ngt8g;
}
