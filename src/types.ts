export type TabId = 'mapa' | 'areas' | 'calculadora' | 'copiloto' | 'flota';

export type AlertCategory = 'radar' | 'trafico' | 'accidente' | 'obra';

export type MapLayerId =
  | 'radar'
  | 'trafico'
  | 'obra'
  | 'senal'
  | 'area'
  | 'muelle'
  | 'gasoil'
  | 'restaurante';

export interface MapAlert {
  id: string;
  category: AlertCategory;
  subtype?: string;
  title: string;
  road: string;
  description: string;
  lat: number;
  lng: number;
  createdAt: number;
  expiresAt: number | null;
  confirmations: number;
  isUserReported?: boolean;
}

export type TruckSignalType = 'galibo' | 'peso' | 'adr' | 'pendiente';

export interface TruckSignal {
  id: string;
  type: TruckSignalType;
  title: string;
  road: string;
  limitLabel: string;
  description: string;
  lat: number;
  lng: number;
}

export type FleetCard = 'Solred' | 'DKV' | 'AS24' | 'BP' | 'Repsol';

export interface FuelStation {
  id: string;
  name: string;
  brand: string;
  road: string;
  city: string;
  dieselPrice: number;
  adBlueAvailable: boolean;
  highFlowTruckPump: boolean;
  is24h: boolean;
  acceptedCards: FleetCard[];
  googleRating: number;
  googleReviewsCount: number;
  lat: number;
  lng: number;
  updatedLabel: string;
  priceSource?: string;
  cardDiscounts?: Partial<Record<FleetCard, number>>;
}

export interface RoadRestaurant {
  id: string;
  name: string;
  road: string;
  km: string;
  city: string;
  is24h: boolean;
  menuPrice: string;
  truckParkingNote: string;
  googleRating: number;
  googleReviewsCount: number;
  lat: number;
  lng: number;
}

export type DockQueueStatus = 'fluido' | 'media' | 'colapsado';

export interface LoadingDock {
  id: string;
  parkName: string;
  dockName: string;
  city: string;
  roadAccess: string;
  lat: number;
  lng: number;
  maxHeight: string;
  gateHours: string;
  entryNotes: string;
  queueStatus?: DockQueueStatus;
  queueWaitMinutes?: number;
  queueUpdatedAt?: number;
}

export type OccupancyStatus = 'libre' | 'pocas' | 'lleno';

export interface AreaRatings {
  seguridad: number;
  duchas: number;
  comida: number;
  plazas: number;
}

export interface AreaReview {
  id: string;
  author: string;
  date: string;
  ratings: AreaRatings;
  comment: string;
  occupancyReported?: OccupancyStatus;
}

export interface RestArea {
  id: string;
  name: string;
  road: string;
  km: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  occupancy: OccupancyStatus;
  totalSpots: number;
  availableSpotsEstimate: number;
  securityFeatures: string[];
  acceptedCards: FleetCard[];
  googleRating: number;
  googleReviewsCount: number;
  ratings: AreaRatings;
  reviewCount: number;
  reviews: AreaReview[];
  lastUpdated: number;
}

export interface LogisticsHub {
  name: string;
  country: string;
  lat: number;
  lng: number;
  keywords: string[];
}

export interface RouteStop {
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
}

export interface PlannedRoute {
  originName: string;
  destinationName: string;
  originCoords: [number, number];
  destinationCoords: [number, number];
  coordinates: [number, number][];
  distanceKm: number;
  estimatedDriveMinutes: number;
  requiredBreaks45m: number;
  dailyRests11h: number;
  restrictionsAvoided: string[];
  stops: RouteStop[];
  radarsOnRoute: MapAlert[];
  incidentsOnRoute: MapAlert[];
  suggestedRestAreas: RestArea[];
  fuelStationsOnRoute: FuelStation[];
  restaurantsOnRoute: RoadRestaurant[];
  signalsOnRoute?: TruckSignal[];
}

export type TrailerType = 'Lona' | 'Frigo' | 'Cisterna';

export interface LoadBoardLink {
  name: string;
  url: string;
  description: string;
}

export interface ReturnLoadOffer {
  id: string;
  origin: string;
  destination: string;
  corridorKeywords: string[];
  trailerType: TrailerType;
  weightTons: number;
  detourKm: number;
  totalKm: number;
  offeredPrice: number;
  estimatedNetProfit: number;
  requiredDriveHours: number;
  shipperName: string;
  cargoNote: string;
  whatsappMessage: string;
}

export interface FreightCalculation {
  loadedKm: number;
  emptyKm: number;
  totalKm: number;
  truckWeightTons: number;
  trailerType: TrailerType;
  hasReturnLoad: boolean;
  avgSpeedKmh: number;
  offeredPrice: number;
  tolls: number;
  extraExpenses: number;
  consumptionPer100: number;
  dieselPrice: number;
  otherCostPerKm: number;
  fuelLiters: number;
  reeferExtraLiters: number;
  fuelCost: number;
  otherCost: number;
  totalCost: number;
  netProfit: number;
  realRatePerKm: number;
  drivingHours: number;
  tachographBreakHours: number;
  loadUnloadHours: number;
  totalWorkedHours: number;
  netProfitPerHour: number;
  verdict: 'rentable' | 'justo' | 'perdida';
  targetPrice: number;
  whatsappMessage: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  toolsUsed?: string[];
  detectedRoute?: {
    origin: string;
    destination: string;
  };
  detectedAlert?: {
    category: AlertCategory;
    road: string;
    description: string;
  };
}

export type EuropeanCountryCode =
  | 'ES'
  | 'FR'
  | 'DE'
  | 'AT'
  | 'CH'
  | 'IT'
  | 'UK'
  | 'PT'
  | 'PL'
  | 'NO';

export interface EuropeanCountryInfo {
  code: EuropeanCountryCode;
  name: string;
  speedLimit: string;
  tollSystem: string;
  bans: string;
  customs: string;
  keyTip: string;
}

export interface TruckCostProfile {
  consumptionPer100: number;
  fixedCostPerKm: number;
  preferredCard: 'Solred' | 'DKV' | 'AS24' | 'BP';
  cardDieselPrices: Record<'Solred' | 'DKV' | 'AS24' | 'BP', number>;
  defaultWeightTons: number;
  defaultTrailerType: TrailerType;
}

export interface TruckDimensions {
  heightM: number;
  weightT: number;
  lengthM: number;
  adr: boolean;
}

export type ComplianceDocType = 'ITV' | 'Tacógrafo' | 'Seguro' | 'Tarjeta Transporte' | 'ADR';

export interface FleetExpiryItem {
  id: string;
  type: ComplianceDocType;
  expiresDate: string; // YYYY-MM-DD
  note?: string;
}

export interface FleetVehicle {
  id: string;
  plate: string;
  model: string;
  trailerType: TrailerType;
  consumptionPer100: number;
  weightTons: number;
  heightM: number;
  lengthM: number;
  adr: boolean;
  expiries: FleetExpiryItem[];
}
