import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Fuel,
  Map as MapIcon,
  PackageCheck,
  Printer,
  Radio,
  RefreshCw,
  Route as RouteIcon,
  Settings,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { LOAD_BOARDS, LOGISTICS_HUBS } from '../data/seedData.ts';
import { showTwToast } from '../utils/toast.ts';
import {
  CUSTOM_MODEL_VALUE,
  FLEET_DISCOUNT_CARDS,
  TRUCK_BRAND_GROUPS,
  TRUCK_CATEGORIES,
  TRUCK_YEARS,
  estimateTruckConsumption,
  findTruckModelOption,
  getCategorySpec,
  getDisplayTruckModel,
  getYearAdjustment,
  loadSavedTruckProfile,
  saveTruckProfile,
  type FleetDiscountCard,
  type SavedTruckProfile,
  type TruckCategoryId,
} from '../data/truckCatalog.ts';
import { addTripRecord } from '../data/driverToolsStorage.ts';
import type {
  FleetVehicle,
  FreightCalculation,
  LoadBoardLink,
  PlannedRoute,
  ReturnLoadOffer,
  TrailerType,
  TruckCostProfile,
} from '../types.ts';

const COST_PROFILE_STORAGE_KEY = 'truckway_cost_profile_v1';
const FLEET_CARDS = ['Solred', 'DKV', 'AS24', 'BP'] as const;
type FleetProfileCard = (typeof FLEET_CARDS)[number];

const DEFAULT_COST_PROFILE: TruckCostProfile = {
  consumptionPer100: 31.5,
  fixedCostPerKm: 0.16,
  preferredCard: 'Solred',
  cardDieselPrices: {
    Solred: 1.47,
    DKV: 1.48,
    AS24: 1.45,
    BP: 1.49,
  },
  defaultWeightTons: 38,
  defaultTrailerType: 'Lona',
};

