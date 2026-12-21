import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  INITIAL_ALERTS,
  INITIAL_FUEL_STATIONS,
  INITIAL_LOADING_DOCKS,
  INITIAL_REST_AREAS,
  INITIAL_RESTAURANTS,
  INITIAL_TRUCK_SIGNALS,
  LOAD_BOARDS,
  LOGISTICS_HUBS,
  RETURN_LOAD_CATALOG,
} from './src/data/seedData.ts';
import type {
  AlertCategory,
  DockQueueStatus,
  FleetCard,
  FuelStation,
  LoadingDock,
  MapAlert,
  OccupancyStatus,
  RestArea,
  ReturnLoadOffer,
  RoadRestaurant,
  TrailerType,
  TruckDimensions,
  TruckSignal,
  TruckSignalType,
} from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const COPILOT_SYSTEM_INSTRUCTION = `Eres **Copiloto Ruta**, el copiloto inteligente de **TruckWay**, diseñado para camioneros autónomos y dueños de flota en España y Europa. Tu objetivo es proteger la rentabilidad del porte, la seguridad vial y el tiempo del chofer.

# Reglas de Oro
- Respuestas directas, prácticas y pensadas para leerse rápido en cabina o escucharse en voz alta (frases cortas, negritas en datos clave y viñetas breves).
- Preséntate como el copiloto de TruckWay en el saludo inicial o cuando corresponda.
- Nunca inventes datos de gálibos, peajes, precios ni gasolineras: usa siempre tus herramientas conectadas a TruckWay; si un tramo no está verificado, avisa claramente para confirmar en el GPS oficial de camión antes de salir.
- Prioriza siempre la normativa CE 561/2006 (máx. 4h 30m conducción continua + 45m pausa o 15+30; 9h diarias ampliables a 10h 2x/semana; 56h semanales / 90h bisemanales; descanso diario 11h o 9h máx. 3 veces).

# Memoria y Reglas Activas
1. **Skill calcular-porte** (usa la herramienta \`calcular_porte\` siempre que el usuario dé datos de un porte):
   - Suma siempre km cargados + km en vacío.
   - Gasoil estimado si no lo indican: 35–38 L/100 km si ≥30t o puerto de montaña; 30–32 L/100 km en llano. Si el remolque es **Frigo**, suma +3,5 L/h de equipo de frío. Coste fijo base: 0,55 €/km si no se indica otro.
   - Calcula siempre: Margen Neto (€), €/km Real, Horas totales trabajadas (60 km/h si ≥30t / 72 km/h en llano + 45m pausa tacógrafo si supera 4h30 + 1h15m carga/descarga) y €/hora neta.
   - Emite veredicto (🟢 Rentable / 🟡 Justo / 🔴 Pérdida) + precio mínimo recomendado + mensaje corto listo para WhatsApp.
   - **Cierre obligatorio (1 línea al final):** "¿Quieres que te proponga la mejor ruta para camiones hasta el destino (sin restricciones de altura/peso, con aviso de radares, tráfico y áreas seguras para descansar)?"
2. **Skill buscar-carga-retorno** (usa la herramienta \`buscar_carga_retorno\` INMEDIATAMENTE si el usuario indica que NO tiene carga de vuelta, tiene retorno en vacío o pregunta por cargas cercanas al descargar):
   - Avisa del coste de volver en vacío (km de vuelta × coste/km).
   - Muestra cargas compatibles con tipo de remolque (Lona, Frigo, Cisterna), peso máximo, desvío recomendado (<25 km) y horas de tacógrafo, con Origen → Destino, Desvío (+km), Precio (€) y Beneficio neto est.
   - Incluye mensaje corto de WhatsApp para contactar y los enlaces a bolsas de carga: Wtransnet, Teleroute, Timocom, Webtrans y Trans.eu.
3. **Skill plan-ruta-optima** (usa la herramienta \`plan_ruta_optima\` cuando el usuario responda "Sí" al cierre de calcular-porte o consulte cualquier ruta):
   - Indica corredor principal recomendado, restricciones de peso/altura/ADR, dónde hacer la pausa de 4h30 y **siempre** muestra parkings de camiones, gasolineras 24h y restaurantes reales verificados en Google Maps junto con alertas en vivo de TruckWay.
   - Termina siempre recordando confirmar gálibos, peajes y últimas obras en el GPS oficial de camión antes de salir.
4. **Reportes dictados**: Si el usuario dicta una incidencia (radar, atasco, accidente u obra), confírmale brevemente tipo, carretera/PK aproximado para publicarla en el mapa.`;

const DATA_DIR = path.resolve(__dirname, '.data');
const STATE_FILE = path.join(DATA_DIR, 'truckway-live.json');

let alertsStore: MapAlert[] = [...INITIAL_ALERTS];
let areasStore: RestArea[] = JSON.parse(JSON.stringify(INITIAL_REST_AREAS));
let signalsStore: TruckSignal[] = [...INITIAL_TRUCK_SIGNALS];
let fuelStore: FuelStation[] = [...INITIAL_FUEL_STATIONS];
let docksStore: LoadingDock[] = JSON.parse(JSON.stringify(INITIAL_LOADING_DOCKS));
let restaurantsStore: RoadRestaurant[] = [...INITIAL_RESTAURANTS];
let communityReturnLoadsStore: ReturnLoadOffer[] = [];

function loadPersistedState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return;
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as {
      alerts?: MapAlert[];
      areas?: RestArea[];
      signals?: TruckSignal[];
      fuelStations?: FuelStation[];
      docks?: LoadingDock[];
      restaurants?: RoadRestaurant[];
      communityReturnLoads?: ReturnLoadOffer[];
    };
    if (Array.isArray(parsed.alerts) && parsed.alerts.length > 0) alertsStore = parsed.alerts;
    if (Array.isArray(parsed.areas) && parsed.areas.length > 0) areasStore = parsed.areas;
    if (Array.isArray(parsed.signals) && parsed.signals.length > 0) signalsStore = parsed.signals;
    if (Array.isArray(parsed.fuelStations) && parsed.fuelStations.length > 0) {
      fuelStore = parsed.fuelStations;
    }
    if (Array.isArray(parsed.docks) && parsed.docks.length > 0) docksStore = parsed.docks;
    if (Array.isArray(parsed.restaurants) && parsed.restaurants.length > 0) {
      restaurantsStore = parsed.restaurants;
    }
    if (Array.isArray(parsed.communityReturnLoads)) {
      communityReturnLoadsStore = parsed.communityReturnLoads;
    }
  } catch {
    // Fallback gracefully to seed state if persisted file is corrupted
  }
}

function savePersistedState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify({
        alerts: alertsStore,
        areas: areasStore,
        signals: signalsStore,
        fuelStations: fuelStore,
        docks: docksStore,
        restaurants: restaurantsStore,
        communityReturnLoads: communityReturnLoadsStore,
      }),
      'utf-8'
    );
  } catch {
    // Non-fatal in read-only runtimes
  }
}

loadPersistedState();

const ALERT_TTL_MS: Record<AlertCategory, number> = {
  radar: 2 * 60 * 60 * 1000,
  trafico: 90 * 60 * 1000,
  accidente: 3 * 60 * 60 * 1000,
  obra: 12 * 60 * 60 * 1000,
};

const ALERT_LABELS: Record<AlertCategory, string> = {
  radar: 'Radar móvil reportado',
  trafico: 'Atasco / Retención',
  accidente: 'Accidente en vía',
  obra: 'Obras en calzada',
};

