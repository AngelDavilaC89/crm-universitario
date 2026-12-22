'use client';

import { useState, useMemo, useTransition } from 'react';
import Link from 'next/link';
import {
  Bot,
  Sparkles,
  Power,
  Clock,
  Save,
  CheckCircle2,
  AlertCircle,
  Send,
  RotateCcw,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Tag,
  GraduationCap,
  FileText,
  MapPin,
  SlidersHorizontal,
  ExternalLink,
  UserCheck,
  Building2,
  Mail,
  Lock,
  ClipboardCheck,
  Check,
  X,
  PlusCircle,
} from 'lucide-react';
import type {
  BotConfigRecord,
  BotConversacionRecord,
  BotEditableField,
  BotHorarioMode,
  BotSolicitudRecord,
  BotTurn,
} from '@/lib/google-sheets';
import type { BotExtractedLeadData } from '@/lib/bot-brain';
import {
  resolveBotSolicitudAction,
  saveBotConfigAction,
  simulateBotChatAction,
  submitBotSolicitudAction,
  toggleConversacionEstadoAction,
} from '@/app/actions/botActions';

interface Props {
  initialConfigs: BotConfigRecord[];
  initialConversaciones: BotConversacionRecord[];
  initialSolicitudes: BotSolicitudRecord[];
  campusOptions: string[];
  carrerasCount: number;
  userRole: string;
  userCampus: string;
  geminiConfigured: boolean;
  whatsappConfigured: boolean;
  emailConfigured: boolean;
}

const FIELD_OPTIONS: Array<{ value: BotEditableField; label: string }> = [
  { value: 'promocionesVigentes', label: 'Promociones y Becas Vigentes' },
  { value: 'ofertaAcademica', label: 'Oferta Académica, Modalidades e Inicios' },
  { value: 'requisitosCostos', label: 'Requisitos, Costos y Proceso de Inscripción' },
  { value: 'ubicacionHorarios', label: 'Ubicación, Horarios y Contacto de Campus' },
  { value: 'mensajeBienvenida', label: 'Mensaje de Bienvenida' },
  { value: 'instruccionesExtra', label: 'Reglas e Instrucciones Extra para la IA' },
];

const EMPTY_EXTRACTED = (campus: string): BotExtractedLeadData => ({
  nombre: '',
  carrera: '',
  modalidad: '',
  turno: '',
  correo: '',
  campus,
});

