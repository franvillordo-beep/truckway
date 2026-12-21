export type TruckCategoryId =
  | 'tractora_40t'
  | 'megacamion_60t'
  | 'rigido_3ejes_26t'
  | 'rigido_2ejes_18t'
  | 'ligero_75t'
  | 'furgon_35t';

export interface TruckCategorySpec {
  id: TruckCategoryId;
  label: string;
  rangeLabel: string;
  /** Standard Euro VI-c/d (2017–2021) base L/100 km */
  baseLPer100: number;
  /** Base kWh/100 km when electric */
  baseKwhPer100: number;
  defaultWeightTons: number;
  avgSpeedKmh: number;
}

export const TRUCK_CATEGORIES: TruckCategorySpec[] = [
  {
    id: 'tractora_40t',
    label: 'Cabeza tractora / Tráiler (40 t)',
    rangeLabel: '28–36 L/100',
    baseLPer100: 31.5,
    baseKwhPer100: 128,
    defaultWeightTons: 40,
    avgSpeedKmh: 60,
  },
  {
    id: 'megacamion_60t',
    label: 'Tren de carretera / Megacamión (60 t)',
    rangeLabel: '36–44 L/100',
    baseLPer100: 39.5,
    baseKwhPer100: 165,
    defaultWeightTons: 60,
    avgSpeedKmh: 58,
  },
  {
    id: 'rigido_3ejes_26t',
    label: 'Rígido 3 ejes / 26 t',
    rangeLabel: '23–29 L/100',
    baseLPer100: 24.5,
    baseKwhPer100: 102,
    defaultWeightTons: 26,
    avgSpeedKmh: 68,
  },
  {
    id: 'rigido_2ejes_18t',
    label: 'Rígido 2 ejes / 12–18 t',
    rangeLabel: '17–22 L/100',
    baseLPer100: 18.5,
    baseKwhPer100: 78,
    defaultWeightTons: 16,
    avgSpeedKmh: 72,
  },
  {
    id: 'ligero_75t',
    label: 'Camión ligero / 3,5–7,5 t (reparto)',
    rangeLabel: '12–16 L/100',
    baseLPer100: 13.5,
    baseKwhPer100: 54,
    defaultWeightTons: 6,
    avgSpeedKmh: 76,
  },
  {
    id: 'furgon_35t',
    label: 'Furgón / Paquetería (≤3,5 t)',
    rangeLabel: '9–12 L/100',
    baseLPer100: 10.5,
    baseKwhPer100: 29,
    defaultWeightTons: 3.5,
    avgSpeedKmh: 84,
  },
];

export interface TruckModelOption {
  value: string;
  label: string;
  isElectric?: boolean;
  /** Optional efficiency delta vs category base (L/100 km) */
  deltaL?: number;
  /** Suggested category when driver picks a specific model */
  suggestedCategory?: TruckCategoryId;
}

export interface TruckBrandGroup {
  brand: string;
  models: TruckModelOption[];
}

export const CUSTOM_MODEL_VALUE = 'custom';

