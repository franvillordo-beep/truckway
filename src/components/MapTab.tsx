import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Construction,
  Copy,
  CreditCard,
  Crosshair,
  Fuel,
  Layers,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  Navigation,
  Plus,
  Radio,
  Route as RouteIcon,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  ThumbsUp,
  Trash2,
  Utensils,
  Warehouse,
  X,
} from 'lucide-react';
import { EUROPEAN_COUNTRIES, LOGISTICS_HUBS } from '../data/seedData.ts';
import {
  TW_COUNTRY_RULES,
  detectEuropeanCountry,
  isPointNearSpain,
} from '../data/countryRules.ts';
import { loadSavedTruckProfile, type SavedTruckProfile } from '../data/truckCatalog.ts';
import { showTwToast } from '../utils/toast.ts';
import {
  EXPIRY_FIELDS,
  TACHO_FULL_SECONDS,
  TACHO_WARN_SECONDS,
  countUrgentExpiries,
  formatCountdownHMS,
  getCurrentMonthSummary,
  getExpiryBadge,
  loadSavedExpiries,
  loadTachoState,
  loadTripHistory,
  removeTripRecord,
  saveExpiries,
  saveTachoState,
  speakSpanish,
  type DriverExpiries,
  type TripHistoryRecord,
} from '../data/driverToolsStorage.ts';
import type {
  AlertCategory,
  DockQueueStatus,
  EuropeanCountryCode,
  FleetCard,
  FuelStation,
  LoadingDock,
  MapAlert,
  OccupancyStatus,
  PlannedRoute,
  RestArea,
  RoadRestaurant,
  TabId,
  TruckDimensions,
  TruckSignal,
} from '../types.ts';
import ImportModal, { type ImportTargetType } from './ImportModal.tsx';

interface MapTabProps {
  alerts: MapAlert[];
  areas: RestArea[];
  signals: TruckSignal[];
  fuelStations: FuelStation[];
  docks: LoadingDock[];
  restaurants: RoadRestaurant[];
  activeRoute: PlannedRoute | null;
  routeLoading: boolean;
  routeError: string | null;
  routeOriginInput: string;
  routeDestInput: string;
  truckDimensions: TruckDimensions;
  focusedAreaId: string | null;
  onChangeOrigin: (val: string) => void;
  onChangeDest: (val: string) => void;
  onChangeTruckDimensions: (dims: TruckDimensions) => void;
  onCalculateRoute: (origin: string, dest: string, dims?: TruckDimensions) => void;
  onClearRoute: () => void;
  onCreateAlert: (payload: {
    category: AlertCategory;
    road: string;
    description: string;
    lat: number;
    lng: number;
  }) => Promise<void>;
  onConfirmAlert: (id: string) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  onImportData: (
    targetType: ImportTargetType,
    items: Array<Record<string, unknown>>
  ) => Promise<number>;
  onUpdateOccupancy: (areaId: string, occupancy: OccupancyStatus) => Promise<void>;
  onUpdateDockQueue: (dockId: string, queueStatus: DockQueueStatus) => Promise<void>;
  onInspectAreaInTab: (areaId: string) => void;
  onClearFocusedArea: () => void;
  onOpenTab?: (tab: TabId) => void;
  onOpenCalculatorAction?: (action: 'calc' | 'loads' | 'costs' | 'pdf') => void;
  onExportBackup?: () => void;
  activeVehicleLabel?: string | null;
  isSyncingCloud?: boolean;
}

function googleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

declare global {
  interface Window {
    startTruckWayNavigation?: (origen?: string, destino?: string) => Promise<void>;
    stopTruckWayNavigation?: () => void;
    centerOnMyLocation?: () => void;
    twFollowUser?: boolean;
  }
}

interface OsrmStep {
  distance: number;
  name?: string;
  ref?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    exit?: number;
  };
}

interface NavStepItem {
  instruction: string;
  distanceKm: number;
}

function formatTruckEta68(distanceKm: number, dockMinutes = 0): string {
  const driveMinutes = Math.max(1, Math.round((distanceKm / 68) * 60));
  const totalMinutes = driveMinutes + Math.max(0, dockMinutes);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins} min`;
  return `${hours} h ${String(mins).padStart(2, '0')} min`;
}

function formatStepDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '';
  if (meters >= 1000) return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
  return `${Math.round(meters / 10) * 10} m`;
}

function translateOsrmManeuver(step: OsrmStep): string {
  const type = step.maneuver?.type ?? '';
  const mod = step.maneuver?.modifier ?? '';
  const roadLabel = step.ref || step.name || '';
  const roadSuffix = roadLabel ? ` hacia ${roadLabel}` : '';
  const distText = formatStepDistance(step.distance);
  const distSuffix = distText ? ` · ${distText}` : '';

  const modMap: Record<string, string> = {
    left: 'a la izquierda',
    right: 'a la derecha',
    'slight left': 'ligeramente a la izquierda',
    'slight right': 'ligeramente a la derecha',
    'sharp left': 'fuerte a la izquierda',
    'sharp right': 'fuerte a la derecha',
    straight: 'recto',
    uturn: 'cambio de sentido',
  };
  const dir = modMap[mod] || '';

  if (type === 'depart') {
    return `Sal${roadLabel ? ` por ${roadLabel}` : ''}${distSuffix}`;
  }
  if (type === 'arrive') {
    return 'Has llegado al destino';
  }
  if (type === 'roundabout' || type === 'rotary') {
    const exitNum = step.maneuver?.exit;
    return `${exitNum ? `En la rotonda, toma la ${exitNum}.ª salida` : 'Toma la rotonda'}${roadSuffix}${distSuffix}`;
  }
  if (type === 'off ramp' || type === 'exit') {
    return `Toma la salida ${dir}${roadSuffix}${distSuffix}`.replace(/\s+/g, ' ');
  }
  if (type === 'on ramp') {
    return `Incorpórate${roadSuffix}${distSuffix}`;
  }
  if (type === 'merge') {
    return `Incorpórate ${dir}${roadSuffix}${distSuffix}`.replace(/\s+/g, ' ');
  }
  if (type === 'fork') {
    return `En la bifurcación, sigue ${dir || 'de frente'}${roadSuffix}${distSuffix}`;
  }
  if (type === 'turn' || type === 'end of road') {
    return `Gira ${dir || 'en el cruce'}${roadSuffix}${distSuffix}`;
  }
  return `Continúa ${dir || 'recto'}${roadLabel ? ` por ${roadLabel}` : ''}${distSuffix}`;
}

function matchHubCoords(query: string): { lat: number; lng: number; label: string } | null {
  const norm = query
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!norm) return null;

  const coordMatch = norm.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lng = Number(coordMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
    }
  }

  for (const hub of LOGISTICS_HUBS) {
    const hubName = hub.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (
      hubName.includes(norm) ||
      hub.keywords.some((kw) => {
        const kwNorm = kw
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return kwNorm.includes(norm) || norm.includes(kwNorm);
      })
    ) {
      return { lat: hub.lat, lng: hub.lng, label: hub.name.split('(')[0].trim() };
    }
  }
  return null;
}

async function geocodePlaceNominatim(
  query: string
): Promise<{ lat: number; lng: number; label: string }> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error('Introduce origen y destino para iniciar la navegación.');
  }
  const directCoords = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (directCoords) {
    const lat = Number(directCoords[1]);
    const lng = Number(directCoords[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=es&q=${encodeURIComponent(trimmed)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const results = (await res.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
      if (Array.isArray(results) && results.length > 0) {
        const lat = Number(results[0].lat);
        const lng = Number(results[0].lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const shortName = results[0].display_name?.split(',')[0]?.trim() || trimmed;
          return { lat, lng, label: shortName };
        }
      }
    }
  } catch {
    // Fallback to built-in European logistics hubs below
  }

  const hubFallback = matchHubCoords(trimmed);
  if (hubFallback) return hubFallback;

  throw new Error(`No se encontró la ubicación «${trimmed}».`);
}

function formatRemainingTime(expiresAt: number | null): string {
  if (expiresAt === null) return 'Fijo permanente';
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return 'Caducada';
  const totalMin = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) return `Caduca en ${hours}h ${mins}m`;
  return `Caduca en ${mins}m`;
}

function formatDriveTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function getEffectiveOccupancy(area: RestArea, nowMs: number) {
  const elapsedMin = Math.max(0, Math.floor((nowMs - area.lastUpdated) / 60000));
  if (elapsedMin >= 45) {
    return {
      isExpired: true,
      dot: '⚪',
      label: 'Sin confirmar (+45 min)',
      textClass: 'text-slate-400',
      pinKey: 'expired',
      elapsedMin,
    };
  }
  if (area.occupancy === 'libre') {
    return {
      isExpired: false,
      dot: '🟢',
      label: 'Libre',
      textClass: 'text-emerald-400',
      pinKey: 'libre',
      elapsedMin,
    };
  }
  if (area.occupancy === 'pocas') {
    return {
      isExpired: false,
      dot: '🟡',
      label: 'Quedan pocas',
      textClass: 'text-amber-400',
      pinKey: 'pocas',
      elapsedMin,
    };
  }
  return {
    isExpired: false,
    dot: '🔴',
    label: 'Lleno',
    textClass: 'text-red-400',
    pinKey: 'lleno',
    elapsedMin,
  };
}

function getEffectiveDockQueue(dock: LoadingDock, nowMs: number) {
  const updated = dock.queueUpdatedAt ?? nowMs - 60 * 60000;
  const elapsedMin = Math.max(0, Math.floor((nowMs - updated) / 60000));
  if (elapsedMin >= 45 || !dock.queueStatus) {
    return {
      isExpired: true,
      dot: '⚪',
      label: 'Sin confirmar (+45 min)',
      textClass: 'text-slate-400',
      elapsedMin,
    };
  }
  if (dock.queueStatus === 'fluido') {
    return {
      isExpired: false,
      dot: '🟢',
      label: `Sin cola (~${dock.queueWaitMinutes ?? 10} min)`,
      textClass: 'text-emerald-400',
      elapsedMin,
    };
  }
  if (dock.queueStatus === 'media') {
    return {
      isExpired: false,
      dot: '🟡',
      label: `Cola media (~${dock.queueWaitMinutes ?? 30} min)`,
      textClass: 'text-amber-400',
      elapsedMin,
    };
  }
  return {
    isExpired: false,
    dot: '🔴',
    label: `Colapsado (+${dock.queueWaitMinutes ?? 45} min)`,
    textClass: 'text-red-400',
    elapsedMin,
  };
}

type PinKind =
  | AlertCategory
  | 'area'
  | 'senal'
  | 'muelle'
  | 'gasoil'
  | 'restaurante'
  | 'origin'
  | 'dest'
  | 'tacho';

function createPinIcon(kind: PinKind, extra?: string): L.DivIcon {
  const configs: Record<PinKind, { bg: string; ring: string; svg: string }> = {
    radar: {
      bg: '#DC2626',
      ring: '#FCA5A5',
      svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.07 4.93A10 10 0 0 0 6.99 3.34"/><path d="M4 6h.01"/><path d="M2.29 9.62A10 10 0 1 0 21.31 8.35"/><path d="M16.24 7.76A6 6 0 1 0 8.23 16.67"/><circle cx="12" cy="12" r="2"/></svg>`,
    },
    trafico: {
      bg: '#D97706',
      ring: '#FDE68A',
      svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
    },
    accidente: {
      bg: '#B91C1C',
      ring: '#FECACA',
      svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>`,
    },
    obra: {
      bg: '#EA580C',
      ring: '#FDBA74',
      svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 3 6 18"/><path d="m6 15 12 0"/><path d="M4 21h16"/></svg>`,
    },
    senal: {
      bg: '#9333EA',
      ring: '#E9D5FF',
      svg: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 12l10 10 10-10Z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>`,
    },
    area: {
      bg:
        extra === 'expired'
          ? '#475569'
          : extra === 'lleno'
            ? '#7F1D1D'
            : extra === 'pocas'
              ? '#B45309'
              : '#059669',
      ring:
        extra === 'expired'
          ? '#94A3B8'
          : extra === 'lleno'
            ? '#FCA5A5'
            : extra === 'pocas'
              ? '#FDE68A'
              : '#6EE7B7',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/></svg>`,
    },
    muelle: {
      bg: '#0891B2',
      ring: '#A5F3FC',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/></svg>`,
    },
    gasoil: {
      bg: '#0D9488',
      ring: '#99F6E4',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="3" x2="15" y1="22" y2="22"/><line x1="4" x2="14" y1="9" y2="9"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2h0a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>`,
    },
    restaurante: {
      bg: '#CA8A04',
      ring: '#FEF08A',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`,
    },
    origin: {
      bg: '#F59E0B',
      ring: '#FEF3C7',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#090B0E" stroke-width="2.6"><circle cx="12" cy="12" r="5"/></svg>`,
    },
    dest: {
      bg: '#F1F5F9',
      ring: '#F59E0B',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#090B0E" stroke-width="2.6"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
    },
    tacho: {
      bg: '#0284C7',
      ring: '#7DD3FC',
      svg: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.4"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
    },
  };

  const cfg = configs[kind];
  return L.divIcon({
    className: 'truckway-div-icon',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16],
    html: `<div style="width:34px;height:34px;border-radius:9999px;background:${cfg.bg};border:2px solid ${cfg.ring};display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.65);">${cfg.svg}</div>`,
  });
}