function isMerida(campus: string): boolean {
  return String(campus || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .includes('merida');
}

function buildDefaultDraft(campus: string, globalCfg?: BotConfigRecord): BotConfigRecord {
  if (campus === 'GLOBAL' && globalCfg) return { ...globalCfg };
  return {
    campus,
    botActivo: globalCfg ? globalCfg.botActivo : true,
    modoHorario: globalCfg?.modoHorario || 'Siempre',
    horarioInicio: globalCfg?.horarioInicio || '19:00',
    horarioFin: globalCfg?.horarioFin || '08:00',
    nombreAsistente: globalCfg?.nombreAsistente || 'Asistente Virtual UIN',
    mensajeBienvenida: '',
    promocionesVigentes: '',
    ofertaAcademica: '',
    requisitosCostos: '',
    ubicacionHorarios: '',
    instruccionesExtra: '',
    ultimaActualizacion: '',
    actualizadoPor: '',
  };
}

export function AsistenteIAWorkspace({
  initialConfigs,
  initialConversaciones,
  initialSolicitudes,
  campusOptions,
  carrerasCount,
  userRole,
  userCampus,
  geminiConfigured,
  whatsappConfigured,
  emailConfigured,
}: Props) {
  const isAdmin =
    userRole.trim().toLowerCase() === 'marketing' ||
    userRole.trim().toLowerCase() === 'dirección' ||
    userRole.trim().toLowerCase() === 'direccion';

  const userIsMerida = isMerida(userCampus);

  const selectableCampuses = useMemo(() => {
    if (isAdmin) {
      return Array.from(new Set(['GLOBAL', 'MD-Mérida', ...campusOptions]));
    }
    return userCampus ? [userCampus] : ['MD-Mérida'];
  }, [isAdmin, campusOptions, userCampus]);

  const [configs, setConfigs] = useState<BotConfigRecord[]>(initialConfigs);
  const [conversaciones, setConversaciones] = useState<BotConversacionRecord[]>(initialConversaciones);
  const [solicitudes, setSolicitudes] = useState<BotSolicitudRecord[]>(initialSolicitudes);
  const [selectedCampus, setSelectedCampus] = useState<string>(
    isAdmin ? 'MD-Mérida' : (selectableCampuses[0] || 'MD-Mérida')
  );
  const [activeTab, setActiveTab] = useState<'config' | 'solicitudes' | 'simulador' | 'conversaciones'>('config');

  // Regla exacta de edición:
  // - Marketing (Admin): puede editar GLOBAL y todos los campus (incluido MD-Mérida).
  // - Mérida: el asesor/campus de MD-Mérida edita directamente MD-Mérida.
  // - Resto de campus: solo lectura + flujo de solicitud de aprobación a Marketing.
  const canEditSelected = useMemo(() => {
    if (isAdmin) return true;
    if (selectedCampus.toUpperCase() === 'GLOBAL') return false;
    return userIsMerida && selectedCampus.toLowerCase() === userCampus.trim().toLowerCase();
  }, [isAdmin, selectedCampus, userIsMerida, userCampus]);

  const globalCfg = useMemo(
    () => configs.find(c => c.campus.toUpperCase() === 'GLOBAL'),
    [configs]
  );

  const getConfigFor = (campus: string): BotConfigRecord => {
    const found = configs.find(c => c.campus.toLowerCase() === campus.toLowerCase());
    return found ? { ...found } : buildDefaultDraft(campus, globalCfg);
  };

  const [draft, setDraft] = useState<BotConfigRecord>(() => getConfigFor(selectedCampus));
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSaving, startSaving] = useTransition();

  // Estado del formulario de Solicitud de Aprobación
  const [solCampo, setSolCampo] = useState<BotEditableField>('promocionesVigentes');
  const [solModo, setSolModo] = useState<'agregar' | 'reemplazar'>('agregar');
  const [solTexto, setSolTexto] = useState('');
  const [solMotivo, setSolMotivo] = useState('');
  const [solFeedback, setSolFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isSubmittingSol, startSubmitSol] = useTransition();

  // Estado de resolución por Marketing
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveFeedback, setResolveFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Estado del simulador
  const [simMessages, setSimMessages] = useState<BotTurn[]>([]);
  const [simInput, setSimInput] = useState('');
  const [simExtracted, setSimExtracted] = useState<BotExtractedLeadData>(() =>
    EMPTY_EXTRACTED(selectedCampus === 'GLOBAL' ? 'GLOBAL (General UIN)' : selectedCampus)
  );
  const [simReady, setSimReady] = useState(false);
  const [simModel, setSimModel] = useState<string>('');
  const [simLoading, setSimLoading] = useState(false);
  const [expandedConvId, setExpandedConvId] = useState<string | null>(null);
  const [togglingConvId, setTogglingConvId] = useState<string | null>(null);

  const pendingSolicitudesCount = useMemo(
    () => solicitudes.filter(s => s.estatus === 'Pendiente').length,
    [solicitudes]
  );

  const handleSelectCampus = (campus: string) => {
    setSelectedCampus(campus);
    setDraft(getConfigFor(campus));
    setSaveMessage(null);
    setSimMessages([]);
    setSimExtracted(EMPTY_EXTRACTED(campus === 'GLOBAL' ? 'GLOBAL (General UIN)' : campus));
    setSimReady(false);
  };

  const handleSave = () => {
    if (!canEditSelected) return;
    setSaveMessage(null);
    startSaving(async () => {
      const res = await saveBotConfigAction({
        campus: draft.campus,
        botActivo: draft.botActivo,
        modoHorario: draft.modoHorario,
        horarioInicio: draft.horarioInicio,
        horarioFin: draft.horarioFin,
        nombreAsistente: draft.nombreAsistente,
        mensajeBienvenida: draft.mensajeBienvenida,
        promocionesVigentes: draft.promocionesVigentes,
        ofertaAcademica: draft.ofertaAcademica,
        requisitosCostos: draft.requisitosCostos,
        ubicacionHorarios: draft.ubicacionHorarios,
        instruccionesExtra: draft.instruccionesExtra,
      });

      if (res.success) {
        const nowStr = new Date().toLocaleString('es-MX');
        const updatedRecord: BotConfigRecord = {
          ...draft,
          ultimaActualizacion: nowStr,
          actualizadoPor: 'Tú (recién guardado)',
        };
        setConfigs(prev => {
          const exists = prev.some(c => c.campus.toLowerCase() === draft.campus.toLowerCase());
          if (exists) {
            return prev.map(c =>
              c.campus.toLowerCase() === draft.campus.toLowerCase() ? updatedRecord : c
            );
          }
          return [...prev, updatedRecord];
        });
        setDraft(updatedRecord);
        setSaveMessage({
          type: 'ok',
          text: `¡Guardado! La IA ya está usando esta información actualizada para ${draft.campus}.`,
        });
      } else {
        setSaveMessage({
          type: 'err',
          text: res.error || 'Ocurrió un error al guardar.',
        });
      }
    });
  };

  const handleQuickToggle = () => {
    if (!canEditSelected) return;
    const nextActivo = !draft.botActivo;
    const nextModo: BotHorarioMode = nextActivo
      ? (draft.modoHorario === 'Apagado' ? 'Siempre' : draft.modoHorario)
      : 'Apagado';
    setDraft(prev => ({
      ...prev,
      botActivo: nextActivo,
      modoHorario: nextModo,
    }));
    setSaveMessage(null);
  };

  const handleSubmitSolicitud = (e: React.FormEvent) => {
    e.preventDefault();
    setSolFeedback(null);
    const campusDestino = isAdmin
      ? (selectedCampus === 'GLOBAL' ? 'MD-Mérida' : selectedCampus)
      : userCampus;

    startSubmitSol(async () => {
      const res = await submitBotSolicitudAction({
        campus: campusDestino,
        campo: solCampo,
        modoAplicacion: solModo,
        textoPropuesto: solTexto,
        motivo: solMotivo,
      });

      if (res.success && res.solicitud) {
        setSolicitudes(prev => [res.solicitud!, ...prev]);
        setSolTexto('');
        setSolMotivo('');
        setSolFeedback({
          type: 'ok',
          text: `Solicitud ${res.solicitud.idSolicitud} enviada a Marketing. ${res.emailNote || ''}`,
        });
      } else {
        setSolFeedback({
          type: 'err',
          text: res.error || 'No se pudo enviar la solicitud.',
        });
      }
    });
  };

  const handleResolveSolicitud = async (
    idSolicitud: string,
    decision: 'Aprobada' | 'Rechazada'
  ) => {
    setResolvingId(idSolicitud);
    setResolveFeedback(null);
    const res = await resolveBotSolicitudAction({
      idSolicitud,
      decision,
      comentarioRevision: reviewComments[idSolicitud] || '',
    });

    if (res.success && res.solicitud) {
      setSolicitudes(prev =>
        prev.map(s => (s.idSolicitud === idSolicitud ? res.solicitud! : s))
      );
      if (res.configs) {
        setConfigs(res.configs);
        const refreshedSelected = res.configs.find(
          c => c.campus.toLowerCase() === selectedCampus.toLowerCase()
        );
        if (refreshedSelected) setDraft(refreshedSelected);
      }
      setResolveFeedback({
        type: 'ok',
        text:
          decision === 'Aprobada'
            ? `Solicitud ${idSolicitud} APROBADA y publicada automáticamente en el Asistente IA de ${res.solicitud.campus}.`
            : `Solicitud ${idSolicitud} rechazada.`,
      });
    } else {
      setResolveFeedback({
        type: 'err',
        text: res.error || 'No se pudo procesar la solicitud.',
      });
    }
    setResolvingId(null);
  };

  const buildCombinedDraftForSim = (): BotConfigRecord => {
    if (draft.campus.toUpperCase() === 'GLOBAL' || !globalCfg) return draft;
    const combine = (cVal: string, gVal: string) => {
      const c = cVal.trim();
      const g = gVal.trim();
      if (c && g && c !== g) return `${c}\n\n[Información General UIN]:\n${g}`;
      return c || g;
    };
    return {
      ...draft,
      nombreAsistente: draft.nombreAsistente || globalCfg.nombreAsistente,
      mensajeBienvenida: draft.mensajeBienvenida || globalCfg.mensajeBienvenida,
      promocionesVigentes: combine(draft.promocionesVigentes, globalCfg.promocionesVigentes),
      ofertaAcademica: combine(draft.ofertaAcademica, globalCfg.ofertaAcademica),
      requisitosCostos: combine(draft.requisitosCostos, globalCfg.requisitosCostos),
      ubicacionHorarios: combine(draft.ubicacionHorarios, globalCfg.ubicacionHorarios),
      instruccionesExtra: combine(draft.instruccionesExtra, globalCfg.instruccionesExtra),
    };
  };

  const handleSendSim = async (customText?: string) => {
    const text = (customText ?? simInput).trim();
    if (!text || simLoading) return;
    setSimInput('');
    setSimLoading(true);

    const nowTime = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    const nextHistory: BotTurn[] = [...simMessages, { role: 'user', text, at: nowTime }];
    setSimMessages(nextHistory);

    const res = await simulateBotChatAction({
      campus: selectedCampus,
      userMessage: text,
      history: simMessages,
      currentExtracted: simExtracted,
      draftConfig: buildCombinedDraftForSim(),
    });

    if (res.success && res.result) {
      const replyTime = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
      setSimMessages(prev => [
        ...prev,
        { role: 'assistant', text: res.result!.reply, at: replyTime },
      ]);
      setSimExtracted(res.result.extracted);
      setSimReady(res.result.readyToCreateLead);
      setSimModel(
        res.result.usedFallback
          ? `Modo Respaldo (${res.result.diagnostic || 'Gemini no disponible'})`
          : (res.result.modelUsed || 'Gemini IA')
      );
    } else {
      setSimMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          text: `Error en simulador: ${res.error || 'intenta de nuevo'}`,
          at: nowTime,
        },
      ]);
    }
    setSimLoading(false);
  };

  const handleToggleConvPause = async (conv: BotConversacionRecord) => {
    setTogglingConvId(conv.idConversacion);
    const nextState = conv.estado === 'Pausada' ? (conv.idLeadCrm ? 'Lead Registrado' : 'Activa') : 'Pausada';
    const res = await toggleConversacionEstadoAction(conv.idConversacion, nextState);
    if (res.success) {
      setConversaciones(prev =>
        prev.map(c => (c.idConversacion === conv.idConversacion ? { ...c, estado: nextState } : c))
      );
    }
    setTogglingConvId(null);
  };

  // Para usuarios de campus (solo lectura), mostrar el valor efectivo si su campo está vacío pero GLOBAL tiene texto
  const displayValue = (field: BotEditableField) => {
    const val = draft[field];
    if (canEditSelected) return val;
    if (val && val.trim()) return val;
    return globalCfg?.[field] || '';
  };

  return (
    <div className="space-y-6">
      {/* Encabezado + Estado de integraciones */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2.5 rounded-xl bg-emerald-600 text-white shadow-sm">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Asistente IA &amp; WhatsApp Bot</h1>
            <p className="text-sm text-slate-500">
              {isAdmin
                ? 'Administra promociones, becas y el control del asistente para todos los campus.'
                : userIsMerida
                ? 'Gestiona directamente las promociones, horarios y encendido del asistente de MD-Mérida.'
                : `Consulta la información vigente del asistente de ${userCampus} y solicita nuevas promociones a Marketing.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              geminiConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {geminiConfigured ? 'Gemini IA: Activa' : 'Gemini IA: Pendiente'}
          </div>
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              whatsappConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            {whatsappConfigured ? 'WhatsApp: Conectado' : 'WhatsApp: Pendiente'}
          </div>
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              emailConfigured
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            {emailConfigured ? 'Correo: Activo' : 'Correo: Pendiente'}
          </div>
        </div>
      </div>

      {/* Tabs de navegación + Selector de campus (solo visible a Marketing) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              activeTab === 'config'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {canEditSelected ? 'Base de Conocimiento & Control' : 'Info Vigente de mi Campus'}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('solicitudes')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              activeTab === 'solicitudes'
                ? 'bg-orange-600 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            {isAdmin ? 'Aprobaciones' : 'Solicitar Promo'}
            {pendingSolicitudesCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                  activeTab === 'solicitudes'
                    ? 'bg-white text-orange-700'
                    : 'bg-orange-600 text-white'
                }`}
              >
                {pendingSolicitudesCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('simulador')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              activeTab === 'simulador'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            Probar Bot
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('conversaciones')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
              activeTab === 'conversaciones'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            Conversaciones ({conversaciones.length})
          </button>
        </div>

        {/* Selector de Campus: solo Marketing elige entre campus; usuarios de campus solo ven su campus fijo */}
        {isAdmin ? (
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-500" />
            <span className="text-xs font-semibold text-slate-500 uppercase">Campus:</span>
            <select
              value={selectedCampus}
              onChange={e => handleSelectCampus(e.target.value)}
              className="bg-white border border-slate-300 text-slate-900 text-sm font-semibold rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {selectableCampuses.map(c => (
                <option key={c} value={c}>
                  {c === 'GLOBAL' ? '🌐 GLOBAL (Base general UIN)' : `📍 ${c}`}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800">
            <Building2 className="w-4 h-4 text-blue-600" />
            <span>{selectedCampus}</span>
            {userIsMerida ? (
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px]">
                Edición directa
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px]">
                Solo lectura
              </span>
            )}
          </div>
        )}
      </div>

      {/* ==================== TAB 1: CONFIGURACIÓN Y CONOCIMIENTO ==================== */}
      {activeTab === 'config' && (
        <div className="space-y-5">
          {/* Banner explicativo para asesores de otros campus (solo lectura + acceso rápido a solicitar promo) */}
          {!canEditSelected && (
            <div className="bg-orange-50 border border-orange-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-orange-950">
                    La administración de Marketing gestiona la base oficial de {selectedCampus}
                  </p>
                  <p className="text-xs text-orange-800 mt-0.5">
                    Aquí puedes consultar qué promociones y horarios responde actualmente el bot. ¿Necesitas agregar o cambiar una promoción? Envía una solicitud y Marketing recibirá un correo para aprobarla.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('solicitudes')}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700 shrink-0 shadow-sm cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                Solicitar nueva promoción
              </button>
            </div>
          )}

          {/* Tarjeta principal ON/OFF + Horario */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-4">
              <button
                type="button"
                disabled={!canEditSelected}
                onClick={handleQuickToggle}
                className={`relative inline-flex h-12 w-24 shrink-0 items-center rounded-full transition-colors focus:outline-none ${
                  canEditSelected ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
                } ${draft.botActivo ? 'bg-emerald-500' : 'bg-slate-300'}`}
                aria-label="Activar o desactivar Bot"
              >
                <span
                  className={`inline-flex h-10 w-10 transform items-center justify-center rounded-full bg-white shadow-md transition-transform ${
                    draft.botActivo ? 'translate-x-12 text-emerald-600' : 'translate-x-1 text-slate-500'
                  }`}
                >
                  <Power className="w-5 h-5" />
                </span>
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900">
                    {draft.botActivo ? 'Asistente IA ENCENDIDO' : 'Asistente IA APAGADO'}
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                      draft.botActivo
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {selectedCampus === 'GLOBAL' ? 'Configuración Global' : selectedCampus}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {draft.botActivo
                    ? 'El bot responderá automáticamente y creará leads en el CRM con las promociones vigentes.'
                    : 'El bot está pausado y no enviará respuestas automáticas hasta volverlo a encender.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
              <Clock className="w-4 h-4 text-slate-500 shrink-0" />
              <div className="flex flex-wrap items-center gap-2">
                <select
                  disabled={!canEditSelected}
                  value={draft.modoHorario}
                  onChange={e => {
                    const mode = e.target.value as BotHorarioMode;
                    setDraft(prev => ({
                      ...prev,
                      modoHorario: mode,
                      botActivo: mode !== 'Apagado',
                    }));
                  }}
                  className="bg-white border border-slate-300 text-slate-900 text-xs font-semibold rounded-lg px-2.5 py-1.5 disabled:bg-slate-100 disabled:text-slate-600"
                >
                  <option value="Siempre">Activo 24/7 (siempre)</option>
                  <option value="Fuera de horario">Solo fuera de horario</option>
                  <option value="Apagado">Apagado</option>
                </select>

                {draft.modoHorario === 'Fuera de horario' && (
                  <div className="flex items-center gap-1.5 text-xs text-slate-700">
                    <span>de</span>
                    <input
                      type="time"
                      disabled={!canEditSelected}
                      value={draft.horarioInicio}
                      onChange={e => setDraft(prev => ({ ...prev, horarioInicio: e.target.value }))}
                      className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-900 disabled:bg-slate-100"
                    />
                    <span>a</span>
                    <input
                      type="time"
                      disabled={!canEditSelected}
                      value={draft.horarioFin}
                      onChange={e => setDraft(prev => ({ ...prev, horarioFin: e.target.value }))}
                      className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-medium text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {selectedCampus !== 'GLOBAL' && isAdmin && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 text-xs text-blue-800 flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0 text-blue-600" />
              <span>
                <strong>Visibilidad por campus:</strong> Lo que guardes aquí solo es visible para{' '}
                <strong>{selectedCampus}</strong> (y para Marketing). Además se combina automáticamente con la base{' '}
                <strong>GLOBAL</strong> y tus <strong>{carrerasCount} carreras activas</strong> del CRM.
              </span>
            </div>
          )}

          {/* Grid de bloques de información dinámica */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Promociones y Becas Vigentes */}
            <div className="bg-white rounded-2xl border-2 border-orange-200 p-5 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Tag className="w-4 h-4 text-orange-500" />
                  Promociones y Becas Vigentes
                </label>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                  Dinámico
                </span>
              </div>
              <textarea
                rows={5}
                readOnly={!canEditSelected}
                value={displayValue('promocionesVigentes')}
                onChange={e => setDraft(prev => ({ ...prev, promocionesVigentes: e.target.value }))}
                placeholder="Ej. Beca del 55% durante toda la carrera, inscripción gratis en enero, sin examen de admisión..."
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-400 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
            </div>

            {/* Oferta Académica y Modalidades */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <GraduationCap className="w-4 h-4 text-blue-600" />
                  Oferta Académica, Modalidades e Inicios
                </label>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  + {carrerasCount} carreras del CRM
                </span>
              </div>
              <textarea
                rows={5}
                readOnly={!canEditSelected}
                value={displayValue('ofertaAcademica')}
                onChange={e => setDraft(prev => ({ ...prev, ofertaAcademica: e.target.value }))}
                placeholder="Ej. Licenciaturas cuatrimestrales (3 años): Escolarizada L-V 8am-1pm, Ejecutiva Nocturna Mar-Jue 5pm-8pm, Sabatina 8am-3pm, Virtual vespertino."
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
            </div>

            {/* Requisitos y Costos */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2.5">
              <label className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FileText className="w-4 h-4 text-indigo-600" />
                Requisitos, Costos y Proceso de Inscripción
              </label>
              <textarea
                rows={4}
                readOnly={!canEditSelected}
                value={displayValue('requisitosCostos')}
                onChange={e => setDraft(prev => ({ ...prev, requisitosCostos: e.target.value }))}
                placeholder="Ej. Acta de nacimiento, CURP, Certificado de bachillerato. Sin pago de anualidad ni exámenes ordinarios."
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
            </div>

            {/* Ubicación y Horarios */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2.5">
              <label className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <MapPin className="w-4 h-4 text-emerald-600" />
                Ubicación, Horarios y Contacto de Campus
              </label>
              <textarea
                rows={4}
                readOnly={!canEditSelected}
                value={displayValue('ubicacionHorarios')}
                onChange={e => setDraft(prev => ({ ...prev, ubicacionHorarios: e.target.value }))}
                placeholder="Ej. Dirección del campus, horario de atención presencial y teléfono de admisiones."
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
            </div>

            {/* Bienvenida e Identidad */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
              <label className="text-sm font-bold text-slate-900 block">
                Nombre del Asistente y Mensaje de Bienvenida
              </label>
              <input
                type="text"
                readOnly={!canEditSelected}
                value={draft.nombreAsistente}
                onChange={e => setDraft(prev => ({ ...prev, nombreAsistente: e.target.value }))}
                placeholder="Asistente Virtual UIN"
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
              <textarea
                rows={3}
                readOnly={!canEditSelected}
                value={displayValue('mensajeBienvenida')}
                onChange={e => setDraft(prev => ({ ...prev, mensajeBienvenida: e.target.value }))}
                placeholder="¡Hola! 👋 Soy el Asistente Virtual de la UIN..."
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
            </div>

            {/* Reglas extra para la IA */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-2.5">
              <label className="text-sm font-bold text-slate-900 block">
                Reglas de Tono e Instrucciones Extra para la IA
              </label>
              <textarea
                rows={5}
                readOnly={!canEditSelected}
                value={displayValue('instruccionesExtra')}
                onChange={e => setDraft(prev => ({ ...prev, instruccionesExtra: e.target.value }))}
                placeholder="Ej. Nunca dar precios exactos sin verificar beca. Siempre pedir nombre completo, carrera y modalidad."
                className={`w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                  canEditSelected ? 'bg-white' : 'bg-slate-50 cursor-default'
                }`}
              />
            </div>
          </div>

          {/* Barra inferior de guardado o solicitud */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-slate-500">
              {draft.ultimaActualizacion ? (
                <span>
                  Última actualización: <strong>{draft.ultimaActualizacion}</strong>{' '}
                  {draft.actualizadoPor ? `por ${draft.actualizadoPor}` : ''}
                </span>
              ) : (
                <span>Sin personalización guardada aún para {selectedCampus} (usando base GLOBAL).</span>
              )}
              {saveMessage && (
                <div
                  className={`mt-1.5 inline-flex items-center gap-1.5 font-semibold ${
                    saveMessage.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {saveMessage.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertCircle className="w-4 h-4" />
                  )}
                  <span>{saveMessage.text}</span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveTab('simulador')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Probar en Simulador
              </button>

              {canEditSelected ? (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 shadow-sm transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('solicitudes')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-orange-600 text-white hover:bg-orange-700 shadow-sm transition-colors cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  Solicitar cambio a Marketing
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: SOLICITUDES Y APROBACIONES ==================== */}
      {activeTab === 'solicitudes' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Columna izquierda: formulario para enviar solicitud (visible para asesores y también para Marketing si quiere probar) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <PlusCircle className="w-4 h-4 text-orange-600" />
                Proponer Promoción o Cambio
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Tu propuesta se registrará en el CRM y enviará un correo automático al equipo administrador de <strong>Marketing</strong> para su aprobación.
              </p>
            </div>

            <form onSubmit={handleSubmitSolicitud} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Campus</label>
                <input
                  type="text"
                  readOnly
                  value={isAdmin ? (selectedCampus === 'GLOBAL' ? 'MD-Mérida' : selectedCampus) : userCampus}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Sección a actualizar</label>
                <select
                  value={solCampo}
                  onChange={e => setSolCampo(e.target.value as BotEditableField)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-500"
                >
                  {FIELD_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Cómo aplicarlo al aprobarse</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSolModo('agregar')}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      solModo === 'agregar'
                        ? 'bg-orange-50 border-orange-400 text-orange-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    + Agregar a lo actual
                  </button>
                  <button
                    type="button"
                    onClick={() => setSolModo('reemplazar')}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      solModo === 'reemplazar'
                        ? 'bg-orange-50 border-orange-400 text-orange-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Reemplazar todo
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Texto de la promoción o actualización *
                </label>
                <textarea
                  rows={4}
                  required
                  value={solTexto}
                  onChange={e => setSolTexto(e.target.value)}
                  placeholder="Ej. Promoción especial del 20 al 31 de diciembre: 60% de beca en inscripción para Licenciaturas Ejecutivas..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Vigencia / Motivo para Marketing (opcional)
                </label>
                <input
                  type="text"
                  value={solMotivo}
                  onChange={e => setSolMotivo(e.target.value)}
                  placeholder="Ej. Vigente hasta el 15 de enero, autorizado por coordinación"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
              </div>

              {solFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 ${
                    solFeedback.type === 'ok'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  {solFeedback.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{solFeedback.text}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmittingSol || !solTexto.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-bold hover:bg-orange-700 disabled:opacity-50 shadow-sm cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                {isSubmittingSol ? 'Enviando solicitud...' : 'Enviar solicitud a Marketing'}
              </button>
            </form>
          </div>

          {/* Columna derecha: bandeja de solicitudes (aprobación 1-clic para Marketing o seguimiento para asesores) */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {isAdmin ? 'Bandeja de Aprobaciones (Marketing)' : `Historial de Solicitudes (${userCampus})`}
                </h2>
                <p className="text-xs text-slate-500">
                  {isAdmin
                    ? 'Al hacer clic en "Aprobar y Publicar", el cambio se aplica automáticamente a la IA del campus correspondiente.'
                    : 'Aquí puedes ver en tiempo real si Marketing ya aprobó o comentó tus solicitudes.'}
                </p>
              </div>
              {pendingSolicitudesCount > 0 && (
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-orange-100 text-orange-800">
                  {pendingSolicitudesCount} pendiente{pendingSolicitudesCount === 1 ? '' : 's'}
                </span>
              )}
            </div>

            {resolveFeedback && (
              <div
                className={`mx-5 mt-4 p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  resolveFeedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {resolveFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{resolveFeedback.text}</span>
              </div>
            )}

            {solicitudes.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">No hay solicitudes registradas aún.</p>
                <p className="text-xs text-slate-500">
                  Cuando un asesor de campus proponga una nueva promoción, aparecerá aquí y llegará por correo a Marketing.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {solicitudes.map(sol => {
                  const isPending = sol.estatus === 'Pendiente';
                  return (
                    <div key={sol.idSolicitud} className="p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-800">
                            📍 {sol.campus}
                          </span>
                          <span className="text-xs font-bold text-slate-700">{sol.campoEtiqueta}</span>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-semibold">
                            {sol.modoAplicacion === 'agregar' ? '+ Agregar' : 'Reemplazar'}
                          </span>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                            sol.estatus === 'Pendiente'
                              ? 'bg-amber-100 text-amber-800'
                              : sol.estatus === 'Aprobada'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {sol.estatus}
                        </span>
                      </div>

                      <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          Solicitó: <strong className="text-slate-700">{sol.solicitanteNombre}</strong> ({sol.solicitanteCorreo})
                        </span>
                        <span>🕒 {sol.fechaSolicitud}</span>
                        <span>Folio: {sol.idSolicitud}</span>
                      </div>

                      <div className="p-3.5 rounded-xl bg-orange-50/70 border border-orange-200 text-sm text-slate-900 whitespace-pre-wrap">
                        {sol.textoPropuesto}
                      </div>

                      {sol.motivo && (
                        <p className="text-xs text-slate-600">
                          <strong>Motivo / Vigencia:</strong> {sol.motivo}
                        </p>
                      )}

                      {!isPending && (
                        <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                          <strong>{sol.estatus}</strong> por <strong>{sol.revisadoPor}</strong> ({sol.fechaRevision})
                          {sol.comentarioRevision ? ` — "${sol.comentarioRevision}"` : ''}
                        </div>
                      )}

                      {isPending && isAdmin && (
                        <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-2">
                          <input
                            type="text"
                            value={reviewComments[sol.idSolicitud] || ''}
                            onChange={e =>
                              setReviewComments(prev => ({ ...prev, [sol.idSolicitud]: e.target.value }))
                            }
                            placeholder="Comentario opcional para el asesor..."
                            className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={resolvingId === sol.idSolicitud}
                              onClick={() => handleResolveSolicitud(sol.idSolicitud, 'Aprobada')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Aprobar y Publicar
                            </button>
                            <button
                              type="button"
                              disabled={resolvingId === sol.idSolicitud}
                              onClick={() => handleResolveSolicitud(sol.idSolicitud, 'Rechazada')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-bold hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Rechazar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: SIMULADOR EN VIVO ==================== */}
      {activeTab === 'simulador' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[560px] overflow-hidden">
            <div className="px-5 py-3.5 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold">{draft.nombreAsistente || 'Asistente Virtual UIN'}</p>
                  <p className="text-[11px] text-emerald-100">
                    Simulación en vivo • {selectedCampus === 'GLOBAL' ? 'GLOBAL (General UIN)' : selectedCampus} (no crea leads reales)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSimMessages([]);
                  setSimExtracted(EMPTY_EXTRACTED(selectedCampus === 'GLOBAL' ? 'GLOBAL (General UIN)' : selectedCampus));
                  setSimReady(false);
                  setSimModel('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reiniciar
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50">
              {simMessages.length === 0 && (
                <div className="text-center py-8 space-y-3">
                  <p className="text-sm text-slate-600 font-medium">
                    Escribe como si fueras un prospecto preguntando por WhatsApp para probar cómo responde la IA con la información vigente de {selectedCampus}.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {[
                      'Hola, qué becas tienen ahorita para Derecho sabatino?',
                      'Me interesa Ingeniería Industrial, cuánto cuesta?',
                      'Hola soy Carlos Pérez, quiero info de Psicopedagogía ejecutiva',
                    ].map(sample => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => handleSendSim(sample)}
                        className="text-xs bg-white border border-slate-200 hover:border-emerald-400 hover:text-emerald-700 text-slate-700 px-3 py-1.5 rounded-full transition-colors cursor-pointer"
                      >
                        &ldquo;{sample}&rdquo;
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {simMessages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap shadow-sm ${
                      m.role === 'user'
                        ? 'bg-emerald-600 text-white rounded-br-sm'
                        : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                    }`}
                  >
                    <p>{m.text}</p>
                    <p
                      className={`text-[10px] mt-1 text-right ${
                        m.role === 'user' ? 'text-emerald-100' : 'text-slate-400'
                      }`}
                    >
                      {m.at}
                    </p>
                  </div>
                </div>
              ))}

              {simLoading && (
                <div className="flex justify-start">
                  <div className="bg-white border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-500 animate-pulse">
                    Escribiendo respuesta...
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                handleSendSim();
              }}
              className="p-3 bg-white border-t border-slate-200 flex items-center gap-2"
            >
              <input
                type="text"
                value={simInput}
                onChange={e => setSimInput(e.target.value)}
                placeholder="Escribe un mensaje de prueba como prospecto..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={simLoading || !simInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                Enviar
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-600" />
                Datos detectados para el CRM
              </h3>
              {simReady && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700">
                  ¡Listo para CRM!
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Conforme el prospecto platica por WhatsApp, la IA llena estos campos y crea el lead en automático (sin duplicar).
            </p>

            <div className="space-y-2.5 text-sm">
              {[
                { label: 'Prospecto', value: simExtracted.nombre },
                { label: 'Carrera', value: simExtracted.carrera },
                { label: 'Modalidad', value: simExtracted.modalidad },
                { label: 'Turno', value: simExtracted.turno },
                { label: 'Correo', value: simExtracted.correo },
                { label: 'Campus', value: simExtracted.campus },
              ].map(row => (
                <div
                  key={row.label}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 border border-slate-100"
                >
                  <span className="text-xs font-semibold text-slate-500">{row.label}</span>
                  <span
                    className={`text-xs font-bold ${
                      row.value ? 'text-slate-900' : 'text-slate-400 italic'
                    }`}
                  >
                    {row.value || 'Pendiente'}
                  </span>
                </div>
              ))}
            </div>

            {simModel && (
              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                Motor usado: <strong className="text-slate-700">{simModel}</strong>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 4: CONVERSACIONES REALES ==================== */}
      {activeTab === 'conversaciones' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {conversaciones.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <MessageCircle className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                Aún no hay conversaciones registradas por el Bot.
              </p>
              <p className="text-xs text-slate-500">
                Cuando alguien escriba a tu WhatsApp conectado, aquí verás el historial, el lead creado y podrás pausar o reanudar el bot por chat individual.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {conversaciones.map(conv => {
                const isExpanded = expandedConvId === conv.idConversacion;
                const isPaused = conv.estado === 'Pausada';
                return (
                  <div key={conv.idConversacion} className="p-4 hover:bg-slate-50/70 transition-colors">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">
                            {conv.nombreDetectado || conv.telefono || conv.idConversacion}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {conv.canal}
                          </span>
                          <span className="text-xs text-slate-500">📍 {conv.campus}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              isPaused
                                ? 'bg-amber-100 text-amber-800'
                                : conv.idLeadCrm
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {conv.estado}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                          <span>📱 {conv.telefono || 'N/A'}</span>
                          {conv.carreraDetectada && <span>🎓 {conv.carreraDetectada}</span>}
                          {conv.modalidadDetectada && <span>📌 {conv.modalidadDetectada}</span>}
                          <span>🕒 {conv.ultimaInteraccion}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {conv.idLeadCrm && (
                          <Link
                            href={`/leads/${conv.idLeadCrm}`}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200"
                          >
                            Ver Lead <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                        <button
                          type="button"
                          disabled={togglingConvId === conv.idConversacion}
                          onClick={() => handleToggleConvPause(conv)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            isPaused
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                          }`}
                        >
                          {isPaused ? (
                            <>
                              <PlayCircle className="w-3.5 h-3.5" /> Reanudar Bot
                            </>
                          ) : (
                            <>
                              <PauseCircle className="w-3.5 h-3.5" /> Pausar Bot
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedConvId(isExpanded ? null : conv.idConversacion)}
                          className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white cursor-pointer"
                        >
                          {isExpanded ? 'Ocultar chat' : `Ver chat (${conv.historial.length})`}
                        </button>
                      </div>
                    </div>

                    {isExpanded && conv.historial.length > 0 && (
                      <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 max-h-64 overflow-y-auto">
                        {conv.historial.map((t, idx) => (
                          <div
                            key={idx}
                            className={`text-xs p-2.5 rounded-lg ${
                              t.role === 'user'
                                ? 'bg-white border border-slate-200 text-slate-800'
                                : 'bg-emerald-50 border border-emerald-200 text-emerald-950'
                            }`}
                          >
                            <span className="font-bold">
                              {t.role === 'user' ? 'Prospecto' : 'Asistente IA'} ({t.at}):
                            </span>{' '}
                            <span className="whitespace-pre-wrap">{t.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
