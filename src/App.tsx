import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, Calculator, Map as MapIcon, ParkingSquare, ShieldCheck, Truck } from 'lucide-react';
import AreasTab from './components/AreasTab.tsx';
import CalculatorTab from './components/CalculatorTab.tsx';
import CopilotTab from './components/CopilotTab.tsx';
import FleetTab from './components/FleetTab.tsx';
import type { ImportTargetType } from './components/ImportModal.tsx';
import MapTab from './components/MapTab.tsx';
import {
  INITIAL_ALERTS,
  INITIAL_FLEET_VEHICLES,
  INITIAL_FUEL_STATIONS,
  INITIAL_LOADING_DOCKS,
  INITIAL_RESTAURANTS,
  INITIAL_REST_AREAS,
  INITIAL_TRUCK_SIGNALS,
} from './data/seedData.ts';
import {
  showTwToast,
  subscribeTwToast,
  type TwToastItem,
  type TwToastType,
} from './utils/toast.ts';
import type {
  AlertCategory,
  AreaRatings,
  DockQueueStatus,
  FleetCard,
  FleetVehicle,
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
} from './types.ts';

const FLEET_STORAGE_KEY = 'truckway_fleet_vehicles_v1';
const ACTIVE_VEHICLE_STORAGE_KEY = 'truckway_active_vehicle_v1';

interface TruckWayCloudClient {
  isConfigured: () => boolean;
  fetchAlertas: () => Promise<Array<Record<string, unknown>> | null>;
  addAlerta: (payload: {
    tipo_alerta: string;
    titulo: string;
    sentido?: string;
    descripcion?: string;
    lat: number;
    lng: number;
    minutos_caducidad?: number | null;
  }) => Promise<Array<Record<string, unknown>> | Record<string, unknown> | null>;
  fetchAreas: () => Promise<Array<Record<string, unknown>> | null>;
  fetchCargasRetorno: (origen?: string) => Promise<Array<Record<string, unknown>> | null>;
}

declare global {
  interface Window {
    exportLocalBackup?: () => void;
    TruckWayCloud?: TruckWayCloudClient;
  }
}

function mapCloudAlerta(row: Record<string, unknown>, idx: number): MapAlert | null {
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const rawTipo = String(row.tipo_alerta ?? row.category ?? 'radar').toLowerCase();
  let category: AlertCategory = 'radar';
  if (rawTipo.includes('trafico') || rawTipo.includes('atasco')) category = 'trafico';
  else if (rawTipo.includes('accidente')) category = 'accidente';
  else if (rawTipo.includes('obra')) category = 'obra';
  const createdMs = row.created_at ? Date.parse(String(row.created_at)) : Date.now();
  const expiresMs = row.expira_en ? Date.parse(String(row.expira_en)) : null;
  return {
    id: `sb-alert-${String(row.id ?? idx)}`,
    category,
    subtype: `${String(row.sentido ?? 'Ambos')} · Nube`,
    title: String(row.titulo ?? 'Alerta en ruta'),
    road: String(row.sentido ?? row.carretera ?? 'En ruta'),
    description: String(row.descripcion ?? ''),
    lat,
    lng,
    createdAt: Number.isFinite(createdMs) ? createdMs : Date.now(),
    expiresAt: expiresMs && Number.isFinite(expiresMs) ? expiresMs : null,
    confirmations: Number(row.confirmaciones ?? 1) || 1,
    isUserReported: true,
  };
}