function loadSavedCostProfile(): TruckCostProfile {
  try {
    const raw = window.localStorage.getItem(COST_PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_COST_PROFILE;
    const parsed = JSON.parse(raw) as Partial<TruckCostProfile>;
    const preferredCard = FLEET_CARDS.includes(parsed.preferredCard as FleetProfileCard)
      ? (parsed.preferredCard as FleetProfileCard)
      : DEFAULT_COST_PROFILE.preferredCard;
    return {
      consumptionPer100:
        typeof parsed.consumptionPer100 === 'number' && parsed.consumptionPer100 > 0
          ? parsed.consumptionPer100
          : DEFAULT_COST_PROFILE.consumptionPer100,
      fixedCostPerKm:
        typeof parsed.fixedCostPerKm === 'number' && parsed.fixedCostPerKm >= 0
          ? parsed.fixedCostPerKm
          : DEFAULT_COST_PROFILE.fixedCostPerKm,
      preferredCard,
      cardDieselPrices: {
        Solred: Number(parsed.cardDieselPrices?.Solred) || DEFAULT_COST_PROFILE.cardDieselPrices.Solred,
        DKV: Number(parsed.cardDieselPrices?.DKV) || DEFAULT_COST_PROFILE.cardDieselPrices.DKV,
        AS24: Number(parsed.cardDieselPrices?.AS24) || DEFAULT_COST_PROFILE.cardDieselPrices.AS24,
        BP: Number(parsed.cardDieselPrices?.BP) || DEFAULT_COST_PROFILE.cardDieselPrices.BP,
      },
      defaultWeightTons:
        typeof parsed.defaultWeightTons === 'number' && parsed.defaultWeightTons >= 3.5
          ? parsed.defaultWeightTons
          : DEFAULT_COST_PROFILE.defaultWeightTons,
      defaultTrailerType:
        parsed.defaultTrailerType === 'Lona' ||
        parsed.defaultTrailerType === 'Frigo' ||
        parsed.defaultTrailerType === 'Cisterna'
          ? parsed.defaultTrailerType
          : DEFAULT_COST_PROFILE.defaultTrailerType,
    };
  } catch {
    return DEFAULT_COST_PROFILE;
  }
}

interface CalculatorTabProps {
  onProposeBestRoute: (origin: string, destination: string) => void;
  activeFleetVehicle?: FleetVehicle | null;
  initialAction?: { id: number; type: 'calc' | 'loads' | 'costs' | 'pdf' } | null;
  onConsumeInitialAction?: () => void;
}

function formatHoursMinutes(decimalHours: number): string {
  const totalMinutes = Math.max(0, Math.round(decimalHours * 60));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function googleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export default function CalculatorTab({
  onProposeBestRoute,
  activeFleetVehicle,
  initialAction,
  onConsumeInitialAction,
}: CalculatorTabProps) {
  const [costProfile, setCostProfile] = useState<TruckCostProfile>(() => loadSavedCostProfile());
  const [savedTruckProfile, setSavedTruckProfile] = useState<SavedTruckProfile>(() =>
    loadSavedTruckProfile()
  );
  const [isCostProfileOpen, setIsCostProfileOpen] = useState<boolean>(false);
  const [profileDraft, setProfileDraft] = useState<TruckCostProfile>(costProfile);
  const [profileSavedToast, setProfileSavedToast] = useState<boolean>(false);

  const [truckCategory, setTruckCategory] = useState<TruckCategoryId>(
    () => savedTruckProfile.categoria
  );
  const [truckModel, setTruckModel] = useState<string>(() => savedTruckProfile.modelo);
  const [customTruckModel, setCustomTruckModel] = useState<string>(
    () => savedTruckProfile.modeloPersonalizado ?? ''
  );
  const [truckYear, setTruckYear] = useState<number>(() => savedTruckProfile.ano);
  const [isElectric, setIsElectric] = useState<boolean>(() =>
    Boolean(savedTruckProfile.esElectrico)
  );
  const [kwhPrice, setKwhPrice] = useState<string>(() =>
    (savedTruckProfile.precioKwh ?? 0.38).toFixed(2)
  );
  const [fleetDiscountCard, setFleetDiscountCard] = useState<FleetDiscountCard>(
    () => savedTruckProfile.tarjetaFlota ?? 'Solred'
  );
  const [discountPerLiter, setDiscountPerLiter] = useState<string>(() =>
    (savedTruckProfile.descuentoLitro ?? 0).toFixed(2)
  );
  const [ticketDataUrl, setTicketDataUrl] = useState<string | null>(null);
  const [ticketName, setTicketName] = useState<string>('');
  const [tripSavedMsg, setTripSavedMsg] = useState<string | null>(null);
  const [manualOverrideActive, setManualOverrideActive] = useState<boolean>(false);

  const [loadedKm, setLoadedKm] = useState<string>('540');
  const [emptyKm, setEmptyKm] = useState<string>('65');
  const [truckWeight, setTruckWeight] = useState<string>(() => {
    const hasSavedCat = (() => {
      try {
        return Boolean(window.localStorage.getItem('tw_truck_profile'));
      } catch {
        return false;
      }
    })();
    return hasSavedCat
      ? String(getCategorySpec(savedTruckProfile.categoria).defaultWeightTons)
      : String(costProfile.defaultWeightTons);
  });
  const [trailerType, setTrailerType] = useState<TrailerType>(() => costProfile.defaultTrailerType);
  const [hasReturnLoad, setHasReturnLoad] = useState<boolean>(true);
  const [offeredPrice, setOfferedPrice] = useState<string>('820');
  const [tolls, setTolls] = useState<string>('48');
  const [extraExpenses, setExtraExpenses] = useState<string>('0');
  const [consumption, setConsumption] = useState<string>(() =>
    String(savedTruckProfile.consumo)
  );
  const [dieselPrice, setDieselPrice] = useState<string>(() =>
    costProfile.cardDieselPrices[costProfile.preferredCard].toFixed(2)
  );
  const [otherCostPerKm, setOtherCostPerKm] = useState<string>(() =>
    costProfile.fixedCostPerKm.toFixed(2)
  );

  const persistTruckProfile = (next: Partial<SavedTruckProfile>) => {
    setSavedTruckProfile((prev) => {
      const updated: SavedTruckProfile = {
        ...prev,
        ...next,
      };
      saveTruckProfile(updated);
      return updated;
    });
  };

  const applySmartEstimate = (
    nextCategory: TruckCategoryId,
    nextModel: string,
    nextYear: number,
    options?: { forceElectric?: boolean; updateWeight?: boolean; nextCustomModel?: string }
  ) => {
    const est = estimateTruckConsumption(
      nextCategory,
      nextModel,
      nextYear,
      options?.forceElectric
    );
    setTruckCategory(nextCategory);
    setTruckModel(nextModel);
    setTruckYear(nextYear);
    setIsElectric(est.isElectric);
    setConsumption(String(est.value));
    setManualOverrideActive(false);
    if (options?.updateWeight) {
      setTruckWeight(String(est.defaultWeightTons));
    }
    const nextCustom =
      options?.nextCustomModel !== undefined ? options.nextCustomModel : customTruckModel;
    persistTruckProfile({
      categoria: nextCategory,
      modelo: nextModel,
      modeloPersonalizado: nextCustom,
      ano: nextYear,
      consumo: est.value,
      esElectrico: est.isElectric,
      precioKwh: Math.max(0.05, Number(kwhPrice) || 0.38),
    });
  };

  const handleCategoryChange = (nextCategory: TruckCategoryId) => {
    applySmartEstimate(nextCategory, truckModel, truckYear, {
      forceElectric: isElectric,
      updateWeight: true,
    });
  };

  const handleModelChange = (nextModel: string) => {
    const opt = findTruckModelOption(nextModel);
    const nextIsElectric = nextModel === CUSTOM_MODEL_VALUE ? isElectric : Boolean(opt?.isElectric);
    applySmartEstimate(truckCategory, nextModel, truckYear, {
      forceElectric: nextIsElectric,
      updateWeight: false,
    });
  };

  const handleYearChange = (nextYear: number) => {
    applySmartEstimate(truckCategory, truckModel, nextYear, {
      forceElectric: isElectric,
      updateWeight: false,
    });
  };

  const handleConsumptionChange = (val: string) => {
    setConsumption(val);
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      setManualOverrideActive(true);
      persistTruckProfile({ consumo: num });
    }
  };

  const activeCategorySpec = useMemo(() => getCategorySpec(truckCategory), [truckCategory]);
  const activeYearAdj = useMemo(() => getYearAdjustment(truckYear), [truckYear]);
  const displayTruckModel = useMemo(
    () =>
      getDisplayTruckModel({
        categoria: truckCategory,
        modelo: truckModel,
        modeloPersonalizado: customTruckModel,
        ano: truckYear,
        consumo: Number(consumption) || 0,
        esElectrico: isElectric,
      }),
    [truckCategory, truckModel, customTruckModel, truckYear, consumption, isElectric]
  );

  const [originCity, setOriginCity] = useState<string>('Madrid');
  const [destCity, setDestCity] = useState<string>('Barcelona');
  const [copied, setCopied] = useState<boolean>(false);

  // Return-load skill (buscar-carga-retorno) state
  const [maxReturnWeight, setMaxReturnWeight] = useState<string>('24');
  const [maxDetourKm, setMaxDetourKm] = useState<string>('25');
  const [remainingTachoHours, setRemainingTachoHours] = useState<string>('9');
  const [returnMatches, setReturnMatches] = useState<ReturnLoadOffer[]>([]);
  const [returnLoadBoards, setReturnLoadBoards] = useState<LoadBoardLink[]>(LOAD_BOARDS);
  const [returnEmptyCostEur, setReturnEmptyCostEur] = useState<number>(0);
  const [returnLoading, setReturnLoading] = useState<boolean>(false);
  const [copiedReturnId, setCopiedReturnId] = useState<string | null>(null);
  const [returnRefreshTick, setReturnRefreshTick] = useState<number>(0);
  const [showPublishReturn, setShowPublishReturn] = useState<boolean>(false);
  const [pubPrice, setPubPrice] = useState<string>('680');
  const [pubNote, setPubNote] = useState<string>('');
  const [pubSaving, setPubSaving] = useState<boolean>(false);

  // PDF Print Preview Modal
  const [isPdfPreviewOpen, setIsPdfPreviewOpen] = useState<boolean>(false);

  // Inline Step-by-Step Route Plan inside Calculator when user answers "Sí"
  const [inlineRoute, setInlineRoute] = useState<PlannedRoute | null>(null);
  const [inlineRouteLoading, setInlineRouteLoading] = useState<boolean>(false);
  const [inlineRouteError, setInlineRouteError] = useState<string | null>(null);

  const exportQuotePDF = () => {
    setIsPdfPreviewOpen(true);
  };

  useEffect(() => {
    if (!initialAction) return;
    if (initialAction.type === 'costs') {
      setProfileDraft({
        ...costProfile,
        consumptionPer100: Number(consumption) || costProfile.consumptionPer100,
        fixedCostPerKm: Number(otherCostPerKm) || costProfile.fixedCostPerKm,
      });
      setIsCostProfileOpen(true);
    } else if (initialAction.type === 'pdf') {
      setIsPdfPreviewOpen(true);
    } else if (initialAction.type === 'loads') {
      setHasReturnLoad(false);
      setTimeout(() => {
        document.getElementById('truckway-return-loads')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    }
    onConsumeInitialAction?.();
  }, [initialAction]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCostProfileModal = () => {
    setProfileDraft({
      ...costProfile,
      consumptionPer100: Number(consumption) || costProfile.consumptionPer100,
      fixedCostPerKm: Math.max(0, Number(otherCostPerKm) || 0),
      defaultWeightTons: Math.max(3.5, Number(truckWeight) || costProfile.defaultWeightTons),
      defaultTrailerType: trailerType,
      cardDieselPrices: {
        ...costProfile.cardDieselPrices,
        [costProfile.preferredCard]:
          Number(dieselPrice) || costProfile.cardDieselPrices[costProfile.preferredCard],
      },
    });
    setIsCostProfileOpen(true);
  };

  const handleSaveCostProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: TruckCostProfile = {
      consumptionPer100: Math.max(10, Number(profileDraft.consumptionPer100) || 31.5),
      fixedCostPerKm: Math.max(0, Number(profileDraft.fixedCostPerKm) || 0),
      preferredCard: profileDraft.preferredCard,
      cardDieselPrices: {
        Solred: Math.max(0.5, Number(profileDraft.cardDieselPrices.Solred) || 1.47),
        DKV: Math.max(0.5, Number(profileDraft.cardDieselPrices.DKV) || 1.48),
        AS24: Math.max(0.5, Number(profileDraft.cardDieselPrices.AS24) || 1.45),
        BP: Math.max(0.5, Number(profileDraft.cardDieselPrices.BP) || 1.49),
      },
      defaultWeightTons: Math.min(60, Math.max(1.5, Number(profileDraft.defaultWeightTons) || 38)),
      defaultTrailerType: profileDraft.defaultTrailerType,
    };
    setCostProfile(cleaned);
    setConsumption(String(cleaned.consumptionPer100));
    persistTruckProfile({ consumo: cleaned.consumptionPer100 });
    setOtherCostPerKm(cleaned.fixedCostPerKm.toFixed(2));
    setDieselPrice(cleaned.cardDieselPrices[cleaned.preferredCard].toFixed(2));
    setTruckWeight(String(cleaned.defaultWeightTons));
    setTrailerType(cleaned.defaultTrailerType);
    try {
      window.localStorage.setItem(COST_PROFILE_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage errors in private contexts
    }
    setIsCostProfileOpen(false);
    setProfileSavedToast(true);
    window.setTimeout(() => setProfileSavedToast(false), 2400);
  };

  const handleQuickSelectCard = (card: FleetProfileCard) => {
    const nextPrice = costProfile.cardDieselPrices[card];
    const updated: TruckCostProfile = { ...costProfile, preferredCard: card };
    setCostProfile(updated);
    setDieselPrice(nextPrice.toFixed(2));
    try {
      window.localStorage.setItem(COST_PROFILE_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage errors
    }
  };

  const calc: FreightCalculation = useMemo(() => {
    const lKm = Math.max(0, Number(loadedKm) || 0);
    const eKm = Math.max(0, Number(emptyKm) || 0);
    const totalKm = lKm + eKm;
    const weightTons = Math.max(1.5, Number(truckWeight) || activeCategorySpec.defaultWeightTons);
    const avgSpeedKmh =
      weightTons >= 45 ? 58 : weightTons >= 30 ? 60 : weightTons >= 12 ? 72 : activeCategorySpec.avgSpeedKmh;

    const price = Math.max(0, Number(offeredPrice) || 0);
    const tollCost = Math.max(0, Number(tolls) || 0);
    const extraCost = Math.max(0, Number(extraExpenses) || 0);
    const cons = Math.max(0, Number(consumption) || 0);
    const dieselBase = Math.max(0, Number(dieselPrice) || 0);
    const discL = Math.max(0, Number(discountPerLiter) || 0);
    const dieselEffective = Math.max(0, dieselBase - discL);
    const energyUnitPrice = isElectric ? Math.max(0, Number(kwhPrice) || 0) : dieselEffective;
    const otherPerKm = Math.max(0, Number(otherCostPerKm) || 0);

    // Realistic time calculation:
    // Driving at category/weight speed + 45m break if driving > 4h 30m + 1h 15m load/unload
    const drivingHours = totalKm > 0 ? totalKm / avgSpeedKmh : 0;
    const tachographBreakHours = drivingHours > 4.5 ? 0.75 : 0;
    const loadUnloadHours = totalKm > 0 ? 1.25 : 0;
    const totalWorkedHours = drivingHours + tachographBreakHours + loadUnloadHours;

    // Frigo adds +3.5 L/h of termoking reefer consumption during active transport hours
    const reeferExtraLiters = trailerType === 'Frigo' ? drivingHours * 3.5 : 0;
    const tractionUnits = (totalKm / 100) * cons;
    const fuelLiters = isElectric ? tractionUnits : tractionUnits + reeferExtraLiters;
    const fuelCost = isElectric
      ? tractionUnits * energyUnitPrice + reeferExtraLiters * dieselEffective
      : fuelLiters * dieselEffective;
    const otherCost = totalKm * otherPerKm;
    const totalCost = fuelCost + tollCost + otherCost + extraCost;
    const netProfit = price - totalCost;
    const realRatePerKm = totalKm > 0 ? price / totalKm : 0;
    const netProfitPerHour = totalWorkedHours > 0 ? netProfit / totalWorkedHours : 0;

    let verdict: 'rentable' | 'justo' | 'perdida' = 'perdida';
    if (netProfit > 0 && realRatePerKm >= 1.3) {
      verdict = 'rentable';
    } else if (netProfit > 0 && realRatePerKm >= 1.05) {
      verdict = 'justo';
    } else {
      verdict = 'perdida';
    }

    const targetPrice = Math.max(
      Math.ceil((totalKm * 1.35) / 5) * 5,
      Math.ceil((totalCost + totalKm * 0.42) / 5) * 5
    );

    const routeLabel =
      originCity.trim() && destCity.trim()
        ? `${originCity.trim()} - ${destCity.trim()}`
        : `${lKm} km`;

    const whatsappMessage =
      verdict === 'rentable'
        ? `Hola, confirmo disponibilidad con ${trailerType} para el porte ${routeLabel} (${lKm} km cargados + ${eKm} km de posicionamiento en vacío). Al precio de ${price.toFixed(0)} €${tollCost > 0 ? ` + peajes cubiertos` : ''} puedo enganchar según horario. ¿Pasas orden de carga?`
        : `Hola, he revisado los números del porte ${routeLabel} (${trailerType}): con ${lKm} km cargados + ${eKm} km en vacío (${totalKm} km totales)${tollCost > 0 ? `, ${tollCost.toFixed(0)} € de peajes` : ''}${extraCost > 0 ? ` y ${extraCost.toFixed(0)} € de esperas/pernocta` : ''}, en ${price.toFixed(0)} € sale a ${realRatePerKm.toFixed(2)} €/km real (${netProfitPerHour.toFixed(1)} €/h neta) y no cubre costes. Para poder hacerlo rentable necesitaríamos cerrarlo en ${targetPrice.toFixed(0)} €. ¿Cómo lo ves?`;

    return {
      loadedKm: lKm,
      emptyKm: eKm,
      totalKm,
      truckWeightTons: weightTons,
      trailerType,
      hasReturnLoad,
      avgSpeedKmh,
      offeredPrice: price,
      tolls: tollCost,
      extraExpenses: extraCost,
      consumptionPer100: cons,
      dieselPrice: energyUnitPrice,
      otherCostPerKm: otherPerKm,
      fuelLiters,
      reeferExtraLiters,
      fuelCost,
      otherCost,
      totalCost,
      netProfit,
      realRatePerKm,
      drivingHours,
      tachographBreakHours,
      loadUnloadHours,
      totalWorkedHours,
      netProfitPerHour,
      verdict,
      targetPrice,
      whatsappMessage,
    };
  }, [
    loadedKm,
    emptyKm,
    truckWeight,
    trailerType,
    hasReturnLoad,
    offeredPrice,
    tolls,
    extraExpenses,
    consumption,
    dieselPrice,
    discountPerLiter,
    kwhPrice,
    isElectric,
    activeCategorySpec.avgSpeedKmh,
    activeCategorySpec.defaultWeightTons,
    otherCostPerKm,
    originCity,
    destCity,
  ]);

  useEffect(() => {
    if (hasReturnLoad) return;
    let cancelled = false;
    const fetchReturnLoads = async () => {
      setReturnLoading(true);
      try {
        const costPerKm = calc.totalKm > 0 ? calc.totalCost / calc.totalKm : 1.04;
        const res = await fetch('/api/return-loads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            unloadingLocation: destCity.trim() || 'Barcelona',
            returnDestination: originCity.trim() || 'Madrid',
            trailerType,
            maxWeightTons: Number(maxReturnWeight) || 24,
            maxDetourKm: Number(maxDetourKm) || 25,
            remainingTachoHours: Number(remainingTachoHours) || 9,
            emptyReturnKm: calc.loadedKm || 540,
            costPerKm,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          emptyReturnCostEur: number;
          matches: ReturnLoadOffer[];
          loadBoards: LoadBoardLink[];
        };
        if (!cancelled) {
          setReturnEmptyCostEur(data.emptyReturnCostEur);
          setReturnMatches(data.matches);
          if (data.loadBoards?.length) setReturnLoadBoards(data.loadBoards);
        }
      } catch {
        // Keep existing matches on transient error
      } finally {
        if (!cancelled) setReturnLoading(false);
      }
    };
    fetchReturnLoads();
    return () => {
      cancelled = true;
    };
  }, [
    hasReturnLoad,
    destCity,
    originCity,
    trailerType,
    maxReturnWeight,
    maxDetourKm,
    remainingTachoHours,
    calc.loadedKm,
    calc.totalKm,
    calc.totalCost,
    returnRefreshTick,
  ]);

  const handlePublishReturnLoad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pubSaving) return;
    setPubSaving(true);
    try {
      const res = await fetch('/api/return-loads/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: destCity.trim() || 'Barcelona',
          destination: originCity.trim() || 'Madrid',
          trailerType,
          weightTons: Number(maxReturnWeight) || 22,
          detourKm: Number(maxDetourKm) || 12,
          offeredPrice: Number(pubPrice) || 680,
          cargoNote: pubNote.trim(),
        }),
      });
      if (res.ok) {
        setShowPublishReturn(false);
        setPubNote('');
        setReturnRefreshTick((t) => t + 1);
      }
    } finally {
      setPubSaving(false);
    }
  };

  const verdictStyle = {
    rentable: {
      dot: '🟢',
      title: 'Rentable',
      desc: 'Buen margen neto por encima de 1,30 €/km reales con vacío incluido.',
      boxClass: 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300',
    },
    justo: {
      dot: '🟡',
      title: 'Justo',
      desc: 'Margen ajustado (entre 1,05 y 1,30 €/km reales). Conviene negociar algo más.',
      boxClass: 'bg-amber-500/12 border-amber-500/35 text-amber-300',
    },
    perdida: {
      dot: '🔴',
      title: 'Pérdida',
      desc: 'Por debajo de costes o por debajo de 1,05 €/km reales sumando vacío.',
      boxClass: 'bg-red-500/12 border-red-500/35 text-red-300',
    },
  }[calc.verdict];

  const handleCopyReturnWhatsApp = async (offer: ReturnLoadOffer) => {
    try {
      await navigator.clipboard.writeText(offer.whatsappMessage);
      setCopiedReturnId(offer.id);
      setTimeout(() => setCopiedReturnId((prev) => (prev === offer.id ? null : prev)), 2200);
    } catch {
      setCopiedReturnId(null);
    }
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(calc.whatsappMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const handleFetchInlineRoute = async () => {
    const origin = originCity.trim() || 'Madrid';
    const destination = destCity.trim() || 'Barcelona';
    setInlineRouteLoading(true);
    setInlineRouteError(null);
    try {
      const res = await fetch('/api/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin, destination }),
      });
      const data = (await res.json()) as { route?: PlannedRoute; error?: string };
      if (!res.ok || !data.route) {
        throw new Error(data.error || 'No se pudo generar el plan de ruta.');
      }
      setInlineRoute(data.route);
    } catch (err: unknown) {
      setInlineRouteError(err instanceof Error ? err.message : 'Error calculando la ruta.');
    } finally {
      setInlineRouteLoading(false);
    }
  };

  const quoteRef = useMemo(() => {
    const d = new Date();
    return `TW-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${calc.totalKm}`;
  }, [calc.totalKm]);

  return (
    <div className="h-full overflow-y-auto bg-[#090B0E] px-4 py-4 sm:px-6 lg:px-8 pb-10">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Calculadora de rentabilidad
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Calcula €/km real, horas totales de trabajo y rentabilidad neta €/h sumando vacío
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openCostProfileModal}
              className="min-h-[48px] px-4 rounded-xl bg-[#161D2B] hover:bg-[#1E2738] border border-teal-500/45 text-sm font-bold text-teal-300 flex items-center justify-center gap-2"
            >
              <Settings className="w-4 h-4" />
              <span>⚙️ Costes</span>
            </button>
            <button
              type="button"
              onClick={exportQuotePDF}
              className="min-h-[48px] px-4 rounded-xl bg-[#161D2B] hover:bg-[#1E2738] border border-amber-500/45 text-sm font-bold text-amber-300 flex items-center justify-center gap-2"
            >
              <span>📄 Presupuesto PDF</span>
            </button>
          </div>
        </div>

        {/* Active Cost Profile & Fleet Card Quick Bar */}
        <div className="rounded-2xl bg-[#131822] border border-white/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold text-white">{displayTruckModel} ({truckYear})</span>
            <span className="text-slate-600">·</span>
            <span className="font-mono-num">
              {consumption} {isElectric ? 'kWh/100' : 'L/100'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="font-mono-num">Fijo {otherCostPerKm} €/km</span>
            <span className="text-slate-600">·</span>
            {isElectric ? (
              <span className="text-emerald-300 font-semibold font-mono-num">
                ⚡ Eléctrico ({Number(kwhPrice || 0).toFixed(2)} €/kWh)
              </span>
            ) : (
              <span className="text-teal-300 font-semibold font-mono-num">
                {costProfile.preferredCard} ({Number(dieselPrice || 0).toFixed(2)} €/L)
              </span>
            )}
            {activeFleetVehicle && (
              <>
                <span className="text-slate-600">·</span>
                <button
                  type="button"
                  onClick={() => {
                    handleConsumptionChange(String(activeFleetVehicle.consumptionPer100));
                    setTruckWeight(String(activeFleetVehicle.weightTons));
                    setTrailerType(activeFleetVehicle.trailerType);
                  }}
                  className="text-amber-300 hover:underline font-semibold"
                >
                  Usar {activeFleetVehicle.plate} ({activeFleetVehicle.consumptionPer100}
                  {isElectric ? ' kWh' : 'L'})
                </button>
              </>
            )}
            {profileSavedToast && (
              <span className="text-emerald-400 font-bold">✓ Perfil guardado</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {FLEET_CARDS.map((card) => {
              const active = costProfile.preferredCard === card;
              return (
                <button
                  key={card}
                  type="button"
                  onClick={() => handleQuickSelectCard(card)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-teal-500 text-slate-950 border-teal-400'
                      : 'bg-[#090B0E] text-slate-300 border-white/12 hover:text-white'
                  }`}
                >
                  {card} · {costProfile.cardDieselPrices[card].toFixed(2)}€
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Form Column */}
          <section className="lg:col-span-6 rounded-2xl bg-[#131822] border border-white/10 p-4 sm:p-5 space-y-4">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Fuel className="w-5 h-5 text-amber-400" />
              Datos del porte y camión
            </h2>

            {/* European Truck Category, Brand/Model & Year Selector */}
            <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-300">
                  Perfil de camión europeo (autorrelleno editable)
                </span>
                <span className="text-[11px] font-semibold text-slate-400">
                  {activeYearAdj.euroStandard} ·{' '}
                  {isElectric
                    ? `${activeYearAdj.deltaKwh > 0 ? '+' : ''}${activeYearAdj.deltaKwh} kWh/100`
                    : activeYearAdj.label}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Categoría / Tipo de vehículo
                </label>
                <select
                  value={truckCategory}
                  onChange={(e) => handleCategoryChange(e.target.value as TruckCategoryId)}
                  className="w-full h-11 px-3 rounded-xl bg-[#131822] border border-white/14 text-xs sm:text-sm font-semibold text-white focus:outline-none focus:border-amber-500"
                >
                  {TRUCK_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label} · {cat.rangeLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Marca / Modelo
                  </label>
                  <select
                    value={truckModel}
                    onChange={(e) => handleModelChange(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#131822] border border-white/14 text-xs sm:text-sm font-semibold text-white focus:outline-none focus:border-amber-500"
                  >
                    {TRUCK_BRAND_GROUPS.map((group) => (
                      <optgroup key={group.brand} label={group.brand}>
                        {group.models.map((m) => (
                          <option key={m.value} value={m.value}>
                            {group.brand} · {m.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value={CUSTOM_MODEL_VALUE}>Otro / Personalizado...</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Año
                  </label>
                  <select
                    value={truckYear}
                    onChange={(e) => handleYearChange(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl bg-[#131822] border border-white/14 text-xs sm:text-sm font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                  >
                    {TRUCK_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {truckModel === CUSTOM_MODEL_VALUE && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={customTruckModel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomTruckModel(val);
                      persistTruckProfile({ modeloPersonalizado: val });
                    }}
                    placeholder="Escribe marca y modelo (ej. Renault Magnum 480)"
                    className="w-full h-10 px-3 rounded-xl bg-[#131822] border border-white/14 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isElectric}
                      onChange={(e) => {
                        const elec = e.target.checked;
                        applySmartEstimate(truckCategory, CUSTOM_MODEL_VALUE, truckYear, {
                          forceElectric: elec,
                          nextCustomModel: customTruckModel,
                        });
                      }}
                      className="w-4 h-4 rounded accent-emerald-500"
                    />
                    ⚡ Vehículo eléctrico (consumo en kWh/100 km)
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-0.5">
                <span>
                  {manualOverrideActive ? 'Consumo ajustado manualmente' : 'Autorrelleno según categoría y año'}
                  {isElectric ? ' · Modo eléctrico (kWh)' : ''}
                </span>
                {manualOverrideActive && (
                  <button
                    type="button"
                    onClick={() =>
                      applySmartEstimate(truckCategory, truckModel, truckYear, {
                        forceElectric: isElectric,
                      })
                    }
                    className="text-amber-300 hover:underline font-semibold"
                  >
                    Restablecer sugerido
                  </button>
                )}
              </div>

              {/* Tarjeta de flota y descuento real de gasoil */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                <div>
                  <label className="block text-[11px] font-semibold text-teal-300 mb-1">
                    Tarjeta de flota
                  </label>
                  <select
                    value={fleetDiscountCard}
                    onChange={(e) => {
                      const nextCard = e.target.value as FleetDiscountCard;
                      setFleetDiscountCard(nextCard);
                      persistTruckProfile({ tarjetaFlota: nextCard });
                    }}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#131822] border border-white/14 text-xs font-bold text-white focus:outline-none focus:border-teal-400"
                  >
                    {FLEET_DISCOUNT_CARDS.map((card) => (
                      <option key={card} value={card}>
                        {card}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-teal-300 mb-1">
                    Descuento por litro (€/L)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    max="1.5"
                    placeholder="0.10"
                    value={discountPerLiter}
                    onChange={(e) => {
                      setDiscountPerLiter(e.target.value);
                      const num = Number(e.target.value);
                      if (Number.isFinite(num) && num >= 0) {
                        persistTruckProfile({ descuentoLitro: num });
                      }
                    }}
                    className="w-full h-10 px-2.5 rounded-xl bg-[#131822] border border-white/14 text-xs font-mono-num font-bold text-white focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>
              {!isElectric && Number(discountPerLiter) > 0 && (
                <div className="text-[11px] font-semibold text-emerald-300">
                  ⛽ Gasoil neto con {fleetDiscountCard}:{' '}
                  <span className="font-mono-num">
                    {Math.max(0, (Number(dieselPrice) || 0) - (Number(discountPerLiter) || 0)).toFixed(2)} €/L
                  </span>{' '}
                  (-{Number(discountPerLiter).toFixed(2)} €/L aplicado)
                </div>
              )}

              {trailerType === 'Frigo' && (
                <div className="rounded-lg bg-sky-500/12 border border-sky-500/35 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200">
                  ❄️ Remolque Frigo: recuerda sumar +3,5 L/h de termoking (ya incluido en el cálculo).
                </div>
              )}
            </div>

            <datalist id="calc-hubs">
              {LOGISTICS_HUBS.map((h) => (
                <option key={h.name} value={h.name} />
              ))}
            </datalist>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Km cargados
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={loadedKm}
                  onChange={(e) => setLoadedKm(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-xl bg-[#090B0E] border border-white/14 text-lg font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-amber-300 mb-1.5">
                  Km en vacío (+)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={emptyKm}
                  onChange={(e) => setEmptyKm(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-xl bg-[#090B0E] border border-amber-500/35 text-lg font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Precio ofertado (€)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={offeredPrice}
                  onChange={(e) => setOfferedPrice(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Peajes (€)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={tolls}
                  onChange={(e) => setTolls(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Esperas / Pernocta (€)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={extraExpenses}
                  onChange={(e) => setExtraExpenses(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Peso total (t)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="1.5"
                  max="60"
                  step="0.5"
                  value={truckWeight}
                  onChange={(e) => setTruckWeight(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label
                  className={`block text-xs font-semibold mb-1.5 ${
                    isElectric ? 'text-emerald-300' : 'text-slate-300'
                  }`}
                >
                  {isElectric ? 'Consumo (kWh/100 km)' : 'Consumo (L/100 km)'}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step={isElectric ? '1' : '0.5'}
                  min="0"
                  value={consumption}
                  onChange={(e) => handleConsumptionChange(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label
                  className={`block text-xs font-semibold mb-1.5 ${
                    isElectric ? 'text-emerald-300' : 'text-slate-300'
                  }`}
                >
                  {isElectric ? 'Precio kWh (€/kWh)' : 'Gasoil (€/L)'}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={isElectric ? kwhPrice : dieselPrice}
                  onChange={(e) => {
                    if (isElectric) {
                      setKwhPrice(e.target.value);
                      const num = Number(e.target.value);
                      if (Number.isFinite(num) && num >= 0) {
                        persistTruckProfile({ precioKwh: num });
                      }
                    } else {
                      setDieselPrice(e.target.value);
                    }
                  }}
                  className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  Mantenimiento / coste fijo (€/km)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOtherCostPerKm('0.55')}
                    className={`text-xs font-semibold ${otherCostPerKm === '0.55' ? 'text-amber-300 underline' : 'text-slate-400 hover:text-amber-300'}`}
                  >
                    Base 0,55 €/km
                  </button>
                  <span className="text-slate-600">·</span>
                  <button
                    type="button"
                    onClick={() => setOtherCostPerKm((v) => (v === '0' ? '0.16' : '0'))}
                    className="text-xs font-semibold text-amber-400 hover:underline"
                  >
                    {otherCostPerKm === '0' ? '0,16 €/km' : 'Solo gasoil'}
                  </button>
                </div>
              </div>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={otherCostPerKm}
                onChange={(e) => setOtherCostPerKm(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#090B0E] border border-white/12 text-base font-mono-num font-bold text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            {/* Trailer Type & Return Load Rule */}
            <div className="pt-3 border-t border-white/10 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-300 mb-1.5">
                  Tipo de remolque {trailerType === 'Frigo' && '· (+3,5 L/h equipo frío)'}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['Lona', 'Frigo', 'Cisterna'] as TrailerType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTrailerType(t)}
                      className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                        trailerType === t
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-[#090B0E] text-slate-300 border-white/12 hover:bg-[#1A2130]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-300 mb-1.5">
                  ¿Tienes carga de vuelta asignada?
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHasReturnLoad(true)}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                      hasReturnLoad
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-[#090B0E] text-slate-400 border-white/12 hover:text-white'
                    }`}
                  >
                    Sí, ya tengo vuelta
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasReturnLoad(false)}
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                      !hasReturnLoad
                        ? 'bg-red-500/20 text-red-300 border-red-500/55'
                        : 'bg-[#090B0E] text-slate-400 border-white/12 hover:text-white'
                    }`}
                  >
                    No · Buscar carga retorno
                  </button>
                </div>
              </div>
            </div>

            {/* Route endpoints */}
            <div className="pt-3 border-t border-white/10">
              <div className="text-xs font-semibold text-slate-300 mb-2">
                Origen y destino del viaje
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  list="calc-hubs"
                  value={originCity}
                  onChange={(e) => {
                    setOriginCity(e.target.value);
                    setInlineRoute(null);
                  }}
                  placeholder="Origen (ej. Madrid)"
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
                <input
                  type="text"
                  list="calc-hubs"
                  value={destCity}
                  onChange={(e) => {
                    setDestCity(e.target.value);
                    setInlineRoute(null);
                  }}
                  placeholder="Destino (ej. Barcelona)"
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </section>

          {/* Verdict, Cost, Net Profit, id="calc-hours-summary", WhatsApp & Route Question */}
          <section className="lg:col-span-6 space-y-4">
            {/* Verdict Banner */}
            <div className={`rounded-2xl border p-4 sm:p-5 ${verdictStyle.boxClass}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight flex items-center gap-2.5">
                  <span>{verdictStyle.dot}</span>
                  <span>{verdictStyle.title}</span>
                </div>
                <div className="text-right">
                  <div className="text-xs opacity-80">€/km real (con vacío)</div>
                  <div className="text-2xl sm:text-3xl font-mono-num font-extrabold">
                    {calc.realRatePerKm.toFixed(2)} €
                  </div>
                </div>
              </div>
              <p className="text-xs sm:text-sm mt-2 opacity-90">{verdictStyle.desc}</p>
            </div>

            {/* Coste total & Beneficio neto */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-[#131822] border border-white/10 p-3.5">
                <div className="text-xs text-slate-400">Km totales</div>
                <div className="text-xl font-mono-num font-extrabold text-white mt-1">
                  {calc.totalKm}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 font-mono-num">
                  {calc.loadedKm} + {calc.emptyKm} vac.
                </div>
              </div>

              <div className="rounded-2xl bg-[#131822] border border-white/10 p-3.5">
                <div className="text-xs text-slate-400">Coste total</div>
                <div className="text-xl font-mono-num font-extrabold text-slate-100 mt-1">
                  {calc.totalCost.toFixed(0)} €
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 font-mono-num">
                  {isElectric
                    ? `${calc.fuelLiters.toFixed(0)} kWh`
                    : `${calc.fuelLiters.toFixed(0)} L gasoil`}
                  {calc.reeferExtraLiters > 0
                    ? ` (+${calc.reeferExtraLiters.toFixed(0)}L termoking)`
                    : ''}
                </div>
              </div>

              <div className="rounded-2xl bg-[#131822] border border-white/10 p-3.5">
                <div className="text-xs text-slate-400">Beneficio neto</div>
                <div
                  className={`text-xl font-mono-num font-extrabold mt-1 ${
                    calc.netProfit > 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {calc.netProfit >= 0 ? '+' : ''}
                  {calc.netProfit.toFixed(0)} €
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 font-mono-num">
                  {isElectric ? 'Energía' : 'Gasoil'} {calc.fuelCost.toFixed(0)} €
                </div>
              </div>
            </div>

            {/* Dedicated id="calc-hours-summary" directly beneath Beneficio neto */}
            <div
              id="calc-hours-summary"
              className="rounded-2xl bg-[#131822] border border-sky-500/30 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-sky-400" />
                    Tiempo total estimado trabajado
                  </div>
                  <div className="text-2xl font-mono-num font-extrabold text-sky-300 mt-0.5">
                    {formatHoursMinutes(calc.totalWorkedHours)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">Rentabilidad neta / hora</div>
                  <div
                    className={`text-2xl font-mono-num font-extrabold mt-0.5 ${
                      calc.netProfitPerHour >= 35
                        ? 'text-emerald-400'
                        : calc.netProfitPerHour > 0
                          ? 'text-amber-300'
                          : 'text-red-400'
                    }`}
                  >
                    {calc.netProfitPerHour.toFixed(2)} €/h
                  </div>
                </div>
              </div>
              <div className="text-xs text-slate-300 pt-2 border-t border-white/8 leading-relaxed">
                Desglose: <strong className="font-mono-num">{formatHoursMinutes(calc.drivingHours)}</strong> de conducción ({calc.avgSpeedKmh} km/h según {calc.truckWeightTons} t)
                {calc.tachographBreakHours > 0
                  ? ' + 45m pausa obligatoria de tacógrafo (>4h30)'
                  : ' (sin pausa 4h30 obligatoria)'}{' '}
                + <strong className="font-mono-num">1h 15m</strong> de carga/descarga.
              </div>
            </div>

            {/* Guardar en mi mes + Foto del ticket (tw_historial_portes) */}
            <div className="rounded-2xl bg-[#131822] border border-emerald-500/30 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-emerald-300">
                  Guardar porte en mi resumen mensual
                </div>
                <label className="min-h-[38px] px-3 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-bold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer">
                  <span>📸 Adjuntar ticket</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setTicketName(file.name);
                      const reader = new FileReader();
                      reader.onload = () => {
                        const rawUrl = typeof reader.result === 'string' ? reader.result : '';
                        if (!rawUrl) return;
                        // Compress ticket image so localStorage stays light
                        const img = new Image();
                        img.onload = () => {
                          const maxW = 420;
                          const scale = img.width > maxW ? maxW / img.width : 1;
                          const canvas = document.createElement('canvas');
                          canvas.width = Math.round(img.width * scale);
                          canvas.height = Math.round(img.height * scale);
                          const ctx = canvas.getContext('2d');
                          if (ctx) {
                            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                            setTicketDataUrl(canvas.toDataURL('image/jpeg', 0.65));
                          } else {
                            setTicketDataUrl(rawUrl);
                          }
                        };
                        img.onerror = () => setTicketDataUrl(rawUrl);
                        img.src = rawUrl;
                      };
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {ticketDataUrl && (
                <div className="flex items-center gap-2.5 rounded-xl bg-[#090B0E] border border-white/10 p-2">
                  <img
                    src={ticketDataUrl}
                    alt="Vista previa del ticket"
                    className="w-12 h-12 rounded-lg object-cover border border-white/15 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {ticketName || 'Ticket adjunto'}
                    </div>
                    <div className="text-[11px] text-emerald-400">Listo para guardar con el porte</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTicketDataUrl(null);
                      setTicketName('');
                    }}
                    aria-label="Quitar foto del ticket"
                    className="min-w-[32px] min-h-[32px] rounded-lg bg-white/8 hover:bg-red-500/25 text-slate-300 text-xs flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const todayIso = new Date().toISOString().slice(0, 10);
                  const ruta = `${originCity.trim() || 'Origen'} → ${destCity.trim() || 'Destino'}`;
                  const res = addTripRecord({
                    id: `trip-${Date.now()}`,
                    fecha: todayIso,
                    ruta,
                    km: calc.totalKm,
                    facturacion: calc.offeredPrice,
                    beneficioNeto: Math.round(calc.netProfit * 100) / 100,
                    ticketDataUrl: ticketDataUrl ?? undefined,
                    ticketName: ticketName || undefined,
                  });
                  if (res.ok) {
                    const msg = res.droppedImage
                      ? '💾 Porte guardado (sin miniatura por espacio)'
                      : '💾 Porte guardado en tu mes';
                    setTripSavedMsg(
                      res.droppedImage
                        ? '✓ Guardado en mi mes (sin miniatura por límite de espacio).'
                        : '✓ Guardado en mi mes. Consulta el resumen en el menú ☰.'
                    );
                    showTwToast(msg, 'success');
                    setTicketDataUrl(null);
                    setTicketName('');
                  } else {
                    setTripSavedMsg('No se pudo guardar en este navegador.');
                    showTwToast('No se pudo guardar el porte', 'error');
                  }
                  window.setTimeout(() => setTripSavedMsg(null), 3500);
                }}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <span>💾 Guardar en mi mes</span>
              </button>

              {tripSavedMsg && (
                <p className="text-xs font-semibold text-emerald-300">{tripSavedMsg}</p>
              )}
            </div>

            {/* Always-visible Anti-Hallucination & Verification Warning */}
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 text-xs text-amber-200 leading-relaxed flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong>Aviso anti-alucinación:</strong> Tiempos, peajes y precios de gasoil por tarjeta son orientativos. Verifica siempre gálibos, peso máximo autorizado, ADR y restricciones reales en el GPS oficial de camión y señalización de la vía.
              </div>
            </div>

            {/* Skill: buscar-carga-retorno activated automatically when hasReturnLoad === false */}
            {!hasReturnLoad && (
              <div
                id="truckway-return-loads"
                className="rounded-2xl bg-[#131822] border border-red-500/45 p-4 space-y-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-red-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Alerta de retorno en vacío · Skill buscar-carga-retorno
                    </div>
                    <p className="text-sm font-bold text-white mt-1">
                      Volver en vacío ({calc.loadedKm} km) te cuesta{' '}
                      <span className="font-mono-num text-red-300">{returnEmptyCostEur} €</span> sin facturar
                    </p>
                  </div>
                  {returnLoading && <RefreshCw className="w-4 h-4 text-amber-400 animate-spin shrink-0" />}
                </div>

                {/* Compatibility filter */}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Peso disp. (t)</label>
                    <input
                      type="number"
                      min="1"
                      max="28"
                      value={maxReturnWeight}
                      onChange={(e) => setMaxReturnWeight(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl bg-[#090B0E] border border-white/12 text-xs font-mono-num font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Desvío máx. (km)</label>
                    <input
                      type="number"
                      min="5"
                      max="100"
                      value={maxDetourKm}
                      onChange={(e) => setMaxDetourKm(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl bg-[#090B0E] border border-white/12 text-xs font-mono-num font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Tacógrafo (h)</label>
                    <input
                      type="number"
                      min="1"
                      max="15"
                      step="0.5"
                      value={remainingTachoHours}
                      onChange={(e) => setRemainingTachoHours(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl bg-[#090B0E] border border-white/12 text-xs font-mono-num font-bold text-white"
                    />
                  </div>
                </div>

                {/* Return load matches */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <PackageCheck className="w-4 h-4 text-emerald-400" />
                    Cargas compatibles cerca de {destCity.trim() || 'descarga'} ({trailerType})
                  </div>
                  {returnMatches.map((offer) => (
                    <div
                      key={offer.id}
                      className="rounded-xl bg-[#090B0E] border border-white/10 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white">
                            {offer.origin} → {offer.destination}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            {offer.trailerType} · {offer.weightTons} t · Desvío +{offer.detourKm} km ·{' '}
                            {offer.requiredDriveHours}h cond.
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-base font-mono-num font-extrabold text-white">
                            {offer.offeredPrice} €
                          </div>
                          <div className="text-xs font-mono-num font-bold text-emerald-400">
                            +{offer.estimatedNetProfit} € neto
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-slate-300">{offer.cargoNote}</p>
                      <button
                        type="button"
                        onClick={() => handleCopyReturnWhatsApp(offer)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-emerald-500/18 hover:bg-emerald-500/28 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        {copiedReturnId === offer.id ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Mensaje WhatsApp copiado ({offer.shipperName})
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar WhatsApp para {offer.shipperName}
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                {/* Direct 1-click load boards + Community return load publish */}
                <div className="pt-2 border-t border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-300">
                      Abrir bolsas de carga en 1 clic:
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPublishReturn((v) => !v)}
                      className="text-xs font-bold text-emerald-400 hover:underline"
                    >
                      {showPublishReturn ? 'Cerrar formulario' : '+ Publicar carga de retorno'}
                    </button>
                  </div>

                  {showPublishReturn && (
                    <form
                      onSubmit={handlePublishReturnLoad}
                      className="rounded-xl bg-[#090B0E] border border-emerald-500/35 p-3 space-y-2"
                    >
                      <div className="text-xs font-bold text-emerald-300">
                        Publicar retorno ({destCity || 'Origen'} → {originCity || 'Destino'})
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="50"
                          value={pubPrice}
                          onChange={(e) => setPubPrice(e.target.value)}
                          placeholder="Precio (€)"
                          className="h-10 px-3 rounded-lg bg-[#131822] border border-white/12 text-xs font-mono-num font-bold text-white"
                        />
                        <input
                          type="text"
                          value={pubNote}
                          onChange={(e) => setPubNote(e.target.value)}
                          placeholder="Mercancía / horario (ej. 20 palets)"
                          className="h-10 px-3 rounded-lg bg-[#131822] border border-white/12 text-xs text-white"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={pubSaving}
                        className="w-full min-h-[40px] rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                      >
                        {pubSaving ? 'Publicando...' : 'Publicar en bolsa comunitaria TruckWay'}
                      </button>
                    </form>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {returnLoadBoards.map((board) => (
                      <a
                        key={board.name}
                        href={board.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] px-3 rounded-xl bg-[#090B0E] hover:bg-[#192130] border border-white/14 text-xs font-bold text-amber-300 inline-flex items-center gap-1.5"
                      >
                        <span>{board.name}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Ready-to-copy WhatsApp Negotiation Box */}
            <div className="rounded-2xl bg-[#131822] border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  Mensaje listo para negociar por WhatsApp
                </div>
                {calc.verdict !== 'rentable' && (
                  <span className="text-xs font-mono-num font-bold text-amber-400">
                    Objetivo: {calc.targetPrice} €
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-[#090B0E] border border-white/8 p-3.5 text-sm text-slate-200 leading-relaxed select-all">
                {calc.whatsappMessage}
              </div>

              <button
                type="button"
                onClick={handleCopyWhatsApp}
                className="w-full h-12 rounded-xl bg-emerald-500/18 hover:bg-emerald-500/28 border border-emerald-500/40 text-emerald-300 font-bold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4" />
                    Mensaje copiado al portapapeles
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Copiar mensaje para WhatsApp
                  </>
                )}
              </button>
            </div>

            {/* Mandatory Closing Question + Step-by-Step Route Proposal (incl. verified parkings, 24h gas & restaurants) */}
            <div className="rounded-2xl bg-[#131822] border border-amber-500/35 p-4 space-y-3">
              <p className="text-sm font-semibold text-white leading-snug">
                ¿Quieres que te proponga la mejor ruta para camiones hasta el destino (sin restricciones de altura/peso, con aviso de radares, tráfico y áreas seguras para descansar)?
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={inlineRouteLoading}
                  onClick={handleFetchInlineRoute}
                  className="min-h-[50px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <RouteIcon className="w-4 h-4 stroke-[2.5]" />
                  {inlineRouteLoading ? 'Generando plan...' : 'Sí, ver plan paso a paso'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onProposeBestRoute(originCity.trim() || 'Madrid', destCity.trim() || 'Barcelona')
                  }
                  className="min-h-[50px] px-4 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  <MapIcon className="w-4 h-4 text-amber-400" />
                  Abrir en el Mapa
                </button>
              </div>

              {inlineRouteError && (
                <p className="text-xs text-red-400 font-medium">{inlineRouteError}</p>
              )}

              {inlineRoute && (
                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold text-amber-300">
                      Plan paso a paso: {inlineRoute.originName.split('(')[0]} → {inlineRoute.destinationName.split('(')[0]}
                    </div>
                    <span className="text-xs font-mono-num text-slate-300">
                      {inlineRoute.distanceKm} km · {inlineRoute.requiredBreaks45m} pausa(s)
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs text-emerald-300">
                    {inlineRoute.restrictionsAvoided.map((r) => (
                      <div key={r} className="flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>{r}</span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {inlineRoute.stops.length === 0 ? (
                      <div className="rounded-xl bg-[#090B0E] border border-white/8 p-3 text-xs text-slate-300">
                        Trayecto directo por autovía sin pausas 4h30 obligatorias ni incidencias graves detectadas.
                      </div>
                    ) : (
                      inlineRoute.stops.map((stop) => (
                        <div
                          key={stop.id}
                          className="rounded-xl bg-[#090B0E] border border-white/10 p-3 flex items-start gap-2.5"
                        >
                          {stop.type === 'hazard_radar' ? (
                            <Radio className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
                          ) : stop.type.startsWith('tachograph') ? (
                            <Clock className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-[11px] font-mono-num text-slate-400">
                              Km {stop.kmFromStart} · {formatHoursMinutes(stop.driveTimeMinutes / 60)}
                            </div>
                            <div className="text-xs font-bold text-white">{stop.title}</div>
                            <div className="text-xs text-slate-300 mt-0.5">{stop.subtitle}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Mandatory verified parkings, 24h gas stations & restaurants */}
                  <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3 space-y-2.5">
                    <div className="text-xs font-bold text-white">
                      Paradas reales verificadas en el recorrido
                    </div>
                    {inlineRoute.suggestedRestAreas.slice(0, 2).map((area) => (
                      <div key={area.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-emerald-300 truncate">
                          🅿️ {area.name} (★ {area.googleRating.toFixed(1)})
                        </span>
                        <a
                          href={googleMapsLink(area.lat, area.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-white font-bold shrink-0 hover:underline"
                        >
                          Abrir en Google Maps ↗
                        </a>
                      </div>
                    ))}
                    {inlineRoute.fuelStationsOnRoute.slice(0, 2).map((st) => (
                      <div key={st.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-teal-300 truncate">
                          ⛽ {st.name} ({st.dieselPrice.toFixed(3)} €/L · {st.acceptedCards.join('/')})
                        </span>
                        <a
                          href={googleMapsLink(st.lat, st.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-white font-bold shrink-0 hover:underline"
                        >
                          Abrir en Google Maps ↗
                        </a>
                      </div>
                    ))}
                    {inlineRoute.restaurantsOnRoute.slice(0, 2).map((rest) => (
                      <div key={rest.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-yellow-300 truncate">
                          🍽️ {rest.name} (★ {rest.googleRating.toFixed(1)})
                        </span>
                        <a
                          href={googleMapsLink(rest.lat, rest.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-white font-bold shrink-0 hover:underline"
                        >
                          Abrir en Google Maps ↗
                        </a>
                      </div>
                    ))}
                  </div>

                  {/* Anti-hallucination warning */}
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-200 leading-relaxed">
                    <strong>Aviso anti-alucinación:</strong> Confirma siempre los gálibos exactos, restricciones locales de tonelaje/ADR y tarifas vigentes de peajes en tu GPS profesional oficial o señalización de la vía antes de acceder.
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Print-ready PDF Budget Modal */}
      {isPdfPreviewOpen && (
        <div className="fixed inset-0 z-[530] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-[#131822] border border-white/15 shadow-2xl">
            <div className="no-print px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 sticky top-0 bg-[#131822] z-10">
              <div className="text-sm font-bold text-white">Vista previa de Presupuesto PDF</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs sm:text-sm flex items-center gap-2"
                >
                  <Printer className="w-4 h-4" />
                  Imprimir / Guardar PDF
                </button>
                <button
                  type="button"
                  onClick={() => setIsPdfPreviewOpen(false)}
                  className="min-w-[42px] min-h-[42px] rounded-xl bg-white/8 hover:bg-white/14 flex items-center justify-center text-slate-200"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div
              id="truckway-print-budget"
              className="bg-white text-slate-900 p-6 sm:p-8 space-y-6"
            >
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <div className="text-2xl font-extrabold tracking-tight text-slate-950">
                    TruckWay
                  </div>
                  <div className="text-xs text-slate-600">
                    Presupuesto y Análisis de Porte para Transporte Pesado
                  </div>
                </div>
                <div className="text-right text-xs text-slate-600 font-mono-num">
                  <div className="font-bold text-slate-900">Ref: {quoteRef}</div>
                  <div>Fecha: {new Date().toLocaleDateString('es-ES')}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Trayecto del porte</div>
                  <div className="font-bold text-slate-950 mt-0.5">
                    {originCity.trim() || 'Origen'} → {destCity.trim() || 'Destino'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Perfil del vehículo</div>
                  <div className="font-bold text-slate-950 mt-0.5">
                    {displayTruckModel} ({truckYear}) · {calc.truckWeightTons} t
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-sm">
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">Kilómetros cargados</span>
                  <span className="font-mono-num font-bold">{calc.loadedKm} km</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">Kilómetros de posicionamiento en vacío</span>
                  <span className="font-mono-num font-bold">{calc.emptyKm} km</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">Distancia total operativa</span>
                  <span className="font-mono-num font-bold">{calc.totalKm} km</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">
                    Tiempo total estimado trabajado (incl. pausa tacógrafo y 1h15 carga/desc.)
                  </span>
                  <span className="font-mono-num font-bold">
                    {formatHoursMinutes(calc.totalWorkedHours)}
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">
                    {isElectric
                      ? `Energía eléctrica (${calc.fuelLiters.toFixed(1)} kWh × ${calc.dieselPrice.toFixed(2)} €/kWh)${calc.reeferExtraLiters > 0 ? ` + termoking (${calc.reeferExtraLiters.toFixed(1)} L)` : ''}`
                      : `Coste gasoil (${calc.fuelLiters.toFixed(1)} L × ${calc.dieselPrice.toFixed(2)} €/L)`}
                  </span>
                  <span className="font-mono-num font-semibold">{calc.fuelCost.toFixed(2)} €</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">Peajes estimados</span>
                  <span className="font-mono-num font-semibold">{calc.tolls.toFixed(2)} €</span>
                </div>
                {calc.extraExpenses > 0 && (
                  <div className="flex justify-between py-2 border-b border-slate-200">
                    <span className="text-slate-600">Gastos extra (esperas / pernocta / dietas)</span>
                    <span className="font-mono-num font-semibold">{calc.extraExpenses.toFixed(2)} €</span>
                  </div>
                )}
                <div className="flex justify-between py-2 border-b border-slate-200">
                  <span className="text-slate-600">
                    Mantenimiento, AdBlue y desgaste ({calc.otherCostPerKm.toFixed(2)} €/km)
                  </span>
                  <span className="font-mono-num font-semibold">{calc.otherCost.toFixed(2)} €</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-300 font-bold text-slate-900">
                  <span>Coste operativo total</span>
                  <span className="font-mono-num">{calc.totalCost.toFixed(2)} €</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 bg-slate-900 text-white rounded-xl p-4">
                <div>
                  <div className="text-[11px] text-slate-300">Precio ofertado</div>
                  <div className="text-xl font-mono-num font-extrabold">
                    {calc.offeredPrice.toFixed(2)} €
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-300">Beneficio neto / (€/h)</div>
                  <div className="text-xl font-mono-num font-extrabold text-emerald-400">
                    {calc.netProfit.toFixed(0)} € ({calc.netProfitPerHour.toFixed(1)} €/h)
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-300">Tarifa real</div>
                  <div className="text-xl font-mono-num font-extrabold text-amber-400">
                    {calc.realRatePerKm.toFixed(2)} €/km
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed pt-2 border-t border-slate-200">
                Documento informativo generado por TruckWay. Los importes de peajes y tiempos dependen de las condiciones reales del tráfico, normativa CE 561/2006 y confirmación en GPS oficial del vehículo.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Editable ⚙️ Costes Profile Modal */}
      {isCostProfileOpen && (
        <div className="fixed inset-0 z-[540] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-teal-500/35 p-5 pb-7 shadow-2xl">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-lg font-extrabold text-white">⚙️ Perfil de Costes del Camión</h2>
                <p className="text-xs text-slate-400">
                  Guarda tu consumo real, coste fijo por km y tarifa diésel por tarjeta de flota
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCostProfileOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 hover:bg-white/15 flex items-center justify-center text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCostProfile} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    {isElectric ? 'Consumo real (kWh/100 km)' : 'Consumo real (L/100 km)'}
                  </label>
                  <input
                    type="number"
                    step={isElectric ? '1' : '0.5'}
                    min="5"
                    max="250"
                    value={profileDraft.consumptionPer100}
                    onChange={(e) =>
                      setProfileDraft((p) => ({
                        ...p,
                        consumptionPer100: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-teal-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Coste fijo / mant. (€/km)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="3"
                    value={profileDraft.fixedCostPerKm}
                    onChange={(e) =>
                      setProfileDraft((p) => ({
                        ...p,
                        fixedCostPerKm: Number(e.target.value) || 0,
                      }))
                    }
                    className="w-full h-12 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-base font-mono-num font-bold text-white focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProfileDraft((p) => ({ ...p, fixedCostPerKm: 0.16 }))}
                  className="min-h-[38px] px-3 rounded-xl bg-[#090B0E] border border-white/12 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Desgaste 0,16 €/km
                </button>
                <button
                  type="button"
                  onClick={() => setProfileDraft((p) => ({ ...p, fixedCostPerKm: 0.55 }))}
                  className="min-h-[38px] px-3 rounded-xl bg-[#090B0E] border border-white/12 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Estructura total 0,55 €/km
                </button>
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2.5">
                <div className="text-xs font-semibold text-slate-300">
                  Tarjeta de flota principal y precio diésel pactado (€/L)
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {FLEET_CARDS.map((card) => {
                    const selected = profileDraft.preferredCard === card;
                    return (
                      <div
                        key={card}
                        className={`rounded-xl border p-2.5 transition-colors ${
                          selected
                            ? 'bg-teal-500/15 border-teal-400'
                            : 'bg-[#090B0E] border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setProfileDraft((p) => ({ ...p, preferredCard: card }))}
                          className="w-full text-left flex items-center justify-between gap-2 mb-1.5"
                        >
                          <span className="text-xs font-extrabold text-white">{card}</span>
                          <span className="text-[11px] font-bold text-teal-300">
                            {selected ? 'Activa' : 'Usar'}
                          </span>
                        </button>
                        <input
                          type="number"
                          step="0.01"
                          min="0.5"
                          max="3.5"
                          value={profileDraft.cardDieselPrices[card]}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setProfileDraft((p) => ({
                              ...p,
                              cardDieselPrices: {
                                ...p.cardDieselPrices,
                                [card]: val,
                              },
                            }));
                          }}
                          className="w-full h-10 px-2.5 rounded-lg bg-[#131822] border border-white/12 text-sm font-mono-num font-bold text-white focus:outline-none focus:border-teal-400"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Peso habitual (t)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="1.5"
                    max="60"
                    value={profileDraft.defaultWeightTons}
                    onChange={(e) =>
                      setProfileDraft((p) => ({
                        ...p,
                        defaultWeightTons: Number(e.target.value) || 38,
                      }))
                    }
                    className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-sm font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Remolque habitual
                  </label>
                  <select
                    value={profileDraft.defaultTrailerType}
                    onChange={(e) =>
                      setProfileDraft((p) => ({
                        ...p,
                        defaultTrailerType: e.target.value as TrailerType,
                      }))
                    }
                    className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/14 text-sm font-bold text-white"
                  >
                    <option value="Lona">Lona</option>
                    <option value="Frigo">Frigo (+3,5 L/h)</option>
                    <option value="Cisterna">Cisterna</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-sm transition-colors"
              >
                Guardar perfil de costes y aplicar
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