export const TRUCK_BRAND_GROUPS: TruckBrandGroup[] = [
  {
    brand: 'Scania',
    models: [
      { value: 'Scania R-Series', label: 'R-Series', suggestedCategory: 'tractora_40t' },
      { value: 'Scania S-Series', label: 'S-Series', suggestedCategory: 'tractora_40t' },
      {
        value: 'Scania Super (460R/500S)',
        label: 'Super (460R/500S)',
        deltaL: -1.0,
        suggestedCategory: 'tractora_40t',
      },
      { value: 'Scania G-Series', label: 'G-Series', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Scania P-Series', label: 'P-Series', suggestedCategory: 'rigido_2ejes_18t' },
    ],
  },
  {
    brand: 'Volvo',
    models: [
      { value: 'Volvo FH / FH16', label: 'FH / FH16', suggestedCategory: 'tractora_40t' },
      {
        value: 'Volvo FH Aero / I-Save',
        label: 'FH Aero / I-Save',
        deltaL: -1.0,
        suggestedCategory: 'tractora_40t',
      },
      { value: 'Volvo FM', label: 'FM', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Volvo FMX', label: 'FMX', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Volvo FE / FL', label: 'FE / FL', suggestedCategory: 'rigido_2ejes_18t' },
    ],
  },
  {
    brand: 'Mercedes-Benz',
    models: [
      {
        value: 'Mercedes-Benz Actros / Actros L',
        label: 'Actros / Actros L',
        deltaL: -0.5,
        suggestedCategory: 'tractora_40t',
      },
      { value: 'Mercedes-Benz Arocs', label: 'Arocs', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Mercedes-Benz Antos', label: 'Antos', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Mercedes-Benz Atego', label: 'Atego', suggestedCategory: 'rigido_2ejes_18t' },
      {
        value: 'Mercedes-Benz eActros',
        label: 'eActros (eléctrico)',
        isElectric: true,
        suggestedCategory: 'tractora_40t',
      },
    ],
  },
  {
    brand: 'DAF',
    models: [
      { value: 'DAF XF', label: 'XF', suggestedCategory: 'tractora_40t' },
      {
        value: 'DAF XG / XG+',
        label: 'XG / XG+',
        deltaL: -0.5,
        suggestedCategory: 'tractora_40t',
      },
      { value: 'DAF CF', label: 'CF', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'DAF XD', label: 'XD', suggestedCategory: 'rigido_2ejes_18t' },
      { value: 'DAF LF', label: 'LF', suggestedCategory: 'ligero_75t' },
    ],
  },
  {
    brand: 'MAN',
    models: [
      { value: 'MAN TGX', label: 'TGX', suggestedCategory: 'tractora_40t' },
      { value: 'MAN TGS', label: 'TGS', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'MAN TGM', label: 'TGM', suggestedCategory: 'rigido_2ejes_18t' },
      { value: 'MAN TGL', label: 'TGL', suggestedCategory: 'ligero_75t' },
    ],
  },
  {
    brand: 'Renault Trucks',
    models: [
      { value: 'Renault T / T High', label: 'T / T High', suggestedCategory: 'tractora_40t' },
      { value: 'Renault C', label: 'C', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Renault K', label: 'K', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Renault D / D Wide', label: 'D / D Wide', suggestedCategory: 'rigido_2ejes_18t' },
    ],
  },
  {
    brand: 'Iveco',
    models: [
      { value: 'Iveco S-Way', label: 'S-Way', deltaL: -0.3, suggestedCategory: 'tractora_40t' },
      { value: 'Iveco Stralis', label: 'Stralis', suggestedCategory: 'tractora_40t' },
      { value: 'Iveco X-Way', label: 'X-Way', suggestedCategory: 'rigido_3ejes_26t' },
      { value: 'Iveco Eurocargo', label: 'Eurocargo', suggestedCategory: 'rigido_2ejes_18t' },
      { value: 'Iveco Daily', label: 'Daily', suggestedCategory: 'furgon_35t' },
    ],
  },
  {
    brand: 'Ford Trucks',
    models: [
      { value: 'Ford F-MAX', label: 'F-MAX', suggestedCategory: 'tractora_40t' },
      { value: 'Ford F-LINE', label: 'F-LINE', suggestedCategory: 'rigido_3ejes_26t' },
    ],
  },
];

export const TRUCK_YEARS: number[] = Array.from({ length: 2026 - 2005 + 1 }, (_, i) => 2026 - i);

export interface YearEfficiencyAdjustment {
  deltaL: number;
  deltaKwh: number;
  label: string;
  euroStandard: string;
}

export function getYearAdjustment(year: number): YearEfficiencyAdjustment {
  const y = Math.min(2026, Math.max(2005, Math.round(year) || 2020));
  if (y >= 2022) {
    return {
      deltaL: -1.5,
      deltaKwh: -6,
      label: '-1,5 L/100',
      euroStandard: 'Nueva gen / Euro VI-e',
    };
  }
  if (y >= 2017) {
    return {
      deltaL: 0,
      deltaKwh: 0,
      label: 'base estándar',
      euroStandard: 'Euro VI-c/d',
    };
  }
  if (y >= 2013) {
    return {
      deltaL: 2.0,
      deltaKwh: 8,
      label: '+2 L/100',
      euroStandard: 'Euro VI-a/b / V',
    };
  }
  return {
    deltaL: 4.5,
    deltaKwh: 14,
    label: '+4,5 L/100',
    euroStandard: 'Euro III/IV/V',
  };
}

export function getCategorySpec(id: TruckCategoryId): TruckCategorySpec {
  return TRUCK_CATEGORIES.find((c) => c.id === id) ?? TRUCK_CATEGORIES[0];
}

export function findTruckModelOption(modelValue: string): TruckModelOption | undefined {
  for (const group of TRUCK_BRAND_GROUPS) {
    const found = group.models.find((m) => m.value === modelValue);
    if (found) return found;
  }
  return undefined;
}

export function estimateTruckConsumption(
  categoryId: TruckCategoryId,
  modelValue: string,
  year: number,
  forceElectric?: boolean
): {
  value: number;
  isElectric: boolean;
  unit: 'L/100 km' | 'kWh/100 km';
  yearAdjustment: YearEfficiencyAdjustment;
  defaultWeightTons: number;
} {
  const cat = getCategorySpec(categoryId);
  const modelOpt = findTruckModelOption(modelValue);
  const isElectric = Boolean(forceElectric ?? modelOpt?.isElectric);
  const yearAdjustment = getYearAdjustment(year);

  if (isElectric) {
    const kwh = Math.max(15, Math.round(cat.baseKwhPer100 + yearAdjustment.deltaKwh));
    return {
      value: kwh,
      isElectric: true,
      unit: 'kWh/100 km',
      yearAdjustment,
      defaultWeightTons: cat.defaultWeightTons,
    };
  }

  const rawL = cat.baseLPer100 + yearAdjustment.deltaL;
  const rounded = Math.round(Math.max(6, rawL) * 10) / 10;
  return {
    value: rounded,
    isElectric: false,
    unit: 'L/100 km',
    yearAdjustment,
    defaultWeightTons: cat.defaultWeightTons,
  };
}

export const TW_TRUCK_PROFILE_KEY = 'tw_truck_profile';

export const FLEET_DISCOUNT_CARDS = [
  'Solred',
  'DKV',
  'AS24',
  'BP',
  'Repsol',
  'Otra',
] as const;

export type FleetDiscountCard = (typeof FLEET_DISCOUNT_CARDS)[number];

export interface SavedTruckProfile {
  categoria: TruckCategoryId;
  modelo: string;
  modeloPersonalizado?: string;
  ano: number;
  consumo: number;
  esElectrico?: boolean;
  precioKwh?: number;
  tarjetaFlota?: FleetDiscountCard;
  descuentoLitro?: number;
}

export const DEFAULT_TRUCK_PROFILE: SavedTruckProfile = {
  categoria: 'tractora_40t',
  modelo: 'Scania S-Series',
  modeloPersonalizado: '',
  ano: 2021,
  consumo: 31.5,
  esElectrico: false,
  precioKwh: 0.38,
  tarjetaFlota: 'Solred',
  descuentoLitro: 0,
};

export function loadSavedTruckProfile(): SavedTruckProfile {
  try {
    const raw = window.localStorage.getItem(TW_TRUCK_PROFILE_KEY);
    if (!raw) return DEFAULT_TRUCK_PROFILE;
    const parsed = JSON.parse(raw) as Partial<SavedTruckProfile>;
    const validCat = TRUCK_CATEGORIES.some((c) => c.id === parsed.categoria)
      ? (parsed.categoria as TruckCategoryId)
      : DEFAULT_TRUCK_PROFILE.categoria;
    const ano =
      typeof parsed.ano === 'number' && parsed.ano >= 2005 && parsed.ano <= 2026
        ? Math.round(parsed.ano)
        : DEFAULT_TRUCK_PROFILE.ano;
    const modelo =
      typeof parsed.modelo === 'string' && parsed.modelo.trim().length > 0
        ? parsed.modelo
        : DEFAULT_TRUCK_PROFILE.modelo;
    const consumo =
      typeof parsed.consumo === 'number' && Number.isFinite(parsed.consumo) && parsed.consumo > 0
        ? parsed.consumo
        : DEFAULT_TRUCK_PROFILE.consumo;
    const isModelElectric = Boolean(findTruckModelOption(modelo)?.isElectric);
    const esElectrico = typeof parsed.esElectrico === 'boolean' ? parsed.esElectrico : isModelElectric;
    const precioKwh =
      typeof parsed.precioKwh === 'number' && Number.isFinite(parsed.precioKwh) && parsed.precioKwh > 0
        ? parsed.precioKwh
        : DEFAULT_TRUCK_PROFILE.precioKwh;
    const tarjetaFlota = FLEET_DISCOUNT_CARDS.includes(parsed.tarjetaFlota as FleetDiscountCard)
      ? (parsed.tarjetaFlota as FleetDiscountCard)
      : DEFAULT_TRUCK_PROFILE.tarjetaFlota;
    const descuentoLitro =
      typeof parsed.descuentoLitro === 'number' &&
      Number.isFinite(parsed.descuentoLitro) &&
      parsed.descuentoLitro >= 0
        ? Math.min(1.5, parsed.descuentoLitro)
        : DEFAULT_TRUCK_PROFILE.descuentoLitro;
    return {
      categoria: validCat,
      modelo,
      modeloPersonalizado: typeof parsed.modeloPersonalizado === 'string' ? parsed.modeloPersonalizado : '',
      ano,
      consumo,
      esElectrico,
      precioKwh,
      tarjetaFlota,
      descuentoLitro,
    };
  } catch {
    return DEFAULT_TRUCK_PROFILE;
  }
}

export function saveTruckProfile(profile: SavedTruckProfile): void {
  try {
    window.localStorage.setItem(TW_TRUCK_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function getDisplayTruckModel(profile: SavedTruckProfile): string {
  if (profile.modelo === CUSTOM_MODEL_VALUE) {
    return profile.modeloPersonalizado?.trim() || 'Otro / Personalizado';
  }
  return profile.modelo;
}