function mapCloudArea(row: Record<string, unknown>, idx: number): RestArea | null {
  const lat = Number(row.lat);
  const lng = Number(row.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const rawOcc = String(row.ocupacion ?? row.estado ?? 'libre').toLowerCase();
  const occupancy: OccupancyStatus = rawOcc.includes('lleno')
    ? 'lleno'
    : rawOcc.includes('poca')
      ? 'pocas'
      : 'libre';
  const totalSpots = Math.max(10, Number(row.plazas_totales ?? row.plazas ?? 60) || 60);
  const updatedMs = row.updated_at ? Date.parse(String(row.updated_at)) : Date.now();
  const rawCards = Array.isArray(row.tarjetas)
    ? row.tarjetas
    : typeof row.tarjetas === 'string'
      ? row.tarjetas.split(',').map((s) => s.trim())
      : [];
  const validCards: FleetCard[] = ['Solred', 'DKV', 'AS24', 'BP', 'Repsol'];
  const acceptedCards = rawCards
    .map((c) => validCards.find((vc) => vc.toLowerCase() === String(c).toLowerCase()))
    .filter((c): c is FleetCard => Boolean(c));

  const securityFeatures: string[] = [];
  if (Array.isArray(row.servicios)) {
    for (const s of row.servicios) {
      if (s) securityFeatures.push(String(s));
    }
  } else {
    if (Boolean(row.vigilada ?? row.seguridad ?? false)) securityFeatures.push('Vigilado 24h');
    if (Boolean(row.duchas ?? false)) securityFeatures.push('Duchas');
    if (Boolean(row.restaurante ?? row.comida ?? false)) securityFeatures.push('Restaurante');
    if (Boolean(row.gasolinera ?? row.combustible ?? false)) securityFeatures.push('Gasoil');
  }

  return {
    id: `sb-area-${String(row.id ?? idx)}`,
    name: String(row.nombre ?? row.name ?? `Área #${idx + 1}`),
    road: String(row.carretera ?? row.road ?? 'Autovía'),
    km: String(row.km ?? 'S/N'),
    city: String(row.ciudad ?? row.provincia ?? row.region ?? 'España'),
    country: String(row.pais ?? row.country ?? 'ES'),
    lat,
    lng,
    occupancy,
    totalSpots,
    availableSpotsEstimate:
      occupancy === 'lleno'
        ? 0
        : occupancy === 'pocas'
          ? Math.max(4, Math.round(totalSpots * 0.1))
          : Math.round(totalSpots * 0.4),
    securityFeatures,
    acceptedCards,
    googleRating: Number(row.valoracion ?? row.rating ?? 4.2) || 4.2,
    googleReviewsCount: Number(row.resenas ?? 10) || 10,
    ratings: {
      seguridad: Number(row.seguridad_score ?? 4.2) || 4.2,
      duchas: Number(row.duchas_score ?? 4.0) || 4.0,
      comida: Number(row.comida_score ?? 4.1) || 4.1,
      plazas: Number(row.plazas_score ?? 4.0) || 4.0,
    },
    reviewCount: Number(row.resenas ?? 1) || 1,
    reviews: [],
    lastUpdated: Number.isFinite(updatedMs) ? updatedMs : Date.now(),
  };
}

function loadFleetVehicles(): FleetVehicle[] {
  try {
    const raw = localStorage.getItem(FLEET_STORAGE_KEY);
    if (!raw) return INITIAL_FLEET_VEHICLES;
    const parsed = JSON.parse(raw) as FleetVehicle[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_FLEET_VEHICLES;
  } catch {
    return INITIAL_FLEET_VEHICLES;
  }
}

function loadActiveVehicleId(vehicles: FleetVehicle[]): string {
  try {
    const raw = localStorage.getItem(ACTIVE_VEHICLE_STORAGE_KEY);
    if (raw && vehicles.some((v) => v.id === raw)) return raw;
  } catch {
    // Ignore storage access failure
  }
  return vehicles[0]?.id ?? '';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('mapa');
  const [alerts, setAlerts] = useState<MapAlert[]>(INITIAL_ALERTS);
  const [areas, setAreas] = useState<RestArea[]>(INITIAL_REST_AREAS);
  const [signals, setSignals] = useState<TruckSignal[]>(INITIAL_TRUCK_SIGNALS);
  const [fuelStations, setFuelStations] = useState<FuelStation[]>(INITIAL_FUEL_STATIONS);
  const [docks, setDocks] = useState<LoadingDock[]>(INITIAL_LOADING_DOCKS);
  const [restaurants, setRestaurants] = useState<RoadRestaurant[]>(INITIAL_RESTAURANTS);

  // Fleet vehicles & compliance expiries (localStorage persisted)
  const [fleetVehicles, setFleetVehicles] = useState<FleetVehicle[]>(() => loadFleetVehicles());
  const [activeVehicleId, setActiveVehicleId] = useState<string>(() =>
    loadActiveVehicleId(loadFleetVehicles())
  );

  const activeFleetVehicle = useMemo(
    () => fleetVehicles.find((v) => v.id === activeVehicleId) ?? fleetVehicles[0] ?? null,
    [fleetVehicles, activeVehicleId]
  );

  // Safe European Truck Dimensions shared with MapTab & route planner
  const [truckDimensions, setTruckDimensions] = useState<TruckDimensions>(() => {
    const initialList = loadFleetVehicles();
    const initialId = loadActiveVehicleId(initialList);
    const active = initialList.find((v) => v.id === initialId) ?? initialList[0];
    return active
      ? {
          heightM: active.heightM,
          weightT: active.weightTons,
          lengthM: active.lengthM,
          adr: active.adr,
        }
      : { heightM: 4.0, weightT: 40, lengthM: 16.5, adr: false };
  });

  // Route state shared across Mapa, Calculadora, and Copiloto IA
  const [routeOriginInput, setRouteOriginInput] = useState<string>('Madrid');
  const [routeDestInput, setRouteDestInput] = useState<string>('La Jonquera');
  const [activeRoute, setActiveRoute] = useState<PlannedRoute | null>(null);
  const [routeLoading, setRouteLoading] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Focus links between Map <-> Areas & one-shot Calculator actions from ☰ Menú
  const [focusedAreaInMap, setFocusedAreaInMap] = useState<string | null>(null);
  const [highlightedAreaInTab, setHighlightedAreaInTab] = useState<string | null>(null);
  const [calculatorAction, setCalculatorAction] = useState<{
    id: number;
    type: 'calc' | 'loads' | 'costs' | 'pdf';
  } | null>(null);

  // Global cab toast notification (showTwToast) & cloud sync indicator
  const [toast, setToast] = useState<TwToastItem | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState<boolean>(false);

  useEffect(() => {
    return subscribeTwToast((item) => {
      setToast(item);
    });
  }, []);

  const showToast = useCallback((msg: string, type: TwToastType = 'success') => {
    showTwToast(msg, type);
  }, []);

  // Load all map layers & areas from Express backend + Supabase TruckWayCloud
  const fetchAllLayers = useCallback(async () => {
    const cloud = window.TruckWayCloud;
    setIsSyncingCloud(true);
    try {
      const [backendData, cloudAlertRows, cloudAreaRows] = await Promise.all([
        fetch('/api/map-layers')
          .then((res) => (res.ok ? res.json() : null))
          .catch(() => null) as Promise<{
        alerts: MapAlert[];
        areas: RestArea[];
        signals: TruckSignal[];
        fuelStations: FuelStation[];
        docks: LoadingDock[];
        restaurants?: RoadRestaurant[];
      } | null>,
      cloud?.isConfigured() ? cloud.fetchAlertas().catch(() => null) : Promise.resolve(null),
      cloud?.isConfigured() ? cloud.fetchAreas().catch(() => null) : Promise.resolve(null),
    ]);

    const mappedCloudAlerts = Array.isArray(cloudAlertRows)
      ? cloudAlertRows
          .map((row, idx) => mapCloudAlerta(row, idx))
          .filter((a): a is MapAlert => a !== null)
      : [];
    const mappedCloudAreas = Array.isArray(cloudAreaRows)
      ? cloudAreaRows
          .map((row, idx) => mapCloudArea(row, idx))
          .filter((a): a is RestArea => a !== null)
      : [];

    if (backendData) {
      const mergedAlerts = [...mappedCloudAlerts, ...backendData.alerts];
      const seenAlerts = new Set<string>();
      setAlerts(
        mergedAlerts.filter((a) => {
          if (seenAlerts.has(a.id)) return false;
          seenAlerts.add(a.id);
          return true;
        })
      );

      const mergedAreas = [...mappedCloudAreas, ...backendData.areas];
      const seenAreas = new Set<string>();
      setAreas(
        mergedAreas.filter((a) => {
          if (seenAreas.has(a.id)) return false;
          seenAreas.add(a.id);
          return true;
        })
      );

      setSignals(backendData.signals);
      setFuelStations(backendData.fuelStations);
      setDocks(backendData.docks);
      if (backendData.restaurants) setRestaurants(backendData.restaurants);
    } else if (mappedCloudAlerts.length > 0 || mappedCloudAreas.length > 0) {
      if (mappedCloudAlerts.length > 0) {
        setAlerts((prev) => {
          const ids = new Set(mappedCloudAlerts.map((a) => a.id));
          return [...mappedCloudAlerts, ...prev.filter((a) => !ids.has(a.id))];
        });
      }
      if (mappedCloudAreas.length > 0) {
        setAreas((prev) => {
          const ids = new Set(mappedCloudAreas.map((a) => a.id));
          return [...mappedCloudAreas, ...prev.filter((a) => !ids.has(a.id))];
        });
      }
    }
    } finally {
      setIsSyncingCloud(false);
    }
  }, []);

  useEffect(() => {
    fetchAllLayers();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchAllLayers();
      }
    }, 20000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchAllLayers();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fetchAllLayers]);

  // Automatic local expiration check every 30s
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setAlerts((prev) => prev.filter((a) => a.expiresAt === null || a.expiresAt > now));
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const handleSaveFleetVehicles = useCallback((next: FleetVehicle[]) => {
    setFleetVehicles(next);
    try {
      localStorage.setItem(FLEET_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  }, []);

  const handleSelectActiveVehicle = useCallback((vehicleId: string) => {
    setActiveVehicleId(vehicleId);
    try {
      localStorage.setItem(ACTIVE_VEHICLE_STORAGE_KEY, vehicleId);
    } catch {
      // Ignore storage error
    }
  }, []);

  const handleApplyVehicleToRouteAndCalc = useCallback(
    (vehicle: FleetVehicle) => {
      handleSelectActiveVehicle(vehicle.id);
      setTruckDimensions({
        heightM: vehicle.heightM,
        weightT: vehicle.weightTons,
        lengthM: vehicle.lengthM,
        adr: vehicle.adr,
      });
      showToast(`Cabina sincronizada con ${vehicle.plate} (${vehicle.heightM.toFixed(1)}m · ${vehicle.weightTons}t)`);
    },
    [handleSelectActiveVehicle, showToast]
  );

  const handleCreateAlert = useCallback(
    async (payload: {
      category: AlertCategory;
      road: string;
      description: string;
      lat: number;
      lng: number;
    }) => {
      try {
        const res = await fetch('/api/alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('No se pudo publicar la alerta');
        const data = (await res.json()) as { alert: MapAlert };
        setAlerts((prev) => [data.alert, ...prev]);

        // Save in Supabase cloud (alertas_ruta) via TruckWayCloud.addAlerta
        let cloudSaved = false;
        if (window.TruckWayCloud?.isConfigured()) {
          const minutesByCategory: Record<AlertCategory, number> = {
            radar: 120,
            trafico: 90,
            accidente: 180,
            obra: 720,
          };
          const cloudRes = await window.TruckWayCloud.addAlerta({
            tipo_alerta: payload.category,
            titulo: data.alert.title,
            sentido: payload.road || 'Ambos',
            descripcion: payload.description,
            lat: payload.lat,
            lng: payload.lng,
            minutos_caducidad: minutesByCategory[payload.category],
          });
          cloudSaved = Boolean(cloudRes);
        }

        showToast(
          cloudSaved
            ? '✅ Alerta publicada y guardada en Supabase'
            : '✅ Alerta publicada en el mapa',
          'success'
        );
      } catch {
        showToast('Error al publicar la alerta', 'error');
      }
    },
    [showToast]
  );

  const handleConfirmAlert = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/alerts/${id}/confirm`, { method: 'POST' });
        if (!res.ok) return;
        const data = (await res.json()) as { alert: MapAlert };
        setAlerts((prev) => prev.map((a) => (a.id === id ? data.alert : a)));
        showToast('Alerta confirmada (+30 min)');
      } catch {
        // Ignore transient failure
      }
    },
    [showToast]
  );

  const handleDeleteAlert = useCallback(
    async (id: string) => {
      try {
        await fetch(`/api/alerts/${id}`, { method: 'DELETE' });
        setAlerts((prev) => prev.filter((a) => a.id !== id));
        showToast('Alerta retirada del mapa');
      } catch {
        // Ignore transient failure
      }
    },
    [showToast]
  );

  const handleImportData = useCallback(
    async (targetType: ImportTargetType, items: Array<Record<string, unknown>>): Promise<number> => {
      try {
        const res = await fetch('/api/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetType, items }),
        });
        if (!res.ok) return 0;
        const data = (await res.json()) as {
          importedCount: number;
          alerts: MapAlert[];
          signals: TruckSignal[];
          fuelStations: FuelStation[];
          docks: LoadingDock[];
          restaurants?: RoadRestaurant[];
        };
        if (data.alerts?.length) setAlerts((prev) => [...data.alerts, ...prev]);
        if (data.signals?.length) setSignals((prev) => [...data.signals, ...prev]);
        if (data.fuelStations?.length) setFuelStations((prev) => [...data.fuelStations, ...prev]);
        if (data.docks?.length) setDocks((prev) => [...data.docks, ...prev]);
        if (data.restaurants?.length) setRestaurants((prev) => [...data.restaurants!, ...prev]);
        showToast(`Importados ${data.importedCount} puntos al mapa`);
        return data.importedCount;
      } catch {
        showToast('Error al importar los datos');
        return 0;
      }
    },
    [showToast]
  );

  const handleAddReview = useCallback(
    async (
      areaId: string,
      payload: {
        author: string;
        ratings: AreaRatings;
        comment: string;
        occupancyReported: OccupancyStatus;
      }
    ) => {
      const res = await fetch(`/api/areas/${areaId}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        showToast('No se pudo guardar la valoración');
        return;
      }
      const data = (await res.json()) as { area: RestArea };
      setAreas((prev) => prev.map((a) => (a.id === areaId ? data.area : a)));
      showToast('Valoración publicada. ¡Gracias, compañero!');
    },
    [showToast]
  );

  const handleUpdateOccupancy = useCallback(
    async (areaId: string, occupancy: OccupancyStatus) => {
      try {
        const res = await fetch(`/api/areas/${areaId}/occupancy`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ occupancy }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { area: RestArea };
        setAreas((prev) => prev.map((a) => (a.id === areaId ? data.area : a)));
        showToast('Ocupación actualizada en tiempo real (45 min)');
      } catch {
        // Ignore transient error
      }
    },
    [showToast]
  );

  const handleUpdateDockQueue = useCallback(
    async (dockId: string, queueStatus: DockQueueStatus) => {
      try {
        const res = await fetch(`/api/docks/${dockId}/queue`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queueStatus }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { dock: LoadingDock };
        setDocks((prev) => prev.map((d) => (d.id === dockId ? data.dock : d)));
        showToast('Estado de cola en muelle actualizado');
      } catch {
        // Ignore transient error
      }
    },
    [showToast]
  );

  const handleSyncOfficialFuel = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/fuel/sync-official', { method: 'POST' });
      const data = (await res.json()) as {
        synced?: boolean;
        fuelStations?: FuelStation[];
        message?: string;
      };
      if (data.fuelStations && data.fuelStations.length > 0) {
        setFuelStations(data.fuelStations);
      }
      if (data.message) {
        showToast(data.synced ? 'Precios oficiales actualizados' : 'Precios locales verificados');
      }
      return data.message ?? null;
    } catch {
      showToast('No se pudo conectar con el portal de precios');
      return 'No se pudo consultar el servicio de precios oficiales.';
    }
  }, [showToast]);

  const handleCalculateRoute = useCallback(
    async (origin: string, destination: string, dims?: TruckDimensions) => {
      const effectiveDims = dims ?? truckDimensions;
      setRouteOriginInput(origin);
      setRouteDestInput(destination);
      setRouteLoading(true);
      setRouteError(null);
      try {
        const res = await fetch('/api/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ origin, destination, truckDimensions: effectiveDims }),
        });
        const data = (await res.json()) as { route?: PlannedRoute; error?: string };
        if (!res.ok || !data.route) {
          throw new Error(data.error || 'No se pudo calcular la ruta para camión.');
        }
        setActiveRoute(data.route);
      } catch (err: unknown) {
        setRouteError(err instanceof Error ? err.message : 'Error calculando la ruta.');
      } finally {
        setRouteLoading(false);
      }
    },
    [truckDimensions]
  );

  const handleProposeRouteAndOpenMap = useCallback(
    (origin: string, destination: string) => {
      setActiveTab('mapa');
      handleCalculateRoute(origin, destination);
    },
    [handleCalculateRoute]
  );

  const handleShowAreaOnMap = useCallback((areaId: string) => {
    setFocusedAreaInMap(areaId);
    setActiveTab('mapa');
  }, []);

  const handleInspectAreaInTab = useCallback((areaId: string) => {
    setHighlightedAreaInTab(areaId);
    setActiveTab('areas');
  }, []);

  const clearFocusedArea = useCallback(() => {
    setFocusedAreaInMap(null);
  }, []);

  const handleOpenCalculatorAction = useCallback(
    (type: 'calc' | 'loads' | 'costs' | 'pdf') => {
      setActiveTab('calculadora');
      setCalculatorAction({ id: Date.now(), type });
    },
    []
  );

  const exportLocalBackup = useCallback(() => {
    const localData: Record<string, string | null> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('tw_') || key.startsWith('truckway_'))) {
          localData[key] = localStorage.getItem(key);
        }
      }
    } catch {
      // Ignore storage access errors in restricted contexts
    }
    const payload = {
      app: 'TruckWay',
      exportedAt: new Date().toISOString(),
      localStorage: localData,
      snapshot: {
        alerts,
        areas,
        signals,
        fuelStations,
        docks,
        restaurants,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `truckway-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Copia de seguridad descargada (.json)');
  }, [alerts, areas, signals, fuelStations, docks, restaurants, showToast]);

  useEffect(() => {
    window.exportLocalBackup = exportLocalBackup;
    return () => {
      delete window.exportLocalBackup;
    };
  }, [exportLocalBackup]);

  const navItems: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'mapa', label: 'Mapa', icon: MapIcon },
    { id: 'areas', label: 'Áreas', icon: ParkingSquare },
    { id: 'calculadora', label: 'Portes', icon: Calculator },
    { id: 'copiloto', label: 'Copiloto', icon: Bot },
    { id: 'flota', label: 'Flota', icon: ShieldCheck },
  ];

  return (
    <div className="flex flex-col h-[100dvh] w-full bg-[#090B0E] text-[#F1F5F9] overflow-hidden">
      {/* Compact Nocturnal Top App Bar (48px) — hidden on full-screen Mapa view */}
      {activeTab !== 'mapa' && (
      <header className="no-print h-12 shrink-0 bg-[#0D1016] border-b border-white/10 px-4 flex items-center justify-between gap-4 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5 stroke-[2.3]" />
          </div>
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-display font-extrabold text-lg tracking-tight text-white whitespace-nowrap shrink-0">
              TruckWay
            </span>
            <span className="text-xs text-slate-400 truncate hidden sm:inline">
              Mapa y Copiloto para Camiones
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap shrink-0 font-mono-num">
          {activeFleetVehicle && (
            <button
              type="button"
              onClick={() => setActiveTab('flota')}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/5 border border-white/10 text-slate-200 hover:border-amber-400/50 transition-colors"
            >
              <span>{activeFleetVehicle.plate}</span>
              <span className="text-slate-400">· {truckDimensions.heightM.toFixed(1)}m</span>
            </button>
          )}
          <button
            type="button"
            onClick={exportLocalBackup}
            title="Descargar copia de seguridad de costes, flota, alertas y áreas"
            aria-label="Exportar copia de seguridad local"
            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800/90 border border-white/15 text-slate-100 font-semibold text-xs hover:bg-slate-700 hover:border-amber-400/50 active:scale-[0.98] transition-all cursor-pointer"
          >
            <span aria-hidden="true">💾</span>
            <span>Copia</span>
          </button>
          <span className="hidden md:inline">España · Europa</span>
        </div>
      </header>
      )}

      {/* Main Active View */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {activeTab === 'mapa' && (
          <MapTab
            alerts={alerts}
            areas={areas}
            signals={signals}
            fuelStations={fuelStations}
            docks={docks}
            restaurants={restaurants}
            activeRoute={activeRoute}
            routeLoading={routeLoading}
            routeError={routeError}
            routeOriginInput={routeOriginInput}
            routeDestInput={routeDestInput}
            truckDimensions={truckDimensions}
            focusedAreaId={focusedAreaInMap}
            onChangeOrigin={setRouteOriginInput}
            onChangeDest={setRouteDestInput}
            onChangeTruckDimensions={setTruckDimensions}
            onCalculateRoute={handleCalculateRoute}
            onClearRoute={() => setActiveRoute(null)}
            onCreateAlert={handleCreateAlert}
            onConfirmAlert={handleConfirmAlert}
            onDeleteAlert={handleDeleteAlert}
            onImportData={handleImportData}
            onUpdateOccupancy={handleUpdateOccupancy}
            onUpdateDockQueue={handleUpdateDockQueue}
            onInspectAreaInTab={handleInspectAreaInTab}
            onClearFocusedArea={clearFocusedArea}
            onOpenTab={setActiveTab}
            onOpenCalculatorAction={handleOpenCalculatorAction}
            onExportBackup={exportLocalBackup}
            activeVehicleLabel={activeFleetVehicle?.plate ?? null}
            isSyncingCloud={isSyncingCloud}
          />
        )}

        {activeTab === 'areas' && (
          <AreasTab
            areas={areas}
            fuelStations={fuelStations}
            restaurants={restaurants}
            highlightedAreaId={highlightedAreaInTab}
            onAddReview={handleAddReview}
            onUpdateOccupancy={handleUpdateOccupancy}
            onSyncOfficialFuel={handleSyncOfficialFuel}
            onShowOnMap={handleShowAreaOnMap}
          />
        )}

        {activeTab === 'calculadora' && (
          <CalculatorTab
            onProposeBestRoute={handleProposeRouteAndOpenMap}
            activeFleetVehicle={activeFleetVehicle}
            initialAction={calculatorAction}
            onConsumeInitialAction={() => setCalculatorAction(null)}
          />
        )}

        {activeTab === 'copiloto' && (
          <CopilotTab
            onOpenRouteInMap={handleProposeRouteAndOpenMap}
            onPublishDictatedAlert={handleCreateAlert}
          />
        )}

        {activeTab === 'flota' && (
          <FleetTab
            vehicles={fleetVehicles}
            activeVehicleId={activeVehicleId}
            onSelectActiveVehicle={handleSelectActiveVehicle}
            onSaveVehicles={handleSaveFleetVehicles}
            onApplyVehicleToRouteAndCalc={handleApplyVehicleToRouteAndCalc}
          />
        )}

        {/* Lightweight Global Cab Toast (showTwToast, auto-dismiss 3s, safe-area top) */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`no-print pointer-events-none fixed left-1/2 -translate-x-1/2 z-[700] px-4 py-2.5 rounded-2xl border text-sm font-bold text-white shadow-2xl whitespace-nowrap max-w-[92vw] truncate tw-sheet-animate ${
              toast.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-400/60'
                : toast.type === 'warning'
                  ? 'bg-amber-950/95 border-amber-400/65 text-amber-50'
                  : toast.type === 'error'
                    ? 'bg-red-950/95 border-red-400/65 text-red-50'
                    : 'bg-[#161C28]/96 border-sky-400/55 text-sky-50'
            }`}
            style={{ top: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}
          >
            {toast.message}
          </div>
        )}
      </main>

      {/* Fixed 5-Tab Bottom Navigation Bar (60px + safe-area) */}
      <nav
        aria-label="Navegación principal"
        className="no-print tw-cab-nav shrink-0 bg-[#0D1016]/95 backdrop-blur-md border-t border-white/12 pb-safe z-40"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-5 h-[60px]">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors ${
                  active ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : 'stroke-[1.9]'}`} />
                <span className={`text-[10.5px] sm:text-[11px] leading-tight whitespace-nowrap ${active ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