export default function MapTab({
  alerts,
  areas,
  signals,
  fuelStations,
  docks,
  restaurants,
  activeRoute,
  routeLoading,
  routeError,
  routeOriginInput,
  routeDestInput,
  truckDimensions,
  focusedAreaId,
  onChangeOrigin,
  onChangeDest,
  onChangeTruckDimensions,
  onCalculateRoute,
  onClearRoute,
  onCreateAlert,
  onConfirmAlert,
  onDeleteAlert,
  onImportData,
  onUpdateOccupancy,
  onUpdateDockQueue,
  onInspectAreaInTab,
  onClearFocusedArea,
  onOpenTab,
  onOpenCalculatorAction,
  onExportBackup,
  activeVehicleLabel,
  isSyncingCloud = false,
}: MapTabProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const navLayerRef = useRef<L.LayerGroup | null>(null);
  const gpsMarkerRef = useRef<L.Marker | null>(null);
  const gpsAccuracyRef = useRef<L.Circle | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);
  const twFollowUserRef = useRef<boolean>(true);
  const hasAutoCenteredGpsRef = useRef<boolean>(false);
  const lastGpsCoordsRef = useRef<[number, number] | null>(null);
  const lastGpsAccuracyRef = useRef<number>(30);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Simplified 3-group cab filters
  const [showAlertsGroup, setShowAlertsGroup] = useState<boolean>(true);
  const [showServicesGroup, setShowServicesGroup] = useState<boolean>(true);
  const [showRestrictionsGroup, setShowRestrictionsGroup] = useState<boolean>(true);

  const [fleetFilter, setFleetFilter] = useState<'all' | FleetCard>('all');
  const [mapTheme, setMapTheme] = useState<'dark' | 'day'>(() => {
    try {
      const saved = window.localStorage.getItem('tw_theme');
      if (saved === 'dark' || saved === 'day') return saved;
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
      return 'day';
    } catch {
      return 'dark';
    }
  });
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    try {
      window.localStorage.setItem('tw_theme', mapTheme);
    } catch {
      // Ignore storage failure
    }
    const root = document.documentElement;
    if (mapTheme === 'day') {
      root.classList.add('tw-day-theme');
      root.classList.remove('dark');
    } else {
      root.classList.remove('tw-day-theme');
      root.classList.add('dark');
    }
  }, [mapTheme]);

  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);
  const [isReportOpen, setIsReportOpen] = useState<boolean>(false);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isDocksListOpen, setIsDocksListOpen] = useState<boolean>(false);
  const [isCountryModalOpen, setIsCountryModalOpen] = useState<boolean>(false);
  const [selectedCountryCode, setSelectedCountryCode] = useState<EuropeanCountryCode>('ES');
  const [isGpsModalOpen, setIsGpsModalOpen] = useState<boolean>(false);
  const [gpsLauncherCoords, setGpsLauncherCoords] = useState<[number, number]>([40.4168, -3.7038]);
  const [gpsLauncherSource, setGpsLauncherSource] = useState<string>('Centro del mapa');
  const [isSosModalOpen, setIsSosModalOpen] = useState<boolean>(false);
  const [sosCopied, setSosCopied] = useState<boolean>(false);
  const [sosCoords, setSosCoords] = useState<[number, number]>([40.4168, -3.7038]);
  const [isRouteDrawerOpen, setIsRouteDrawerOpen] = useState<boolean>(false);

  const [selectedAlert, setSelectedAlert] = useState<MapAlert | null>(null);
  const [selectedArea, setSelectedArea] = useState<RestArea | null>(null);
  const [selectedSignal, setSelectedSignal] = useState<TruckSignal | null>(null);
  const [selectedFuel, setSelectedFuel] = useState<FuelStation | null>(null);
  const [selectedDock, setSelectedDock] = useState<LoadingDock | null>(null);
  const [selectedRestaurant, setSelectedRestaurant] = useState<RoadRestaurant | null>(null);
  const [copiedCoords, setCopiedCoords] = useState<boolean>(false);

  // Quick report form state
  const [reportRoad, setReportRoad] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [reportCoords, setReportCoords] = useState<[number, number] | null>(null);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [isVoiceDictating, setIsVoiceDictating] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);

  // Google Maps-style visual navigation mode state (Nominatim + OSRM + live GPS)
  const [isNavActive, setIsNavActive] = useState<boolean>(false);
  const [navLoading, setNavLoading] = useState<boolean>(false);
  const [navError, setNavError] = useState<string | null>(null);
  const [navDistanceKm, setNavDistanceKm] = useState<number>(0);
  const [navSteps, setNavSteps] = useState<NavStepItem[]>([]);
  const [navStepIndex, setNavStepIndex] = useState<number>(0);
  const [navOriginLabel, setNavOriginLabel] = useState<string>('');
  const [navDestLabel, setNavDestLabel] = useState<string>('');
  const [navOrderedLabels, setNavOrderedLabels] = useState<string[]>([]);
  const [navIntermediateCount, setNavIntermediateCount] = useState<number>(0);
  const [navUsedOptimizedOrder, setNavUsedOptimizedOrder] = useState<boolean>(false);
  const [navEngine, setNavEngine] = useState<'tomtom' | 'osrm'>('tomtom');
  const [navTrafficDelayMin, setNavTrafficDelayMin] = useState<number>(0);
  const [navEngineNote, setNavEngineNote] = useState<string | null>(null);
  const [isNavHudExpanded, setIsNavHudExpanded] = useState<boolean>(false);
  const [extraStops, setExtraStops] = useState<string[]>([]);
  const [optimizeStopOrder, setOptimizeStopOrder] = useState<boolean>(true);
  const [navGpsLive, setNavGpsLive] = useState<boolean>(false);
  const [isRecentering, setIsRecentering] = useState<boolean>(false);
  const [recenterMsg, setRecenterMsg] = useState<string | null>(null);
  const [gpsBannerMsg, setGpsBannerMsg] = useState<string | null>(null);
  const [gpsBannerType, setGpsBannerType] = useState<'denied' | 'searching' | null>(null);
  const [showOriginGpsOption, setShowOriginGpsOption] = useState<boolean>(false);
  const [originGpsCoords, setOriginGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [originGpsLoading, setOriginGpsLoading] = useState<boolean>(false);
  const MY_LOCATION_LABEL = 'Mi ubicación actual';

  // 1) Hands-free Voice Mode (SpeechRecognition + speechSynthesis es-ES)
  const [voiceActive, setVoiceActive] = useState<boolean>(false);
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const voiceRecRef = useRef<{ stop: () => void } | null>(null);

  // 3) Vencimientos (tw_vencimientos)
  const [expiries, setExpiries] = useState<DriverExpiries>(() => loadSavedExpiries());
  const [showExpiriesPanel, setShowExpiriesPanel] = useState<boolean>(false);

  // 4) Monthly summary (tw_historial_portes)
  const [tripHistory, setTripHistory] = useState<TripHistoryRecord[]>(() => loadTripHistory());

  // 5) Quick Tachograph Timer (4h 30m countdown + 45m warning)
  const initialTacho = useMemo(() => loadTachoState(), []);
  const [tachoRunning, setTachoRunning] = useState<boolean>(initialTacho.running);
  const [tachoRemainingSec, setTachoRemainingSec] = useState<number>(initialTacho.remainingSec);
  const [tachoTargetEndMs, setTachoTargetEndMs] = useState<number | null>(initialTacho.targetEndMs);
  const [tachoWarned45m, setTachoWarned45m] = useState<boolean>(initialTacho.warned45m);

  // Live Spanish Ministry (MINETUR) fuel layer & fleet discount profile
  const [showSpainFuelLayer, setShowSpainFuelLayer] = useState<boolean>(false);
  const [mineturStations, setMineturStations] = useState<FuelStation[]>([]);
  const [mineturLiveActive, setMineturLiveActive] = useState<boolean>(false);
  const [mineturLoading, setMineturLoading] = useState<boolean>(false);
  const [truckProfileState, setTruckProfileState] = useState<SavedTruckProfile>(() =>
    loadSavedTruckProfile()
  );

  // Automatic European country rules for international routes
  const [activeCountryRuleCode, setActiveCountryRuleCode] = useState<EuropeanCountryCode | null>(
    null
  );

  useEffect(() => {
    if (isMenuOpen || selectedFuel) {
      setTruckProfileState(loadSavedTruckProfile());
    }
    if (isMenuOpen) {
      setTripHistory(loadTripHistory());
      setExpiries(loadSavedExpiries());
    }
  }, [isMenuOpen, selectedFuel]);

  // Fetch up to 30 nearest real Gasoil A stations from Spain Ministry API when layer is enabled
  useEffect(() => {
    if (!showSpainFuelLayer) return;
    const map = mapRef.current;
    if (!map) return;

    let cancelled = false;
    let debounceTimer: number | null = null;

    const loadNearbyMinetur = async () => {
      const center = map.getCenter();
      if (!isPointNearSpain(center.lat, center.lng)) {
        if (!cancelled) {
          setMineturStations([]);
          setMineturLiveActive(false);
        }
        return;
      }

      if (!cancelled) setMineturLoading(true);
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(
          `/api/minetur/gasolineras?lat=${center.lat.toFixed(4)}&lng=${center.lng.toFixed(4)}&limit=30`,
          { signal: controller.signal }
        );
        window.clearTimeout(timer);
        if (!resp.ok) throw new Error('fallback');
        const data = (await resp.json()) as { live?: boolean; stations?: FuelStation[] };
        if (!cancelled && data.live && Array.isArray(data.stations) && data.stations.length > 0) {
          setMineturStations(data.stations.slice(0, 30));
          setMineturLiveActive(true);
        } else if (!cancelled) {
          setMineturLiveActive(false);
        }
      } catch {
        // Silent fallback to local fuel stations without surfacing errors
        if (!cancelled) {
          setMineturLiveActive(false);
        }
      } finally {
        if (!cancelled) setMineturLoading(false);
      }
    };

    const handleMoveEnd = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        void loadNearbyMinetur();
      }, 450);
    };

    void loadNearbyMinetur();
    map.on('moveend', handleMoveEnd);

    return () => {
      cancelled = true;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      map.off('moveend', handleMoveEnd);
    };
  }, [showSpainFuelLayer]);

  useEffect(() => {
    if (!tachoRunning || !tachoTargetEndMs) return;
    const id = window.setInterval(() => {
      const rem = Math.max(0, Math.round((tachoTargetEndMs - Date.now()) / 1000));
      setTachoRemainingSec(rem);
      if (rem <= TACHO_WARN_SECONDS && rem > 0 && !tachoWarned45m) {
        setTachoWarned45m(true);
        saveTachoState({
          running: true,
          remainingSec: rem,
          targetEndMs: tachoTargetEndMs,
          warned45m: true,
        });
        speakSpanish('Atención. Busca parking pronto, te quedan 45 minutos de conducción.');
      }
      if (rem === 0) {
        setTachoRunning(false);
        setTachoTargetEndMs(null);
        saveTachoState({ running: false, remainingSec: 0, targetEndMs: null, warned45m: true });
        speakSpanish('Tiempo máximo de cuatro horas y treinta minutos alcanzado. Realiza tu pausa reglamentaria.');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [tachoRunning, tachoTargetEndMs, tachoWarned45m]);

  const startTachoDisk = () => {
    const baseSec = tachoRemainingSec > 0 ? tachoRemainingSec : TACHO_FULL_SECONDS;
    const targetEnd = Date.now() + baseSec * 1000;
    const alreadyWarned = baseSec <= TACHO_WARN_SECONDS && tachoWarned45m;
    setTachoRemainingSec(baseSec);
    setTachoTargetEndMs(targetEnd);
    setTachoRunning(true);
    setTachoWarned45m(alreadyWarned);
    saveTachoState({
      running: true,
      remainingSec: baseSec,
      targetEndMs: targetEnd,
      warned45m: alreadyWarned,
    });
  };

  const pauseTachoDisk = () => {
    const rem = tachoTargetEndMs
      ? Math.max(0, Math.round((tachoTargetEndMs - Date.now()) / 1000))
      : tachoRemainingSec;
    setTachoRunning(false);
    setTachoTargetEndMs(null);
    setTachoRemainingSec(rem);
    saveTachoState({
      running: false,
      remainingSec: rem,
      targetEndMs: null,
      warned45m: tachoWarned45m,
    });
  };

  const resetTachoDisk = () => {
    setTachoRunning(false);
    setTachoTargetEndMs(null);
    setTachoRemainingSec(TACHO_FULL_SECONDS);
    setTachoWarned45m(false);
    saveTachoState({
      running: false,
      remainingSec: TACHO_FULL_SECONDS,
      targetEndMs: null,
      warned45m: false,
    });
  };

  const monthlySummary = useMemo(() => getCurrentMonthSummary(tripHistory), [tripHistory]);
  const urgentExpiriesCount = useMemo(() => countUrgentExpiries(expiries), [expiries]);

  const showVoiceToast = (msg: string) => {
    setVoiceToast(msg);
    window.setTimeout(() => {
      setVoiceToast((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const handleVoiceCommand = (rawTranscript: string) => {
    const text = rawTranscript.trim().toLowerCase();
    if (!text) return;

    // 1. Iniciar / pausar / reiniciar disco
    if (text.includes('iniciar disco') || text.includes('empezar disco') || text.includes('arrancar disco') || text.includes('inicia disco')) {
      startTachoDisk();
      const msg = 'Disco de tacógrafo iniciado. Cuatro horas y treinta minutos disponibles.';
      showVoiceToast(`⏱️ ${msg}`);
      speakSpanish(msg);
      return;
    }
    if (text.includes('pausar disco') || text.includes('pausa disco') || text.includes('detener disco')) {
      pauseTachoDisk();
      const msg = 'Disco en pausa.';
      showVoiceToast(`⏸️ ${msg}`);
      speakSpanish(msg);
      return;
    }
    if (text.includes('reiniciar disco') || text.includes('resetear disco')) {
      resetTachoDisk();
      const msg = 'Disco reiniciado a cuatro horas y treinta minutos.';
      showVoiceToast(`↻ ${msg}`);
      speakSpanish(msg);
      return;
    }

    // 2. ¿Dónde duermo cerca? / Parking cercano
    if (
      text.includes('duermo') ||
      text.includes('dormir') ||
      text.includes('parking') ||
      text.includes('descansar') ||
      text.includes('área')
    ) {
      const refCenter = lastGpsCoordsRef.current ?? [
        mapRef.current?.getCenter().lat ?? 40.4168,
        mapRef.current?.getCenter().lng ?? -3.7038,
      ];
      const candidates = areas.length > 0 ? areas : [];
      if (candidates.length === 0) {
        const msg = 'No tengo áreas de descanso cargadas ahora mismo.';
        showVoiceToast(`🅿️ ${msg}`);
        speakSpanish(msg);
        return;
      }
      const distKm = (aLat: number, aLng: number, bLat: number, bLng: number) => {
        const R = 6371;
        const dLat = ((bLat - aLat) * Math.PI) / 180;
        const dLng = ((bLng - aLng) * Math.PI) / 180;
        const h =
          Math.sin(dLat / 2) ** 2 +
          Math.cos((aLat * Math.PI) / 180) *
            Math.cos((bLat * Math.PI) / 180) *
            Math.sin(dLng / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h));
      };
      let nearest = candidates[0];
      let minDist = distKm(refCenter[0], refCenter[1], nearest.lat, nearest.lng);
      for (const area of candidates) {
        const d = distKm(refCenter[0], refCenter[1], area.lat, area.lng);
        if (d < minDist) {
          minDist = d;
          nearest = area;
        }
      }
      setShowServicesGroup(true);
      clearSelection();
      setSelectedArea(nearest);
      mapRef.current?.flyTo([nearest.lat, nearest.lng], Math.max(mapRef.current.getZoom(), 12), {
        animate: true,
        duration: 0.9,
      });
      const msg = `El área más cercana es ${nearest.name}, a unos ${Math.round(minDist)} kilómetros.`;
      showVoiceToast(`🅿️ ${msg}`);
      speakSpanish(msg);
      return;
    }

    // 3. "Ir a <ciudad>"
    const irMatch = text.match(/(?:ir a|navegar a|llévame a|llevame a|ruta a)\s+(.+)/i);
    if (irMatch && irMatch[1]) {
      const targetCity = irMatch[1].replace(/[.?¿!¡]+$/g, '').trim();
      if (targetCity.length >= 2) {
        const originLabel = lastGpsCoordsRef.current ? MY_LOCATION_LABEL : 'Madrid';
        if (lastGpsCoordsRef.current) {
          setOriginGpsCoords({
            lat: lastGpsCoordsRef.current[0],
            lng: lastGpsCoordsRef.current[1],
          });
        }
        onChangeOrigin(originLabel);
        onChangeDest(targetCity);
        const msg = `Calculando ruta hacia ${targetCity}.`;
        showVoiceToast(`🧭 ${msg}`);
        speakSpanish(msg);
        void startTruckWayNavigation(originLabel, targetCity);
        return;
      }
    }

    const fallback = `Entendí "${rawTranscript}". Prueba: ¿Dónde duermo cerca?, Ir a Madrid, o Iniciar disco.`;
    showVoiceToast(`🎙️ ${fallback}`);
    speakSpanish('Prueba a decir: dónde duermo cerca, ir a Madrid, o iniciar disco.');
  };

  const toggleHandsFreeVoice = () => {
    if (voiceActive && voiceRecRef.current) {
      try {
        voiceRecRef.current.stop();
      } catch {
        // ignore
      }
      setVoiceActive(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecCtor) {
      const msg = 'Reconocimiento de voz no disponible en este navegador.';
      showVoiceToast(`🎙️ ${msg}`);
      speakSpanish(msg);
      return;
    }
    try {
      const rec = new RecCtor();
      rec.lang = 'es-ES';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
        setVoiceActive(false);
        handleVoiceCommand(transcript);
      };
      rec.onerror = () => {
        setVoiceActive(false);
        showVoiceToast('🎙️ No se pudo escuchar. Revisa el permiso de micrófono.');
      };
      rec.onend = () => {
        setVoiceActive(false);
      };
      voiceRecRef.current = rec;
      setVoiceActive(true);
      showVoiceToast('🎙️ Escuchando… prueba: "¿Dónde duermo cerca?", "Ir a Madrid", "Iniciar disco"');
      rec.start();
    } catch {
      setVoiceActive(false);
      showVoiceToast('🎙️ No se pudo iniciar el micrófono en este entorno.');
    }
  };

  const openImportModal = () => setIsImportOpen(true);

  const clearSelection = () => {
    setSelectedAlert(null);
    setSelectedArea(null);
    setSelectedSignal(null);
    setSelectedFuel(null);
    setSelectedDock(null);
    setSelectedRestaurant(null);
  };

  // Keep 45-min parking expiry ticker alive
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // Wake Lock API: keep cab screen awake during route
  const requestWakeLock = async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    try {
      const sentinel = await (
        navigator as unknown as {
          wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (ev: string, fn: () => void) => void }> };
        }
      ).wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.('release', () => setWakeLockActive(false));
    } catch {
      setWakeLockActive(false);
    }
  };

  useEffect(() => {
    requestWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      wakeLockRef.current?.release().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [40.4168, -3.7038],
      zoom: 6,
      zoomControl: false,
      attributionControl: true,
    });

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    tileLayerRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    navLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const drawGpsPointOnMap = (
      targetMap: L.Map,
      coords: [number, number],
      accuracyMeters?: number
    ) => {
      const gpsIcon = L.divIcon({
        className: 'truckway-div-icon',
        html: '<div class="tw-gps-dot" aria-label="Posición GPS en vivo"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
      if (!gpsMarkerRef.current) {
        gpsMarkerRef.current = L.marker(coords, {
          icon: gpsIcon,
          zIndexOffset: 1000,
        })
          .bindTooltip('Tu camión (GPS en vivo)', { direction: 'top' })
          .addTo(targetMap);
      } else {
        gpsMarkerRef.current.setLatLng(coords);
      }
      const acc = Math.min(Math.max(accuracyMeters || 30, 15), 2000);
      if (!gpsAccuracyRef.current) {
        gpsAccuracyRef.current = L.circle(coords, {
          radius: acc,
          color: '#3b82f6',
          weight: 1.5,
          fillColor: '#2563eb',
          fillOpacity: 0.16,
        }).addTo(targetMap);
      } else {
        gpsAccuracyRef.current.setLatLng(coords);
        gpsAccuracyRef.current.setRadius(acc);
      }
    };

    // Non-intrusive follow mode: pause auto-follow when driver drags the map
    twFollowUserRef.current = true;
    window.twFollowUser = true;
    const handleDragStart = () => {
      twFollowUserRef.current = false;
      window.twFollowUser = false;
    };
    map.on('dragstart', handleDragStart);

    // Automatic real-time GPS tracking on map load (guarded for preview environments)
    if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      try {
        gpsWatchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => {
            const currentMap = mapRef.current;
            if (!currentMap) return;
            const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
            lastGpsCoordsRef.current = coords;
            lastGpsAccuracyRef.current = pos.coords.accuracy || 30;
            setNavGpsLive(true);
            setGpsBannerMsg(null);
            setGpsBannerType(null);
            drawGpsPointOnMap(currentMap, coords, pos.coords.accuracy);

            if (!hasAutoCenteredGpsRef.current) {
              hasAutoCenteredGpsRef.current = true;
              if (twFollowUserRef.current) {
                currentMap.flyTo(coords, Math.max(currentMap.getZoom(), 14), {
                  animate: true,
                  duration: 1.0,
                });
              }
            } else if (twFollowUserRef.current) {
              currentMap.flyTo(coords, currentMap.getZoom(), {
                animate: true,
                duration: 0.7,
              });
            }
          },
          (err) => {
            setNavGpsLive(false);
            if (err.code === 1) {
              setGpsBannerType('denied');
              setGpsBannerMsg(
                '📍 Permiso de ubicación bloqueado. Actívalo en el candado del navegador para ver tu camión en tiempo real.'
              );
            } else if (err.code === 2 || err.code === 3) {
              setGpsBannerType('searching');
              setGpsBannerMsg('📡 Buscando señal GPS...');
            }
          },
          { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
        );
      } catch {
        setNavGpsLive(false);
        setGpsBannerType('searching');
        setGpsBannerMsg('📡 Buscando señal GPS...');
      }
    }

    const timer = setTimeout(() => map.invalidateSize(), 150);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && mapContainerRef.current
        ? new ResizeObserver(() => map.invalidateSize())
        : null;
    if (resizeObserver && mapContainerRef.current) {
      resizeObserver.observe(mapContainerRef.current);
    }

    return () => {
      map.off('dragstart', handleDragStart);
      if (
        gpsWatchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        'geolocation' in navigator
      ) {
        try {
          navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        } catch {
          // ignore in restricted environments
        }
        gpsWatchIdRef.current = null;
      }
      gpsMarkerRef.current = null;
      gpsAccuracyRef.current = null;
      clearTimeout(timer);
      resizeObserver?.disconnect();
      tileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (activeRoute) {
      setIsRouteDrawerOpen(true);
      clearSelection();
    }
  }, [activeRoute]);

  useEffect(() => {
    if (!focusedAreaId || !mapRef.current) return;
    const target = areas.find((a) => a.id === focusedAreaId);
    if (target) {
      setShowServicesGroup(true);
      mapRef.current.setView([target.lat, target.lng], 12, { animate: true });
      clearSelection();
      setSelectedArea(target);
    }
    onClearFocusedArea();
  }, [focusedAreaId, areas, onClearFocusedArea]);

  // Keep selectedArea synced when occupancy is refreshed in place
  useEffect(() => {
    if (!selectedArea) return;
    const updated = areas.find((a) => a.id === selectedArea.id);
    if (updated && updated !== selectedArea) {
      setSelectedArea(updated);
    }
  }, [areas, selectedArea]);

  const filteredFuelStations = useMemo(() => {
    const source =
      showSpainFuelLayer && mineturLiveActive && mineturStations.length > 0
        ? mineturStations.slice(0, 30)
        : fuelStations;
    if (fleetFilter === 'all') return source;
    return source.filter((s) => s.acceptedCards.includes(fleetFilter));
  }, [fuelStations, mineturStations, mineturLiveActive, showSpainFuelLayer, fleetFilter]);

  const filteredAreasForMap = useMemo(() => {
    if (fleetFilter === 'all') return areas;
    return areas.filter((a) => a.acceptedCards.includes(fleetFilter));
  }, [areas, fleetFilter]);

  // Render all layers grouped into the 3 cab filter toggles
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (showAlertsGroup) {
      alerts.forEach((alert) => {
        const marker = L.marker([alert.lat, alert.lng], {
          icon: createPinIcon(alert.category),
        });
        marker.on('click', () => {
          clearSelection();
          setSelectedAlert(alert);
        });
        marker.addTo(group);
      });
    }

    if (showRestrictionsGroup) {
      signals.forEach((signal) => {
        const marker = L.marker([signal.lat, signal.lng], {
          icon: createPinIcon('senal'),
        });
        marker.on('click', () => {
          clearSelection();
          setSelectedSignal(signal);
        });
        marker.addTo(group);
      });

      docks.forEach((dock) => {
        const marker = L.marker([dock.lat, dock.lng], {
          icon: createPinIcon('muelle'),
        });
        marker.on('click', () => {
          clearSelection();
          setSelectedDock(dock);
        });
        marker.addTo(group);
      });
    }

    if (showServicesGroup || showSpainFuelLayer) {
      if (showServicesGroup) {
        filteredAreasForMap.forEach((area) => {
          const eff = getEffectiveOccupancy(area, nowTick);
          const marker = L.marker([area.lat, area.lng], {
            icon: createPinIcon('area', eff.pinKey),
          });
          marker.on('click', () => {
            clearSelection();
            setSelectedArea(area);
          });
          marker.addTo(group);
        });

        restaurants.forEach((rest) => {
          const marker = L.marker([rest.lat, rest.lng], {
            icon: createPinIcon('restaurante'),
          });
          marker.on('click', () => {
            clearSelection();
            setSelectedRestaurant(rest);
          });
          marker.addTo(group);
        });
      }

      if (showSpainFuelLayer || showServicesGroup) {
        filteredFuelStations.forEach((station) => {
          const marker = L.marker([station.lat, station.lng], {
            icon: createPinIcon('gasoil'),
          });
          marker.on('click', () => {
            clearSelection();
            setSelectedFuel(station);
          });
          marker.addTo(group);
        });
      }
    }
  }, [
    alerts,
    filteredAreasForMap,
    signals,
    docks,
    filteredFuelStations,
    restaurants,
    showAlertsGroup,
    showServicesGroup,
    showSpainFuelLayer,
    showRestrictionsGroup,
    nowTick,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    const group = routeLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    if (!activeRoute) return;

    // Google Maps-style double-border blue route line
    L.polyline(activeRoute.coordinates, {
      color: '#1d4ed8',
      weight: 10,
      opacity: 0.92,
      lineJoin: 'round',
      lineCap: 'round',
    }).addTo(group);

    const routeLine = L.polyline(activeRoute.coordinates, {
      color: '#3b82f6',
      weight: 6,
      opacity: 1,
      lineJoin: 'round',
      lineCap: 'round',
    }).addTo(group);

    L.marker(activeRoute.originCoords, { icon: createPinIcon('origin') })
      .bindTooltip(`Origen: ${activeRoute.originName}`, { direction: 'top' })
      .addTo(group);

    L.marker(activeRoute.destinationCoords, { icon: createPinIcon('dest') })
      .bindTooltip(`Destino: ${activeRoute.destinationName}`, { direction: 'top' })
      .addTo(group);

    activeRoute.stops
      .filter((s) => s.type === 'tachograph_4h30' || s.type === 'tachograph_9h')
      .forEach((stop) => {
        L.marker([stop.lat, stop.lng], { icon: createPinIcon('tacho') })
          .bindTooltip(stop.title, { direction: 'top' })
          .addTo(group);
      });

    map.fitBounds(routeLine.getBounds(), { padding: [48, 48] });

    const origCountry = detectEuropeanCountry(
      activeRoute.originName,
      activeRoute.originCoords[0],
      activeRoute.originCoords[1]
    );
    const destCountry = detectEuropeanCountry(
      activeRoute.destinationName,
      activeRoute.destinationCoords[0],
      activeRoute.destinationCoords[1]
    );
    if (destCountry && (destCountry !== origCountry || destCountry !== 'ES')) {
      setActiveCountryRuleCode(destCountry);
    }
  }, [activeRoute]);

  const counts = useMemo(() => {
    const alertsCount = alerts.length;
    const servicesCount = filteredAreasForMap.length + filteredFuelStations.length + restaurants.length;
    const restrictionsCount = signals.length + docks.length;
    return {
      alerts: alertsCount,
      services: servicesCount,
      restrictions: restrictionsCount,
    };
  }, [alerts, signals, filteredAreasForMap, docks, filteredFuelStations, restaurants]);

  const toggleDayNightMode = () => {
    setMapTheme((t) => {
      const next = t === 'dark' ? 'day' : 'dark';
      showTwToast(
        next === 'day' ? '☀️ Modo Día (alto contraste)' : '🌙 Modo Noche (descanso visual)',
        'info'
      );
      return next;
    });
    requestWakeLock();
  };

  const stopTruckWayNavigation = () => {
    // Keep persistent live GPS watchPosition and blue dot active outside route navigation
    navLayerRef.current?.clearLayers();
    setIsNavActive(false);
    setNavLoading(false);
    setNavError(null);
    setNavSteps([]);
    setNavStepIndex(0);
    setNavDistanceKm(0);
    setNavOrderedLabels([]);
    setNavIntermediateCount(0);
    setNavUsedOptimizedOrder(false);
    setIsNavHudExpanded(false);
    setActiveCountryRuleCode(null);
  };

  const startTruckWayNavigation = async (origenArg?: string, destinoArg?: string) => {
    const origen = (origenArg ?? routeOriginInput).trim();
    const destino = (destinoArg ?? routeDestInput).trim();
    const midQueries = extraStops.map((s) => s.trim()).filter((s) => s.length > 0);
    if (!origen || !destino) {
      setNavError('Introduce un origen y un destino para navegar.');
      return;
    }

    const map = mapRef.current;
    const navGroup = navLayerRef.current;
    if (!map || !navGroup) return;

    onChangeOrigin(origen);
    onChangeDest(destino);
    setNavLoading(true);
    setNavError(null);
    clearSelection();
    requestWakeLock();

    try {
      const isOriginCurrentLocation =
        origen.toLowerCase() === MY_LOCATION_LABEL.toLowerCase();

      let originPoint: { lat: number; lng: number; label: string };
      if (isOriginCurrentLocation) {
        if (originGpsCoords) {
          originPoint = {
            lat: originGpsCoords.lat,
            lng: originGpsCoords.lng,
            label: MY_LOCATION_LABEL,
          };
        } else if (lastGpsCoordsRef.current) {
          const [lat, lng] = lastGpsCoordsRef.current;
          setOriginGpsCoords({ lat, lng });
          originPoint = { lat, lng, label: MY_LOCATION_LABEL };
        } else if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              maximumAge: 3000,
              timeout: 10000,
            });
          });
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          lastGpsCoordsRef.current = [lat, lng];
          lastGpsAccuracyRef.current = pos.coords.accuracy || 30;
          setOriginGpsCoords({ lat, lng });
          setNavGpsLive(true);
          drawOrUpdateGpsDot([lat, lng], pos.coords.accuracy);
          originPoint = { lat, lng, label: MY_LOCATION_LABEL };
        } else {
          throw new Error('GPS no disponible para usar tu ubicación actual como origen.');
        }
      } else {
        originPoint = await geocodePlaceNominatim(origen);
      }

      const otherQueries = [...midQueries, destino];
      const otherGeocoded = await Promise.all(
        otherQueries.map((q) => geocodePlaceNominatim(q))
      );
      const geocodedPts = [originPoint, ...otherGeocoded];
      const useTripOptimize = geocodedPts.length >= 3 && optimizeStopOrder;
      const coordStr = geocodedPts.map((p) => `${p.lng},${p.lat}`).join(';');

      // Read truck dimensions from tw_truck_profile (fallback to active vehicle truckDimensions)
      let storedHeightM = truckDimensions.heightM || 4.0;
      let storedWeightKg = Math.max(1500, Math.round((truckDimensions.weightT || 40) * 1000));
      let storedLengthM = truckDimensions.lengthM || 16.5;
      let storedWidthM = 2.55;
      let storedAdr = Boolean(truckDimensions.adr);
      try {
        const rawProf = window.localStorage.getItem('tw_truck_profile');
        if (rawProf) {
          const parsedProf = JSON.parse(rawProf) as {
            categoria?: string;
            altura?: number;
            peso?: number;
            longitud?: number;
            anchura?: number;
            adr?: boolean;
          };
          if (typeof parsedProf.altura === 'number' && parsedProf.altura > 1.5) {
            storedHeightM = parsedProf.altura;
          }
          if (typeof parsedProf.peso === 'number' && parsedProf.peso > 0) {
            storedWeightKg =
              parsedProf.peso > 100 ? Math.round(parsedProf.peso) : Math.round(parsedProf.peso * 1000);
          } else if (parsedProf.categoria === 'megacamion_60t') {
            storedWeightKg = 60000;
            storedLengthM = 25.25;
          } else if (parsedProf.categoria === 'rigido_3ejes_26t') {
            storedWeightKg = 26000;
            storedLengthM = 12.0;
          } else if (parsedProf.categoria === 'rigido_2ejes_18t') {
            storedWeightKg = 18000;
            storedLengthM = 10.0;
          } else if (parsedProf.categoria === 'ligero_75t') {
            storedWeightKg = 7500;
            storedLengthM = 7.5;
          } else if (parsedProf.categoria === 'furgon_35t') {
            storedWeightKg = 3500;
            storedLengthM = 6.0;
            storedHeightM = 2.6;
            storedWidthM = 2.1;
          }
          if (typeof parsedProf.longitud === 'number' && parsedProf.longitud > 3) {
            storedLengthM = parsedProf.longitud;
          }
          if (typeof parsedProf.anchura === 'number' && parsedProf.anchura > 1.5) {
            storedWidthM = parsedProf.anchura;
          }
          if (typeof parsedProf.adr === 'boolean') {
            storedAdr = parsedProf.adr;
          }
        }
      } catch {
        // Ignore storage read errors
      }

      // If multi-stop optimization is enabled, compute optimal stop order first via OSRM /trip
      let orderedPts = geocodedPts;
      let osrmFallbackBest: {
        distance: number;
        geometry?: { coordinates?: Array<[number, number]> };
        legs?: Array<{ steps?: OsrmStep[] }>;
      } | null = null;

      if (useTripOptimize) {
        try {
          const tripUrl = `https://router.project-osrm.org/trip/v1/driving/${coordStr}?source=first&roundtrip=false&overview=full&geometries=geojson&steps=true`;
          const tripRes = await fetch(tripUrl);
          if (tripRes.ok) {
            const tripData = (await tripRes.json()) as {
              trips?: Array<{
                distance: number;
                geometry?: { coordinates?: Array<[number, number]> };
                legs?: Array<{ steps?: OsrmStep[] }>;
              }>;
              waypoints?: Array<{ waypoint_index?: number }>;
            };
            if (Array.isArray(tripData.waypoints) && tripData.waypoints.length === geocodedPts.length) {
              orderedPts = geocodedPts
                .map((pt, idx) => ({ pt, order: tripData.waypoints?.[idx]?.waypoint_index ?? idx }))
                .sort((a, b) => a.order - b.order)
                .map((x) => x.pt);
            }
            osrmFallbackBest = tripData.trips?.[0] ?? null;
          }
        } catch {
          // Keep user order if optimization endpoint fails
        }
      }

      const finalOrigin = orderedPts[0];
      const finalDest = orderedPts[orderedPts.length - 1];
      const finalMids = orderedPts.slice(1, -1);

      let latLngs: Array<[number, number]> = [];
      let distKm = 0;
      let parsedSteps: NavStepItem[] = [];
      let usedEngine: 'tomtom' | 'osrm' = 'osrm';
      let trafficDelayMin = 0;
      let engineNote: string | null = null;

      // 1) Primary engine: server-side TomTom Truck Routing proxy (traffic=true, es-ES, truck profile)
      try {
        const ttRes = await fetch('/api/tomtom/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            waypoints: orderedPts.map((p) => ({ lat: p.lat, lng: p.lng })),
            truckProfile: {
              heightM: storedHeightM,
              weightKg: storedWeightKg,
              lengthM: storedLengthM,
              widthM: storedWidthM,
              adr: storedAdr,
            },
          }),
        });
        const ttData = (await ttRes.json()) as {
          configured?: boolean;
          error?: string;
          route?: {
            distanceKm: number;
            trafficDelaySeconds: number;
            points: Array<[number, number]>;
            instructions: NavStepItem[];
          };
        };
        if (ttRes.ok && ttData.route && ttData.route.points.length >= 2) {
          usedEngine = 'tomtom';
          latLngs = ttData.route.points;
          distKm = Math.max(0.1, ttData.route.distanceKm);
          trafficDelayMin = Math.round((ttData.route.trafficDelaySeconds || 0) / 60);
          parsedSteps = ttData.route.instructions ?? [];
          engineNote = null;
        } else if (ttData.configured === false) {
          engineNote = 'Ruta provisional OSRM (añade TOMTOM_API_KEY en Settings > Secrets).';
        }
      } catch {
        engineNote = 'TomTom no disponible ahora; mostrando ruta alternativa OSRM.';
      }

      // 2) Fallback to OSRM if TomTom key is not set yet or temporarily unreachable
      if (latLngs.length < 2) {
        let best = osrmFallbackBest;
        if (!best) {
          const orderedCoordStr = orderedPts.map((p) => `${p.lng},${p.lat}`).join(';');
          const osrmRes = await fetch(
            `https://router.project-osrm.org/route/v1/driving/${orderedCoordStr}?overview=full&geometries=geojson&steps=true`
          );
          if (!osrmRes.ok) {
            throw new Error('El servidor de rutas no respondió. Inténtalo de nuevo.');
          }
          const osrmData = (await osrmRes.json()) as {
            routes?: Array<{
              distance: number;
              geometry?: { coordinates?: Array<[number, number]> };
              legs?: Array<{ steps?: OsrmStep[] }>;
            }>;
          };
          best = osrmData.routes?.[0] ?? null;
        }

        const rawCoords = best?.geometry?.coordinates;
        if (!best || !rawCoords || rawCoords.length < 2) {
          throw new Error('No se pudo trazar una ruta por carretera entre esos puntos.');
        }

        latLngs = rawCoords.map(([lng, lat]) => [lat, lng]);
        distKm = Math.max(0.1, best.distance / 1000);
        const rawSteps = (best.legs ?? []).flatMap((leg) => leg.steps ?? []);
        parsedSteps = rawSteps
          .map((s) => ({
            instruction: translateOsrmManeuver(s),
            distanceKm: s.distance / 1000,
          }))
          .filter((s) => s.instruction.length > 0);
      }

      if (parsedSteps.length === 0) {
        parsedSteps.push({
          instruction: `Sigue la ruta azul hacia ${finalDest.label} · ${distKm.toFixed(1)} km`,
          distanceKm: distKm,
        });
      }

      navGroup.clearLayers();
      // Google Maps-style double-border blue route line (#1d4ed8 base weight 10 + #3b82f6 top weight 6)
      L.polyline(latLngs, {
        color: '#1d4ed8',
        weight: 10,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(navGroup);

      const blueLine = L.polyline(latLngs, {
        color: '#3b82f6',
        weight: 6,
        opacity: 1,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(navGroup);

      L.marker([finalOrigin.lat, finalOrigin.lng], { icon: createPinIcon('origin') })
        .bindTooltip(`1. Origen: ${finalOrigin.label}`, { direction: 'top' })
        .addTo(navGroup);

      finalMids.forEach((mid, i) => {
        const stopNum = i + 2;
        const midIcon = L.divIcon({
          className: 'truckway-div-icon',
          html: `<div style="width:28px;height:28px;border-radius:9999px;background:#0ea5e9;border:2.5px solid #ffffff;color:#082f49;font-weight:900;font-size:13px;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 10px rgba(0,0,0,0.45);">${stopNum}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        L.marker([mid.lat, mid.lng], { icon: midIcon })
          .bindTooltip(`${stopNum}. Parada: ${mid.label} (+45 min muelle)`, { direction: 'top' })
          .addTo(navGroup);
      });

      L.marker([finalDest.lat, finalDest.lng], { icon: createPinIcon('dest') })
        .bindTooltip(`${orderedPts.length}. Destino: ${finalDest.label}`, { direction: 'top' })
        .addTo(navGroup);

      map.fitBounds(blueLine.getBounds(), { padding: [104, 48] });

      setNavOriginLabel(finalOrigin.label);
      setNavDestLabel(finalDest.label);
      setNavOrderedLabels(orderedPts.map((p) => p.label));
      setNavIntermediateCount(finalMids.length);
      setNavUsedOptimizedOrder(useTripOptimize);
      setNavDistanceKm(distKm);
      setNavSteps(parsedSteps);
      setNavStepIndex(0);
      setNavEngine(usedEngine);
      setNavTrafficDelayMin(trafficDelayMin);
      setNavEngineNote(engineNote);
      setIsNavActive(true);
      setIsRouteDrawerOpen(false);
      setIsSearchOpen(false);
      // Detect international destination country rules for HUD notice
      const originCountry = detectEuropeanCountry(
        finalOrigin.label,
        finalOrigin.lat,
        finalOrigin.lng
      );
      const destCountry = detectEuropeanCountry(finalDest.label, finalDest.lat, finalDest.lng);
      if (destCountry && (destCountry !== originCountry || destCountry !== 'ES')) {
        setActiveCountryRuleCode(destCountry);
      } else {
        setActiveCountryRuleCode(null);
      }
      // Pause auto-follow so the full fitted route remains visible until the driver taps 🎯
      twFollowUserRef.current = false;
      window.twFollowUser = false;
    } catch (err: unknown) {
      setNavError(
        err instanceof Error ? err.message : 'No se pudo iniciar la navegación visual.'
      );
    } finally {
      setNavLoading(false);
    }
  };

  const drawOrUpdateGpsDot = (coords: [number, number], accuracyMeters?: number) => {
    const currentMap = mapRef.current;
    if (!currentMap) return;
    const gpsIcon = L.divIcon({
      className: 'truckway-div-icon',
      html: '<div class="tw-gps-dot" aria-label="Posición GPS en vivo"></div>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    if (!gpsMarkerRef.current) {
      gpsMarkerRef.current = L.marker(coords, {
        icon: gpsIcon,
        zIndexOffset: 1000,
      })
        .bindTooltip('Tu ubicación GPS', { direction: 'top' })
        .addTo(currentMap);
    } else {
      gpsMarkerRef.current.setLatLng(coords);
    }
    const acc = Math.min(Math.max(accuracyMeters || 30, 15), 2000);
    if (!gpsAccuracyRef.current) {
      gpsAccuracyRef.current = L.circle(coords, {
        radius: acc,
        color: '#3b82f6',
        weight: 1.5,
        fillColor: '#2563eb',
        fillOpacity: 0.16,
      }).addTo(currentMap);
    } else {
      gpsAccuracyRef.current.setLatLng(coords);
      gpsAccuracyRef.current.setRadius(acc);
    }
  };

  const centerOnMyLocation = () => {
    twFollowUserRef.current = true;
    window.twFollowUser = true;

    const currentMap = mapRef.current;
    if (lastGpsCoordsRef.current && currentMap) {
      drawOrUpdateGpsDot(lastGpsCoordsRef.current, lastGpsAccuracyRef.current);
      currentMap.flyTo(lastGpsCoordsRef.current, Math.max(currentMap.getZoom(), 15), {
        animate: true,
        duration: 0.85,
      });
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setRecenterMsg('GPS no disponible en este navegador.');
      setTimeout(() => setRecenterMsg(null), 3200);
      return;
    }

    setIsRecentering(true);
    setRecenterMsg(null);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
          lastGpsCoordsRef.current = coords;
          lastGpsAccuracyRef.current = pos.coords.accuracy || 30;
          hasAutoCenteredGpsRef.current = true;
          setNavGpsLive(true);
          setGpsBannerMsg(null);
          setGpsBannerType(null);
          drawOrUpdateGpsDot(coords, pos.coords.accuracy);
          mapRef.current?.flyTo(coords, Math.max(mapRef.current.getZoom(), 15), {
            animate: true,
            duration: 1.0,
          });
          setIsRecentering(false);
        },
        (err) => {
          setIsRecentering(false);
          if (err.code === 1) {
            setGpsBannerType('denied');
            setGpsBannerMsg(
              '📍 Permiso de ubicación bloqueado. Actívalo en el candado del navegador para ver tu camión en tiempo real.'
            );
            setRecenterMsg('Activa el permiso de ubicación para centrar el mapa.');
          } else if (err.code === 2 || err.code === 3) {
            setGpsBannerType('searching');
            setGpsBannerMsg('📡 Buscando señal GPS...');
            setRecenterMsg('Buscando señal GPS...');
          }
          setTimeout(() => setRecenterMsg(null), 3500);
        },
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
      );
    } catch {
      setIsRecentering(false);
      setGpsBannerType('searching');
      setGpsBannerMsg('📡 Buscando señal GPS...');
    }
  };

  useEffect(() => {
    window.startTruckWayNavigation = startTruckWayNavigation;
    window.stopTruckWayNavigation = stopTruckWayNavigation;
    window.centerOnMyLocation = centerOnMyLocation;
    return () => {
      delete window.startTruckWayNavigation;
      delete window.stopTruckWayNavigation;
      delete window.centerOnMyLocation;
    };
  });

  const resolveCurrentCoords = (): Promise<{ coords: [number, number]; source: string }> => {
    const center = mapRef.current?.getCenter();
    const fallback: [number, number] = center ? [center.lat, center.lng] : [40.4168, -3.7038];
    if (!navigator.geolocation) {
      return Promise.resolve({ coords: fallback, source: 'Centro actual del mapa' });
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            coords: [pos.coords.latitude, pos.coords.longitude],
            source: 'GPS en vivo del dispositivo',
          });
        },
        () => {
          resolve({ coords: fallback, source: 'Centro actual del mapa (sin señal GPS)' });
        },
        { enableHighAccuracy: true, timeout: 4000 }
      );
    });
  };

  const handleOpenGpsLauncher = async () => {
    requestWakeLock();
    const { coords, source } = await resolveCurrentCoords();
    setGpsLauncherCoords(coords);
    setGpsLauncherSource(source);
    if (source.startsWith('GPS')) {
      mapRef.current?.setView(coords, 12, { animate: true });
    }
    setIsGpsModalOpen(true);
  };

  const copySosPayload = async (coords: [number, number]) => {
    const [lat, lng] = coords;
    const gmaps = googleMapsLink(lat, lng);
    const text = `🚨 EMERGENCIA CAMIÓN (TruckWay SOS)\nCoordenadas exactas: ${lat.toFixed(5)}, ${lng.toFixed(5)}\nGoogle Maps: ${gmaps}`;
    try {
      await navigator.clipboard.writeText(text);
      setSosCopied(true);
    } catch {
      setSosCopied(false);
    }
  };

  const handleOpenSos = async () => {
    requestWakeLock();
    const { coords } = await resolveCurrentCoords();
    setSosCoords(coords);
    await copySosPayload(coords);
    setIsSosModalOpen(true);
  };

  const handleOpenReportSheet = () => {
    if (mapRef.current) {
      const center = mapRef.current.getCenter();
      setReportCoords([center.lat, center.lng]);
    }
    setGpsStatus(null);
    setIsReportOpen(true);
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS no disponible en este navegador');
      return;
    }
    setGpsStatus('Localizando...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        setReportCoords(coords);
        mapRef.current?.setView(coords, 11, { animate: true });
        setGpsStatus('Ubicación GPS fijada');
      },
      () => {
        setGpsStatus('Sin permiso GPS; usando centro del mapa');
      },
      { enableHighAccuracy: true, timeout: 5000 }
    );
  };

  const handleQuickReport = async (category: AlertCategory) => {
    if (reportSubmitting) return;
    setReportSubmitting(true);
    try {
      const center = mapRef.current?.getCenter();
      const [lat, lng] = reportCoords ?? (center ? [center.lat, center.lng] : [40.4168, -3.7038]);
      await onCreateAlert({
        category,
        road: reportRoad.trim() || 'Autovía en ruta',
        description: reportNote.trim(),
        lat,
        lng,
      });
      setShowAlertsGroup(true);
      setReportRoad('');
      setReportNote('');
      setVoiceFeedback(null);
      setIsReportOpen(false);
    } finally {
      setReportSubmitting(false);
    }
  };

  const supportsSpeechDictation =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const handleVoiceReportDictate = () => {
    if (!supportsSpeechDictation || isVoiceDictating) return;
    const Ctor = ((window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      start: () => void;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
    };

    const rec = new Ctor();
    rec.lang = 'es-ES';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setVoiceFeedback('Escuchando: di por ejemplo "Radar A-2 km 120 sentido Madrid"...');
    setIsVoiceDictating(true);

    rec.onresult = (e) => {
      const text = (e.results[0]?.[0]?.transcript || '').trim();
      if (!text) return;
      const roadMatch = text.match(/\b(AP-\d+|A-\d+|N-\d+|M-\d+|A\d+)\b/i);
      const kmMatch = text.match(/\b(km|pk)\s*(\d+)/i);
      if (roadMatch) {
        setReportRoad(`${roadMatch[1].toUpperCase()}${kmMatch ? ` · PK ${kmMatch[2]}` : ''}`);
      }
      setReportNote(text);
      const lower = text.toLowerCase();
      let autoCat: AlertCategory | null = null;
      if (lower.includes('radar')) autoCat = 'radar';
      else if (lower.includes('atasco') || lower.includes('retención') || lower.includes('retencion')) autoCat = 'trafico';
      else if (lower.includes('accidente')) autoCat = 'accidente';
      else if (lower.includes('obra')) autoCat = 'obra';
      setVoiceFeedback(
        autoCat
          ? `Dictado listo ("${text}"). Pulsa ${autoCat.toUpperCase()} para confirmar o edita antes.`
          : `Dictado capturado: "${text}". Elige el tipo de alerta abajo.`
      );
    };
    rec.onerror = () => {
      setIsVoiceDictating(false);
      setVoiceFeedback('No se pudo captar la voz. Reintenta o toca el botón directamente.');
    };
    rec.onend = () => setIsVoiceDictating(false);
    rec.start();
  };

  const handleRouteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    requestWakeLock();
    if (!routeOriginInput.trim() || !routeDestInput.trim()) return;
    onCalculateRoute(routeOriginInput, routeDestInput, truckDimensions);
  };

  const handleCopyDockCoords = async (lat: number, lng: number) => {
    try {
      await navigator.clipboard.writeText(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1800);
    } catch {
      setCopiedCoords(false);
    }
  };

  const activeCountryInfo =
    EUROPEAN_COUNTRIES.find((c) => c.code === selectedCountryCode) ?? EUROPEAN_COUNTRIES[0];

  return (
    <div className="relative flex flex-col lg:flex-row h-full w-full overflow-hidden bg-[#090B0E]">
      {/* Map Canvas Container */}
      <div
        className={`relative flex-1 h-full min-h-[360px] ${
          mapTheme === 'dark' ? 'tw-dark-map' : 'map-theme-day'
        }`}
      >
        <div ref={mapContainerRef} className="absolute inset-0 z-0 h-full w-full" />

        {/* Map Top Header Overlay: Green Navigation HUD + Compact Origen→Destino Bar + Existing Controls */}
        <div
          className="pointer-events-none absolute left-3 right-3 z-[400] flex flex-col gap-2 max-w-4xl"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        >
          {/* Ultra-compact Google Maps-style Green Navigation Bar (#tw-nav-hud, max 76px, 2 short lines) */}
          <div className={`${isNavActive ? 'flex' : 'hidden'} pointer-events-auto flex-col gap-1.5 mt-[10px]`}>
            <div
              id="tw-nav-hud"
              onClick={() => setIsNavHudExpanded((v) => !v)}
              role="region"
              aria-label="Navegación paso a paso"
              title="Pulsa para ver paradas y controles"
              className="flex items-center justify-between gap-2.5 max-h-[76px] px-[12px] py-[8px] rounded-[14px] bg-[#0d6840] border border-emerald-300/45 text-white shadow-[0_10px_24px_rgba(0,0,0,0.48)] cursor-pointer select-none overflow-hidden"
            >
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  <Navigation className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
                  <div
                    id="tw-nav-instruction"
                    className="text-[14px] font-display font-extrabold leading-tight text-white whitespace-nowrap overflow-hidden text-ellipsis"
                  >
                    {navSteps[navStepIndex]?.instruction ||
                      (navDestLabel ? `Sigue hacia ${navDestLabel}` : 'Iniciando navegación...')}
                  </div>
                  <div
                    id="tw-nav-meta"
                    className="text-[11px] font-mono-num tabular-nums font-semibold text-emerald-100 leading-tight whitespace-nowrap overflow-hidden text-ellipsis"
                  >
                    🚛 {truckDimensions.heightM.toFixed(1)}m · {Math.round(truckDimensions.weightT)}t ·{' '}
                    {Math.round(navDistanceKm)} km · ~
                    {formatTruckEta68(navDistanceKm, navIntermediateCount * 45 + navTrafficDelayMin)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stopTruckWayNavigation();
                }}
                aria-label="Cerrar navegación"
                title="Cerrar navegación"
                className="min-w-[48px] min-h-[48px] -mr-1 rounded-xl bg-black/25 hover:bg-red-600/80 border border-white/20 text-white font-extrabold text-base flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Discreet international country rule notice below compact HUD */}
            {activeCountryRuleCode && TW_COUNTRY_RULES[activeCountryRuleCode] && !isNavHudExpanded && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCountryCode(activeCountryRuleCode);
                  setIsCountryModalOpen(true);
                }}
                className="w-fit max-w-full px-2.5 py-1 rounded-lg bg-[#0f172a]/92 border border-sky-400/40 text-[11px] font-semibold text-sky-100 shadow-lg flex items-center gap-1.5 whitespace-nowrap overflow-hidden text-ellipsis cursor-pointer hover:border-sky-300/70"
              >
                <span>{TW_COUNTRY_RULES[activeCountryRuleCode].flag}</span>
                <span className="font-bold text-white">{activeCountryRuleCode}:</span>
                <span className="truncate">{TW_COUNTRY_RULES[activeCountryRuleCode].summary}</span>
              </button>
            )}

            {/* Expandable details panel (only shown after tapping #tw-nav-hud) */}
            {isNavHudExpanded && (
              <div className="rounded-[14px] bg-[#0a5233]/96 border border-emerald-300/35 px-3 py-2.5 text-white shadow-xl space-y-2 backdrop-blur-md">
                {(navOrderedLabels.length > 0 || (navOriginLabel && navDestLabel)) && (
                  <div className="text-xs font-bold text-white/95 leading-snug">
                    {navUsedOptimizedOrder ? '✨ Orden optimizado: ' : 'Paradas: '}
                    {navOrderedLabels.length > 0
                      ? navOrderedLabels.join(' → ')
                      : `${navOriginLabel} → ${navDestLabel}`}
                    {navIntermediateCount > 0 && (
                      <span className="font-normal text-emerald-200">
                        {' '}
                        (+{navIntermediateCount * 45}m muelle)
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-emerald-100">
                  <span>{navDistanceKm.toFixed(1)} km</span>
                  <span>·</span>
                  <span>{navEngine === 'tomtom' ? 'TomTom Camión · Tráfico real' : 'OSRM'}</span>
                  {navTrafficDelayMin > 0 && (
                    <>
                      <span>·</span>
                      <span className="text-amber-200">+{navTrafficDelayMin}m tráfico</span>
                    </>
                  )}
                  {navGpsLive && (
                    <>
                      <span>·</span>
                      <span className="text-sky-200">GPS activo</span>
                    </>
                  )}
                </div>

                {navEngineNote && (
                  <div className="text-[11px] text-sky-100">ℹ️ {navEngineNote}</div>
                )}

                {activeCountryRuleCode && TW_COUNTRY_RULES[activeCountryRuleCode] && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCountryCode(activeCountryRuleCode);
                      setIsCountryModalOpen(true);
                    }}
                    className="w-full text-left rounded-lg bg-sky-500/20 border border-sky-300/40 px-2.5 py-1.5 text-[11px] text-sky-50 hover:bg-sky-500/30 transition-colors cursor-pointer"
                  >
                    <div className="font-bold text-white">
                      {TW_COUNTRY_RULES[activeCountryRuleCode].flag}{' '}
                      {TW_COUNTRY_RULES[activeCountryRuleCode].name} ({activeCountryRuleCode}) ·
                      Ficha rápida
                    </div>
                    <div className="text-sky-100 mt-0.5">
                      {TW_COUNTRY_RULES[activeCountryRuleCode].summary}
                    </div>
                  </button>
                )}

                <div className="text-[11px] font-bold text-amber-200">
                  ⚠️ Verifica gálibos, peso y ADR en GPS oficial
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/15">
                  <div className="flex items-center gap-1.5">
                    {navSteps.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setNavStepIndex((i) => Math.max(0, i - 1))}
                          disabled={navStepIndex <= 0}
                          aria-label="Indicación anterior"
                          className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-black/25 hover:bg-black/35 disabled:opacity-40 text-xs font-bold text-white"
                        >
                          ◀
                        </button>
                        <span className="text-[11px] font-mono-num font-bold text-emerald-100 px-1">
                          {navStepIndex + 1}/{navSteps.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setNavStepIndex((i) => Math.min(navSteps.length - 1, i + 1))}
                          disabled={navStepIndex >= navSteps.length - 1}
                          aria-label="Siguiente indicación"
                          className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-black/25 hover:bg-black/35 disabled:opacity-40 text-xs font-bold text-white"
                        >
                          ▶
                        </button>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => (tachoRunning ? pauseTachoDisk() : startTachoDisk())}
                    className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-mono-num font-extrabold whitespace-nowrap cursor-pointer ${
                      tachoRemainingSec <= TACHO_WARN_SECONDS && tachoRunning
                        ? 'bg-orange-500 text-slate-950 border-orange-200 animate-pulse'
                        : 'bg-black/25 hover:bg-black/35 text-white border-white/25'
                    }`}
                  >
                    ⏱️ {tachoRunning ? formatCountdownHMS(tachoRemainingSec) : 'Iniciar disco'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Single Compact Floating Top Bar: ☰ + Origen → Destino + Blue 🧭 Ir */}
          {!isNavActive && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                startTruckWayNavigation(routeOriginInput, routeDestInput);
              }}
              className="pointer-events-auto tw-cab-surface rounded-2xl bg-[#11151E]/95 border border-white/14 p-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.48)] backdrop-blur-md"
              aria-label="Buscador rápido de ruta"
            >
              <datalist id="truckway-hubs-quick">
                {LOGISTICS_HUBS.map((h) => (
                  <option key={`q-${h.name}`} value={h.name} />
                ))}
              </datalist>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsMenuOpen(true)}
                  aria-label="Abrir menú TruckWay"
                  title="Menú de capas y herramientas"
                  className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] rounded-xl bg-white/6 hover:bg-white/12 text-white text-xl font-bold flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  ☰
                </button>

                <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-extrabold text-sky-400 pointer-events-none">
                      A
                    </span>
                    <input
                      type="text"
                      list="truckway-hubs-quick"
                      value={routeOriginInput}
                      onFocus={() => setShowOriginGpsOption(true)}
                      onBlur={() => {
                        window.setTimeout(() => setShowOriginGpsOption(false), 180);
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        onChangeOrigin(val);
                        if (val.trim().toLowerCase() !== MY_LOCATION_LABEL.toLowerCase()) {
                          setOriginGpsCoords(null);
                        }
                        if (navError) setNavError(null);
                      }}
                      placeholder="Origen"
                      aria-label="Origen de la ruta"
                      className="tw-cab-input w-full min-h-[48px] pl-6 pr-12 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setShowOriginGpsOption(false);
                        setNavError(null);
                        if (lastGpsCoordsRef.current) {
                          const [lat, lng] = lastGpsCoordsRef.current;
                          setOriginGpsCoords({ lat, lng });
                          onChangeOrigin(MY_LOCATION_LABEL);
                          drawOrUpdateGpsDot([lat, lng], lastGpsAccuracyRef.current);
                        }
                        if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
                          if (!lastGpsCoordsRef.current) {
                            setNavError('GPS no disponible en este navegador.');
                          }
                          return;
                        }
                        setOriginGpsLoading(true);
                        try {
                          navigator.geolocation.getCurrentPosition(
                            (pos) => {
                              const lat = pos.coords.latitude;
                              const lng = pos.coords.longitude;
                              lastGpsCoordsRef.current = [lat, lng];
                              lastGpsAccuracyRef.current = pos.coords.accuracy || 30;
                              setOriginGpsCoords({ lat, lng });
                              onChangeOrigin(MY_LOCATION_LABEL);
                              setNavGpsLive(true);
                              setGpsBannerMsg(null);
                              setGpsBannerType(null);
                              drawOrUpdateGpsDot([lat, lng], pos.coords.accuracy);
                              setOriginGpsLoading(false);
                            },
                            (err) => {
                              setOriginGpsLoading(false);
                              if (!lastGpsCoordsRef.current) {
                                if (err.code === 1) {
                                  setGpsBannerType('denied');
                                  setGpsBannerMsg(
                                    '📍 Permiso de ubicación bloqueado. Actívalo en el candado del navegador para ver tu camión en tiempo real.'
                                  );
                                  showTwToast('📍 GPS bloqueado — activa el permiso', 'warning');
                                  setNavError('Activa el permiso de ubicación para usar tu posición como origen.');
                                } else if (err.code === 2 || err.code === 3) {
                                  setGpsBannerType('searching');
                                  setGpsBannerMsg('📡 Buscando señal GPS...');
                                  setNavError('Buscando señal GPS. Inténtalo de nuevo en unos segundos.');
                                }
                              }
                            },
                            { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
                          );
                        } catch {
                          setOriginGpsLoading(false);
                          if (!lastGpsCoordsRef.current) {
                            setNavError('No se pudo leer tu ubicación GPS en este entorno.');
                          }
                        }
                      }}
                      aria-label="Usar mi ubicación actual como origen"
                      title="Mi ubicación actual"
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] rounded-lg hover:bg-white/10 flex items-center justify-center text-base cursor-pointer"
                    >
                      {originGpsLoading ? <Loader2 className="w-4 h-4 animate-spin text-sky-400" /> : '📍'}
                    </button>

                    {showOriginGpsOption && (
                      <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 rounded-xl bg-[#11151E] border border-blue-500/40 shadow-2xl overflow-hidden">
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setShowOriginGpsOption(false);
                            setNavError(null);
                            if (lastGpsCoordsRef.current) {
                              const [lat, lng] = lastGpsCoordsRef.current;
                              setOriginGpsCoords({ lat, lng });
                              onChangeOrigin(MY_LOCATION_LABEL);
                              drawOrUpdateGpsDot([lat, lng], lastGpsAccuracyRef.current);
                            }
                            if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
                              if (!lastGpsCoordsRef.current) {
                                setNavError('GPS no disponible en este navegador.');
                              }
                              return;
                            }
                            setOriginGpsLoading(true);
                            try {
                              navigator.geolocation.getCurrentPosition(
                                (pos) => {
                                  const lat = pos.coords.latitude;
                                  const lng = pos.coords.longitude;
                                  lastGpsCoordsRef.current = [lat, lng];
                                  lastGpsAccuracyRef.current = pos.coords.accuracy || 30;
                                  setOriginGpsCoords({ lat, lng });
                                  onChangeOrigin(MY_LOCATION_LABEL);
                                  setNavGpsLive(true);
                                  setGpsBannerMsg(null);
                                  setGpsBannerType(null);
                                  drawOrUpdateGpsDot([lat, lng], pos.coords.accuracy);
                                  setOriginGpsLoading(false);
                                },
                                (err) => {
                                  setOriginGpsLoading(false);
                                  if (!lastGpsCoordsRef.current) {
                                    if (err.code === 1) {
                                      setGpsBannerType('denied');
                                      setGpsBannerMsg(
                                        '📍 Permiso de ubicación bloqueado. Actívalo en el candado del navegador para ver tu camión en tiempo real.'
                                      );
                                      setNavError('Activa el permiso de ubicación para usar tu posición como origen.');
                                    } else if (err.code === 2 || err.code === 3) {
                                      setGpsBannerType('searching');
                                      setGpsBannerMsg('📡 Buscando señal GPS...');
                                      setNavError('Buscando señal GPS. Inténtalo de nuevo en unos segundos.');
                                    }
                                  }
                                },
                                { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
                              );
                            } catch {
                              setOriginGpsLoading(false);
                              if (!lastGpsCoordsRef.current) {
                                setNavError('No se pudo leer tu ubicación GPS en este entorno.');
                              }
                            }
                          }}
                          className="w-full min-h-[44px] px-3 flex items-center gap-2 text-left text-sm font-bold text-sky-200 hover:bg-blue-600/25 active:bg-blue-600/35 transition-colors cursor-pointer"
                        >
                          <span className="text-base">📍</span>
                          <span className="truncate">
                            {originGpsLoading ? 'Obteniendo ubicación GPS…' : 'Mi ubicación actual'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="relative flex items-center gap-1">
                    <div className="relative flex-1 min-w-0">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-extrabold text-emerald-400">
                        B
                      </span>
                      <input
                        type="text"
                        list="truckway-hubs-quick"
                        value={routeDestInput}
                        onChange={(e) => {
                          onChangeDest(e.target.value);
                          if (navError) setNavError(null);
                        }}
                        placeholder="Destino"
                        aria-label="Destino de la ruta"
                        className="tw-cab-input w-full min-h-[48px] pl-6 pr-2.5 rounded-xl bg-[#090B0E] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setExtraStops((prev) => [...prev, ''])}
                      aria-label="Añadir parada intermedia"
                      title="Añadir parada intermedia"
                      className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] rounded-xl bg-white/6 hover:bg-white/14 border border-white/10 text-sky-300 font-extrabold text-xl flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="submit"
                    disabled={navLoading}
                    className="min-h-[48px] min-w-[48px] px-3.5 sm:px-4 rounded-xl bg-[#2563eb] hover:bg-blue-500 active:scale-[0.98] disabled:opacity-75 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 whitespace-nowrap shadow-md transition-colors cursor-pointer"
                  >
                    {navLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span className="hidden sm:inline">Ruta…</span>
                      </>
                    ) : (
                      <span>🧭 Ir</span>
                    )}
                  </button>
                  {(activeRoute || routeOriginInput || routeDestInput || extraStops.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        stopTruckWayNavigation();
                        onClearRoute();
                        setIsRouteDrawerOpen(false);
                        setExtraStops([]);
                        setOriginGpsCoords(null);
                        onChangeOrigin('');
                        onChangeDest('');
                      }}
                      aria-label="Limpiar ruta"
                      title="Limpiar ruta"
                      className="tw-cab-btn-ghost min-h-[48px] min-w-[48px] rounded-xl bg-white/6 hover:bg-white/12 text-slate-300 font-bold text-base flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Smooth Loading Spinner Pill while TomTom calculates or Supabase syncs */}
              {(navLoading || isSyncingCloud) && (
                <div className="mt-1.5 flex items-center gap-2 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-[11px] font-semibold text-sky-200 w-fit">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    {navLoading
                      ? 'Calculando ruta legal de camión (TomTom)…'
                      : 'Sincronizando alertas con Supabase…'}
                  </span>
                </div>
              )}

              {/* Intermediate stops row (only visible after tapping +) */}
              {extraStops.length > 0 && (
                <div className="mt-2 pt-2 border-t border-white/10 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {extraStops.map((stopVal, idx) => (
                      <div
                        key={`extra-stop-${idx}`}
                        className="flex items-center gap-1 flex-1 min-w-[180px]"
                      >
                        <div className="relative flex-1 min-w-0">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-extrabold text-amber-400">
                            {idx + 2}
                          </span>
                          <input
                            type="text"
                            list="truckway-hubs-quick"
                            value={stopVal}
                            onChange={(e) => {
                              const next = [...extraStops];
                              next[idx] = e.target.value;
                              setExtraStops(next);
                              if (navError) setNavError(null);
                            }}
                            placeholder={`Parada ${idx + 2}`}
                            aria-label={`Parada intermedia ${idx + 2}`}
                            className="w-full min-h-[40px] pl-6 pr-2 rounded-xl bg-[#090B0E] border border-white/12 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setExtraStops((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Quitar parada ${idx + 2}`}
                          className="min-w-[36px] min-h-[40px] rounded-xl bg-white/6 hover:bg-red-500/25 text-slate-300 hover:text-red-200 font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* ✨ Optimizar orden toggle — visible when 3 or more points are present */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-sky-200 cursor-pointer select-none min-h-[34px]">
                      <input
                        type="checkbox"
                        checked={optimizeStopOrder}
                        onChange={(e) => setOptimizeStopOrder(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#2563eb] cursor-pointer"
                      />
                      <span>
                        ✨ Optimizar orden{' '}
                        <span className="font-normal text-slate-400">
                          ({optimizeStopOrder ? 'Optimizado para ahorrar km' : 'En mi orden'})
                        </span>
                      </span>
                    </label>
                    <span className="text-[11px] text-slate-400">
                      +{extraStops.filter((s) => s.trim()).length * 45} min muelle
                    </span>
                  </div>
                </div>
              )}
              {navError && (
                <p className="mt-1.5 px-2 text-xs font-semibold text-red-400">{navError}</p>
              )}
            </form>
          )}

          {/* Discreet top GPS permission / signal banner */}
          {gpsBannerMsg && (
            <div
              role="status"
              aria-live="polite"
              className={`pointer-events-auto flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold shadow-lg backdrop-blur-md border ${
                gpsBannerType === 'denied'
                  ? 'bg-amber-950/92 border-amber-500/45 text-amber-100'
                  : 'bg-[#11151E]/92 border-sky-500/40 text-sky-100'
              }`}
            >
              <span className="leading-snug">{gpsBannerMsg}</span>
              <button
                type="button"
                onClick={() => {
                  setGpsBannerMsg(null);
                  setGpsBannerType(null);
                }}
                aria-label="Cerrar aviso de GPS"
                className="shrink-0 min-w-[26px] min-h-[26px] rounded-lg bg-white/8 hover:bg-white/15 text-slate-200 flex items-center justify-center text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Discreet orange 45-min Tachograph warning banner */}
          {tachoRunning && tachoRemainingSec <= TACHO_WARN_SECONDS && (
            <div
              role="alert"
              className="pointer-events-auto flex items-center justify-between gap-2 rounded-xl bg-orange-600/95 border border-orange-300/60 px-3 py-2 text-xs font-extrabold text-white shadow-lg backdrop-blur-md"
            >
              <span>
                ⚠️ Busca parking pronto — te quedan{' '}
                {Math.max(1, Math.ceil(tachoRemainingSec / 60))} min de conducción
              </span>
              <button
                type="button"
                onClick={pauseTachoDisk}
                className="shrink-0 min-h-[28px] px-2 rounded-lg bg-black/25 hover:bg-black/35 text-[11px] font-bold"
              >
                Pausa
              </button>
            </div>
          )}

          {/* Hands-free voice feedback toast */}
          {voiceToast && (
            <div
              role="status"
              className="pointer-events-auto rounded-xl bg-[#11151E]/95 border border-sky-400/45 px-3 py-2 text-xs font-semibold text-sky-100 shadow-lg backdrop-blur-md"
            >
              {voiceToast}
            </div>
          )}

          {/* Optional expandable Truck Route (4h30 + ADR/height/weight) panel triggered from ☰ Menú */}
          {!isNavActive && isSearchOpen && (
            <form
              onSubmit={handleRouteSubmit}
              className="pointer-events-auto rounded-2xl bg-[#11151E]/98 border border-amber-500/35 p-3 shadow-2xl backdrop-blur-md space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                  <RouteIcon className="w-4 h-4" />
                  <span>Planificador de camión (4h30 · Gálibos · ADR)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(false)}
                  aria-label="Cerrar planificador"
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-white/6 hover:bg-white/12 text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <datalist id="truckway-hubs">
                {LOGISTICS_HUBS.map((h) => (
                  <option key={h.name} value={h.name} />
                ))}
              </datalist>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  list="truckway-hubs"
                  value={routeOriginInput}
                  onChange={(e) => onChangeOrigin(e.target.value)}
                  placeholder="Origen (ej. Madrid)"
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <input
                  type="text"
                  list="truckway-hubs"
                  value={routeDestInput}
                  onChange={(e) => onChangeDest(e.target.value)}
                  placeholder="Destino (ej. La Jonquera)"
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Altura (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="2.5"
                    max="4.5"
                    value={truckDimensions.heightM}
                    onChange={(e) =>
                      onChangeTruckDimensions({
                        ...truckDimensions,
                        heightM: Number(e.target.value) || 4.0,
                      })
                    }
                    className="w-full h-9 px-2 rounded-lg bg-[#090B0E] border border-white/12 text-xs font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Peso (t)</label>
                  <input
                    type="number"
                    step="1"
                    min="3.5"
                    max="60"
                    value={truckDimensions.weightT}
                    onChange={(e) =>
                      onChangeTruckDimensions({
                        ...truckDimensions,
                        weightT: Number(e.target.value) || 40,
                      })
                    }
                    className="w-full h-9 px-2 rounded-lg bg-[#090B0E] border border-white/12 text-xs font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Long. (m)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="6"
                    max="25.25"
                    value={truckDimensions.lengthM}
                    onChange={(e) =>
                      onChangeTruckDimensions({
                        ...truckDimensions,
                        lengthM: Number(e.target.value) || 16.5,
                      })
                    }
                    className="w-full h-9 px-2 rounded-lg bg-[#090B0E] border border-white/12 text-xs font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Mercancía</label>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeTruckDimensions({ ...truckDimensions, adr: !truckDimensions.adr })
                    }
                    className={`w-full h-9 px-2 rounded-lg text-xs font-extrabold border transition-colors ${
                      truckDimensions.adr
                        ? 'bg-red-500/20 border-red-400 text-red-300'
                        : 'bg-[#090B0E] border-white/12 text-slate-300'
                    }`}
                  >
                    {truckDimensions.adr ? 'ADR Sí' : 'Sin ADR'}
                  </button>
                </div>
              </div>
              {routeError && (
                <p className="text-xs text-red-400 font-medium px-1">{routeError}</p>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={routeLoading}
                  className="flex-1 h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Navigation className="w-4 h-4" />
                  {routeLoading ? 'Calculando corredor...' : 'Calcular ruta camión'}
                </button>
                {activeRoute && (
                  <button
                    type="button"
                    onClick={() => setIsRouteDrawerOpen((v) => !v)}
                    className="h-11 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold whitespace-nowrap"
                  >
                    {isRouteDrawerOpen ? 'Ocultar plan' : 'Ver plan'}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Slide-Out Cab Menu Drawer (☰ Menú) housing all secondary layers & tools */}
        {isMenuOpen && (
          <div className="fixed inset-0 z-[520] flex">
            <div
              className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
              onClick={() => setIsMenuOpen(false)}
              aria-hidden="true"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Menú TruckWay"
              className="relative z-10 w-[320px] max-w-[88vw] h-full bg-[#0D1119] border-r border-white/12 shadow-2xl flex flex-col overflow-hidden"
            >
              {/* Drawer Header */}
              <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="font-display font-extrabold text-lg text-white tracking-tight">
                    TruckWay
                  </div>
                  <div className="text-xs text-slate-400 truncate">
                    {activeVehicleLabel
                      ? `${activeVehicleLabel} · ${truckDimensions.heightM.toFixed(1)}m · ${truckDimensions.weightT}t`
                      : `Mapa y Copiloto · ${truckDimensions.heightM.toFixed(1)}m · ${truckDimensions.weightT}t`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMenuOpen(false)}
                  aria-label="Cerrar menú"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white/6 hover:bg-white/12 text-slate-200 flex items-center justify-center shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Drawer Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {/* Capas del mapa */}
                <section className="space-y-2">
                  <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                    Capas del mapa
                  </h2>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setShowAlertsGroup((v) => !v)}
                      aria-pressed={showAlertsGroup}
                      className={`w-full min-h-[46px] px-3.5 rounded-xl border text-sm font-semibold flex items-center justify-between transition-colors ${
                        showAlertsGroup
                          ? 'bg-amber-500/15 border-amber-400/50 text-white'
                          : 'bg-white/4 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>⚠️ Alertas ({counts.alerts})</span>
                      <span className="text-xs font-bold">{showAlertsGroup ? 'Activa' : 'Oculta'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowServicesGroup((v) => !v)}
                      aria-pressed={showServicesGroup}
                      className={`w-full min-h-[46px] px-3.5 rounded-xl border text-sm font-semibold flex items-center justify-between transition-colors ${
                        showServicesGroup
                          ? 'bg-emerald-500/15 border-emerald-400/50 text-white'
                          : 'bg-white/4 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>🅿️ Parking · ⛽ Gasoil · 🍽️ Comer</span>
                      <span className="text-xs font-bold">{showServicesGroup ? 'Activa' : 'Oculta'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowRestrictionsGroup((v) => !v)}
                      aria-pressed={showRestrictionsGroup}
                      className={`w-full min-h-[46px] px-3.5 rounded-xl border text-sm font-semibold flex items-center justify-between transition-colors ${
                        showRestrictionsGroup
                          ? 'bg-cyan-500/15 border-cyan-400/50 text-white'
                          : 'bg-white/4 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>🚫 Gálibos · 🏭 Muelles ({counts.restrictions})</span>
                      <span className="text-xs font-bold">{showRestrictionsGroup ? 'Activa' : 'Oculta'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowSpainFuelLayer((v) => !v)}
                      aria-pressed={showSpainFuelLayer}
                      className={`w-full min-h-[46px] px-3.5 rounded-xl border text-sm font-semibold flex items-center justify-between transition-colors ${
                        showSpainFuelLayer
                          ? 'bg-teal-500/20 border-teal-400/55 text-white'
                          : 'bg-white/4 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span className="truncate pr-2">
                        ⛽ Gasolineras España {mineturLoading ? '(buscando...)' : mineturLiveActive && showSpainFuelLayer ? '(en vivo · máx 30)' : '(MINETUR)'}
                      </span>
                      <span className="text-xs font-bold shrink-0">
                        {showSpainFuelLayer ? 'Activa' : 'Oculta'}
                      </span>
                    </button>
                  </div>

                  {activeCountryRuleCode && TW_COUNTRY_RULES[activeCountryRuleCode] && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setSelectedCountryCode(activeCountryRuleCode);
                        setIsCountryModalOpen(true);
                      }}
                      className="w-full text-left rounded-xl bg-sky-500/15 border border-sky-400/40 px-3 py-2.5 text-xs text-sky-100 hover:bg-sky-500/25 transition-colors cursor-pointer"
                    >
                      <div className="font-bold text-white">
                        {TW_COUNTRY_RULES[activeCountryRuleCode].flag} Ruta internacional:{' '}
                        {TW_COUNTRY_RULES[activeCountryRuleCode].name} ({activeCountryRuleCode})
                      </div>
                      <div className="mt-0.5 text-[11px] text-sky-200">
                        {TW_COUNTRY_RULES[activeCountryRuleCode].summary}
                      </div>
                    </button>
                  )}

                  {/* Tarjetas de flota filter */}
                  <div className="pt-1">
                    <div className="text-xs text-slate-400 mb-1.5 px-1 flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-teal-300" />
                      <span>Filtrar gasolineras por tarjeta</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(['all', 'Solred', 'DKV', 'AS24', 'BP'] as const).map((card) => {
                        const active = fleetFilter === card;
                        return (
                          <button
                            key={card}
                            type="button"
                            onClick={() => setFleetFilter(card)}
                            className={`min-h-[38px] rounded-lg text-[11px] font-bold border transition-colors ${
                              active
                                ? 'bg-teal-500 text-slate-950 border-teal-400'
                                : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
                            }`}
                          >
                            {card === 'all' ? 'Todas' : card}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Acciones de ruta y negocio */}
                <section className="space-y-2">
                  <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                    Ruta y herramientas
                  </h2>
                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        handleOpenReportSheet();
                      }}
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-2.5"
                    >
                      <Plus className="w-4 h-4 stroke-[2.6]" />
                      <span>Reportar alerta en 1 toque</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsSearchOpen(true);
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-sm flex items-center gap-2.5 text-left"
                    >
                      <RouteIcon className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>Planificador 4h30 · Gálibos · ADR</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenCalculatorAction?.('calc');
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-sm flex items-center gap-2.5 text-left"
                    >
                      <span>🧮 Calculadora de portes</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenCalculatorAction?.('loads');
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-sm flex items-center gap-2.5 text-left"
                    >
                      <span>📦 Bolsa de cargas</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsDocksListOpen(true);
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-sm flex items-center gap-2.5 text-left"
                    >
                      <Warehouse className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span>Muelles / Último km ({docks.length})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsCountryModalOpen(true);
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-sm flex items-center gap-2.5 text-left"
                    >
                      <span>🇪🇺 País (normativa europea)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        handleOpenGpsLauncher();
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-sm flex items-center gap-2.5 text-left"
                    >
                      <span>🧭 Abrir GPS externo</span>
                    </button>

                    {onOpenTab && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            onOpenTab('areas');
                          }}
                          className="min-h-[42px] px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200"
                        >
                          Áreas
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            onOpenTab('copiloto');
                          }}
                          className="min-h-[42px] px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200"
                        >
                          Copiloto
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsMenuOpen(false);
                            onOpenTab('flota');
                          }}
                          className="min-h-[42px] px-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200"
                        >
                          Flota
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                {/* Ajustes y utilidades */}
                <section className="space-y-2">
                  <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                    Ajustes y copias
                  </h2>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenCalculatorAction?.('costs');
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-xs flex items-center gap-1.5"
                    >
                      <span>⚙️ Costes</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleDayNightMode}
                      className={`min-h-[44px] px-3 rounded-xl border font-semibold text-xs flex items-center gap-1.5 ${
                        mapTheme === 'day'
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-100'
                      }`}
                    >
                      <span>
                        {mapTheme === 'dark' ? '🌙 Noche' : '☀️ Día'}
                        {wakeLockActive ? ' · Activa' : ''}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        openImportModal();
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-xs flex items-center gap-1.5"
                    >
                      <span>📥 Importar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenCalculatorAction?.('pdf');
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-xs flex items-center gap-1.5"
                    >
                      <span>📄 PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onExportBackup?.();
                      }}
                      className="col-span-2 min-h-[44px] px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5"
                    >
                      <span>💾 Copia de seguridad local (.json)</span>
                    </button>
                  </div>
                </section>

                {/* Resumen mensual del camión (tw_historial_portes) */}
                <section className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                      Resumen del mes ({monthlySummary.monthLabel})
                    </h2>
                    <span className="text-[11px] font-mono-num text-slate-400">
                      {monthlySummary.count} portes
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#131822] border border-emerald-500/30 p-3 space-y-2">
                    <div className="grid grid-cols-3 gap-1.5 text-center">
                      <div className="rounded-lg bg-[#090B0E] p-2">
                        <div className="text-[10px] text-slate-400">Facturado</div>
                        <div className="text-xs font-mono-num font-extrabold text-white mt-0.5">
                          {monthlySummary.totalFacturado.toFixed(0)} €
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#090B0E] p-2">
                        <div className="text-[10px] text-slate-400">Neto</div>
                        <div
                          className={`text-xs font-mono-num font-extrabold mt-0.5 ${
                            monthlySummary.beneficioNeto >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {monthlySummary.beneficioNeto >= 0 ? '+' : ''}
                          {monthlySummary.beneficioNeto.toFixed(0)} €
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#090B0E] p-2">
                        <div className="text-[10px] text-slate-400">Media</div>
                        <div className="text-xs font-mono-num font-extrabold text-amber-300 mt-0.5">
                          {monthlySummary.mediaEurKm.toFixed(2)} €/km
                        </div>
                      </div>
                    </div>

                    {monthlySummary.recentTrips.length === 0 ? (
                      <p className="text-[11px] text-slate-400 text-center py-1">
                        Usa «Guardar en mi mes» en la calculadora para registrar portes y tickets.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                        {monthlySummary.recentTrips.map((trip) => (
                          <div
                            key={trip.id}
                            className="flex items-center gap-2 rounded-lg bg-[#090B0E] border border-white/8 px-2 py-1.5"
                          >
                            {trip.ticketDataUrl && (
                              <img
                                src={trip.ticketDataUrl}
                                alt="Ticket"
                                className="w-8 h-8 rounded object-cover border border-white/15 shrink-0"
                              />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] font-bold text-white truncate">
                                {trip.ruta}
                              </div>
                              <div className="text-[10px] font-mono-num text-slate-400">
                                {trip.fecha} · {trip.km} km · {trip.facturacion.toFixed(0)} €
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setTripHistory(removeTripRecord(trip.id))}
                              aria-label="Eliminar porte"
                              className="min-w-[26px] min-h-[26px] rounded bg-white/6 hover:bg-red-500/25 text-slate-400 hover:text-red-200 text-[10px]"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Control rápido de Tacógrafo (⏱️ 4h 30m) */}
                <section className="space-y-2 pt-2 border-t border-white/10">
                  <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-1">
                    Tacógrafo rápido (4h 30m)
                  </h2>
                  <div className="rounded-xl bg-[#131822] border border-white/12 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-300">Conducción restante</span>
                      <span
                        className={`text-base font-mono-num font-extrabold ${
                          tachoRemainingSec <= TACHO_WARN_SECONDS && tachoRunning
                            ? 'text-orange-400'
                            : tachoRunning
                              ? 'text-emerald-400'
                              : 'text-white'
                        }`}
                      >
                        ⏱️ {formatCountdownHMS(tachoRemainingSec)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => (tachoRunning ? pauseTachoDisk() : startTachoDisk())}
                        className={`min-h-[40px] rounded-xl text-xs font-extrabold border cursor-pointer ${
                          tachoRunning
                            ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                            : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40 text-white'
                        }`}
                      >
                        {tachoRunning ? '⏸ Pausar' : '⏱️ Iniciar disco'}
                      </button>
                      <button
                        type="button"
                        onClick={resetTachoDisk}
                        className="min-h-[40px] rounded-xl bg-white/6 hover:bg-white/12 border border-white/12 text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        ↻ Reiniciar
                      </button>
                    </div>
                  </div>
                </section>

                {/* Alertas de Vencimientos (📋 tw_vencimientos) */}
                <section className="space-y-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowExpiriesPanel((v) => !v)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between text-sm font-bold text-slate-100 cursor-pointer"
                  >
                    <span>📋 Vencimientos</span>
                    <div className="flex items-center gap-1.5">
                      {urgentExpiriesCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-red-600/25 border border-red-400/50 text-[10px] font-extrabold text-red-300">
                          {urgentExpiriesCount} alerta{urgentExpiriesCount > 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {showExpiriesPanel ? 'Ocultar' : 'Editar'}
                        </span>
                      )}
                    </div>
                  </button>

                  {showExpiriesPanel && (
                    <div className="rounded-xl bg-[#131822] border border-white/12 p-3 space-y-2.5">
                      {EXPIRY_FIELDS.map(({ key, label }) => {
                        const val = expiries[key];
                        const badge = getExpiryBadge(val);
                        return (
                          <div key={key} className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-semibold text-slate-300">
                                {label}
                              </label>
                              {badge.status !== 'empty' && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                                    badge.status === 'alert'
                                      ? 'bg-red-500/20 border-red-400/50 text-red-300'
                                      : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                  }`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>
                            <input
                              type="date"
                              value={val}
                              onChange={(e) => {
                                const next: DriverExpiries = {
                                  ...expiries,
                                  [key]: e.target.value,
                                };
                                setExpiries(next);
                                saveExpiries(next);
                              }}
                              className="w-full h-9 px-2.5 rounded-lg bg-[#090B0E] border border-white/12 text-xs text-white font-mono-num focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </aside>
          </div>
        )}

        {/* Bottom-Left Thumb Zone: Discrete ☀️/🌙 Theme + Hands-Free Voice 🎙️ (both 48x48) */}
        <div
          className="pointer-events-none fixed sm:absolute left-3 z-[401] flex flex-col items-start gap-3"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}
        >
          <button
            id="tw-theme-toggle-btn"
            type="button"
            onClick={toggleDayNightMode}
            aria-label={mapTheme === 'dark' ? 'Cambiar a modo día' : 'Cambiar a modo noche'}
            title={mapTheme === 'dark' ? 'Modo día (alto contraste)' : 'Modo noche (descanso visual)'}
            className="pointer-events-auto tw-cab-surface min-w-[48px] min-h-[48px] w-12 h-12 rounded-full bg-[#11151E]/95 hover:bg-[#1b2230] border border-white/20 text-white shadow-[0_6px_18px_rgba(0,0,0,0.42)] flex items-center justify-center text-xl transition-transform active:scale-95 cursor-pointer"
          >
            <span aria-hidden="true">{mapTheme === 'dark' ? '☀️' : '🌙'}</span>
          </button>

          <button
            id="tw-voice-btn"
            type="button"
            onClick={toggleHandsFreeVoice}
            aria-label="Modo voz manos libres"
            title="Voz: ¿Dónde duermo cerca?, Ir a Madrid, Iniciar disco"
            className={`pointer-events-auto min-w-[48px] min-h-[48px] w-12 h-12 rounded-full border shadow-[0_6px_18px_rgba(0,0,0,0.42)] flex items-center justify-center text-xl transition-transform active:scale-95 cursor-pointer ${
              voiceActive
                ? 'bg-sky-500 border-sky-200 text-white animate-pulse'
                : 'tw-cab-surface bg-[#11151E]/95 hover:bg-[#1b2230] border-white/20 text-white'
            }`}
          >
            <span aria-hidden="true">🎙️</span>
          </button>
        </div>

        {/* Bottom-Right Floating Controls: ONLY 2 circular 48x48 buttons (🎯 Recenter + 🚨 SOS) */}
        <div
          className="pointer-events-none fixed sm:absolute right-4 z-[401] flex flex-col items-end gap-3"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}
        >
          {recenterMsg && (
            <div className="pointer-events-none tw-cab-surface px-3 py-1.5 rounded-xl bg-[#131822]/95 border border-white/15 text-xs font-semibold text-slate-100 shadow-xl whitespace-nowrap max-w-[72vw] truncate">
              {recenterMsg}
            </div>
          )}

          <button
            id="tw-recenter-btn"
            type="button"
            onClick={centerOnMyLocation}
            disabled={isRecentering}
            aria-label="Centrar en mi ubicación actual"
            title="Centrar en mi ubicación GPS"
            className="pointer-events-auto min-w-[48px] min-h-[48px] w-12 h-12 rounded-full bg-white hover:bg-slate-100 active:scale-95 disabled:opacity-75 border border-slate-300 text-slate-900 shadow-[0_6px_18px_rgba(0,0,0,0.34)] flex items-center justify-center text-xl transition-transform cursor-pointer"
          >
            <span className={isRecentering ? 'animate-pulse' : ''} aria-hidden="true">
              🎯
            </span>
          </button>

          <button
            id="tw-sos-btn"
            type="button"
            onClick={handleOpenSos}
            aria-label="Emergencias SOS — copiar coordenadas exactas"
            title="SOS: copiar coordenadas exactas"
            className="pointer-events-auto min-w-[48px] min-h-[48px] w-12 h-12 rounded-full bg-red-600/92 hover:bg-red-500 active:scale-95 border border-red-400/55 text-white shadow-[0_6px_18px_rgba(220,38,38,0.42)] flex items-center justify-center text-xl transition-transform cursor-pointer"
          >
            <span aria-hidden="true">🚨</span>
          </button>
        </div>

        {/* Selected Alert — Google Maps-style Sliding Bottom Sheet */}
        {selectedAlert && (
          <div
            role="dialog"
            aria-label="Detalle de alerta"
            className="tw-cab-surface tw-sheet-animate fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[410px] z-[425] rounded-t-3xl sm:rounded-3xl bg-[#131822]/98 border-t sm:border border-white/15 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] sm:pb-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Cerrar panel de alerta"
              className="w-full py-1.5 flex items-center justify-center sm:hidden cursor-pointer"
            >
              <span className="w-12 h-1.5 rounded-full bg-slate-500/60" />
            </button>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-amber-400 uppercase tracking-wide">
                  {selectedAlert.category} · {selectedAlert.road}
                </div>
                <h3 className="tw-cab-title text-lg font-extrabold text-white mt-0.5 leading-tight">
                  {selectedAlert.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={clearSelection}
                aria-label="Cerrar"
                className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-white/10 p-3">
                <div className="tw-cab-muted text-[11px] font-semibold text-slate-400">Vigencia</div>
                <div className="text-[18px] font-mono-num tabular-nums font-extrabold text-amber-400 mt-0.5">
                  {formatRemainingTime(selectedAlert.expiresAt)}
                </div>
              </div>
              <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-white/10 p-3">
                <div className="tw-cab-muted text-[11px] font-semibold text-slate-400">Confirmaciones</div>
                <div className="text-[18px] font-mono-num tabular-nums font-extrabold text-emerald-400 mt-0.5">
                  {selectedAlert.confirmations}
                </div>
              </div>
            </div>

            {selectedAlert.description && (
              <p className="tw-cab-muted text-sm text-slate-300 mt-2.5 leading-snug">
                {selectedAlert.description}
              </p>
            )}

            <div className="mt-3.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onConfirmAlert(selectedAlert.id)}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ThumbsUp className="w-4 h-4" />
                Sigue ahí (+30m)
              </button>
              {selectedAlert.expiresAt !== null && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAlert(selectedAlert.id);
                    clearSelection();
                  }}
                  className="tw-cab-btn-ghost min-h-[48px] px-4 rounded-xl bg-white/8 hover:bg-red-500/20 text-slate-200 hover:text-red-300 text-sm font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Retirada
                </button>
              )}
            </div>
          </div>
        )}

        {/* Selected Signal / Gálibo — Bottom Sheet */}
        {selectedSignal && (
          <div
            role="dialog"
            aria-label="Detalle de señal de camión"
            className="tw-cab-surface tw-sheet-animate fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[410px] z-[425] rounded-t-3xl sm:rounded-3xl bg-[#131822]/98 border-t sm:border border-purple-500/45 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] sm:pb-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Cerrar panel de señal"
              className="w-full py-1.5 flex items-center justify-center sm:hidden cursor-pointer"
            >
              <span className="w-12 h-1.5 rounded-full bg-slate-500/60" />
            </button>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  {selectedSignal.limitLabel} · {selectedSignal.road}
                </div>
                <h3 className="tw-cab-title text-lg font-extrabold text-white mt-0.5">{selectedSignal.title}</h3>
              </div>
              <button
                type="button"
                onClick={clearSelection}
                aria-label="Cerrar"
                className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="tw-cab-muted text-sm text-slate-300 mt-2 leading-snug">{selectedSignal.description}</p>
            <div className="mt-3 pt-2.5 border-t border-white/10 text-xs text-amber-300/95 font-medium">
              Confirma siempre la señalización física de altura/peso antes de cruzar el tramo.
            </div>
          </div>
        )}

        {/* Selected Fuel Station — Google Maps-style Sliding Bottom Sheet */}
        {selectedFuel && (
          <div
            role="dialog"
            aria-label="Detalle de gasolinera"
            className="tw-cab-surface tw-sheet-animate fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[420px] z-[425] rounded-t-3xl sm:rounded-3xl bg-[#131822]/98 border-t sm:border border-teal-500/45 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] sm:pb-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Cerrar panel de gasolinera"
              className="w-full py-1.5 flex items-center justify-center sm:hidden cursor-pointer"
            >
              <span className="w-12 h-1.5 rounded-full bg-slate-500/60" />
            </button>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-teal-400 flex items-center gap-1.5 truncate">
                  <Fuel className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {selectedFuel.road} · {selectedFuel.city} · {selectedFuel.is24h ? '24h' : 'Comercial'}
                  </span>
                </div>
                <h3 className="tw-cab-title text-lg font-extrabold text-white mt-0.5 leading-tight">
                  {selectedFuel.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={clearSelection}
                aria-label="Cerrar"
                className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const profileDiscount = Math.max(0, Number(truckProfileState.descuentoLitro) || 0);
              const fleetCardName = truckProfileState.tarjetaFlota || 'Flota';
              const stationCardDisc =
                fleetFilter !== 'all' ? selectedFuel.cardDiscounts?.[fleetFilter] || 0 : 0;
              const appliedDisc = profileDiscount > 0 ? profileDiscount : stationCardDisc;
              const appliedLabel =
                profileDiscount > 0
                  ? `${fleetCardName} -${profileDiscount.toFixed(2)} €`
                  : stationCardDisc > 0
                    ? `${fleetFilter} -${stationCardDisc.toFixed(2)} €`
                    : 'Sin dto.';
              const realPrice = Math.max(0.1, selectedFuel.dieselPrice - appliedDisc);
              return (
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-white/10 p-3">
                    <div className="tw-cab-muted text-[11px] font-semibold text-slate-400">
                      {selectedFuel.priceSource || 'Gasoil A hoy'}
                    </div>
                    <div className="text-[22px] font-mono-num tabular-nums font-extrabold text-teal-400 mt-0.5">
                      {selectedFuel.dieselPrice.toFixed(3)} €
                    </div>
                  </div>
                  <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-emerald-500/35 p-3">
                    <div className="text-[11px] font-semibold text-emerald-400">
                      Tu precio real ({appliedLabel})
                    </div>
                    <div className="text-[22px] font-mono-num tabular-nums font-extrabold text-emerald-400 mt-0.5">
                      {realPrice.toFixed(3)} €
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="mt-3 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 tw-cab-muted text-slate-300">
                <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                <span className="font-mono-num tabular-nums font-bold text-amber-400">
                  {selectedFuel.googleRating.toFixed(1)}
                </span>
                <span>· {selectedFuel.adBlueAvailable ? 'AdBlue' : 'Estándar'}</span>
              </div>
              <span className="tw-cab-muted text-[11px] text-slate-400">{selectedFuel.updatedLabel}</span>
            </div>

            <div className="mt-3.5 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <a
                href={googleMapsLink(selectedFuel.lat, selectedFuel.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-teal-600 hover:bg-teal-500 text-sm font-bold text-white flex items-center justify-center whitespace-nowrap"
              >
                Abrir en Google Maps ↗
              </a>
            </div>
          </div>
        )}

        {/* Selected Restaurant — Google Maps-style Sliding Bottom Sheet */}
        {selectedRestaurant && (
          <div
            role="dialog"
            aria-label="Detalle de restaurante"
            className="tw-cab-surface tw-sheet-animate fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[420px] z-[425] rounded-t-3xl sm:rounded-3xl bg-[#131822]/98 border-t sm:border border-yellow-500/45 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] sm:pb-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Cerrar panel de restaurante"
              className="w-full py-1.5 flex items-center justify-center sm:hidden cursor-pointer"
            >
              <span className="w-12 h-1.5 rounded-full bg-slate-500/60" />
            </button>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-yellow-400 flex items-center gap-1.5">
                  <Utensils className="w-4 h-4" />
                  {selectedRestaurant.road} · {selectedRestaurant.km} · {selectedRestaurant.is24h ? '24h' : 'Verificado'}
                </div>
                <h3 className="tw-cab-title text-lg font-extrabold text-white mt-0.5">{selectedRestaurant.name}</h3>
              </div>
              <button
                type="button"
                onClick={clearSelection}
                aria-label="Cerrar"
                className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-sm font-extrabold text-amber-400 mt-2">{selectedRestaurant.menuPrice}</div>
            <p className="tw-cab-muted text-sm text-slate-300 mt-1 leading-snug">{selectedRestaurant.truckParkingNote}</p>
            <div className="mt-3.5 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs tw-cab-muted text-slate-200">
                <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                <span className="font-mono-num tabular-nums font-bold">{selectedRestaurant.googleRating.toFixed(1)}</span>
                <span className="text-slate-400">
                  ({selectedRestaurant.googleReviewsCount})
                </span>
              </div>
              <a
                href={googleMapsLink(selectedRestaurant.lat, selectedRestaurant.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[48px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-sm font-extrabold text-slate-950 flex items-center whitespace-nowrap"
              >
                Abrir en Maps ↗
              </a>
            </div>
          </div>
        )}

        {/* Selected Loading Dock Card Overlay with Live Queue Reporting */}
        {selectedDock && (() => {
          const queueInfo = getEffectiveDockQueue(selectedDock, nowTick);
          return (
            <div
              role="dialog"
              aria-label="Detalle de muelle de carga"
              className="tw-cab-surface tw-sheet-animate fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[420px] z-[425] rounded-t-3xl sm:rounded-3xl bg-[#131822]/98 border-t sm:border border-cyan-500/45 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] sm:pb-4 shadow-2xl"
            >
              <button
                type="button"
                onClick={clearSelection}
                aria-label="Cerrar panel de muelle"
                className="w-full py-1.5 flex items-center justify-center sm:hidden cursor-pointer"
              >
                <span className="w-12 h-1.5 rounded-full bg-slate-500/60" />
              </button>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                    <Warehouse className="w-4 h-4" />
                    Último kilómetro · {selectedDock.parkName}
                  </div>
                  <h3 className="tw-cab-title text-lg font-extrabold text-white mt-0.5">{selectedDock.dockName}</h3>
                  <div className="tw-cab-muted text-xs text-slate-400 mt-0.5">
                    {selectedDock.roadAccess} · {selectedDock.maxHeight} · {selectedDock.gateHours}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearSelection}
                  aria-label="Cerrar"
                  className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="tw-cab-kpi-box text-sm text-slate-200 mt-2.5 leading-snug bg-[#0B0E14] border border-white/8 rounded-xl p-3">
                {selectedDock.entryNotes}
              </p>

              {/* Live Dock Queue Status + 1-Touch Confirmation */}
              <div className="tw-cab-kpi-box mt-2.5 rounded-xl bg-[#0B0E14] border border-white/10 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="tw-cab-muted text-slate-400 font-semibold">Cola en muelle ahora:</span>
                  <span className={`font-bold ${queueInfo.textClass}`}>
                    {queueInfo.dot} {queueInfo.label}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'fluido', text: '🟢 Sin cola' },
                      { id: 'media', text: '🟡 20-45m' },
                      { id: 'colapsado', text: '🔴 +45m' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateDockQueue(selectedDock.id, opt.id)}
                      className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                        !queueInfo.isExpired && selectedDock.queueStatus === opt.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-white'
                          : 'bg-[#131822] border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      {opt.text}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
                <div className="text-xs font-mono-num text-cyan-300">
                  {selectedDock.lat.toFixed(4)}, {selectedDock.lng.toFixed(4)}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCopyDockCoords(selectedDock.lat, selectedDock.lng)}
                    className="min-h-[40px] px-3 rounded-xl bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    {copiedCoords ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCoords ? 'Copiadas' : 'Copiar'}
                  </button>
                  <a
                    href={googleMapsLink(selectedDock.lat, selectedDock.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center whitespace-nowrap"
                  >
                    Abrir en Google Maps ↗
                  </a>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Selected Rest Area — Google Maps-style Sliding Bottom Sheet */}
        {selectedArea && (() => {
          const eff = getEffectiveOccupancy(selectedArea, nowTick);
          return (
            <div
              role="dialog"
              aria-label="Detalle de parking de camiones"
              className="tw-cab-surface tw-sheet-animate fixed inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-[420px] z-[425] rounded-t-3xl sm:rounded-3xl bg-[#131822]/98 border-t sm:border border-white/15 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] sm:pb-4 shadow-2xl"
            >
              <button
                type="button"
                onClick={clearSelection}
                aria-label="Cerrar panel de parking"
                className="w-full py-1.5 flex items-center justify-center sm:hidden cursor-pointer"
              >
                <span className="w-12 h-1.5 rounded-full bg-slate-500/60" />
              </button>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="tw-cab-muted text-xs text-slate-400">
                    {selectedArea.road} · {selectedArea.km} ·{' '}
                    <span className={`font-bold ${eff.textClass}`}>
                      {eff.dot} {eff.label}
                    </span>
                  </div>
                  <h3 className="tw-cab-title text-lg font-extrabold text-white mt-0.5 leading-tight">
                    {selectedArea.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={clearSelection}
                  aria-label="Cerrar"
                  className="tw-cab-btn-ghost min-w-[48px] min-h-[48px] -mr-2 -mt-1 rounded-xl flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-white/10 p-2.5 text-center">
                  <div className="tw-cab-muted text-[11px] font-semibold text-slate-400">Plazas</div>
                  <div className="text-[20px] font-mono-num tabular-nums font-extrabold text-emerald-400 mt-0.5">
                    {selectedArea.availableSpotsEstimate}/{selectedArea.totalSpots}
                  </div>
                </div>
                <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-white/10 p-2.5 text-center">
                  <div className="tw-cab-muted text-[11px] font-semibold text-slate-400">Seguridad</div>
                  <div className="text-[20px] font-mono-num tabular-nums font-extrabold text-amber-400 mt-0.5">
                    {selectedArea.ratings.seguridad}★
                  </div>
                </div>
                <div className="tw-cab-kpi-box rounded-2xl bg-[#0B0E14] border border-white/10 p-2.5 text-center">
                  <div className="tw-cab-muted text-[11px] font-semibold text-slate-400">Google</div>
                  <div className="text-[20px] font-mono-num tabular-nums font-extrabold text-sky-400 mt-0.5">
                    {selectedArea.googleRating.toFixed(1)}★
                  </div>
                </div>
              </div>

              {/* 1-tap confirm occupancy directly from bottom sheet */}
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'libre', text: '🟢 Libre' },
                    { id: 'pocas', text: '🟡 Pocas' },
                    { id: 'lleno', text: '🔴 Lleno' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateOccupancy(selectedArea.id, opt.id)}
                    className={`min-h-[44px] rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      !eff.isExpired && selectedArea.occupancy === opt.id
                        ? 'bg-emerald-600/25 border-emerald-400 text-white'
                        : 'tw-cab-kpi-box bg-[#0B0E14] border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {opt.text}
                  </button>
                ))}
              </div>

              <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onInspectAreaInTab(selectedArea.id)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-extrabold cursor-pointer"
                >
                  Ver ficha y valorar
                </button>
                <a
                  href={googleMapsLink(selectedArea.lat, selectedArea.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tw-cab-btn-ghost min-h-[48px] px-3.5 rounded-xl bg-white/10 hover:bg-white/18 text-sm font-bold text-white flex items-center whitespace-nowrap"
                >
                  Maps ↗
                </a>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Step-by-step Truck Route Drawer — Mandatory verified parkings, 24h fuel, and real restaurants */}
      {activeRoute && isRouteDrawerOpen && (
        <aside className="fixed inset-x-0 bottom-16 max-h-[68vh] lg:static lg:max-h-none lg:w-[420px] xl:w-[450px] z-[420] bg-[#10141C] border-t lg:border-t-0 lg:border-l border-white/12 flex flex-col rounded-t-3xl lg:rounded-none shadow-2xl">
          <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto my-2.5 lg:hidden" />
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-amber-400 font-semibold">
                Plan de ruta para camiones (40t · 4,00m)
              </div>
              <h2 className="text-base font-bold text-white truncate">
                {activeRoute.originName.split('(')[0]} → {activeRoute.destinationName.split('(')[0]}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setIsRouteDrawerOpen(false)}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/6 hover:bg-white/12 flex items-center justify-center text-slate-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="overflow-y-auto flex-1 p-4 space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-[#171C27] border border-white/8 p-3">
                <div className="text-[11px] text-slate-400">Distancia</div>
                <div className="text-lg font-bold font-mono-num text-white mt-0.5">
                  {activeRoute.distanceKm} km
                </div>
              </div>
              <div className="rounded-xl bg-[#171C27] border border-white/8 p-3">
                <div className="text-[11px] text-slate-400">Conducción</div>
                <div className="text-lg font-bold font-mono-num text-amber-400 mt-0.5">
                  {formatDriveTime(activeRoute.estimatedDriveMinutes)}
                </div>
              </div>
              <div className="rounded-xl bg-[#171C27] border border-white/8 p-3">
                <div className="text-[11px] text-slate-400">Pausas 4h30</div>
                <div className="text-lg font-bold font-mono-num text-sky-400 mt-0.5">
                  {activeRoute.requiredBreaks45m} × 45m
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-200 leading-relaxed">
              <strong>Aviso obligatorio:</strong> Confirma siempre los gálibos exactos, restricciones locales de tonelaje/ADR y tarifas vigentes de peajes en tu GPS profesional oficial o señalización de la vía.
            </div>

            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/25 p-3 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                Restricciones evitadas en el corredor
              </div>
              {activeRoute.restrictionsAvoided.map((item) => (
                <div key={item} className="text-xs text-slate-300 flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                  <span>{item}</span>
                </div>
              ))}
            </div>

            {/* Step-by-step timeline */}
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-100">
                Paradas tacógrafo, radares y avisos ({activeRoute.stops.length})
              </h3>
              {activeRoute.stops.length === 0 ? (
                <div className="rounded-xl bg-[#171C27] border border-white/8 p-3 text-xs text-slate-300">
                  Trayecto inferior a 4h30 sin incidencias críticas detectadas.
                </div>
              ) : (
                activeRoute.stops.map((stop) => {
                  const isTacho = stop.type === 'tachograph_4h30' || stop.type === 'tachograph_9h';
                  const isRadar = stop.type === 'hazard_radar';
                  return (
                    <button
                      key={stop.id}
                      type="button"
                      onClick={() => {
                        mapRef.current?.setView([stop.lat, stop.lng], 11, { animate: true });
                        clearSelection();
                        if (stop.restArea) setSelectedArea(stop.restArea);
                        if (stop.alert) setSelectedAlert(stop.alert);
                      }}
                      className="w-full text-left rounded-xl bg-[#171C27] hover:bg-[#1E2534] border border-white/10 p-3 flex items-start gap-3 transition-colors"
                    >
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          isTacho
                            ? 'bg-sky-500/20 text-sky-400'
                            : isRadar
                              ? 'bg-red-500/20 text-red-400'
                              : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {isTacho ? (
                          <Clock className="w-4 h-4" />
                        ) : isRadar ? (
                          <Radio className="w-4 h-4" />
                        ) : (
                          <AlertTriangle className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-mono-num text-slate-400">
                          Km {stop.kmFromStart} · {formatDriveTime(stop.driveTimeMinutes)}
                        </div>
                        <div className="text-sm font-semibold text-white mt-0.5">{stop.title}</div>
                        <div className="text-xs text-slate-300 mt-0.5 leading-snug">{stop.subtitle}</div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Mandatory Verified Parkings in Route */}
            <div className="space-y-2 pt-1">
              <h3 className="text-sm font-bold text-emerald-300">
                Parkings seguros verificados en el recorrido ({activeRoute.suggestedRestAreas.length})
              </h3>
              {activeRoute.suggestedRestAreas.slice(0, 3).map((area) => {
                const eff = getEffectiveOccupancy(area, nowTick);
                return (
                <div
                  key={area.id}
                  className="rounded-xl bg-[#171C27] border border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{area.name}</div>
                      <div className="text-xs text-slate-400">
                        {area.road} {area.km} · ★ {area.googleRating.toFixed(1)} Google Maps ·{' '}
                        <span className={eff.textClass}>
                          {eff.dot} {eff.label}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        mapRef.current?.setView([area.lat, area.lng], 12, { animate: true });
                        clearSelection();
                        setSelectedArea(area);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-slate-100"
                    >
                      Ubicar
                    </button>
                    <a
                      href={googleMapsLink(area.lat, area.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center"
                    >
                      Abrir en Google Maps ↗
                    </a>
                  </div>
                </div>
              );
              })}
            </div>

            {/* Mandatory Verified 24h Fuel Stations in Route */}
            <div className="space-y-2 pt-1">
              <h3 className="text-sm font-bold text-teal-300">
                Gasolineras 24h verificadas en el recorrido ({activeRoute.fuelStationsOnRoute.length})
              </h3>
              {activeRoute.fuelStationsOnRoute.slice(0, 3).map((st) => (
                <div
                  key={st.id}
                  className="rounded-xl bg-[#171C27] border border-teal-500/25 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{st.name}</div>
                      <div className="text-xs text-slate-300">
                        {st.road} · <strong className="font-mono-num text-teal-300">{st.dieselPrice.toFixed(3)} €/L</strong> · {st.acceptedCards.join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        ★ {st.googleRating.toFixed(1)} Google Maps ({st.googleReviewsCount})
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        mapRef.current?.setView([st.lat, st.lng], 12, { animate: true });
                        clearSelection();
                        setSelectedFuel(st);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-slate-100"
                    >
                      Ubicar
                    </button>
                    <a
                      href={googleMapsLink(st.lat, st.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center"
                    >
                      Abrir en Google Maps ↗
                    </a>
                  </div>
                </div>
              ))}
            </div>

            {/* Mandatory Verified Road Restaurants in Route */}
            <div className="space-y-2 pt-1">
              <h3 className="text-sm font-bold text-yellow-300">
                Restaurantes reales verificados ({activeRoute.restaurantsOnRoute.length})
              </h3>
              {activeRoute.restaurantsOnRoute.slice(0, 3).map((rest) => (
                <div
                  key={rest.id}
                  className="rounded-xl bg-[#171C27] border border-yellow-500/25 p-3 space-y-2"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">{rest.name}</div>
                    <div className="text-xs text-slate-300">
                      {rest.road} {rest.km} · {rest.menuPrice} · ★ {rest.googleRating.toFixed(1)} Google Maps
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        mapRef.current?.setView([rest.lat, rest.lng], 12, { animate: true });
                        clearSelection();
                        setSelectedRestaurant(rest);
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-white/8 hover:bg-white/15 text-xs font-semibold text-slate-100"
                    >
                      Ubicar
                    </button>
                    <a
                      href={googleMapsLink(rest.lat, rest.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center"
                    >
                      Abrir en Google Maps ↗
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      )}

      {/* Last-Mile Loading Docks Directory Drawer */}
      {isDocksListOpen && (
        <div className="fixed inset-0 z-[510] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-xl max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/14 shadow-2xl">
            <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto my-2.5 sm:hidden" />
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <Warehouse className="w-4 h-4" />
                  Último kilómetro · Acceso a muelles
                </div>
                <h2 className="text-lg font-bold text-white">Polígonos industriales y muelles</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsDocksListOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/6 hover:bg-white/12 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-4 space-y-3">
              {docks.map((dock) => {
                const queueInfo = getEffectiveDockQueue(dock, nowTick);
                return (
                <div
                  key={dock.id}
                  className="rounded-2xl bg-[#0B0E14] border border-white/10 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-cyan-300">
                        {dock.parkName} · {dock.city}
                      </div>
                      <h3 className="text-base font-bold text-white mt-0.5">{dock.dockName}</h3>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {dock.roadAccess} · {dock.maxHeight} · {dock.gateHours}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDocksListOpen(false);
                        setShowRestrictionsGroup(true);
                        mapRef.current?.setView([dock.lat, dock.lng], 14, { animate: true });
                        clearSelection();
                        setSelectedDock(dock);
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold shrink-0"
                    >
                      Ver muelle
                    </button>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{dock.entryNotes}</p>

                  {/* Live Dock Queue inside Directory */}
                  <div className="rounded-xl bg-[#131822] border border-white/8 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">Cola en muelle:</span>
                      <span className={`font-bold ${queueInfo.textClass}`}>
                        {queueInfo.dot} {queueInfo.label}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'fluido', text: '🟢 Sin cola' },
                          { id: 'media', text: '🟡 20-45m' },
                          { id: 'colapsado', text: '🔴 +45m' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateDockQueue(dock.id, opt.id)}
                          className={`min-h-[36px] rounded-lg text-[11px] font-semibold border transition-colors ${
                            !queueInfo.isExpired && dock.queueStatus === opt.id
                              ? 'bg-cyan-500/20 border-cyan-400 text-white'
                              : 'bg-[#090B0E] border-white/10 text-slate-300 hover:text-white'
                          }`}
                        >
                          {opt.text}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-mono-num text-slate-400">
                      {dock.lat.toFixed(4)}, {dock.lng.toFixed(4)}
                    </span>
                    <a
                      href={googleMapsLink(dock.lat, dock.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-cyan-300 hover:underline"
                    >
                      Abrir en Google Maps ↗
                    </a>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 1-Touch Report Bottom Sheet Modal */}
      {isReportOpen && (
        <div className="fixed inset-0 z-[500] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/14 p-5 pb-7 shadow-2xl">
            <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-lg font-bold text-white">Reportar alerta en 1 toque</h2>
                <p className="text-xs text-slate-400">
                  Se publica con caducidad automática para avisar a otros compañeros
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsReportOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/6 hover:bg-white/12 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5 mb-4">
              {supportsSpeechDictation && (
                <button
                  type="button"
                  onClick={handleVoiceReportDictate}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-colors ${
                    isVoiceDictating
                      ? 'bg-red-500 text-white border-red-400'
                      : 'bg-[#090B0E] hover:bg-[#19202D] text-amber-300 border-amber-500/40'
                  }`}
                >
                  {isVoiceDictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {isVoiceDictating ? 'Escuchando dictado en cabina...' : '🎙️ Dictar alerta por voz'}
                </button>
              )}
              {voiceFeedback && <p className="text-xs text-amber-200 px-1">{voiceFeedback}</p>}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={reportRoad}
                  onChange={(e) => setReportRoad(e.target.value)}
                  placeholder="Carretera y PK opcional (ej. A-2 km 118)"
                  className="flex-1 h-11 px-3.5 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={handleUseGps}
                  className="h-11 px-3 rounded-xl bg-white/8 hover:bg-white/14 text-xs font-semibold text-amber-400 flex items-center gap-1.5 shrink-0"
                >
                  <Compass className="w-4 h-4" />
                  GPS
                </button>
              </div>
              {gpsStatus && <p className="text-xs text-emerald-400 px-1">{gpsStatus}</p>}
              <input
                type="text"
                value={reportNote}
                onChange={(e) => setReportNote(e.target.value)}
                placeholder="Nota breve opcional (ej. sentido Zaragoza, arcén)"
                className="w-full h-11 px-3.5 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={reportSubmitting}
                onClick={() => handleQuickReport('radar')}
                className="min-h-[84px] rounded-2xl bg-red-500/15 hover:bg-red-500/25 active:scale-[0.98] border border-red-500/40 p-3.5 flex flex-col items-center justify-center gap-1.5 transition-all"
              >
                <Radio className="w-7 h-7 text-red-400" />
                <span className="text-base font-bold text-white">Radar</span>
                <span className="text-[11px] text-red-300">Caduca en 2h</span>
              </button>

              <button
                type="button"
                disabled={reportSubmitting}
                onClick={() => handleQuickReport('trafico')}
                className="min-h-[84px] rounded-2xl bg-amber-500/15 hover:bg-amber-500/25 active:scale-[0.98] border border-amber-500/40 p-3.5 flex flex-col items-center justify-center gap-1.5 transition-all"
              >
                <AlertTriangle className="w-7 h-7 text-amber-400" />
                <span className="text-base font-bold text-white">Atasco</span>
                <span className="text-[11px] text-amber-300">Caduca en 90m</span>
              </button>

              <button
                type="button"
                disabled={reportSubmitting}
                onClick={() => handleQuickReport('accidente')}
                className="min-h-[84px] rounded-2xl bg-rose-600/15 hover:bg-rose-600/25 active:scale-[0.98] border border-rose-500/40 p-3.5 flex flex-col items-center justify-center gap-1.5 transition-all"
              >
                <MapPin className="w-7 h-7 text-rose-400" />
                <span className="text-base font-bold text-white">Accidente</span>
                <span className="text-[11px] text-rose-300">Caduca en 3h</span>
              </button>

              <button
                type="button"
                disabled={reportSubmitting}
                onClick={() => handleQuickReport('obra')}
                className="min-h-[84px] rounded-2xl bg-orange-500/15 hover:bg-orange-500/25 active:scale-[0.98] border border-orange-500/40 p-3.5 flex flex-col items-center justify-center gap-1.5 transition-all"
              >
                <Construction className="w-7 h-7 text-orange-400" />
                <span className="text-base font-bold text-white">Obra</span>
                <span className="text-[11px] text-orange-300">Caduca en 12h</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk JSON/CSV Data Importer Modal */}
      <ImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImport={onImportData}
      />

      {/* European Country Rules Sheet (🇪🇺 País) */}
      {isCountryModalOpen && (
        <div className="fixed inset-0 z-[530] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/14 p-5 pb-7 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-sky-300">🇪🇺 Normativa Europea de Transporte</div>
                <h2 className="text-lg font-extrabold text-white mt-0.5">
                  Ficha rápida por país ({activeCountryInfo.code} · {activeCountryInfo.name})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCountryModalOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 hover:bg-white/14 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {EUROPEAN_COUNTRIES.map((country) => (
                <button
                  key={country.code}
                  type="button"
                  onClick={() => setSelectedCountryCode(country.code)}
                  className={`min-h-[44px] rounded-xl text-sm font-extrabold border transition-colors ${
                    selectedCountryCode === country.code
                      ? 'bg-sky-400 text-slate-950 border-sky-300'
                      : 'bg-[#090B0E] text-slate-200 border-white/12 hover:bg-[#192130]'
                  }`}
                >
                  {country.code}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 text-sm">
              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5">
                <div className="text-xs font-bold text-amber-300">Límite de velocidad camión</div>
                <div className="text-white mt-0.5">{activeCountryInfo.speedLimit}</div>
              </div>
              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5">
                <div className="text-xs font-bold text-teal-300">Sistema de peaje</div>
                <div className="text-white mt-0.5">{activeCountryInfo.tollSystem}</div>
              </div>
              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5">
                <div className="text-xs font-bold text-red-300">Prohibiciones nocturnas / festivos</div>
                <div className="text-white mt-0.5">{activeCountryInfo.bans}</div>
              </div>
              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5">
                <div className="text-xs font-bold text-sky-300">Aduana</div>
                <div className="text-white mt-0.5">{activeCountryInfo.customs}</div>
              </div>
              <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 p-3.5">
                <div className="text-xs font-bold text-amber-300">Consejo clave en ruta</div>
                <div className="text-amber-100 mt-0.5">{activeCountryInfo.keyTip}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GPS External Launcher Modal (🧭 GPS) */}
      {isGpsModalOpen && (
        <div className="fixed inset-0 z-[530] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-amber-500/40 p-5 pb-7 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-amber-400">🧭 Lanzador GPS externo</div>
                <h2 className="text-lg font-extrabold text-white mt-0.5">
                  Coordenadas actuales exactas
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsGpsModalOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 hover:bg-white/14 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5 space-y-1">
              <div className="text-xs text-slate-400">{gpsLauncherSource}</div>
              <div className="text-xl font-mono-num font-extrabold text-white mt-1">
                {gpsLauncherCoords[0].toFixed(5)}, {gpsLauncherCoords[1].toFixed(5)}
              </div>
              <div className="text-xs text-teal-300 font-mono-num">
                Perfil camión: {truckDimensions.heightM.toFixed(2).replace('.', ',')} m alto · {truckDimensions.weightT} t · {truckDimensions.lengthM.toFixed(1).replace('.', ',')} m largo · {truckDimensions.adr ? 'ADR activo' : 'Sin ADR'}
              </div>
            </div>

            <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 p-3.5 text-xs text-amber-200 leading-relaxed">
              <strong>Recuerda:</strong> Al abrir Google Maps u otra app externa, verifica siempre los <strong>gálibos, peso máximo y restricciones ADR</strong> en tu GPS oficial de camión antes de iniciar la marcha.
            </div>

            <a
              href={googleMapsLink(gpsLauncherCoords[0], gpsLauncherCoords[1])}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[48px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2"
            >
              <span>Abrir coordenadas en Google Maps ↗</span>
            </a>
          </div>
        </div>
      )}

      {/* Emergency SOS Modal (🚨 SOS) */}
      {isSosModalOpen && (
        <div className="fixed inset-0 z-[540] bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-red-500/60 p-5 pb-7 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-red-400">🚨 Emergencias y Asistencia</div>
                <h2 className="text-lg font-extrabold text-white mt-0.5">
                  Ubicación SOS lista para 112 / WhatsApp
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSosModalOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 hover:bg-white/14 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#090B0E] border border-red-500/35 p-3.5 space-y-1.5">
              <div className="text-xs font-semibold text-emerald-400">
                {sosCopied
                  ? 'Coordenadas y enlace de Google Maps copiados al portapapeles'
                  : 'Listo para copiar y enviar'}
              </div>
              <div className="text-lg font-mono-num font-extrabold text-white">
                {sosCoords[0].toFixed(5)}, {sosCoords[1].toFixed(5)}
              </div>
              <div className="text-xs text-slate-400 break-all">
                {googleMapsLink(sosCoords[0], sosCoords[1])}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => copySosPayload(sosCoords)}
                className="min-h-[48px] px-4 rounded-xl bg-white/10 hover:bg-white/18 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <Copy className="w-4 h-4" />
                {sosCopied ? 'Copiado' : 'Copiar SOS'}
              </button>
              <a
                href="tel:112"
                className="min-h-[48px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-extrabold text-sm flex items-center justify-center gap-2"
              >
                Llamar al 112
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
