import React, { useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';

export type ImportTargetType =
  | 'radar'
  | 'trafico'
  | 'obra'
  | 'senal'
  | 'muelle'
  | 'gasoil'
  | 'restaurante';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (
    targetType: ImportTargetType,
    items: Array<Record<string, unknown>>
  ) => Promise<number>;
}

const SAMPLE_JSON = `[
  {
    "tipo": "gasoil",
    "nombre": "Gasolinera Flota A-3 Tarancón",
    "carretera": "A-3 PK 82",
    "precio": 1.429,
    "tarjetas": "Solred, DKV, AS24",
    "lat": 40.0085,
    "lng": -3.0082
  },
  {
    "tipo": "muelle",
    "nombre": "Muelle 4 Plataforma Illescas",
    "poligono": "Plataforma Central Iberum",
    "carretera": "A-42 Salida 35",
    "notas": "Acceso por rotonda sur, sin límite de gálibo",
    "lat": 40.1145,
    "lng": -3.8412
  }
]`;

const SAMPLE_CSV = `tipo,nombre,carretera,precio,tarjetas,notas,lat,lng
radar,Radar móvil A-5 Talavera,A-5 PK 118,,,Sentido Badajoz arcén derecho,39.9612,-4.8315
senal,Puente bajo Aranjuez,M-305 PK 4,,Gálibo 3.65 m,Altura máxima 3.65m evitar con tráiler,40.0325,-3.6012`;

function parseCsvRows(csvText: string): Array<Record<string, unknown>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const headers = lines[0].split(delimiter).map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());

  return lines.slice(1).map((line) => {
    const cols = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    const row: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      row[h] = cols[i] ?? '';
    });
    return row;
  });
}

export default function ImportModal({ isOpen, onClose, onImport }: ImportModalProps) {
  const [targetType, setTargetType] = useState<ImportTargetType>('radar');
  const [rawText, setRawText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
        setError(null);
      }
    };
    reader.readAsText(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Pega un listado JSON o CSV o sube un archivo primero.');
      return;
    }

    let parsedItems: Array<Record<string, unknown>> = [];
    try {
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const json = JSON.parse(trimmed);
        parsedItems = Array.isArray(json) ? json : [json];
      } else {
        parsedItems = parseCsvRows(trimmed);
      }
    } catch {
      setError('El formato JSON o CSV no es válido. Revisa comas, llaves o cabeceras (lat, lng).');
      return;
    }

    const validItems = parsedItems.filter((item) => {
      const lat = Number(item.lat ?? item.latitude ?? item.latitud);
      const lng = Number(item.lng ?? item.lon ?? item.longitude ?? item.longitud);
      return Number.isFinite(lat) && Number.isFinite(lng);
    });

    if (validItems.length === 0) {
      setError('No se encontraron filas con coordenadas válidas (lat y lng).');
      return;
    }

    setSubmitting(true);
    try {
      const count = await onImport(targetType, validItems);
      if (count > 0) {
        setRawText('');
        onClose();
      } else {
        setError('No se pudo importar ningún punto. Revisa las coordenadas.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[520] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/14 p-5 pb-7 shadow-2xl">
        <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto mb-3 sm:hidden" />

        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
              <FileSpreadsheet className="w-4 h-4" />
              Importador de datos reales
            </div>
            <h2 className="text-lg font-bold text-white mt-0.5">
              Importar puntos en JSON o CSV al mapa
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pega listados de radares, muelles, gálibos, gasolineras o restaurantes desde Google Sheets / Excel (con columnas lat, lng).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/6 hover:bg-white/12 flex items-center justify-center text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Capa por defecto (si no viene columna “tipo”)
            </label>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {(
                [
                  { id: 'radar', label: 'Radar' },
                  { id: 'trafico', label: 'Atasco' },
                  { id: 'obra', label: 'Obra' },
                  { id: 'senal', label: 'Señal' },
                  { id: 'muelle', label: 'Muelle' },
                  { id: 'gasoil', label: 'Gasoil' },
                  { id: 'restaurante', label: 'Restaur.' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTargetType(opt.id)}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-bold border transition-colors ${
                    targetType === opt.id
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-[#0B0E14] text-slate-300 border-white/10 hover:bg-[#19202E]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[42px] px-3.5 rounded-xl bg-white/8 hover:bg-white/14 text-xs font-semibold text-slate-100 flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4 text-amber-400" />
              Subir archivo .json / .csv
              <input
                type="file"
                accept=".json,.csv,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setRawText(SAMPLE_JSON);
                setError(null);
              }}
              className="min-h-[42px] px-3 rounded-xl bg-[#0B0E14] border border-white/12 text-xs font-semibold text-amber-300 hover:border-amber-400"
            >
              Cargar ejemplo JSON
            </button>
            <button
              type="button"
              onClick={() => {
                setRawText(SAMPLE_CSV);
                setError(null);
              }}
              className="min-h-[42px] px-3 rounded-xl bg-[#0B0E14] border border-white/12 text-xs font-semibold text-sky-300 hover:border-sky-400"
            >
              Cargar ejemplo CSV
            </button>
          </div>

          <div>
            <textarea
              rows={7}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder='[{"tipo":"radar","nombre":"Radar A-2","carretera":"A-2 PK 45","lat":40.55,"lng":-3.28}]'
              className="w-full p-3.5 rounded-xl bg-[#090B0E] border border-white/14 font-mono-num text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
            />
          </div>

          {error && <p className="text-xs font-semibold text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition-colors disabled:opacity-60"
          >
            {submitting ? 'Importando puntos...' : 'Pintar puntos en el mapa ahora'}
          </button>
        </form>
      </div>
    </div>
  );
}