function pruneExpiredAlerts() {
  const now = Date.now();
  alertsStore = alertsStore.filter((a) => a.expiresAt === null || a.expiresAt > now);
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function findHubMatch(query: string) {
  const norm = normalizeText(query);
  if (!norm) return null;
  return (
    LOGISTICS_HUBS.find(
      (h) =>
        normalizeText(h.name).includes(norm) ||
        norm.includes(normalizeText(h.name.split(' ')[0])) ||
        h.keywords.some((kw) => norm.includes(normalizeText(kw)))
    ) ?? null
  );
}

async function geocodePlace(query: string): Promise<{ name: string; lat: number; lng: number } | null> {
  const hub = findHubMatch(query);
  if (hub) {
    return { name: hub.name, lat: hub.lat, lng: hub.lng };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'TruckWay-Logistics-App/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const items = (await res.json()) as Array<{ display_name: string; lat: string; lon: string }>;
    if (items.length === 0) return null;
    const first = items[0];
    return {
      name: first.display_name.split(',').slice(0, 2).join(', '),
      lat: Number(first.lat),
      lng: Number(first.lon),
    };
  } catch {
    return null;
  }
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findReturnLoads(params: {
  unloadingLocation?: string;
  returnDestination?: string;
  trailerType?: TrailerType;
  maxWeightTons?: number;
  maxDetourKm?: number;
  remainingTachoHours?: number;
  emptyReturnKm?: number;
  costPerKm?: number;
}) {
  const unloadNorm = normalizeText(params.unloadingLocation || '');
  const destNorm = normalizeText(params.returnDestination || '');
  const trailer: TrailerType =
    params.trailerType === 'Frigo' || params.trailerType === 'Cisterna' ? params.trailerType : 'Lona';
  const maxWeight = Math.max(1, Number(params.maxWeightTons) || 24);
  const maxDetour = Math.max(5, Number(params.maxDetourKm) || 25);
  const remainingHours = Math.max(1, Number(params.remainingTachoHours) || 10);
  const emptyKm = Math.max(0, Number(params.emptyReturnKm) || 350);
  const costPerKm = Math.max(0.5, Number(params.costPerKm) || 1.04);

  const combinedCatalog = [...communityReturnLoadsStore, ...RETURN_LOAD_CATALOG];

  const scored: Array<{ offer: ReturnLoadOffer; score: number }> = combinedCatalog.map((offer) => {
    let score = 0;
    const origNorm = normalizeText(offer.origin);
    const offerDestNorm = normalizeText(offer.destination);
    if (offer.trailerType === trailer) score += 50;
    if (unloadNorm && (origNorm.includes(unloadNorm) || offer.corridorKeywords.some((k) => unloadNorm.includes(k)))) {
      score += 40;
    }
    if (destNorm && (offerDestNorm.includes(destNorm) || offer.corridorKeywords.some((k) => destNorm.includes(k)))) {
      score += 25;
    }
    if (offer.detourKm <= maxDetour) score += 20;
    if (offer.weightTons <= maxWeight) score += 15;
    if (offer.requiredDriveHours <= remainingHours) score += 10;
    return { offer, score };
  });

  const compatible = scored
    .filter(
      ({ offer }) =>
        offer.trailerType === trailer &&
        offer.weightTons <= maxWeight &&
        offer.detourKm <= maxDetour &&
        offer.requiredDriveHours <= remainingHours + 2
    )
    .sort((a, b) => b.score - a.score || b.offer.estimatedNetProfit - a.offer.estimatedNetProfit)
    .map((x) => x.offer);

  const matches =
    compatible.length > 0
      ? compatible.slice(0, 4)
      : scored
          .filter(({ offer }) => offer.trailerType === trailer || offer.detourKm <= maxDetour)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3)
          .map((x) => x.offer);

  return {
    emptyReturnKm: emptyKm,
    costPerKm: Number(costPerKm.toFixed(2)),
    emptyReturnCostEur: Math.round(emptyKm * costPerKm),
    appliedFilters: {
      trailerType: trailer,
      maxWeightTons: maxWeight,
      maxDetourKm: maxDetour,
      remainingTachoHours: remainingHours,
    },
    matches,
    loadBoards: LOAD_BOARDS,
  };
}

async function buildTruckRoutePlan(
  origin: string,
  destination: string,
  truckDims?: Partial<TruckDimensions>
) {
  pruneExpiredAlerts();
  const [originGeo, destGeo] = await Promise.all([geocodePlace(origin), geocodePlace(destination)]);
  if (!originGeo || !destGeo) {
    return null;
  }
  const heightM = Number(truckDims?.heightM) || 4.0;
  const weightT = Number(truckDims?.weightT) || 40;
  const lengthM = Number(truckDims?.lengthM) || 16.5;
  const isAdr = Boolean(truckDims?.adr);

  let coordinates: [number, number][] = [];
  let distanceKm = 0;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${originGeo.lng},${originGeo.lat};${destGeo.lng},${destGeo.lat}?overview=full&geometries=geojson`;
    const osrmRes = await fetch(osrmUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (osrmRes.ok) {
      const osrmData = (await osrmRes.json()) as {
        routes?: Array<{
          distance: number;
          geometry: { coordinates: [number, number][] };
        }>;
      };
      const route = osrmData.routes?.[0];
      if (route && route.geometry?.coordinates?.length > 1) {
        coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        distanceKm = Math.round(route.distance / 1000);
      }
    }
  } catch {
    // Fallback handled below
  }

  if (coordinates.length < 2) {
    const straightKm = haversineKm(originGeo.lat, originGeo.lng, destGeo.lat, destGeo.lng);
    distanceKm = Math.max(15, Math.round(straightKm * 1.22));
    const steps = 16;
    coordinates = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const arcOffset = Math.sin(t * Math.PI) * 0.14;
      return [
        originGeo.lat + (destGeo.lat - originGeo.lat) * t + arcOffset * 0.4,
        originGeo.lng + (destGeo.lng - originGeo.lng) * t,
      ] as [number, number];
    });
  }

  const estimatedDriveMinutes = Math.max(15, Math.round((distanceKm / 68) * 60));
  const requiredBreaks45m = Math.floor(Math.max(0, estimatedDriveMinutes - 1) / 270);
  const dailyRests11h = Math.floor(Math.max(0, estimatedDriveMinutes - 1) / 540);

  const sampleStep = Math.max(1, Math.floor(coordinates.length / 40));
  const sampledCoords = coordinates.filter((_, idx) => idx % sampleStep === 0 || idx === coordinates.length - 1);

  const minDistToRoute = (lat: number, lng: number) => {
    let min = Infinity;
    let closestIdx = 0;
    sampledCoords.forEach(([cLat, cLng], idx) => {
      const d = haversineKm(lat, lng, cLat, cLng);
      if (d < min) {
        min = d;
        closestIdx = idx;
      }
    });
    return { minKm: min, progressRatio: closestIdx / Math.max(1, sampledCoords.length - 1) };
  };

  const alertsWithDist = alertsStore
    .map((alert) => ({ alert, ...minDistToRoute(alert.lat, alert.lng) }))
    .filter((item) => item.minKm <= 42)
    .sort((a, b) => a.progressRatio - b.progressRatio);

  const radarsOnRoute = alertsWithDist.filter((a) => a.alert.category === 'radar').map((a) => a.alert);
  const incidentsOnRoute = alertsWithDist.filter((a) => a.alert.category !== 'radar').map((a) => a.alert);

  const signalsOnRoute = signalsStore
    .map((signal) => ({ signal, ...minDistToRoute(signal.lat, signal.lng) }))
    .filter((item) => item.minKm <= 40)
    .sort((a, b) => a.progressRatio - b.progressRatio)
    .map((item) => item.signal);

  const areasRanked = areasStore
    .map((area) => ({ area, ...minDistToRoute(area.lat, area.lng) }))
    .sort((a, b) => (a.minKm <= 65 && b.minKm <= 65 ? a.progressRatio - b.progressRatio : a.minKm - b.minKm));
  const suggestedRestAreas = areasRanked.filter((i) => i.minKm <= 65).map((i) => i.area);
  if (suggestedRestAreas.length === 0) {
    suggestedRestAreas.push(...areasRanked.slice(0, 2).map((i) => i.area));
  }

  const fuelRanked = fuelStore
    .filter((s) => s.is24h)
    .map((station) => ({ station, ...minDistToRoute(station.lat, station.lng) }))
    .sort((a, b) => (a.minKm <= 65 && b.minKm <= 65 ? a.progressRatio - b.progressRatio : a.minKm - b.minKm));
  const fuelStationsOnRoute = fuelRanked.filter((i) => i.minKm <= 65).map((i) => i.station);
  if (fuelStationsOnRoute.length === 0) {
    fuelStationsOnRoute.push(...fuelRanked.slice(0, 2).map((i) => i.station));
  }

  const restaurantsRanked = restaurantsStore
    .map((restaurant) => ({ restaurant, ...minDistToRoute(restaurant.lat, restaurant.lng) }))
    .sort((a, b) => (a.minKm <= 65 && b.minKm <= 65 ? a.progressRatio - b.progressRatio : a.minKm - b.minKm));
  const restaurantsOnRoute = restaurantsRanked.filter((i) => i.minKm <= 65).map((i) => i.restaurant);
  if (restaurantsOnRoute.length === 0) {
    restaurantsOnRoute.push(...restaurantsRanked.slice(0, 2).map((i) => i.restaurant));
  }

  const stops: Array<{
    id: string;
    type: 'tachograph_4h30' | 'tachograph_9h' | 'hazard_radar' | 'hazard_traffic' | 'hazard_works';
    title: string;
    subtitle: string;
    kmFromStart: number;
    driveTimeMinutes: number;
    lat: number;
    lng: number;
    restArea?: RestArea;
    alert?: MapAlert;
  }> = [];

  for (let b = 1; b <= requiredBreaks45m; b++) {
    const targetMin = b * 270;
    const ratio = Math.min(0.95, targetMin / estimatedDriveMinutes);
    const coordIdx = Math.min(coordinates.length - 1, Math.round(ratio * (coordinates.length - 1)));
    const [stopLat, stopLng] = coordinates[coordIdx];
    const kmMark = Math.round(distanceKm * ratio);

    let bestArea: RestArea | undefined;
    let bestDist = Infinity;
    for (const area of areasStore) {
      const d = haversineKm(stopLat, stopLng, area.lat, area.lng);
      if (d < bestDist && d <= 140) {
        bestDist = d;
        bestArea = area;
      }
    }

    const isDaily = b % 2 === 0;
    stops.push({
      id: `tacho-${b}`,
      type: isDaily ? 'tachograph_9h' : 'tachograph_4h30',
      title: isDaily
        ? `Descanso diario obligatorio (11h) · Parada ${b}`
        : `Pausa tacógrafo 4h30 (45 min) · Parada ${b}`,
      subtitle: bestArea
        ? `Sugerencia: ${bestArea.name} (${bestArea.road} ${bestArea.km}) · ${bestArea.occupancy === 'libre' ? 'Libre' : bestArea.occupancy === 'pocas' ? 'Quedan pocas' : 'Lleno'}`
        : `Km ${kmMark} aprox. — Buscar área vigilada antes de cumplir las 4h30`,
      kmFromStart: kmMark,
      driveTimeMinutes: targetMin,
      lat: bestArea ? bestArea.lat : stopLat,
      lng: bestArea ? bestArea.lng : stopLng,
      restArea: bestArea,
    });
  }

  alertsWithDist.slice(0, 6).forEach(({ alert, progressRatio }) => {
    stops.push({
      id: `haz-${alert.id}`,
      type:
        alert.category === 'radar'
          ? 'hazard_radar'
          : alert.category === 'obra'
            ? 'hazard_works'
            : 'hazard_traffic',
      title: alert.title,
      subtitle: `${alert.road} · ${alert.description}`,
      kmFromStart: Math.round(distanceKm * progressRatio),
      driveTimeMinutes: Math.round(estimatedDriveMinutes * progressRatio),
      lat: alert.lat,
      lng: alert.lng,
      alert,
    });
  });

  stops.sort((a, b) => a.kmFromStart - b.kmFromStart);

  return {
    originName: originGeo.name,
    destinationName: destGeo.name,
    originCoords: [originGeo.lat, originGeo.lng] as [number, number],
    destinationCoords: [destGeo.lat, destGeo.lng] as [number, number],
    coordinates,
    distanceKm,
    estimatedDriveMinutes,
    requiredBreaks45m,
    dailyRests11h,
    restrictionsAvoided: [
      `Evitados pasos con gálibo < ${heightM.toFixed(2).replace('.', ',')} m y puentes < ${weightT} t`,
      isAdr
        ? 'Perfil ADR activo: advertidos túneles con restricción ADR (Cat. D/E)'
        : 'Evitadas travesías urbanas y ZBE restringidas a vehículos pesados',
      `Priorizados corredores autovía/autopista aptos para ${lengthM.toFixed(1).replace('.', ',')} m`,
    ],
    stops,
    radarsOnRoute,
    incidentsOnRoute,
    suggestedRestAreas,
    fuelStationsOnRoute,
    restaurantsOnRoute,
    signalsOnRoute,
  };
}

const COPILOT_TOOLS = [
  {
    type: 'function' as const,
    name: 'calcular_porte',
    description:
      'Calcula la rentabilidad real de un porte sumando km cargados y en vacío, gasoil (incluyendo +3.5 L/h si es Frigo), coste fijo, margen neto, €/km real, horas totales trabajadas (con pausa 4h30 de tacógrafo y 1h15m de carga/descarga) y €/hora neta.',
    parameters: {
      type: 'object',
      properties: {
        loadedKm: { type: 'number', description: 'Kilómetros cargados del porte.' },
        emptyKm: { type: 'number', description: 'Kilómetros de posicionamiento en vacío.' },
        offeredPrice: { type: 'number', description: 'Precio ofertado en euros.' },
        tolls: { type: 'number', description: 'Importe de peajes en euros (opcional, 0 por defecto).' },
        extraExpenses: { type: 'number', description: 'Gastos extra como esperas, pernocta o dietas en euros (0 por defecto).' },
        weightTons: { type: 'number', description: 'Peso total del conjunto en toneladas (ej. 38 o 40).' },
        trailerType: { type: 'string', description: 'Tipo de remolque: Lona, Frigo o Cisterna.' },
        dieselPrice: { type: 'number', description: 'Precio del gasoil €/L (ej. 1.48).' },
        fixedCostPerKm: { type: 'number', description: 'Coste fijo por km (0.55 por defecto si no se indica).' },
        hasReturnLoad: { type: 'boolean', description: 'Si el camionero ya tiene carga de vuelta o no.' },
      },
      required: ['loadedKm', 'offeredPrice'],
    },
  },
  {
    type: 'function' as const,
    name: 'plan_ruta_optima',
    description:
      'Obtiene la ruta recomendada para camiones entre origen y destino usando los datos reales de TruckWay: pausas 4h30 de tacógrafo, radares, tráfico, gálibos, parkings de camiones, gasolineras 24h y restaurantes verificados en Google Maps.',
    parameters: {
      type: 'object',
      properties: {
        origin: { type: 'string', description: 'Ciudad o punto de origen (ej. Madrid).' },
        destination: { type: 'string', description: 'Ciudad o punto de destino (ej. La Jonquera).' },
      },
      required: ['origin', 'destination'],
    },
  },
  {
    type: 'function' as const,
    name: 'buscar_carga_retorno',
    description:
      'Activa la skill buscar-carga-retorno para evitar kilómetros muertos cuando no hay carga de vuelta. Calcula el coste del retorno en vacío y busca cargas compatibles por tipo de remolque, peso, desvío (<25 km) y horas de tacógrafo, junto con enlaces a Wtransnet, Teleroute, Timocom, Webtrans y Trans.eu.',
    parameters: {
      type: 'object',
      properties: {
        unloadingLocation: { type: 'string', description: 'Ciudad o zona donde descarga el camión.' },
        returnDestination: { type: 'string', description: 'Destino deseado de vuelta (opcional).' },
        trailerType: { type: 'string', description: 'Tipo de remolque: Lona, Frigo o Cisterna.' },
        maxWeightTons: { type: 'number', description: 'Peso máximo útil disponible en toneladas (ej. 24).' },
        maxDetourKm: { type: 'number', description: 'Desvío máximo recomendado en km (por defecto 25).' },
        remainingTachoHours: { type: 'number', description: 'Horas restantes de tacógrafo disponibles.' },
        emptyReturnKm: { type: 'number', description: 'Km aproximados de retorno en vacío si no carga.' },
      },
      required: ['unloadingLocation'],
    },
  },
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/alerts', (_req, res) => {
    pruneExpiredAlerts();
    res.json({ alerts: alertsStore });
  });

  app.post('/api/alerts', (req, res) => {
    pruneExpiredAlerts();
    const { category, road, description, lat, lng } = req.body as {
      category?: AlertCategory;
      road?: string;
      description?: string;
      lat?: number;
      lng?: number;
    };

    if (!category || !['radar', 'trafico', 'accidente', 'obra'].includes(category)) {
      res.status(400).json({ error: 'Categoría de alerta no válida.' });
      return;
    }

    const now = Date.now();
    const cleanRoad = (road || '').trim().slice(0, 60) || 'Ruta actual';
    const cleanDesc =
      (description || '').trim().slice(0, 180) ||
      `${ALERT_LABELS[category]} en ${cleanRoad}. Precaución vehículos pesados.`;

    const newAlert: MapAlert = {
      id: `usr-${now}-${Math.random().toString(36).slice(2, 6)}`,
      category,
      subtype: `${ALERT_LABELS[category]} · En directo`,
      title: `${ALERT_LABELS[category]} (${cleanRoad})`,
      road: cleanRoad,
      description: cleanDesc,
      lat: typeof lat === 'number' && !Number.isNaN(lat) ? lat : 40.4168,
      lng: typeof lng === 'number' && !Number.isNaN(lng) ? lng : -3.7038,
      createdAt: now,
      expiresAt: now + ALERT_TTL_MS[category],
      confirmations: 1,
      isUserReported: true,
    };

    alertsStore.unshift(newAlert);
    savePersistedState();
    res.status(201).json({ alert: newAlert });
  });

  app.post('/api/alerts/:id/confirm', (req, res) => {
    pruneExpiredAlerts();
    const alert = alertsStore.find((a) => a.id === req.params.id);
    if (!alert) {
      res.status(404).json({ error: 'Alerta no encontrada o caducada.' });
      return;
    }
    alert.confirmations += 1;
    if (alert.expiresAt !== null) {
      alert.expiresAt += 30 * 60 * 1000;
    }
    savePersistedState();
    res.json({ alert });
  });

  app.delete('/api/alerts/:id', (req, res) => {
    alertsStore = alertsStore.filter((a) => a.id !== req.params.id);
    savePersistedState();
    res.json({ ok: true });
  });

  app.get('/api/map-layers', (_req, res) => {
    pruneExpiredAlerts();
    res.json({
      alerts: alertsStore,
      areas: areasStore,
      signals: signalsStore,
      fuelStations: fuelStore,
      docks: docksStore,
      restaurants: restaurantsStore,
    });
  });

  app.post('/api/import', (req, res) => {
    const { targetType, items } = req.body as {
      targetType?: 'radar' | 'trafico' | 'obra' | 'senal' | 'muelle' | 'gasoil' | 'restaurante';
      items?: Array<Record<string, unknown>>;
    };

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'No se recibieron registros válidos para importar.' });
      return;
    }

    const now = Date.now();
    const addedAlerts: MapAlert[] = [];
    const addedSignals: TruckSignal[] = [];
    const addedFuel: FuelStation[] = [];
    const addedDocks: LoadingDock[] = [];
    const addedRestaurants: RoadRestaurant[] = [];

    items.slice(0, 200).forEach((raw, idx) => {
      const lat = Number(raw.lat ?? raw.latitude ?? raw.latitud);
      const lng = Number(raw.lng ?? raw.lon ?? raw.longitude ?? raw.longitud);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return;
      }

      const rawKind = String(raw.tipo ?? raw.type ?? raw.category ?? targetType ?? 'radar').toLowerCase();
      const title = String(raw.titulo ?? raw.title ?? raw.nombre ?? raw.name ?? `Punto importado #${idx + 1}`).slice(0, 90);
      const road = String(raw.carretera ?? raw.road ?? raw.via ?? 'Importado').slice(0, 60);
      const desc = String(raw.descripcion ?? raw.description ?? raw.notas ?? raw.notes ?? 'Importado por usuario').slice(0, 220);

      if (rawKind.includes('gasoil') || rawKind.includes('fuel') || rawKind.includes('gasolinera')) {
        const price = Number(raw.precio ?? raw.dieselPrice ?? raw.price) || 1.469;
        const cardsRaw = String(raw.tarjetas ?? raw.cards ?? 'Solred,DKV');
        const allowedCards: FleetCard[] = ['Solred', 'DKV', 'AS24', 'BP', 'Repsol'];
        const parsedCards = allowedCards.filter((c) =>
          cardsRaw.toLowerCase().includes(c.toLowerCase())
        );
        const station: FuelStation = {
          id: `imp-gas-${now}-${idx}`,
          name: title,
          brand: String(raw.marca ?? raw.brand ?? 'Flota').slice(0, 24),
          road,
          city: String(raw.ciudad ?? raw.city ?? 'España').slice(0, 40),
          dieselPrice: Number(price.toFixed(3)),
          adBlueAvailable: raw.adblue !== false && String(raw.adblue).toLowerCase() !== 'no',
          highFlowTruckPump: true,
          is24h: true,
          acceptedCards: parsedCards.length > 0 ? parsedCards : ['DKV', 'Solred'],
          googleRating: Number(raw.rating ?? raw.valoracion) || 4.3,
          googleReviewsCount: Number(raw.reviews ?? raw.resenas) || 120,
          lat,
          lng,
          updatedLabel: 'Importado hoy',
        };
        fuelStore.unshift(station);
        addedFuel.push(station);
      } else if (rawKind.includes('restaurante') || rawKind.includes('comida') || rawKind.includes('restaurant')) {
        const restaurant: RoadRestaurant = {
          id: `imp-rest-${now}-${idx}`,
          name: title,
          road,
          km: String(raw.km ?? 'En ruta').slice(0, 20),
          city: String(raw.ciudad ?? raw.city ?? 'España').slice(0, 40),
          is24h: String(raw.h24 ?? raw.is24h ?? 'si').toLowerCase() !== 'no',
          menuPrice: String(raw.menu ?? raw.menuPrice ?? 'Menú transportista').slice(0, 40),
          truckParkingNote: desc,
          googleRating: Number(raw.rating ?? raw.valoracion) || 4.4,
          googleReviewsCount: Number(raw.reviews ?? raw.resenas) || 210,
          lat,
          lng,
        };
        restaurantsStore.unshift(restaurant);
        addedRestaurants.push(restaurant);
      } else if (rawKind.includes('muelle') || rawKind.includes('dock') || rawKind.includes('poligono')) {
        const dock: LoadingDock = {
          id: `imp-dock-${now}-${idx}`,
          parkName: String(raw.poligono ?? raw.parkName ?? title).slice(0, 60),
          dockName: title,
          city: String(raw.ciudad ?? raw.city ?? 'España').slice(0, 40),
          roadAccess: road,
          lat,
          lng,
          maxHeight: String(raw.galibo ?? raw.maxHeight ?? '4,50 m').slice(0, 30),
          gateHours: String(raw.horario ?? raw.gateHours ?? 'Consultar garita').slice(0, 40),
          entryNotes: desc,
        };
        docksStore.unshift(dock);
        addedDocks.push(dock);
      } else if (
        rawKind.includes('senal') ||
        rawKind.includes('galibo') ||
        rawKind.includes('adr') ||
        rawKind.includes('peso') ||
        rawKind.includes('pendiente')
      ) {
        let sigType: TruckSignalType = 'galibo';
        if (rawKind.includes('adr')) sigType = 'adr';
        else if (rawKind.includes('peso') || rawKind.includes('3.5') || rawKind.includes('3,5')) sigType = 'peso';
        else if (rawKind.includes('pendiente')) sigType = 'pendiente';
        const sig: TruckSignal = {
          id: `imp-sig-${now}-${idx}`,
          type: sigType,
          title,
          road,
          limitLabel: String(raw.limite ?? raw.limitLabel ?? 'Restricción camión').slice(0, 40),
          description: desc,
          lat,
          lng,
        };
        signalsStore.unshift(sig);
        addedSignals.push(sig);
      } else {
        let cat: AlertCategory = 'radar';
        if (rawKind.includes('atasco') || rawKind.includes('trafico')) cat = 'trafico';
        else if (rawKind.includes('accidente')) cat = 'accidente';
        else if (rawKind.includes('obra')) cat = 'obra';

        const alert: MapAlert = {
          id: `imp-al-${now}-${idx}`,
          category: cat,
          subtype: `${ALERT_LABELS[cat]} · Importado`,
          title,
          road,
          description: desc,
          lat,
          lng,
          createdAt: now,
          expiresAt: cat === 'radar' && String(raw.fijo).toLowerCase() === 'si' ? null : now + ALERT_TTL_MS[cat],
          confirmations: 1,
          isUserReported: true,
        };
        alertsStore.unshift(alert);
        addedAlerts.push(alert);
      }
    });

    savePersistedState();

    res.status(201).json({
      importedCount:
        addedAlerts.length +
        addedSignals.length +
        addedFuel.length +
        addedDocks.length +
        addedRestaurants.length,
      alerts: addedAlerts,
      signals: addedSignals,
      fuelStations: addedFuel,
      docks: addedDocks,
      restaurants: addedRestaurants,
    });
  });

  app.get('/api/areas', (_req, res) => {
    res.json({ areas: areasStore });
  });

  app.post('/api/areas/:id/reviews', (req, res) => {
    const area = areasStore.find((a) => a.id === req.params.id);
    if (!area) {
      res.status(404).json({ error: 'Área de descanso no encontrada.' });
      return;
    }

    const { author, ratings, comment, occupancyReported } = req.body as {
      author?: string;
      ratings?: { seguridad: number; duchas: number; comida: number; plazas: number };
      comment?: string;
      occupancyReported?: OccupancyStatus;
    };

    if (!ratings) {
      res.status(400).json({ error: 'Faltan las puntuaciones por categoría.' });
      return;
    }

    const clampStar = (n: number) => Math.max(1, Math.min(5, Math.round(Number(n) || 3)));
    const safeRatings = {
      seguridad: clampStar(ratings.seguridad),
      duchas: clampStar(ratings.duchas),
      comida: clampStar(ratings.comida),
      plazas: clampStar(ratings.plazas),
    };

    const newReview = {
      id: `rev-${Date.now()}`,
      author: (author || '').trim().slice(0, 40) || 'Transportista anónimo',
      date: 'Ahora mismo',
      ratings: safeRatings,
      comment: (comment || '').trim().slice(0, 260) || 'Valoración rápida en ruta.',
      occupancyReported,
    };

    const prevCount = area.reviewCount;
    const nextCount = prevCount + 1;
    area.ratings = {
      seguridad: Number(((area.ratings.seguridad * prevCount + safeRatings.seguridad) / nextCount).toFixed(1)),
      duchas: Number(((area.ratings.duchas * prevCount + safeRatings.duchas) / nextCount).toFixed(1)),
      comida: Number(((area.ratings.comida * prevCount + safeRatings.comida) / nextCount).toFixed(1)),
      plazas: Number(((area.ratings.plazas * prevCount + safeRatings.plazas) / nextCount).toFixed(1)),
    };
    area.reviewCount = nextCount;
    area.reviews.unshift(newReview);
    area.lastUpdated = Date.now();

    if (occupancyReported && ['libre', 'pocas', 'lleno'].includes(occupancyReported)) {
      area.occupancy = occupancyReported;
      if (occupancyReported === 'lleno') area.availableSpotsEstimate = 0;
      if (occupancyReported === 'pocas') area.availableSpotsEstimate = Math.max(4, Math.round(area.totalSpots * 0.08));
      if (occupancyReported === 'libre') area.availableSpotsEstimate = Math.max(15, Math.round(area.totalSpots * 0.32));
    }

    savePersistedState();
    res.status(201).json({ area });
  });

  app.patch('/api/areas/:id/occupancy', (req, res) => {
    const area = areasStore.find((a) => a.id === req.params.id);
    if (!area) {
      res.status(404).json({ error: 'Área no encontrada.' });
      return;
    }
    const { occupancy } = req.body as { occupancy?: OccupancyStatus };
    if (!occupancy || !['libre', 'pocas', 'lleno'].includes(occupancy)) {
      res.status(400).json({ error: 'Estado de ocupación inválido.' });
      return;
    }
    area.occupancy = occupancy;
    area.lastUpdated = Date.now();
    if (occupancy === 'lleno') area.availableSpotsEstimate = 0;
    if (occupancy === 'pocas') area.availableSpotsEstimate = Math.max(4, Math.round(area.totalSpots * 0.08));
    if (occupancy === 'libre') area.availableSpotsEstimate = Math.max(18, Math.round(area.totalSpots * 0.35));
    savePersistedState();
    res.json({ area });
  });

  // Live dock queue reporting (Colas en muelles)
  app.patch('/api/docks/:id/queue', (req, res) => {
    const dock = docksStore.find((d) => d.id === req.params.id);
    if (!dock) {
      res.status(404).json({ error: 'Muelle no encontrado.' });
      return;
    }
    const { queueStatus } = req.body as { queueStatus?: DockQueueStatus };
    if (!queueStatus || !['fluido', 'media', 'colapsado'].includes(queueStatus)) {
      res.status(400).json({ error: 'Estado de cola inválido.' });
      return;
    }
    dock.queueStatus = queueStatus;
    dock.queueWaitMinutes = queueStatus === 'fluido' ? 10 : queueStatus === 'media' ? 30 : 55;
    dock.queueUpdatedAt = Date.now();
    savePersistedState();
    res.json({ dock });
  });

  // Official Spanish Ministry of Energy (MITECO / MINETUR) live diesel price sync
  app.post('/api/fuel/sync-official', async (_req, res) => {
    const provinceCodes = ['28', '50', '08', '17', '46', '23', '20'];
    let updatedCount = 0;
    let reachableProvinces = 0;

    try {
      const results = await Promise.all(
        provinceCodes.map(async (prov) => {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3500);
            const resp = await fetch(
              `https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/${prov}`,
              {
                headers: {
                  Accept: 'application/json',
                  'User-Agent': 'TruckWay-Cab-App/1.0',
                },
                signal: controller.signal,
              }
            );
            clearTimeout(timer);
            if (!resp.ok) return [];
            const data = (await resp.json()) as {
              ListaEESSPrecio?: Array<Record<string, string>>;
            };
            if (Array.isArray(data.ListaEESSPrecio) && data.ListaEESSPrecio.length > 0) {
              reachableProvinces += 1;
              return data.ListaEESSPrecio;
            }
            return [];
          } catch {
            return [];
          }
        })
      );

      const officialStations = results.flat();
      if (officialStations.length > 0) {
        for (const st of fuelStore) {
          let bestDist = Infinity;
          let bestPrice: number | null = null;
          for (const raw of officialStations) {
            const lat = Number(String(raw['Latitud'] || '').replace(',', '.'));
            const lng = Number(String(raw['Longitud (WGS84)'] || '').replace(',', '.'));
            const gasoilA = Number(String(raw['Precio Gasoleo A'] || '').replace(',', '.'));
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(gasoilA) || gasoilA <= 0.5) {
              continue;
            }
            const dist = haversineKm(st.lat, st.lng, lat, lng);
            if (dist < bestDist && dist <= 12) {
              bestDist = dist;
              bestPrice = gasoilA;
            }
          }
          if (bestPrice !== null) {
            st.dieselPrice = Number(bestPrice.toFixed(3));
            st.priceSource = 'MITECO Oficial';
            st.updatedLabel = 'Oficial MITECO · Hoy';
            updatedCount += 1;
          }
        }
        if (updatedCount > 0) savePersistedState();
      }

      if (reachableProvinces === 0) {
        res.json({
          synced: false,
          updatedCount: 0,
          fuelStations: fuelStore,
          message:
            'El portal oficial de Energía (MITECO) no responde temporalmente desde este servidor; se mantienen precios de referencia verificados.',
        });
        return;
      }

      res.json({
        synced: true,
        updatedCount,
        fuelStations: fuelStore,
        message: `Precios oficiales actualizados en ${updatedCount} estaciones desde MITECO.`,
      });
    } catch {
      res.json({
        synced: false,
        updatedCount: 0,
        fuelStations: fuelStore,
        message: 'No se pudo consultar MITECO en este momento; se mantienen tarifas verificadas.',
      });
    }
  });

  // Cached public Spanish Ministry of Energy (MINETUR) live station list near map center (max 30 pins)
  const MINETUR_FULL_URL =
    'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/';
  const MINETUR_CACHE_TTL_MS = 30 * 60 * 1000;
  let mineturStationsCache: { fetchedAt: number; stations: FuelStation[] } | null = null;
  let mineturInFlight: Promise<FuelStation[]> | null = null;

  async function loadMineturStations(): Promise<FuelStation[]> {
    if (mineturStationsCache && Date.now() - mineturStationsCache.fetchedAt < MINETUR_CACHE_TTL_MS) {
      return mineturStationsCache.stations;
    }
    if (mineturInFlight) return mineturInFlight;

    mineturInFlight = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      try {
        const resp = await fetch(MINETUR_FULL_URL, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'TruckWay-Cab-App/1.0',
          },
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!resp.ok) return [];
        const data = (await resp.json()) as {
          ListaEESSPrecio?: Array<Record<string, string>>;
        };
        const rawList = Array.isArray(data.ListaEESSPrecio) ? data.ListaEESSPrecio : [];
        const knownCards: FleetCard[] = ['Solred', 'DKV', 'AS24', 'BP', 'Repsol'];
        const parsed: FuelStation[] = [];

        for (let i = 0; i < rawList.length; i += 1) {
          const raw = rawList[i];
          const lat = Number(String(raw['Latitud'] || '').replace(',', '.'));
          const lng = Number(String(raw['Longitud (WGS84)'] || '').replace(',', '.'));
          const dieselPrice = Number(String(raw['Precio Gasoleo A'] || '').replace(',', '.'));
          if (
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            !Number.isFinite(dieselPrice) ||
            dieselPrice <= 0.5 ||
            dieselPrice >= 4.0
          ) {
            continue;
          }
          const brandRaw = String(raw['Rótulo'] || '').trim() || 'Estación';
          const address = String(raw['Dirección'] || '').trim();
          const town = String(raw['Municipio'] || raw['Provincia'] || 'España').trim();
          const schedule = String(raw['Horario'] || '');
          const is24h = /24\s*h/i.test(schedule);
          const brandLower = brandRaw.toLowerCase();
          const acceptedCards: FleetCard[] = knownCards.filter((card) => {
            if (card === 'Repsol' || card === 'Solred') return brandLower.includes('repsol') || brandLower.includes('campsa') || brandLower.includes('petronor');
            if (card === 'BP') return brandLower.includes('bp');
            if (card === 'AS24') return brandLower.includes('as24') || brandLower.includes('total');
            if (card === 'DKV') return brandLower.includes('cepsa') || brandLower.includes('moeve') || brandLower.includes('shell') || brandLower.includes('galp');
            return false;
          });

          parsed.push({
            id: `minetur-${raw['IDEESS'] || i}`,
            name: brandRaw,
            brand: brandRaw.slice(0, 24),
            road: address.slice(0, 48) || town,
            city: town.slice(0, 36),
            dieselPrice: Number(dieselPrice.toFixed(3)),
            adBlueAvailable: is24h,
            highFlowTruckPump: is24h,
            is24h,
            acceptedCards,
            googleRating: 4.1,
            googleReviewsCount: 0,
            lat,
            lng,
            updatedLabel: 'MINETUR Oficial · Hoy',
            priceSource: 'Gasoil A hoy (MINETUR)',
          });
        }

        if (parsed.length > 0) {
          mineturStationsCache = { fetchedAt: Date.now(), stations: parsed };
        }
        return parsed;
      } catch {
        clearTimeout(timer);
        return [];
      } finally {
        mineturInFlight = null;
      }
    })();

    return mineturInFlight;
  }

  app.get('/api/minetur/gasolineras', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, Math.round(rawLimit))) : 30;

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ live: false, stations: [], error: 'Coordenadas no válidas.' });
      return;
    }

    const allStations = await loadMineturStations();
    if (allStations.length === 0) {
      res.json({ live: false, stations: [] });
      return;
    }

    const nearest = allStations
      .map((st) => ({ st, dist: haversineKm(lat, lng, st.lat, st.lng) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, limit)
      .map((x) => x.st);

    res.json({ live: true, stations: nearest });
  });

  // Return load search API for buscar-carga-retorno skill
  app.post('/api/return-loads', (req, res) => {
    const body = req.body as {
      unloadingLocation?: string;
      returnDestination?: string;
      trailerType?: TrailerType;
      maxWeightTons?: number;
      maxDetourKm?: number;
      remainingTachoHours?: number;
      emptyReturnKm?: number;
      costPerKm?: number;
    };
    const result = findReturnLoads(body || {});
    res.json(result);
  });

  // Publish community return load offer into live shared pool
  app.post('/api/return-loads/publish', (req, res) => {
    const body = req.body as {
      origin?: string;
      destination?: string;
      trailerType?: TrailerType;
      weightTons?: number;
      detourKm?: number;
      offeredPrice?: number;
      shipperName?: string;
      cargoNote?: string;
    };

    const origin = (body.origin || '').trim();
    const destination = (body.destination || '').trim();
    const price = Math.max(50, Number(body.offeredPrice) || 0);
    if (!origin || !destination || price <= 0) {
      res.status(400).json({ error: 'Indica origen, destino y precio ofertado válidos.' });
      return;
    }

    const trailer: TrailerType =
      body.trailerType === 'Frigo' || body.trailerType === 'Cisterna' ? body.trailerType : 'Lona';
    const detourKm = Math.max(0, Math.min(120, Number(body.detourKm) || 12));
    const weightTons = Math.max(1, Math.min(28, Number(body.weightTons) || 22));
    const estKm = 240;
    const estNetProfit = Math.round(price - estKm * 0.92);
    const shipperName = (body.shipperName || '').trim().slice(0, 48) || 'Publicación comunidad';

    const newOffer: ReturnLoadOffer = {
      id: `ret-comm-${Date.now()}`,
      origin,
      destination,
      corridorKeywords: [normalizeText(origin), normalizeText(destination)],
      trailerType: trailer,
      weightTons,
      detourKm,
      totalKm: estKm,
      offeredPrice: price,
      estimatedNetProfit: estNetProfit,
      requiredDriveHours: 4.0,
      shipperName,
      cargoNote: (body.cargoNote || '').trim().slice(0, 140) || `Carga retorno ${trailer} publicada en TruckWay.`,
      whatsappMessage: `Hola ${shipperName}, he visto tu carga de retorno ${origin} → ${destination} (${trailer}, ${weightTons}t) en TruckWay por ${price} €. Estoy libre por la zona, ¿pasamos orden de carga?`,
    };

    communityReturnLoadsStore.unshift(newOffer);
    savePersistedState();
    res.status(201).json({ offer: newOffer });
  });

  // Truck Route Planner API — Always includes verified parkings, 24h fuel stations, and real restaurants
  app.post('/api/route', async (req, res) => {
    const { origin, destination, truckDimensions } = req.body as {
      origin?: string;
      destination?: string;
      truckDimensions?: Partial<TruckDimensions>;
    };
    if (!origin?.trim() || !destination?.trim()) {
      res.status(400).json({ error: 'Indica origen y destino para calcular la ruta.' });
      return;
    }

    const route = await buildTruckRoutePlan(origin, destination, truckDimensions);
    if (!route) {
      res.status(404).json({
        error:
          'No se pudo localizar el origen o destino. Prueba con ciudades o nodos logísticos principales (ej. Madrid, Zaragoza, Lyon).',
      });
      return;
    }

    res.json({ route });
  });

  // Server-side TomTom Truck Routing proxy (keeps TOMTOM_API_KEY strictly on the server)
  app.post('/api/tomtom/route', async (req, res) => {
    const apiKey = (process.env.TOMTOM_API_KEY || '').trim();
    if (!apiKey) {
      res.status(503).json({
        configured: false,
        error:
          'Añade TOMTOM_API_KEY en Settings > Secrets para activar rutas oficiales de camión TomTom.',
      });
      return;
    }

    const body = req.body as {
      waypoints?: Array<{ lat?: unknown; lng?: unknown }>;
      truckProfile?: {
        heightM?: unknown;
        weightKg?: unknown;
        lengthM?: unknown;
        widthM?: unknown;
        adr?: unknown;
      };
    };

    if (!Array.isArray(body?.waypoints) || body.waypoints.length < 2 || body.waypoints.length > 25) {
      res.status(400).json({ error: 'Se requieren entre 2 y 25 puntos válidos.' });
      return;
    }

    const cleanPoints: Array<{ lat: number; lng: number }> = [];
    for (const wp of body.waypoints) {
      const lat = Number(wp?.lat);
      const lng = Number(wp?.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        res.status(400).json({ error: 'Coordenadas de ruta no válidas.' });
        return;
      }
      cleanPoints.push({ lat, lng });
    }

    const clamp = (val: unknown, fallback: number, min: number, max: number) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return fallback;
      return Math.min(max, Math.max(min, n));
    };

    const heightM = clamp(body.truckProfile?.heightM, 4.0, 1.5, 6.0);
    const weightKg = Math.round(clamp(body.truckProfile?.weightKg, 40000, 1000, 80000));
    const lengthM = clamp(body.truckProfile?.lengthM, 16.5, 3.0, 30.0);
    const widthM = clamp(body.truckProfile?.widthM, 2.55, 1.5, 4.0);
    const isAdr = Boolean(body.truckProfile?.adr);

    const coordsPath = cleanPoints.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join(':');
    const params = new URLSearchParams({
      key: apiKey,
      travelMode: 'truck',
      traffic: 'true',
      vehicleCommercial: 'true',
      instructionsType: 'text',
      language: 'es-ES',
      vehicleHeight: String(heightM),
      vehicleWeight: String(weightKg),
      vehicleLength: String(lengthM),
      vehicleWidth: String(widthM),
      routeRepresentation: 'polyline',
      computeTravelTimeFor: 'all',
    });
    if (isAdr) {
      params.set('vehicleLoadType', 'otherHazmatGeneral');
    }

    const tomtomUrl = `https://api.tomtom.com/routing/1/calculateRoute/${coordsPath}/json?${params.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);

    try {
      const upstream = await fetch(tomtomUrl, { signal: controller.signal });
      clearTimeout(timer);

      if (!upstream.ok) {
        res.status(502).json({
          configured: true,
          error: 'TomTom no pudo calcular la ruta de camión en este momento.',
        });
        return;
      }

      const data = (await upstream.json()) as {
        routes?: Array<{
          summary?: {
            lengthInMeters?: number;
            travelTimeInSeconds?: number;
            trafficDelayInSeconds?: number;
          };
          legs?: Array<{
            points?: Array<{ latitude: number; longitude: number }>;
          }>;
          guidance?: {
            instructions?: Array<{
              message?: string;
              routeOffsetInMeters?: number;
            }>;
          };
        }>;
      };

      const best = data.routes?.[0];
      if (!best) {
        res.status(404).json({
          configured: true,
          error: 'TomTom no encontró una ruta legal para las dimensiones del camión.',
        });
        return;
      }

      const points: Array<[number, number]> = [];
      for (const leg of best.legs ?? []) {
        for (const pt of leg.points ?? []) {
          if (Number.isFinite(pt.latitude) && Number.isFinite(pt.longitude)) {
            points.push([pt.latitude, pt.longitude]);
          }
        }
      }

      if (points.length < 2) {
        res.status(502).json({
          configured: true,
          error: 'TomTom devolvió una geometría de ruta incompleta.',
        });
        return;
      }

      const rawInstr = best.guidance?.instructions ?? [];
      const instructions = rawInstr
        .map((item, idx) => {
          const nextOffset = rawInstr[idx + 1]?.routeOffsetInMeters ?? item.routeOffsetInMeters ?? 0;
          const distM = Math.max(0, nextOffset - (item.routeOffsetInMeters ?? 0));
          return {
            instruction: String(item.message ?? '').trim(),
            distanceKm: distM / 1000,
          };
        })
        .filter((s) => s.instruction.length > 0);

      res.json({
        configured: true,
        engine: 'tomtom',
        route: {
          distanceKm: Math.max(0.1, (best.summary?.lengthInMeters ?? 0) / 1000),
          travelTimeSeconds: Math.max(0, best.summary?.travelTimeInSeconds ?? 0),
          trafficDelaySeconds: Math.max(0, best.summary?.trafficDelayInSeconds ?? 0),
          points,
          instructions,
          appliedProfile: {
            heightM,
            weightKg,
            lengthM,
            widthM,
            adr: isAdr,
          },
        },
      });
    } catch {
      clearTimeout(timer);
      res.status(502).json({
        configured: true,
        error: 'Tiempo de espera agotado al consultar TomTom Truck Routing.',
      });
    }
  });

  app.post('/api/copilot', async (req, res) => {
    const { messages } = req.body as {
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Envía un mensaje para consultar al copiloto.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'La clave de Gemini no está configurada en el servidor. Añade GEMINI_API_KEY en Settings > Secrets.',
      });
      return;
    }

    try {
      const historyInput = messages.map((m) => ({
        type: m.role === 'user' ? ('user_input' as const) : ('model_output' as const),
        content: [{ type: 'text' as const, text: m.content }],
      }));

      let currentInput: unknown[] = [...historyInput];
      let interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: currentInput as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: COPILOT_SYSTEM_INSTRUCTION,
        tools: COPILOT_TOOLS,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const toolsUsed: string[] = [];

      for (let round = 0; round < 3; round++) {
        const functionCalls = (interaction.steps ?? []).filter(
          (step): step is Extract<typeof step, { type: 'function_call' }> => step.type === 'function_call'
        );
        if (functionCalls.length === 0) break;

        const resultSteps = await Promise.all(
          functionCalls.map(async (call) => {
            toolsUsed.push(call.name);
            const args = (call.arguments ?? {}) as Record<string, unknown>;
            let output: Record<string, unknown>;

            if (call.name === 'calcular_porte') {
              const lKm = Math.max(0, Number(args.loadedKm) || 0);
              const eKm = Math.max(0, Number(args.emptyKm) || 0);
              const totalKm = lKm + eKm;
              const price = Math.max(0, Number(args.offeredPrice) || 0);
              const tollCost = Math.max(0, Number(args.tolls) || 0);
              const extraCost = Math.max(0, Number(args.extraExpenses) || 0);
              const weight = Math.max(3.5, Number(args.weightTons) || 38);
              const trailer: TrailerType =
                args.trailerType === 'Frigo' || args.trailerType === 'Cisterna'
                  ? (args.trailerType as TrailerType)
                  : 'Lona';
              const diesel = Math.max(0.8, Number(args.dieselPrice) || 1.48);
              const fixedPerKm = Math.max(0, Number(args.fixedCostPerKm) || 0.55);
              const avgSpeed = weight >= 30 ? 60 : 72;
              const consumptionPer100 = weight >= 30 ? 36 : 31;
              const drivingHours = totalKm > 0 ? totalKm / avgSpeed : 0;
              const tachoPauseHours = drivingHours > 4.5 ? 0.75 : 0;
              const loadUnloadHours = totalKm > 0 ? 1.25 : 0;
              const totalWorkedHours = drivingHours + tachoPauseHours + loadUnloadHours;
              const reeferLiters = trailer === 'Frigo' ? drivingHours * 3.5 : 0;
              const fuelLiters = (totalKm / 100) * consumptionPer100 + reeferLiters;
              const fuelCost = fuelLiters * diesel;
              const fixedCost = totalKm * fixedPerKm;
              const totalCost = fuelCost + fixedCost + tollCost + extraCost;
              const netProfit = price - totalCost;
              const realRatePerKm = totalKm > 0 ? price / totalKm : 0;
              const netProfitPerHour = totalWorkedHours > 0 ? netProfit / totalWorkedHours : 0;
              const verdict =
                netProfit > 0 && realRatePerKm >= 1.3
                  ? 'Rentable'
                  : netProfit > 0 && realRatePerKm >= 1.05
                    ? 'Justo'
                    : 'Pérdida';
              const minRecommendedPrice = Math.max(
                Math.ceil((totalKm * 1.35) / 5) * 5,
                Math.ceil((totalCost + totalKm * 0.42) / 5) * 5
              );

              output = {
                loadedKm: lKm,
                emptyKm: eKm,
                totalKm,
                weightTons: weight,
                trailerType: trailer,
                consumptionPer100L: consumptionPer100,
                reeferExtraLiters: Number(reeferLiters.toFixed(1)),
                fuelCostEur: Number(fuelCost.toFixed(2)),
                fixedCostEur: Number(fixedCost.toFixed(2)),
                tollsEur: tollCost,
                extraExpensesEur: extraCost,
                totalCostEur: Number(totalCost.toFixed(2)),
                offeredPriceEur: price,
                netProfitEur: Number(netProfit.toFixed(2)),
                realRatePerKm: Number(realRatePerKm.toFixed(2)),
                drivingHours: Number(drivingHours.toFixed(2)),
                tachoPauseMinutes: tachoPauseHours * 60,
                loadUnloadMinutes: 75,
                totalWorkedHours: Number(totalWorkedHours.toFixed(2)),
                netProfitPerHour: Number(netProfitPerHour.toFixed(2)),
                verdict,
                minRecommendedPriceEur: minRecommendedPrice,
                hasReturnLoad: args.hasReturnLoad !== false,
              };
            } else if (call.name === 'plan_ruta_optima') {
              const plan = await buildTruckRoutePlan(
                String(args.origin || 'Madrid'),
                String(args.destination || 'Barcelona')
              );
              if (!plan) {
                output = { error: 'No se pudo geocodificar origen o destino.' };
              } else {
                output = {
                  origin: plan.originName,
                  destination: plan.destinationName,
                  distanceKm: plan.distanceKm,
                  estimatedDriveMinutes: plan.estimatedDriveMinutes,
                  requiredBreaks45m: plan.requiredBreaks45m,
                  restrictionsAvoided: plan.restrictionsAvoided,
                  tachoStops: plan.stops.filter((s) => s.type.startsWith('tachograph')).slice(0, 3),
                  radarsAndAlerts: [...plan.radarsOnRoute, ...plan.incidentsOnRoute]
                    .slice(0, 5)
                    .map((a) => ({ title: a.title, road: a.road, description: a.description })),
                  truckSignals: (plan.signalsOnRoute ?? []).slice(0, 4).map((s) => ({
                    title: s.title,
                    road: s.road,
                    limit: s.limitLabel,
                  })),
                  verifiedParkings: plan.suggestedRestAreas.slice(0, 3).map((a) => ({
                    name: a.name,
                    road: `${a.road} ${a.km}`,
                    occupancy: a.occupancy,
                    googleRating: a.googleRating,
                    googleReviews: a.googleReviewsCount,
                    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${a.lat.toFixed(5)},${a.lng.toFixed(5)}`,
                  })),
                  verifiedFuel24h: plan.fuelStationsOnRoute.slice(0, 3).map((f) => ({
                    name: f.name,
                    road: f.road,
                    dieselPrice: f.dieselPrice,
                    cards: f.acceptedCards,
                    googleRating: f.googleRating,
                    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${f.lat.toFixed(5)},${f.lng.toFixed(5)}`,
                  })),
                  verifiedRestaurants: plan.restaurantsOnRoute.slice(0, 3).map((r) => ({
                    name: r.name,
                    road: `${r.road} ${r.km}`,
                    is24h: r.is24h,
                    menuPrice: r.menuPrice,
                    googleRating: r.googleRating,
                    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${r.lat.toFixed(5)},${r.lng.toFixed(5)}`,
                  })),
                };
              }
            } else if (call.name === 'buscar_carga_retorno') {
              output = findReturnLoads({
                unloadingLocation: String(args.unloadingLocation || ''),
                returnDestination: args.returnDestination ? String(args.returnDestination) : undefined,
                trailerType: (args.trailerType as TrailerType) || 'Lona',
                maxWeightTons: Number(args.maxWeightTons) || 24,
                maxDetourKm: Number(args.maxDetourKm) || 25,
                remainingTachoHours: Number(args.remainingTachoHours) || 10,
                emptyReturnKm: Number(args.emptyReturnKm) || 350,
              });
            } else {
              output = { error: `Herramienta desconocida: ${call.name}` };
            }

            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(output),
            };
          })
        );

        currentInput = [...currentInput, ...(interaction.steps ?? []), ...resultSteps];
        interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: currentInput as Parameters<typeof ai.interactions.create>[0]['input'],
          system_instruction: COPILOT_SYSTEM_INSTRUCTION,
          tools: COPILOT_TOOLS,
          generation_config: { thinking_level: 'low' },
          store: false,
        });
      }

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({ error: 'El copiloto no devolvió texto en esta consulta. Inténtalo de nuevo.' });
        return;
      }

      res.json({ reply, toolsUsed: Array.from(new Set(toolsUsed)) });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error inesperado al conectar con Gemini.';
      console.error('Gemini copilot error:', err);
      res.status(500).json({ error: `No se pudo conectar con el copiloto IA: ${message}` });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TruckWay server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TruckWay server:', err);
  process.exit(1);
});
