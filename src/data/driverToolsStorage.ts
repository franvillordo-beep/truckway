export const TW_EXPIRIES_KEY = 'tw_vencimientos';
export const TW_TRIPS_HISTORY_KEY = 'tw_historial_portes';
export const TW_TACHO_KEY = 'tw_tacho_timer';
export const TACHO_FULL_SECONDS = 4.5 * 3600; // 4h 30m = 16200s
export const TACHO_WARN_SECONDS = 45 * 60; // 45m = 2700s

export interface DriverExpiries {
  itv: string;
  tacografo: string;
  seguro: string;
  tarjetaTransporte: string;
  adr: string;
}

export const DEFAULT_EXPIRIES: DriverExpiries = {
  itv: '',
  tacografo: '',
  seguro: '',
  tarjetaTransporte: '',
  adr: '',
};

export const EXPIRY_FIELDS: Array<{ key: keyof DriverExpiries; label: string }> = [
  { key: 'itv', label: 'ITV' },
  { key: 'tacografo', label: 'Calibración de tacógrafo' },
  { key: 'seguro', label: 'Seguro' },
  { key: 'tarjetaTransporte', label: 'Tarjeta de transporte' },
  { key: 'adr', label: 'ADR' },
];

export function loadSavedExpiries(): DriverExpiries {
  try {
    const raw = window.localStorage.getItem(TW_EXPIRIES_KEY);
    if (!raw) return DEFAULT_EXPIRIES;
    const parsed = JSON.parse(raw) as Partial<DriverExpiries>;
    return {
      itv: typeof parsed.itv === 'string' ? parsed.itv : '',
      tacografo: typeof parsed.tacografo === 'string' ? parsed.tacografo : '',
      seguro: typeof parsed.seguro === 'string' ? parsed.seguro : '',
      tarjetaTransporte: typeof parsed.tarjetaTransporte === 'string' ? parsed.tarjetaTransporte : '',
      adr: typeof parsed.adr === 'string' ? parsed.adr : '',
    };
  } catch {
    return DEFAULT_EXPIRIES;
  }
}

export function saveExpiries(expiries: DriverExpiries): void {
  try {
    window.localStorage.setItem(TW_EXPIRIES_KEY, JSON.stringify(expiries));
  } catch {
    // Ignore storage errors
  }
}

export interface ExpiryBadgeInfo {
  status: 'alert' | 'ok' | 'empty';
  label: string;
  daysLeft: number | null;
}

export function getExpiryBadge(dateStr: string): ExpiryBadgeInfo {
  if (!dateStr) {
    return { status: 'empty', label: 'Sin fecha', daysLeft: null };
  }
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) {
    return { status: 'empty', label: 'Sin fecha', daysLeft: null };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return {
      status: 'alert',
      label: `Vencido (${Math.abs(diffDays)} d)`,
      daysLeft: diffDays,
    };
  }
  if (diffDays <= 30) {
    return {
      status: 'alert',
      label: diffDays === 0 ? 'Vence hoy' : `Quedan ${diffDays} d`,
      daysLeft: diffDays,
    };
  }
  return {
    status: 'ok',
    label: `En regla · ${diffDays} d`,
    daysLeft: diffDays,
  };
}

export function countUrgentExpiries(expiries: DriverExpiries): number {
  return EXPIRY_FIELDS.reduce((acc, field) => {
    return acc + (getExpiryBadge(expiries[field.key]).status === 'alert' ? 1 : 0);
  }, 0);
}

export interface TripHistoryRecord {
  id: string;
  fecha: string; // YYYY-MM-DD
  ruta: string;
  km: number;
  facturacion: number;
  beneficioNeto: number;
  ticketDataUrl?: string;
  ticketName?: string;
}

export function loadTripHistory(): TripHistoryRecord[] {
  try {
    const raw = window.localStorage.getItem(TW_TRIPS_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TripHistoryRecord =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.fecha === 'string' &&
        typeof item.ruta === 'string' &&
        typeof item.km === 'number' &&
        typeof item.facturacion === 'number' &&
        typeof item.beneficioNeto === 'number'
    );
  } catch {
    return [];
  }
}

