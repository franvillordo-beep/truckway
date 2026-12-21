import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Fuel,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Shield,
  Star,
  Utensils,
  X,
} from 'lucide-react';
import type {
  AreaRatings,
  FleetCard,
  FuelStation,
  OccupancyStatus,
  RestArea,
  RoadRestaurant,
} from '../types.ts';

interface AreasTabProps {
  areas: RestArea[];
  fuelStations: FuelStation[];
  restaurants: RoadRestaurant[];
  highlightedAreaId: string | null;
  onAddReview: (
    areaId: string,
    payload: {
      author: string;
      ratings: AreaRatings;
      comment: string;
      occupancyReported: OccupancyStatus;
    }
  ) => Promise<void>;
  onUpdateOccupancy: (areaId: string, occupancy: OccupancyStatus) => Promise<void>;
  onSyncOfficialFuel: () => Promise<string | null>;
  onShowOnMap: (areaId: string) => void;
}

type CategoryTab = 'todo' | 'parkings' | 'gasolineras' | 'restaurantes';

function googleMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

function StarRow({ label, value }: { label: string; value: number }) {
  const filled = Math.round(value);
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <span className="text-xs text-slate-300 truncate">{label}</span>
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center gap-0.5" aria-label={`${value} de 5 estrellas`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Star
              key={n}
              className={`w-3.5 h-3.5 ${
                n <= filled ? 'fill-amber-400 text-amber-400' : 'text-slate-700'
              }`}
            />
          ))}
        </div>
        <span className="text-xs font-mono-num font-bold text-slate-100 w-7 text-right">
          {value.toFixed(1)}
        </span>
      </div>
    </div>
  );
}

const OCCUPANCY_EXPIRY_MINUTES = 45;

function occupancyDisplay(status: OccupancyStatus) {
  if (status === 'libre') {
    return { dot: '🟢', label: 'Libre', textClass: 'text-emerald-400' };
  }
  if (status === 'pocas') {
    return { dot: '🟡', label: 'Quedan pocas', textClass: 'text-amber-400' };
  }
  return { dot: '🔴', label: 'Lleno', textClass: 'text-red-400' };
}

function getEffectiveOccupancy(area: RestArea, nowMs: number) {
  const elapsedMin = Math.max(0, Math.floor((nowMs - area.lastUpdated) / 60000));
  if (elapsedMin >= OCCUPANCY_EXPIRY_MINUTES) {
    return {
      dot: '⚪',
      label: 'Sin confirmar (+45 min)',
      textClass: 'text-slate-400',
      isExpired: true,
      elapsedMin,
    };
  }
  return {
    ...occupancyDisplay(area.occupancy),
    isExpired: false,
    elapsedMin,
  };
}

