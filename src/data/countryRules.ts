import type { EuropeanCountryCode } from '../types.ts';

export interface TruckCountryRule {
  code: EuropeanCountryCode;
  name: string;
  flag: string;
  speedLimit: string;
  tollSystem: string;
  ban: string;
  summary: string;
}

export const TW_COUNTRY_RULES: Record<EuropeanCountryCode, TruckCountryRule> = {
  ES: {
    code: 'ES',
    name: 'España',
    flag: '🇪🇸',
    speedLimit: '90 km/h',
    tollSystem: 'Peaje puntual (AP-6/7/9/68) · Vía-T',
    ban: 'Sin prohibición general de domingo; restricciones ADR/DGT puntuales',
    summary: 'Peaje puntual (Vía-T) · 90 km/h · Sin prohibición general de domingo',
  },
  FR: {
    code: 'FR',
    name: 'Francia',
    flag: '🇫🇷',
    speedLimit: '90 km/h (80 km/h ADR)',
    tollSystem: 'Télépéage / DKV / AS24 obligatorio en autopistas',
    ban: 'Prohibición sáb 22:00 – dom 22:00',
    summary: 'Télépéage / DKV · 90 km/h · Prohibición sáb 22:00–dom 22:00',
  },
  DE: {
    code: 'DE',
    name: 'Alemania',
    flag: '🇩🇪',
    speedLimit: '80 km/h',
    tollSystem: 'Toll Collect (LKW-Maut) obligatorio ≥3,5 t',
    ban: 'Prohibición domingos y festivos 00:00–22:00',
    summary: 'Toll Collect obligatorio · 80 km/h · Prohibición dom 00:00–22:00',
  },
  AT: {
    code: 'AT',
    name: 'Austria',
    flag: '🇦🇹',
    speedLimit: '80 km/h',
    tollSystem: 'GO-Box obligatorio',
    ban: 'Prohibición nocturna 22:00–05:00 y sáb 15:00–dom 22:00',
    summary: 'GO-Box obligatorio · 80 km/h · Prohibición nocturna 22:00–05:00',
  },
  CH: {
    code: 'CH',
    name: 'Suiza',
    flag: '🇨🇭',
    speedLimit: '80 km/h',
    tollSystem: 'LSVA / RPLP obligatorio + aduana T1/T2',
    ban: 'Prohibición nocturna 22:00–05:00 y domingos 24 h',
    summary: 'LSVA obligatorio + aduana · 80 km/h · Prohibición nocturna 22:00–05:00',
  },
  IT: {
    code: 'IT',
    name: 'Italia',
    flag: '🇮🇹',
    speedLimit: '80 km/h',
    tollSystem: 'Telepass / Viacard obligatorio en autostrade',
    ban: 'Prohibición dom 09:00–22:00 (07:00–22:00 verano)',
    summary: 'Telepass obligatorio · 80 km/h · Prohibición dom 09:00–22:00',
  },
  PT: {
    code: 'PT',
    name: 'Portugal',
    flag: '🇵🇹',
    speedLimit: '90 km/h',
    tollSystem: 'Via Verde / EasyToll obligatorio en autovías electrónicas',
    ban: 'Sin prohibición general de domingo (salvo ADR túneles/puentes)',
    summary: 'Via Verde / EasyToll · 90 km/h · Sin prohibición general de domingo',
  },
  UK: {
    code: 'UK',
    name: 'Reino Unido',
    flag: '🇬🇧',
    speedLimit: '60 mph (96 km/h)',
    tollSystem: 'HGV Road User Levy + Dart Charge + aduana GVMS/GMR',
    ban: 'Sin prohibición nacional de domingo (conducir por la izquierda)',
    summary: 'HGV Levy + GMR · 60 mph (96 km/h) · Conducción por la izquierda',
  },
  PL: {
    code: 'PL',
    name: 'Polonia',
    flag: '🇵🇱',
    speedLimit: '80 km/h',
    tollSystem: 'e-TOLL obligatorio >3,5 t',
    ban: 'Prohibición festivos 08:00–22:00 (y verano vie/sáb/dom)',
    summary: 'e-TOLL obligatorio · 80 km/h · Prohibición festivos 08:00–22:00',
  },
  NO: {
    code: 'NO',
    name: 'Noruega',
    flag: '🇳🇴',
    speedLimit: '80 km/h',
    tollSystem: 'AutoPASS obligatorio + aduana fuera UE',
    ban: 'Sin prohibición general de domingo; cadenas obligatorias en invierno',
    summary: 'AutoPASS obligatorio + aduana · 80 km/h · Cadenas en invierno',
  },
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const COUNTRY_KEYWORDS: Array<{ code: EuropeanCountryCode; words: string[] }> = [
  {
    code: 'AT',
    words: ['austria', 'osterreich', 'viena', 'vienna', 'wien', 'innsbruck', 'salzburg', 'salzburgo', 'graz', 'linz', 'brenner'],
  },
  {
    code: 'CH',
    words: ['suiza', 'switzerland', 'schweiz', 'suisse', 'zurich', 'ginebra', 'geneva', 'basilea', 'basel', 'berna', 'bern', 'lugano', 'chiasso'],
  },
  {
    code: 'NO',
    words: ['noruega', 'norway', 'norge', 'oslo', 'bergen', 'trondheim', 'stavanger', 'drammen'],
  },
  {
    code: 'UK',
    words: ['reino unido', 'united kingdom', 'inglaterra', 'england', 'scotland', 'escocia', 'londres', 'london', 'dover', 'manchester', 'birmingham', 'calais-dover'],
  },
  {
    code: 'PL',
    words: ['polonia', 'poland', 'polska', 'varsovia', 'warsaw', 'warszawa', 'cracovia', 'krakow', 'wroclaw', 'poznan', 'gdansk', 'lodz'],
  },
  {
    code: 'PT',
    words: ['portugal', 'lisboa', 'lisbon', 'oporto', 'porto', 'coimbra', 'braga', 'faro', 'setubal', 'aveiro', 'vilar formoso'],
  },
  {
    code: 'IT',
    words: ['italia', 'italy', 'milan', 'milano', 'roma', 'rome', 'turin', 'torino', 'bolonia', 'bologna', 'verona', 'genova', 'napoles', 'napoli', 'ventimiglia', 'trieste'],
  },
  {
    code: 'DE',
    words: ['alemania', 'germany', 'deutschland', 'berlin', 'munich', 'munchen', 'hamburgo', 'hamburg', 'frankfurt', 'colonia', 'koln', 'stuttgart', 'dusseldorf', 'dortmund', 'leipzig'],
  },
  {
    code: 'FR',
    words: ['francia', 'france', 'paris', 'lyon', 'marsella', 'marseille', 'burdeos', 'bordeaux', 'toulouse', 'lille', 'nantes', 'perpignan', 'perpinan', 'bayona', 'bayonne', 'strasbourg', 'estrasburgo', 'calais'],
  },
  {
    code: 'ES',
    words: ['espana', 'spain', 'madrid', 'barcelona', 'valencia', 'sevilla', 'zaragoza', 'bilbao', 'malaga', 'murcia', 'irun', 'jonquera', 'algeciras', 'valladolid', 'coruna', 'vigo'],
  },
];

export function detectEuropeanCountry(
  label: string,
  lat: number,
  lng: number
): EuropeanCountryCode | null {
  const norm = normalizeText(label || '');
  if (norm) {
    for (const entry of COUNTRY_KEYWORDS) {
      if (entry.words.some((w) => norm.includes(w))) {
        return entry.code;
      }
    }
  }

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  // Ordered from most-specific smaller countries to larger neighbors
  if (lat >= 57.9 && lat <= 71.2 && lng >= 4.5 && lng <= 31.2) return 'NO';
  if (lat >= 49.9 && lat <= 59.0 && lng >= -8.5 && lng <= 1.8) return 'UK';
  if (lat >= 45.8 && lat <= 47.9 && lng >= 5.9 && lng <= 10.5) return 'CH';
  if (lat >= 46.3 && lat <= 49.05 && lng >= 9.5 && lng <= 17.2) return 'AT';
  if (lat >= 49.0 && lat <= 54.9 && lng >= 14.1 && lng <= 24.2) return 'PL';
  if (lat >= 36.9 && lat <= 42.2 && lng >= -9.6 && lng <= -6.2) return 'PT';
  if (lat >= 36.6 && lat <= 47.1 && lng >= 6.6 && lng <= 18.6) {
    // Exclude southern France west of Alps
    if (lat >= 43.2 && lng < 7.6) return 'FR';
    return 'IT';
  }
  if (lat >= 47.25 && lat <= 55.1 && lng >= 5.8 && lng <= 15.1) return 'DE';
  if (lat >= 42.3 && lat <= 51.1 && lng >= -5.2 && lng <= 8.2) return 'FR';
  if ((lat >= 35.9 && lat <= 43.8 && lng >= -9.4 && lng <= 4.4) || (lat >= 27.6 && lat <= 29.5 && lng >= -18.2 && lng <= -13.3)) {
    return 'ES';
  }

  return null;
}

export function isPointNearSpain(lat: number, lng: number): boolean {
  const mainlandOrBalearics = lat >= 35.5 && lat <= 44.3 && lng >= -10.0 && lng <= 4.8;
  const canaries = lat >= 27.3 && lat <= 29.6 && lng >= -18.5 && lng <= -13.0;
  return mainlandOrBalearics || canaries;
}
