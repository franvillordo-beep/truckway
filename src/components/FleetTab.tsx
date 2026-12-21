import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Plus,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type {
  ComplianceDocType,
  FleetExpiryItem,
  FleetVehicle,
  TrailerType,
} from '../types.ts';

interface FleetTabProps {
  vehicles: FleetVehicle[];
  activeVehicleId: string;
  onSelectActiveVehicle: (vehicleId: string) => void;
  onSaveVehicles: (next: FleetVehicle[]) => void;
  onApplyVehicleToRouteAndCalc: (vehicle: FleetVehicle) => void;
}

const DOC_TYPES: ComplianceDocType[] = [
  'ITV',
  'Tacógrafo',
  'Seguro',
  'Tarjeta Transporte',
  'ADR',
];

function daysUntil(isoDate: string): number {
  const target = new Date(`${isoDate}T00:00:00`).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today.getTime()) / (24 * 60 * 60 * 1000));
}

function addOneYearISO(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) {
    const next = new Date();
    next.setFullYear(next.getFullYear() + 1);
    return next.toISOString().slice(0, 10);
  }
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function formatDateES(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function FleetTab({
  vehicles,
  activeVehicleId,
  onSelectActiveVehicle,
  onSaveVehicles,
  onApplyVehicleToRouteAndCalc,
}: FleetTabProps) {
  const [planMode, setPlanMode] = useState<'pro' | 'gratis'>('pro');
  const [isAddVehicleOpen, setIsAddVehicleOpen] = useState(false);
  const [addExpiryVehicleId, setAddExpiryVehicleId] = useState<string | null>(null);

  // Add vehicle form
  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const [trailerType, setTrailerType] = useState<TrailerType>('Lona');
  const [consumptionPer100, setConsumptionPer100] = useState('31.5');
  const [weightTons, setWeightTons] = useState('40');
  const [adr, setAdr] = useState(false);

  // Add expiry form
  const [docType, setDocType] = useState<ComplianceDocType>('ITV');
  const [docDate, setDocDate] = useState(() => {
    const d = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [docNote, setDocNote] = useState('');

  const summary = useMemo(() => {
    let expired = 0;
    let soon = 0;
    for (const v of vehicles) {
      for (const exp of v.expiries) {
        const d = daysUntil(exp.expiresDate);
        if (d < 0) expired += 1;
        else if (d <= 30) soon += 1;
      }
    }
    return { expired, soon };
  }, [vehicles]);

  const handleCreateVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPlate = plate.trim().toUpperCase();
    const cleanModel = model.trim();
    if (!cleanPlate || !cleanModel) return;

    const nextYear = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const newVeh: FleetVehicle = {
      id: `veh-${Date.now()}`,
      plate: cleanPlate,
      model: cleanModel,
      trailerType,
      consumptionPer100: Math.max(15, Number(consumptionPer100) || 31.5),
      weightTons: Math.min(44, Math.max(3.5, Number(weightTons) || 40)),
      heightM: 4.0,
      lengthM: 16.5,
      adr,
      expiries: [
        { id: `exp-${Date.now()}-1`, type: 'ITV', expiresDate: nextYear },
        { id: `exp-${Date.now()}-2`, type: 'Tacógrafo', expiresDate: nextYear },
      ],
    };

    const nextList = [newVeh, ...vehicles];
    onSaveVehicles(nextList);
    onSelectActiveVehicle(newVeh.id);
    setPlate('');
    setModel('');
    setIsAddVehicleOpen(false);
  };

  const handleRenewExpiry = (vehicleId: string, expiryId: string) => {
    const next = vehicles.map((v) => {
      if (v.id !== vehicleId) return v;
      return {
        ...v,
        expiries: v.expiries.map((item) =>
          item.id === expiryId ? { ...item, expiresDate: addOneYearISO(item.expiresDate) } : item
        ),
      };
    });
    onSaveVehicles(next);
  };

  const handleDeleteExpiry = (vehicleId: string, expiryId: string) => {
    const next = vehicles.map((v) => {
      if (v.id !== vehicleId) return v;
      return {
        ...v,
        expiries: v.expiries.filter((item) => item.id !== expiryId),
      };
    });
    onSaveVehicles(next);
  };

  const handleAddExpirySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addExpiryVehicleId || !docDate) return;
    const newItem: FleetExpiryItem = {
      id: `exp-${Date.now()}`,
      type: docType,
      expiresDate: docDate,
      note: docNote.trim() || undefined,
    };
    const next = vehicles.map((v) =>
      v.id === addExpiryVehicleId ? { ...v, expiries: [newItem, ...v.expiries] } : v
    );
    onSaveVehicles(next);
    setDocNote('');
    setAddExpiryVehicleId(null);
  };

  const handleDeleteVehicle = (vehicleId: string) => {
    if (vehicles.length <= 1) return;
    const next = vehicles.filter((v) => v.id !== vehicleId);
    onSaveVehicles(next);
    if (activeVehicleId === vehicleId && next[0]) {
      onSelectActiveVehicle(next[0].id);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#090B0E] px-4 py-4 sm:px-6 lg:px-8 pb-10">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Flota y Vencimientos
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Control multi-vehículo de ITV, tacógrafo, seguros, tarjetas y perfil aplicado a ruta/portes
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAddVehicleOpen(true)}
            className="min-h-[48px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.8]" />
            <span>Añadir camión</span>
          </button>
        </div>

        {/* Expiry Alert Strip + Freemium vs Pro/Flota Switcher */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-2xl bg-[#131822] border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-white flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-amber-400" />
                Estado documental de flota
              </div>
              <span className="text-xs font-mono-num text-slate-400">
                {vehicles.length} vehículo(s)
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-[#090B0E] border border-red-500/35 p-3">
                <div className="text-xs text-slate-400">Caducados</div>
                <div className="text-2xl font-mono-num font-extrabold text-red-400 mt-0.5">
                  {summary.expired}
                </div>
              </div>
              <div className="rounded-xl bg-[#090B0E] border border-amber-500/35 p-3">
                <div className="text-xs text-slate-400">Vencen &lt; 30 días</div>
                <div className="text-2xl font-mono-num font-extrabold text-amber-300 mt-0.5">
                  {summary.soon}
                </div>
              </div>
            </div>
          </div>

          {/* Freemium vs Pro/Flota Business Model Card */}
          <div className="lg:col-span-7 rounded-2xl bg-[#131822] border border-teal-500/30 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-white">Plan TruckWay · Gratis vs Pro / Flota</div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPlanMode('gratis')}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border ${
                    planMode === 'gratis'
                      ? 'bg-white/15 border-white/35 text-white'
                      : 'bg-[#090B0E] border-white/10 text-slate-400'
                  }`}
                >
                  Comunidad (Gratis)
                </button>
                <button
                  type="button"
                  onClick={() => setPlanMode('pro')}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border ${
                    planMode === 'pro'
                      ? 'bg-teal-500 border-teal-400 text-slate-950'
                      : 'bg-[#090B0E] border-white/10 text-slate-400'
                  }`}
                >
                  Pro / Flota Activo
                </button>
              </div>
            </div>

            {planMode === 'gratis' ? (
              <div className="rounded-xl bg-[#090B0E] border border-white/8 p-3 text-xs text-slate-300 space-y-1">
                <div className="font-bold text-white">Captación y comunidad en ruta (0 €/mes):</div>
                <p>
                  • Mapa nocturno/día con capas, alertas con caducidad, parkings, gasolineras 24h, restaurantes y colas en muelles en vivo.
                </p>
              </div>
            ) : (
              <div className="rounded-xl bg-[#090B0E] border border-teal-500/25 p-3 text-xs text-slate-200 space-y-1">
                <div className="font-bold text-teal-300">
                  Herramientas Pro / Flota habilitadas para autónomos y flotas:
                </div>
                <p>
                  • Calculadora avanzada con horas totales y €/hora neta, Presupuesto PDF, alertas de retorno en vacío, control de vencimientos y gestión multi-vehículo.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Fleet Vehicles Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {vehicles.map((veh) => {
            const isActive = veh.id === activeVehicleId;
            return (
              <article
                key={veh.id}
                className={`rounded-2xl bg-[#131822] border p-4 sm:p-5 space-y-4 ${
                  isActive ? 'border-amber-400 ring-1 ring-amber-400/30' : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-mono-num font-extrabold text-amber-400">
                        {veh.plate}
                      </span>
                      {isActive && (
                        <span className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          En ruta ahora
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-white mt-0.5">{veh.model}</h2>
                    <div className="text-xs text-slate-400 mt-0.5 font-mono-num">
                      {veh.trailerType} · {veh.consumptionPer100} L/100 · {veh.weightTons} t · {veh.heightM.toFixed(2)} m ·{' '}
                      {veh.adr ? 'ADR Sí' : 'Sin ADR'}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onApplyVehicleToRouteAndCalc(veh)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border transition-colors ${
                        isActive
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-[#090B0E] text-amber-300 border-amber-500/40 hover:bg-amber-500/15'
                      }`}
                    >
                      {isActive ? 'Sincronizado' : 'Usar en cabina'}
                    </button>
                    {vehicles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteVehicle(veh.id)}
                        aria-label={`Eliminar ${veh.plate}`}
                        className="min-w-[40px] min-h-[40px] rounded-xl bg-white/6 hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Expiries list */}
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300">
                      Vencimientos y revisiones ({veh.expiries.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAddExpiryVehicleId(veh.id)}
                      className="text-xs font-bold text-teal-300 hover:underline flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Añadir fecha
                    </button>
                  </div>

                  {veh.expiries.map((exp) => {
                    const days = daysUntil(exp.expiresDate);
                    const isExpired = days < 0;
                    const isSoon = days >= 0 && days <= 30;
                    return (
                      <div
                        key={exp.id}
                        className={`rounded-xl bg-[#090B0E] border p-3 flex items-center justify-between gap-2 ${
                          isExpired
                            ? 'border-red-500/50'
                            : isSoon
                              ? 'border-amber-500/45'
                              : 'border-white/8'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-bold">
                            {isExpired ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                            ) : isSoon ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                            <span className="text-white">{exp.type}</span>
                            <span className="font-mono-num text-slate-300">
                              {formatDateES(exp.expiresDate)}
                            </span>
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              isExpired
                                ? 'text-red-400 font-bold'
                                : isSoon
                                  ? 'text-amber-300 font-semibold'
                                  : 'text-emerald-400'
                            }`}
                          >
                            {isExpired
                              ? `Caducado hace ${Math.abs(days)} días`
                              : isSoon
                                ? `Vence en ${days} días`
                                : `Vigente (${days} días restantes)`}
                            {exp.note ? ` · ${exp.note}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleRenewExpiry(veh.id, exp.id)}
                            className="min-h-[34px] px-2.5 rounded-lg bg-white/8 hover:bg-emerald-500/20 text-[11px] font-bold text-slate-200 hover:text-emerald-300"
                          >
                            +1 año
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteExpiry(veh.id, exp.id)}
                            aria-label={`Borrar ${exp.type}`}
                            className="min-w-[34px] min-h-[34px] rounded-lg bg-white/5 hover:bg-red-500/20 text-slate-400 hover:text-red-300 flex items-center justify-center"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Add Vehicle Modal */}
      {isAddVehicleOpen && (
        <div className="fixed inset-0 z-[540] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/15 p-5 pb-7 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                <Truck className="w-5 h-5 text-amber-400" />
                Nuevo camión de flota
              </h2>
              <button
                type="button"
                onClick={() => setIsAddVehicleOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateVehicle} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Matrícula</label>
                  <input
                    type="text"
                    required
                    value={plate}
                    onChange={(e) => setPlate(e.target.value)}
                    placeholder="Ej. 3512 MXB"
                    className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Remolque</label>
                  <select
                    value={trailerType}
                    onChange={(e) => setTrailerType(e.target.value as TrailerType)}
                    className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm font-bold text-white"
                  >
                    <option value="Lona">Lona</option>
                    <option value="Frigo">Frigo</option>
                    <option value="Cisterna">Cisterna</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Tractora y conjunto
                </label>
                <input
                  type="text"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Ej. Scania S500 + Lona"
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">L/100</label>
                  <input
                    type="number"
                    step="0.5"
                    value={consumptionPer100}
                    onChange={(e) => setConsumptionPer100(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Peso (t)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={weightTons}
                    onChange={(e) => setWeightTons(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm font-mono-num font-bold text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">ADR</label>
                  <button
                    type="button"
                    onClick={() => setAdr((v) => !v)}
                    className={`w-full h-11 rounded-xl text-xs font-extrabold border ${
                      adr
                        ? 'bg-red-500/20 border-red-400 text-red-300'
                        : 'bg-[#090B0E] border-white/12 text-slate-300'
                    }`}
                  >
                    {adr ? 'ADR Sí' : 'Sin ADR'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm"
              >
                Guardar vehículo en flota
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Expiry Date Modal */}
      {addExpiryVehicleId && (
        <div className="fixed inset-0 z-[540] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-teal-500/35 p-5 pb-7 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-white">Añadir vencimiento</h2>
              <button
                type="button"
                onClick={() => setAddExpiryVehicleId(null)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddExpirySubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Documento</label>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as ComplianceDocType)}
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm font-bold text-white"
                >
                  {DOC_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Fecha de caducidad
                </label>
                <input
                  type="date"
                  required
                  value={docDate}
                  onChange={(e) => setDocDate(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm font-mono-num font-bold text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nota opcional
                </label>
                <input
                  type="text"
                  value={docNote}
                  onChange={(e) => setDocNote(e.target.value)}
                  placeholder="Ej. Póliza Mapfre o ITV Mercazaragoza"
                  className="w-full h-11 px-3 rounded-xl bg-[#090B0E] border border-white/12 text-sm text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full h-12 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-sm"
              >
                Guardar vencimiento
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
