import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  ExternalLink,
  Mic,
  MicOff,
  Navigation,
  Radio,
  Send,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LOAD_BOARDS, LOGISTICS_HUBS } from '../data/seedData.ts';
import type { AlertCategory, ChatMessage } from '../types.ts';

interface CopilotTabProps {
  onOpenRouteInMap: (origin: string, destination: string) => void;
  onPublishDictatedAlert: (payload: {
    category: AlertCategory;
    road: string;
    description: string;
    lat: number;
    lng: number;
  }) => Promise<void>;
}

const QUICK_PROMPTS = [
  {
    label: 'Calcular porte (Frigo/Lona)',
    text: 'Calcula este porte con Frigo y 40 t: 540 km cargados + 65 km en vacío, me ofrecen 820 €, peajes 48 €. ¿Tiene carga de vuelta? No.',
  },
  {
    label: 'Buscar carga retorno',
    text: 'Acabo de descargar en Barcelona con un tráiler Lona (24 t útiles) y tengo 9 horas de tacógrafo. No tengo carga de vuelta hacia Madrid. Búscame cargas de retorno compatibles.',
  },
  {
    label: 'Plan ruta Madrid → La Jonquera',
    text: 'Propónme la mejor ruta para camiones de Madrid a La Jonquera con 40 toneladas, pausas 4h30, parkings seguros, gasolineras 24h y restaurantes reales.',
  },
  {
    label: 'Norma 4h30 tacógrafo',
    text: 'Recuérdame rápido las horas máximas de conducción y pausas del tacógrafo según el CE 561/2006.',
  },
  {
    label: 'Dictar reporte de alerta',
    text: 'Quiero reportar un radar móvil en la A-2 km 108 sentido Zaragoza.',
  },
];

const SKILL_LABELS: Record<string, string> = {
  calcular_porte: 'calcular-porte',
  plan_ruta_optima: 'plan-ruta-optima',
  buscar_carga_retorno: 'buscar-carga-retorno',
};

function extractRouteFromText(text: string): { origin: string; destination: string } | undefined {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const normalized = norm(text);

  const matchedHubs: Array<{ name: string; index: number }> = [];
  for (const hub of LOGISTICS_HUBS) {
    const shortName = hub.name.split('(')[0].trim();
    const idx = normalized.indexOf(norm(shortName));
    if (idx !== -1) {
      matchedHubs.push({ name: shortName, index: idx });
    }
  }
  matchedHubs.sort((a, b) => a.index - b.index);
  const unique = matchedHubs.filter(
    (item, i) => i === 0 || item.name !== matchedHubs[i - 1].name
  );
  if (unique.length >= 2) {
    return { origin: unique[0].name, destination: unique[1].name };
  }
  return undefined;
}