export default function AreasTab({
  areas,
  fuelStations,
  restaurants,
  highlightedAreaId,
  onAddReview,
  onUpdateOccupancy,
  onSyncOfficialFuel,
  onShowOnMap,
}: AreasTabProps) {
  const [search, setSearch] = useState('');
  const [categoryTab, setCategoryTab] = useState<CategoryTab>('todo');
  const [onlyFreeAreas, setOnlyFreeAreas] = useState(false);
  const [fleetFilter, setFleetFilter] = useState<'all' | FleetCard>('all');
  const [reviewArea, setReviewArea] = useState<RestArea | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [syncingFuel, setSyncingFuel] = useState(false);
  const [syncFuelNotice, setSyncFuelNotice] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Review modal state
  const [author, setAuthor] = useState('');
  const [ratings, setRatings] = useState<AreaRatings>({
    seguridad: 5,
    duchas: 4,
    comida: 4,
    plazas: 4,
  });
  const [occupancyReported, setOccupancyReported] = useState<OccupancyStatus>('libre');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const q = search.trim().toLowerCase();

  const filteredAreas = useMemo(() => {
    if (categoryTab !== 'todo' && categoryTab !== 'parkings') return [];
    return areas
      .filter((area) => {
        const eff = getEffectiveOccupancy(area, nowTick);
        if (onlyFreeAreas && (eff.isExpired || area.occupancy !== 'libre')) return false;
        if (fleetFilter !== 'all' && !area.acceptedCards.includes(fleetFilter)) return false;
        if (!q) return true;
        return (
          area.name.toLowerCase().includes(q) ||
          area.road.toLowerCase().includes(q) ||
          area.city.toLowerCase().includes(q) ||
          area.country.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (highlightedAreaId && a.id === highlightedAreaId) return -1;
        if (highlightedAreaId && b.id === highlightedAreaId) return 1;
        return b.ratings.seguridad - a.ratings.seguridad;
      });
  }, [areas, categoryTab, onlyFreeAreas, fleetFilter, q, highlightedAreaId, nowTick]);

  const filteredFuel = useMemo(() => {
    if (categoryTab !== 'todo' && categoryTab !== 'gasolineras') return [];
    return fuelStations.filter((st) => {
      if (fleetFilter !== 'all' && !st.acceptedCards.includes(fleetFilter)) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.road.toLowerCase().includes(q) ||
        st.city.toLowerCase().includes(q)
      );
    });
  }, [fuelStations, categoryTab, fleetFilter, q]);

  const filteredRestaurants = useMemo(() => {
    if (categoryTab !== 'todo' && categoryTab !== 'restaurantes') return [];
    if (fleetFilter !== 'all' && categoryTab === 'todo') return [];
    return restaurants.filter((rest) => {
      if (!q) return true;
      return (
        rest.name.toLowerCase().includes(q) ||
        rest.road.toLowerCase().includes(q) ||
        rest.city.toLowerCase().includes(q)
      );
    });
  }, [restaurants, categoryTab, fleetFilter, q]);

  const freeCount = useMemo(
    () =>
      areas.filter((a) => {
        const eff = getEffectiveOccupancy(a, nowTick);
        return !eff.isExpired && a.occupancy === 'libre';
      }).length,
    [areas, nowTick]
  );

  const openReviewModal = (area: RestArea) => {
    setReviewArea(area);
    setOccupancyReported(area.occupancy);
    setRatings({ seguridad: 5, duchas: 4, comida: 4, plazas: 4 });
    setComment('');
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewArea || submitting) return;
    setSubmitting(true);
    try {
      await onAddReview(reviewArea.id, {
        author: author.trim() || 'Transportista',
        ratings,
        comment: comment.trim(),
        occupancyReported,
      });
      setReviewArea(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#090B0E] px-4 py-4 sm:px-6 lg:px-8 pb-8">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header & Search */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Áreas, gasolineras 24h y restaurantes
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              {areas.length} parkings ({freeCount} libres) · {fuelStations.length} gasolineras 24h · {restaurants.length} restaurantes verificados
            </p>
          </div>

          <div className="relative w-full lg:w-96">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por autovía (A-2, AP-7), ciudad..."
              className="w-full h-12 pl-10 pr-4 rounded-xl bg-[#131822] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>
        </div>

        {/* Category Tabs + Quick Fleet Card Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {(
              [
                { id: 'todo', label: 'Todo' },
                { id: 'parkings', label: 'Parkings seguros' },
                { id: 'gasolineras', label: 'Gasolineras 24h' },
                { id: 'restaurantes', label: 'Restaurantes' },
              ] as const
            ).map((item) => {
              const active = categoryTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCategoryTab(item.id)}
                  className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#131822] text-slate-200 border-white/10 hover:bg-[#1B2230]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setOnlyFreeAreas((v) => !v)}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                onlyFreeAreas
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-[#131822] border-white/10 text-slate-300'
              }`}
            >
              🟢 Solo libres
            </button>
          </div>

          {/* Quick Fleet Card Filter: Solred, DKV, AS24, BP */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <span className="text-xs text-slate-400 font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 mr-1">
              <CreditCard className="w-3.5 h-3.5 text-teal-400" />
              Flota:
            </span>
            {(['all', 'Solred', 'DKV', 'AS24', 'BP'] as const).map((card) => {
              const active = fleetFilter === card;
              return (
                <button
                  key={card}
                  type="button"
                  onClick={() => setFleetFilter(card)}
                  className={`min-h-[38px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-teal-500 text-slate-950 border-teal-400'
                      : 'bg-[#131822] text-slate-300 border-white/10 hover:text-white'
                  }`}
                >
                  {card === 'all' ? 'Todas' : card}
                </button>
              );
            })}
          </div>
        </div>

        {/* Parkings / Áreas de descanso */}
        {filteredAreas.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-white">
              Parkings y áreas de descanso seguras ({filteredAreas.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredAreas.map((area) => {
                const occ = getEffectiveOccupancy(area, nowTick);
                const isHighlighted = highlightedAreaId === area.id;
                const latestReview = area.reviews[0];
                const avgScore = (
                  (area.ratings.seguridad +
                    area.ratings.duchas +
                    area.ratings.comida +
                    area.ratings.plazas) /
                  4
                ).toFixed(1);

                return (
                  <article
                    key={area.id}
                    className={`rounded-2xl bg-[#131822] border p-4 sm:p-5 flex flex-col justify-between transition-colors ${
                      isHighlighted ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-white/10'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-400 truncate">
                          {area.road} · {area.km} · {area.city}
                        </span>
                        <span className={`font-bold whitespace-nowrap shrink-0 ${occ.textClass}`}>
                          {occ.dot} {occ.label}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-3 mt-1.5">
                        <h3 className="text-lg font-bold text-white leading-snug">{area.name}</h3>
                        <div className="text-right shrink-0">
                          <div className="text-base font-mono-num font-extrabold text-amber-400">
                            {avgScore}★
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono-num">
                            {area.reviewCount} votos
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-emerald-300/90 mt-2">
                        <Shield className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{area.securityFeatures.join(' · ')}</span>
                      </div>

                      <div className="text-xs text-teal-300/90 mt-1">
                        Tarjetas aceptadas: {area.acceptedCards.join(' · ')}
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-white/8">
                        <StarRow label="Seguridad nocturna" value={area.ratings.seguridad} />
                        <StarRow label="Duchas" value={area.ratings.duchas} />
                        <StarRow label="Comida" value={area.ratings.comida} />
                        <StarRow label="Plazas / Maniobra" value={area.ratings.plazas} />
                      </div>

                      <div className="mt-3 pt-3 border-t border-white/8">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mb-2">
                          <span>
                            {occ.isExpired
                              ? '¿Sigue libre? (+45 min sin confirmar — Pulsa para confirmar)'
                              : `¿Sigue igual? Confirmado hace ${occ.elapsedMin} min (~${area.availableSpotsEstimate}/${area.totalSpots} plazas)`}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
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
                              onClick={() => onUpdateOccupancy(area.id, opt.id)}
                              className={`min-h-[40px] rounded-xl text-xs font-semibold border transition-colors ${
                                !occ.isExpired && area.occupancy === opt.id
                                  ? 'bg-white/14 border-white/35 text-white'
                                  : 'bg-[#0C0F16] border-white/8 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {opt.text}
                            </button>
                          ))}
                        </div>
                      </div>

                      {latestReview && (
                        <div className="mt-3 pt-2.5 border-t border-white/8 text-xs text-slate-300">
                          <div className="text-slate-400 mb-0.5">
                            {latestReview.author} · {latestReview.date}
                          </div>
                          <p className="line-clamp-2 leading-relaxed">“{latestReview.comment}”</p>
                        </div>
                      )}
                    </div>

                    {/* Google Maps Rating + Abrir en Google Maps ↗ */}
                    <div className="mt-3.5 pt-3 border-t border-white/8 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs text-slate-200">
                          <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                          <span className="font-mono-num font-bold">{area.googleRating.toFixed(1)}</span>
                          <span className="text-slate-400">
                            Google Maps ({area.googleReviewsCount})
                          </span>
                        </div>
                        <a
                          href={googleMapsLink(area.lat, area.lng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center whitespace-nowrap"
                        >
                          Abrir en Google Maps ↗
                        </a>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openReviewModal(area)}
                          className="flex-1 min-h-[44px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                        >
                          <MessageSquarePlus className="w-4 h-4" />
                          Añadir valoración
                        </button>
                        <button
                          type="button"
                          onClick={() => onShowOnMap(area.id)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-white/8 hover:bg-white/14 text-slate-100 text-sm font-semibold flex items-center justify-center gap-1.5 shrink-0"
                        >
                          <MapPin className="w-4 h-4 text-amber-400" />
                          Mapa
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Gasolineras 24h */}
        {filteredFuel.length > 0 && (
          <section className="space-y-3 pt-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-teal-300 flex items-center gap-2">
                <Fuel className="w-5 h-5" />
                Gasolineras 24h con tarjetas de flota ({filteredFuel.length})
              </h2>
              <button
                type="button"
                disabled={syncingFuel}
                onClick={async () => {
                  setSyncingFuel(true);
                  try {
                    const msg = await onSyncOfficialFuel();
                    if (msg) setSyncFuelNotice(msg);
                  } finally {
                    setSyncingFuel(false);
                  }
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#131822] hover:bg-[#1B2230] border border-teal-500/40 text-xs font-bold text-teal-300 inline-flex items-center gap-1.5 self-start sm:self-auto disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingFuel ? 'animate-spin' : ''}`} />
                {syncingFuel ? 'Consultando MITECO...' : 'Actualizar precios oficiales (España)'}
              </button>
            </div>
            {syncFuelNotice && (
              <div className="rounded-xl bg-[#131822] border border-teal-500/30 px-3.5 py-2 text-xs text-slate-200">
                {syncFuelNotice}
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredFuel.map((st) => {
                const activeDiscount =
                  fleetFilter !== 'all' ? st.cardDiscounts?.[fleetFilter] ?? 0 : 0;
                const netCardPrice = st.dieselPrice - activeDiscount;
                return (
                <article
                  key={st.id}
                  className="rounded-2xl bg-[#131822] border border-teal-500/25 p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="text-xs text-teal-300 font-semibold">
                      {st.road} · {st.city} · {st.is24h ? 'Abierta 24h' : 'Horario comercial'}
                    </div>
                    <h3 className="text-base font-bold text-white mt-1">{st.name}</h3>
                    <div className="mt-2.5 flex items-baseline justify-between bg-[#0B0E14] border border-white/8 rounded-xl p-3">
                      <div>
                        <span className="text-xs text-slate-400 block">
                          {st.priceSource || 'Gasoil A'}
                        </span>
                        {activeDiscount > 0 && (
                          <span className="text-[11px] font-bold text-emerald-400 font-mono-num">
                            Con {fleetFilter}: {netCardPrice.toFixed(3)} €/L (-{(activeDiscount * 100).toFixed(0)}c)
                          </span>
                        )}
                      </div>
                      <span className="text-2xl font-mono-num font-extrabold text-teal-300">
                        {st.dieselPrice.toFixed(3)} €/L
                      </span>
                    </div>
                    <div className="mt-2.5 text-xs text-slate-300">
                      Tarjetas:{' '}
                      <strong className="text-white">{st.acceptedCards.join(' · ')}</strong>
                      {st.adBlueAvailable ? ' · AdBlue' : ''}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-slate-200">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                      <span className="font-mono-num font-bold">{st.googleRating.toFixed(1)}</span>
                      <span className="text-slate-400">Google Maps ({st.googleReviewsCount})</span>
                    </div>
                    <a
                      href={googleMapsLink(st.lat, st.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center whitespace-nowrap"
                    >
                      Abrir en Google Maps ↗
                    </a>
                  </div>
                </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Restaurantes reales verificados */}
        {filteredRestaurants.length > 0 && (
          <section className="space-y-3 pt-2">
            <h2 className="text-lg font-bold text-yellow-300 flex items-center gap-2">
              <Utensils className="w-5 h-5" />
              Restaurantes de carretera verificados ({filteredRestaurants.length})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredRestaurants.map((rest) => (
                <article
                  key={rest.id}
                  className="rounded-2xl bg-[#131822] border border-yellow-500/25 p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="text-xs text-yellow-300 font-semibold">
                      {rest.road} · {rest.km} · {rest.is24h ? 'Abierto 24h' : 'Horario amplio'}
                    </div>
                    <h3 className="text-base font-bold text-white mt-1">{rest.name}</h3>
                    <div className="text-xs font-bold text-amber-300 mt-1.5">{rest.menuPrice}</div>
                    <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                      {rest.truckParkingNote}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-slate-200">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-400 shrink-0" />
                      <span className="font-mono-num font-bold">{rest.googleRating.toFixed(1)}</span>
                      <span className="text-slate-400">
                        Google Maps ({rest.googleReviewsCount})
                      </span>
                    </div>
                    <a
                      href={googleMapsLink(rest.lat, rest.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-bold text-white flex items-center whitespace-nowrap"
                    >
                      Abrir en Google Maps ↗
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {filteredAreas.length === 0 && filteredFuel.length === 0 && filteredRestaurants.length === 0 && (
          <div className="rounded-2xl bg-[#131822] border border-white/10 p-8 text-center">
            <p className="text-base font-semibold text-slate-200">
              No hay resultados con los filtros actuales.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategoryTab('todo');
                setOnlyFreeAreas(false);
                setFleetFilter('all');
              }}
              className="mt-3 min-h-[44px] px-4 rounded-xl bg-amber-500 text-slate-950 text-sm font-bold"
            >
              Restablecer filtros
            </button>
          </div>
        )}
      </div>

      {/* Add Rating Modal / Bottom Sheet */}
      {reviewArea && (
        <div className="fixed inset-0 z-[500] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/14 p-5 pb-7 shadow-2xl">
            <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <div className="text-xs text-amber-400 font-semibold">
                  {reviewArea.road} · {reviewArea.km}
                </div>
                <h2 className="text-lg font-bold text-white mt-0.5">{reviewArea.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setReviewArea(null)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/6 hover:bg-white/12 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div className="space-y-3">
                {(
                  [
                    { key: 'seguridad', label: 'Seguridad nocturna' },
                    { key: 'duchas', label: 'Duchas e higiene' },
                    { key: 'comida', label: 'Comida y bar/restaurante' },
                    { key: 'plazas', label: 'Plazas y facilidad de maniobra' },
                  ] as const
                ).map((cat) => (
                  <div
                    key={cat.key}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] border border-white/8 px-3.5 py-2.5"
                  >
                    <span className="text-sm font-medium text-slate-200">{cat.label}</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRatings((prev) => ({ ...prev, [cat.key]: star }))}
                          aria-label={`${cat.label}: ${star} estrellas`}
                          className="min-w-[38px] min-h-[40px] flex items-center justify-center"
                        >
                          <Star
                            className={`w-6 h-6 transition-colors ${
                              star <= ratings[cat.key]
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-700 hover:text-slate-500'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  Ocupación actual al pasar
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'libre', label: '🟢 Libre' },
                      { id: 'pocas', label: '🟡 Quedan pocas' },
                      { id: 'lleno', label: '🔴 Lleno' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOccupancyReported(opt.id)}
                      className={`min-h-[46px] rounded-xl text-xs font-bold border transition-colors ${
                        occupancyReported === opt.id
                          ? 'bg-amber-500/20 border-amber-400 text-white'
                          : 'bg-[#0B0E14] border-white/10 text-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Tu nombre o camión (opcional)
                </label>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Ej. David R. · DAF XF"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#0B0E14] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Comentario breve para otros compañeros
                </label>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="¿Cómo estaba la iluminación, vigilancia, menú o maniobra?"
                  className="w-full p-3.5 rounded-xl bg-[#0B0E14] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-base transition-colors disabled:opacity-60"
              >
                {submitting ? 'Publicando valoración...' : 'Publicar valoración'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