export function saveTripHistory(records: TripHistoryRecord[]): boolean {
  try {
    window.localStorage.setItem(TW_TRIPS_HISTORY_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export function addTripRecord(record: TripHistoryRecord): {
  ok: boolean;
  droppedImage?: boolean;
  records: TripHistoryRecord[];
} {
  const existing = loadTripHistory();
  const next = [record, ...existing].slice(0, 200);
  if (saveTripHistory(next)) {
    return { ok: true, records: next };
  }
  // If localStorage quota is exceeded due to a large photo, retry saving without the image
  const stripped: TripHistoryRecord = {
    ...record,
    ticketDataUrl: undefined,
    ticketName: record.ticketName ? `${record.ticketName} (sin miniatura)` : undefined,
  };
  const fallback = [stripped, ...existing].slice(0, 200);
  const saved = saveTripHistory(fallback);
  return { ok: saved, droppedImage: Boolean(record.ticketDataUrl), records: fallback };
}

export function removeTripRecord(id: string): TripHistoryRecord[] {
  const next = loadTripHistory().filter((r) => r.id !== id);
  saveTripHistory(next);
  return next;
}

export interface MonthlySummary {
  monthLabel: string;
  count: number;
  totalFacturado: number;
  beneficioNeto: number;
  totalKm: number;
  mediaEurKm: number;
  recentTrips: TripHistoryRecord[];
}

export function getCurrentMonthSummary(records: TripHistoryRecord[]): MonthlySummary {
  const now = new Date();
  const prefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthLabel = now.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const inMonth = records.filter((r) => r.fecha.startsWith(prefix));
  const totalFacturado = inMonth.reduce((sum, r) => sum + (Number(r.facturacion) || 0), 0);
  const beneficioNeto = inMonth.reduce((sum, r) => sum + (Number(r.beneficioNeto) || 0), 0);
  const totalKm = inMonth.reduce((sum, r) => sum + (Number(r.km) || 0), 0);
  const mediaEurKm = totalKm > 0 ? totalFacturado / totalKm : 0;
  return {
    monthLabel,
    count: inMonth.length,
    totalFacturado,
    beneficioNeto,
    totalKm,
    mediaEurKm,
    recentTrips: inMonth.slice(0, 5),
  };
}

export interface SavedTachoState {
  running: boolean;
  remainingSec: number;
  targetEndMs: number | null;
  warned45m: boolean;
}

export function loadTachoState(): SavedTachoState {
  try {
    const raw = window.localStorage.getItem(TW_TACHO_KEY);
    if (!raw) {
      return { running: false, remainingSec: TACHO_FULL_SECONDS, targetEndMs: null, warned45m: false };
    }
    const parsed = JSON.parse(raw) as Partial<SavedTachoState>;
    const running = Boolean(parsed.running);
    const targetEndMs = typeof parsed.targetEndMs === 'number' ? parsed.targetEndMs : null;
    if (running && targetEndMs) {
      const rem = Math.max(0, Math.round((targetEndMs - Date.now()) / 1000));
      return {
        running: rem > 0,
        remainingSec: rem,
        targetEndMs: rem > 0 ? targetEndMs : null,
        warned45m: Boolean(parsed.warned45m),
      };
    }
    return {
      running: false,
      remainingSec:
        typeof parsed.remainingSec === 'number' && parsed.remainingSec >= 0
          ? Math.min(TACHO_FULL_SECONDS, Math.round(parsed.remainingSec))
          : TACHO_FULL_SECONDS,
      targetEndMs: null,
      warned45m: Boolean(parsed.warned45m),
    };
  } catch {
    return { running: false, remainingSec: TACHO_FULL_SECONDS, targetEndMs: null, warned45m: false };
  }
}

export function saveTachoState(state: SavedTachoState): void {
  try {
    window.localStorage.setItem(TW_TACHO_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function formatCountdownHMS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
}

export function speakSpanish(text: string): void {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'es-ES';
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors in restricted environments
  }
}