function extractAlertFromText(
  text: string
): { category: AlertCategory; road: string; description: string } | undefined {
  const lower = text.toLowerCase();
  let category: AlertCategory | null = null;
  if (lower.includes('radar')) category = 'radar';
  else if (lower.includes('atasco') || lower.includes('retencion') || lower.includes('retención')) category = 'trafico';
  else if (lower.includes('accidente') || lower.includes('choque')) category = 'accidente';
  else if (lower.includes('obra')) category = 'obra';

  if (!category) return undefined;

  const roadMatch = text.match(/\b(AP-\d+|A-\d+|N-\d+|M-\d+|A\d+)\b/i);
  const kmMatch = text.match(/\b(km|pk)\s*(\d+)/i);
  const road = roadMatch
    ? `${roadMatch[1].toUpperCase()}${kmMatch ? ` · PK ${kmMatch[2]}` : ''}`
    : 'Ruta dictada';

  return {
    category,
    road,
    description: text.trim().slice(0, 140),
  };
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<SpeechRecognitionAlternativeLike>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export default function CopilotTab({
  onOpenRouteInMap,
  onPublishDictatedAlert,
}: CopilotTabProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      timestamp: Date.now(),
      content:
        'Soy Copiloto Ruta, el agente de TruckWay. Puedo ejecutar por ti las 3 skills operativas: calcular rentabilidad real y horas (calcular-porte), trazar rutas sin restricciones con parkings, gasolineras 24h y restaurantes reales (plan-ruta-optima), y localizar retornos compatibles si vas en vacío (buscar-carga-retorno).',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [publishedAlerts, setPublishedAlerts] = useState<Record<string, boolean>>({});
  const [isManualOpen, setIsManualOpen] = useState(false);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const supportsSpeech =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  const supportsTts = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const stopSpeaking = () => {
    if (!supportsTts) return;
    window.speechSynthesis.cancel();
    setSpeakingId(null);
  };

  const speakText = (msgId: string, rawText: string) => {
    if (!supportsTts) return;
    window.speechSynthesis.cancel();
    const cleaned = rawText
      .replace(/[*#_`]/g, '')
      .replace(/https?:\/\/\S+/g, 'enlace disponible en pantalla');
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = 'es-ES';
    utter.rate = 1.03;
    utter.onend = () => setSpeakingId((cur) => (cur === msgId ? null : cur));
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(msgId);
    window.speechSynthesis.speak(utter);
  };

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || loading) return;

    setErrorMsg(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
      timestamp: Date.now(),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setLoading(true);

    try {
      const apiHistory = nextMessages
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: apiHistory }),
      });

      const data = (await res.json()) as { reply?: string; toolsUsed?: string[]; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Error al obtener respuesta del copiloto.');
      }

      const detectedRoute = extractRouteFromText(`${clean} ${data.reply}`);
      const detectedAlert = extractAlertFromText(clean);

      const botMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        timestamp: Date.now(),
        toolsUsed: data.toolsUsed,
        detectedRoute,
        detectedAlert,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (autoSpeak) {
        speakText(botMsg.id, botMsg.content);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de conexión con Gemini.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleVoice = () => {
    if (!supportsSpeech) return;
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const Ctor = ((window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as new () => SpeechRecognitionLike;

    const rec = new Ctor();
    rec.lang = 'es-ES';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);

    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };

  const handlePublishAlert = async (msg: ChatMessage) => {
    if (!msg.detectedAlert || publishedAlerts[msg.id]) return;
    await onPublishDictatedAlert({
      ...msg.detectedAlert,
      lat: 40.4168,
      lng: -3.7038,
    });
    setPublishedAlerts((prev) => ({ ...prev, [msg.id]: true }));
  };

  return (
    <div className="h-full flex flex-col lg:flex-row bg-[#090B0E] overflow-hidden">
      {/* Desktop Quick Prompts Sidebar */}
      <aside className="hidden lg:flex lg:w-80 xl:w-96 flex-col border-r border-white/10 bg-[#0D1016] p-5 gap-4 shrink-0 overflow-y-auto">
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
              <Bot className="w-5 h-5" />
              Copiloto Ruta · Agente
            </div>
            <button
              type="button"
              onClick={() => setIsManualOpen(true)}
              className="text-xs font-semibold text-slate-300 hover:text-amber-300 flex items-center gap-1"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Manual
            </button>
          </div>
          <h2 className="text-xl font-extrabold text-white mt-1">Skills del Agente</h2>
          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                autoSpeak
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-[#151B26] border-white/12 text-slate-300'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              {autoSpeak ? 'Lectura en voz alta: ON' : 'Lectura en voz alta: OFF'}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={loading}
              onClick={() => sendMessage(q.text)}
              className="w-full text-left rounded-xl bg-[#151B26] hover:bg-[#1C2433] border border-white/10 p-3.5 transition-colors disabled:opacity-50"
            >
              <div className="text-sm font-bold text-white">{q.label}</div>
              <div className="text-xs text-slate-400 mt-0.5 line-clamp-2">{q.text}</div>
            </button>
          ))}
        </div>
      </aside>

      {/* Main Chat Container */}
      <div className="flex-1 flex flex-col h-full min-h-0 max-w-4xl mx-auto w-full">
        {/* Mobile Quick Prompts + Cab Voice Strip */}
        <div className="lg:hidden px-3 py-2.5 border-b border-white/10 bg-[#0D1016] flex items-center gap-2 overflow-x-auto shrink-0">
          {supportsTts && (
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                autoSpeak
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-[#161C27] border-white/12 text-slate-300'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {autoSpeak ? 'Voz ON' : 'Voz'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsManualOpen(true)}
            className="min-h-[40px] px-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-300 whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Manual
          </button>
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={loading}
              onClick={() => sendMessage(q.text)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#161C27] border border-white/12 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 active:scale-[0.98]"
            >
              {q.label}
            </button>
          ))}
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-[#141A24] border border-white/10 text-slate-100'
                  }`}
                >
                  {msg.content}
                </div>

                {!isUser && (
                  <div className="mt-1 px-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                    {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                      <span>
                        Skills ejecutadas: {msg.toolsUsed.map((t) => SKILL_LABELS[t] || t).join(' · ')}
                      </span>
                    )}
                    {supportsTts && (
                      <button
                        type="button"
                        onClick={() =>
                          speakingId === msg.id ? stopSpeaking() : speakText(msg.id, msg.content)
                        }
                        className="text-emerald-400 hover:underline font-semibold inline-flex items-center gap-1"
                      >
                        {speakingId === msg.id ? (
                          <>
                            <VolumeX className="w-3.5 h-3.5" />
                            Detener voz
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            Escuchar
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Inline contextual actions for route proposals, return load boards, or dictated reports */}
                {!isUser &&
                  (msg.detectedRoute ||
                    msg.detectedAlert ||
                    msg.toolsUsed?.includes('buscar_carga_retorno') ||
                    msg.content.includes('mejor ruta para camiones')) && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {msg.content.includes('mejor ruta para camiones') && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() =>
                            sendMessage(
                              'Sí, propónme la mejor ruta paso a paso para camiones hasta el destino.'
                            )
                          }
                          className="min-h-[42px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          Sí, mostrar plan paso a paso
                        </button>
                      )}
                      {msg.detectedRoute && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenRouteInMap(
                              msg.detectedRoute!.origin,
                              msg.detectedRoute!.destination
                            )
                          }
                          className="min-h-[42px] px-3.5 rounded-xl bg-amber-500/18 hover:bg-amber-500/28 border border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-1.5"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          Abrir mapa {msg.detectedRoute.origin} → {msg.detectedRoute.destination}
                        </button>
                      )}
                      {msg.toolsUsed?.includes('buscar_carga_retorno') &&
                        LOAD_BOARDS.map((board) => (
                          <a
                            key={board.name}
                            href={board.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[40px] px-3 rounded-xl bg-[#151B26] hover:bg-[#1E2738] border border-white/14 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <span>{board.name}</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ))}
                      {msg.detectedAlert && (
                        <button
                          type="button"
                          disabled={Boolean(publishedAlerts[msg.id])}
                          onClick={() => handlePublishAlert(msg)}
                          className="min-h-[42px] px-3.5 rounded-xl bg-red-500/18 hover:bg-red-500/28 border border-red-500/40 text-red-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <Radio className="w-3.5 h-3.5" />
                          {publishedAlerts[msg.id]
                            ? `Alerta publicada (${msg.detectedAlert.road})`
                            : `Publicar alerta (${msg.detectedAlert.road})`}
                        </button>
                      )}
                    </div>
                  )}
              </div>
            );
          })}

          {loading && (
            <div className="flex items-start">
              <div className="rounded-2xl bg-[#141A24] border border-white/10 px-4 py-3 text-sm text-slate-300">
                Consultando al copiloto...
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-sm text-red-300">
              {errorMsg}
            </div>
          )}

          <div ref={listEndRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="p-3 sm:p-4 border-t border-white/10 bg-[#0D1016] flex items-center gap-2 shrink-0"
        >
          {supportsSpeech && (
            <button
              type="button"
              onClick={handleToggleVoice}
              aria-label={isListening ? 'Detener dictado' : 'Dictar por voz'}
              className={`min-w-[48px] h-12 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                isListening
                  ? 'bg-red-500 text-white border-red-400'
                  : 'bg-[#161C27] text-slate-300 border-white/12 hover:text-amber-400'
              }`}
            >
              {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          )}

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={isListening ? 'Escuchando dictado...' : 'Pregunta sobre tacógrafo, porte o ruta...'}
            className="flex-1 h-12 px-4 rounded-xl bg-[#161C27] border border-white/12 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
          />

          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Enviar consulta"
            className="min-w-[52px] h-12 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <Send className="w-5 h-5" />
          </button>
        </form>
      </div>

      {/* Agent Manual & Active Memory Modal */}
      {isManualOpen && (
        <div className="fixed inset-0 z-[530] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-xl max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#131822] border border-white/14 p-5 pb-7 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-amber-400">Manual Completo del Agente</div>
                <h3 className="text-lg font-extrabold text-white mt-0.5">
                  Copiloto Ruta · Memoria y Skills Activas
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsManualOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-white/8 hover:bg-white/14 flex items-center justify-center text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5 space-y-1.5">
                <div className="font-bold text-white">Reglas de Memoria Activas</div>
                <p>• Pregunta obligatoria de ruta óptima al final de cada cálculo de porte.</p>
                <p>• Datos reales en todos los recorridos: parkings, gasolineras 24h y restaurantes verificados en Google Maps.</p>
                <p>• Tiempo total trabajado (60/72 km/h + pausa 45m si &gt;4h30 + 1h15m carga/descarga) y rentabilidad neta €/hora.</p>
                <p>• Activación automática de retorno en vacío si no hay carga de vuelta.</p>
              </div>

              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5 space-y-1.5">
                <div className="font-bold text-amber-300">1. Skill: calcular-porte</div>
                <p>Calcula gasoil (incl. Frigo +3,5 L/h), coste fijo (0,55 €/km base), margen neto, €/km real, horas trabajadas, €/h neta y mensaje listo para WhatsApp.</p>
              </div>

              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5 space-y-1.5">
                <div className="font-bold text-sky-300">2. Skill: plan-ruta-optima</div>
                <p>Corredor sin restricciones de gálibo/peso/ADR, pausa obligatoria de 4h30 y paradas reales verificadas en Google Maps + alertas TruckWay.</p>
              </div>

              <div className="rounded-xl bg-[#090B0E] border border-white/10 p-3.5 space-y-1.5">
                <div className="font-bold text-emerald-300">3. Skill: buscar-carga-retorno</div>
                <p>Alerta de coste de retorno en vacío, filtro por remolque (Lona/Frigo/Cisterna), peso, desvío &lt;25 km y horas de tacógrafo, más acceso en 1 clic a Wtransnet, Teleroute, Timocom, Webtrans y Trans.eu.</p>
              </div>

              <a
                href="/assets/aistudio/copiloto_ruta_manual_completo_del_agente_actualizado_9c2ec3c9.md"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] w-full rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-white font-bold text-xs flex items-center justify-center gap-2"
              >
                <span>Ver documento fuente completo del manual (.md)</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
