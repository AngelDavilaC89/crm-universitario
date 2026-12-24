'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Search,
  Calendar,
  Download,
  MessageCircle,
  ExternalLink,
  PauseCircle,
  PlayCircle,
  X,
  FileSpreadsheet,
  Filter,
} from 'lucide-react';
import type {
  BotConversacionRecord,
  BotMensajeHistoricoRecord,
} from '@/lib/google-sheets';

interface Props {
  conversaciones: BotConversacionRecord[];
  mensajesHistorico: BotMensajeHistoricoRecord[];
  isAdmin: boolean;
  togglingConvId: string | null;
  onTogglePause: (conv: BotConversacionRecord) => void;
}

interface UnifiedMessage {
  fechaIso: string; // YYYY-MM-DD
  hora: string;
  fechaCompleta: string;
  emisor: 'Prospecto' | 'Asistente IA';
  mensaje: string;
  motorIa: string;
}

function normalizeSearch(val: string): string {
  return String(val || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Convierte fechas en formato mexicano "23/12/2026, 11:05:09 a.m." o ISO "2026-12-23" a "YYYY-MM-DD"
 */
function extractIsoDate(dateStr: string): string {
  const s = String(dateStr || '').trim();
  if (!s) return '';
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const mxMatch = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s);
  if (mxMatch) {
    const day = mxMatch[1].padStart(2, '0');
    const month = mxMatch[2].padStart(2, '0');
    const year = mxMatch[3].length === 2 ? `20${mxMatch[3]}` : mxMatch[3];
    return `${year}-${month}-${day}`;
  }
  return '';
}

function getTodayIsoMexico(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function BotConversacionesPanel({
  conversaciones,
  mensajesHistorico,
  isAdmin,
  togglingConvId,
  onTogglePause,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [campusFilter, setCampusFilter] = useState('Todos');
  const [estadoFilter, setEstadoFilter] = useState('Todos');
  const [expandedConvId, setExpandedConvId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Agrupar mensajes permanentes del histórico por idConversacion
  const historyByConv = useMemo(() => {
    const map = new Map<string, UnifiedMessage[]>();
    for (const m of mensajesHistorico) {
      if (!m.idConversacion) continue;
      const list = map.get(m.idConversacion) || [];
      list.push({
        fechaIso: m.fechaIso || extractIsoDate(m.fechaCompleta),
        hora: m.hora || '',
        fechaCompleta: m.fechaCompleta || `${m.fechaIso} ${m.hora}`.trim(),
        emisor: m.emisor,
        mensaje: m.mensaje,
        motorIa: m.motorIa || '',
      });
      map.set(m.idConversacion, list);
    }
    return map;
  }, [mensajesHistorico]);

  // Construir lista enriquecida de conversaciones con su historial completo (Bot_Mensajes_Historico o respaldo historial)
  const enrichedConversaciones = useMemo(() => {
    return conversaciones.map(conv => {
      const permanentMsgs = historyByConv.get(conv.idConversacion);
      const messages: UnifiedMessage[] =
        permanentMsgs && permanentMsgs.length > 0
          ? permanentMsgs
          : (conv.historial || []).map(t => ({
              fechaIso: extractIsoDate(t.at) || extractIsoDate(conv.ultimaInteraccion),
              hora: t.at.includes(',') ? t.at.split(',')[1]?.trim() || '' : '',
              fechaCompleta: t.at,
              emisor: t.role === 'user' ? 'Prospecto' : 'Asistente IA',
              mensaje: t.text,
              motorIa: '',
            }));

      const fechas = messages.map(m => m.fechaIso).filter(Boolean).sort();
      const fallbackDate = extractIsoDate(conv.ultimaInteraccion);
      const minDate = fechas[0] || fallbackDate;
      const maxDate = fechas[fechas.length - 1] || fallbackDate;

      return {
        conv,
        messages,
        minDate,
        maxDate,
      };
    });
  }, [conversaciones, historyByConv]);

  const campusList = useMemo(() => {
    const set = new Set<string>();
    conversaciones.forEach(c => {
      if (c.campus) set.add(c.campus);
    });
    return ['Todos', ...Array.from(set).sort()];
  }, [conversaciones]);

  const normKeyword = normalizeSearch(keyword);

  // Aplicar filtros combinados (palabra clave, rango de fechas, campus, estado)
  const filteredItems = useMemo(() => {
    return enrichedConversaciones
      .map(item => {
        const { conv, messages } = item;

        if (campusFilter !== 'Todos' && conv.campus !== campusFilter) {
          return null;
        }
        if (estadoFilter !== 'Todos' && conv.estado !== estadoFilter) {
          return null;
        }

        // Filtrar mensajes por rango de fechas si hay dateFrom / dateTo
        const dateFilteredMessages =
          dateFrom || dateTo
            ? messages.filter(m => {
                if (!m.fechaIso) return false;
                if (dateFrom && m.fechaIso < dateFrom) return false;
                if (dateTo && m.fechaIso > dateTo) return false;
                return true;
              })
            : messages;

        if (dateFrom || dateTo) {
          // Si hay filtro de fecha, la conversación debe tener al menos un mensaje (o última interacción) dentro del rango
          const convDate = extractIsoDate(conv.ultimaInteraccion);
          const convDateInRange =
            Boolean(convDate) &&
            (!dateFrom || convDate >= dateFrom) &&
            (!dateTo || convDate <= dateTo);
          if (dateFilteredMessages.length === 0 && !convDateInRange) {
            return null;
          }
        }

        const activeMessages = dateFilteredMessages.length > 0 ? dateFilteredMessages : messages;

        // Filtro por palabra clave (en metadatos o dentro de cualquier mensaje)
        let matchingMessageCount = 0;
        if (normKeyword) {
          const metaBlob = normalizeSearch(
            `${conv.nombreDetectado} ${conv.telefono} ${conv.carreraDetectada} ${conv.modalidadDetectada} ${conv.campus} ${conv.idLeadCrm}`
          );
          const metaMatches = metaBlob.includes(normKeyword);
          matchingMessageCount = activeMessages.filter(m =>
            normalizeSearch(m.mensaje).includes(normKeyword)
          ).length;

          if (!metaMatches && matchingMessageCount === 0) {
            return null;
          }
        }

        return {
          ...item,
          activeMessages,
          matchingMessageCount,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [enrichedConversaciones, campusFilter, estadoFilter, dateFrom, dateTo, normKeyword]);

  const totalFilteredMessages = useMemo(
    () => filteredItems.reduce((acc, it) => acc + it.activeMessages.length, 0),
    [filteredItems]
  );

  const totalFilteredLeads = useMemo(
    () => filteredItems.filter(it => Boolean(it.conv.idLeadCrm)).length,
    [filteredItems]
  );

  const hasActiveFilters = Boolean(
    keyword.trim() || dateFrom || dateTo || campusFilter !== 'Todos' || estadoFilter !== 'Todos'
  );

  const applyQuickRange = (preset: 'todo' | 'hoy' | '7d' | 'mes') => {
    const today = getTodayIsoMexico();
    if (preset === 'todo') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'hoy') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7d') {
      setDateFrom(addDaysIso(today, -6));
      setDateTo(today);
    } else if (preset === 'mes') {
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
    }
  };

  const handleExportExcel = async () => {
    if (!filteredItems.length || exporting) return;
    setExporting(true);
    try {
      const XLSX = await import('xlsx');

      // Hoja 1: Mensajes Detallados (1 fila = 1 mensaje, ideal para análisis de marketing / QA)
      const detailedRows: Record<string, string | number>[] = [];
      for (const item of filteredItems) {
        const { conv, activeMessages } = item;
        const msgsToExport = normKeyword
          ? activeMessages // Exportamos el contexto completo de las conversaciones filtradas + columna de coincidencia
          : activeMessages;

        for (const m of msgsToExport) {
          detailedRows.push({
            'Fecha': m.fechaIso || extractIsoDate(conv.ultimaInteraccion),
            'Hora': m.hora,
            'Fecha Completa': m.fechaCompleta,
            'Campus': conv.campus,
            'Canal': conv.canal,
            'Prospecto': conv.nombreDetectado || 'Sin nombre',
            'Teléfono': conv.telefono,
            'Carrera': conv.carreraDetectada || '',
            'Modalidad': conv.modalidadDetectada || '',
            'Estatus': conv.estado,
            'ID Lead CRM': conv.idLeadCrm || '',
            'Emisor': m.emisor,
            'Mensaje': m.mensaje,
            'Coincide Palabra Clave': normKeyword
              ? normalizeSearch(m.mensaje).includes(normKeyword)
                ? 'Sí'
                : 'No'
              : 'N/A',
            'Motor IA': m.motorIa,
          });
        }
      }

      // Hoja 2: Resumen por Conversación (1 fila = 1 prospecto)
      const summaryRows = filteredItems.map(({ conv, activeMessages }) => ({
        'Última Interacción': conv.ultimaInteraccion,
        'Campus': conv.campus,
        'Canal': conv.canal,
        'Prospecto': conv.nombreDetectado || 'Sin nombre',
        'Teléfono': conv.telefono,
        'Carrera Detectada': conv.carreraDetectada || '',
        'Modalidad': conv.modalidadDetectada || '',
        'Turno': conv.turnoDetectado || '',
        'Correo': conv.correoDetectado || '',
        'Estatus': conv.estado,
        'ID Lead CRM': conv.idLeadCrm || '',
        'Total Mensajes': activeMessages.length,
        'Transcripción Completa': activeMessages
          .map(m => `[${m.fechaCompleta}] ${m.emisor}: ${m.mensaje}`)
          .join('\n'),
      }));

      const wb = XLSX.utils.book_new();
      const wsDetail = XLSX.utils.json_to_sheet(detailedRows);
      const wsSummary = XLSX.utils.json_to_sheet(summaryRows);

      // Anchos legibles
      wsDetail['!cols'] = [
        { wch: 12 }, { wch: 10 }, { wch: 22 }, { wch: 16 }, { wch: 14 },
        { wch: 22 }, { wch: 15 }, { wch: 26 }, { wch: 14 }, { wch: 15 },
        { wch: 18 }, { wch: 14 }, { wch: 65 }, { wch: 18 }, { wch: 18 },
      ];
      wsSummary['!cols'] = [
        { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 15 },
        { wch: 26 }, { wch: 14 }, { wch: 12 }, { wch: 24 }, { wch: 15 },
        { wch: 18 }, { wch: 14 }, { wch: 80 },
      ];

      XLSX.utils.book_append_sheet(wb, wsDetail, 'Mensajes_Detallados');
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen_Conversaciones');

      const today = getTodayIsoMexico();
      const suffix = dateFrom || dateTo ? `_${dateFrom || 'inicio'}_a_${dateTo || 'hoy'}` : `_${today}`;
      XLSX.writeFile(wb, `historico_conversaciones_bot${suffix}.xlsx`);
    } catch (err) {
      console.error('Error exportando histórico a Excel:', err);
      alert('No se pudo generar el archivo Excel. Intenta de nuevo.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra de búsqueda histórica, filtros de fecha y exportación Excel */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Palabra clave */}
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={keyword}
              onChange={e => setKeyword(e.target.value)}
              placeholder="Buscar por palabra clave en mensajes (ej. beca, costo, sabatino, derecho), nombre o teléfono..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Botón Exportar Excel */}
          <button
            type="button"
            disabled={!filteredItems.length || exporting}
            onClick={handleExportExcel}
            title="Descarga un archivo Excel con 2 pestañas: Mensajes_Detallados (1 fila por mensaje) y Resumen_Conversaciones"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50 shadow-sm transition-colors shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exporting ? 'Generando Excel...' : `Exportar Excel (${totalFilteredMessages} msgs)`}
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Filtros de fecha, campus y estado */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span className="font-semibold">Desde:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
            />
            <span className="font-semibold">Hasta:</span>
            <input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
            />
          </div>

          {/* Atajos de fecha */}
          <div className="flex items-center gap-1">
            {[
              { id: 'todo' as const, label: 'Todo' },
              { id: 'hoy' as const, label: 'Hoy' },
              { id: '7d' as const, label: '7 días' },
              { id: 'mes' as const, label: 'Este mes' },
            ].map(preset => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyQuickRange(preset.id)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 ml-auto flex-wrap">
            {isAdmin && campusList.length > 2 && (
              <select
                value={campusFilter}
                onChange={e => setCampusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                {campusList.map(c => (
                  <option key={c} value={c}>
                    {c === 'Todos' ? 'Todos los campus' : c}
                  </option>
                ))}
              </select>
            )}

            <select
              value={estadoFilter}
              onChange={e => setEstadoFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="Todos">Todos los estatus</option>
              <option value="Lead Registrado">Lead Registrado</option>
              <option value="Activa">Activa</option>
              <option value="Pausada">Pausada</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setKeyword('');
                  setDateFrom('');
                  setDateTo('');
                  setCampusFilter('Todos');
                  setEstadoFilter('Todos');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Limpiar
              </button>
            )}
          </div>
        </div>

        {/* Mini resumen analítico del filtro actual */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-xl px-3.5 py-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <Filter className="w-3.5 h-3.5 text-blue-600" />
            Resultados del filtro:
          </span>
          <span>
            <strong className="text-slate-900">{filteredItems.length}</strong> conversación{filteredItems.length === 1 ? '' : 'es'}
          </span>
          <span>
            <strong className="text-slate-900">{totalFilteredMessages}</strong> mensajes en histórico
          </span>
          <span>
            <strong className="text-emerald-700">{totalFilteredLeads}</strong> convertido{totalFilteredLeads === 1 ? '' : 's'} a Lead CRM
          </span>
          <span className="text-[11px] text-slate-400 ml-auto hidden sm:inline">
            Histórico completo guardado en pestaña <code>Bot_Mensajes_Historico</code>
          </span>
        </div>
      </div>

      {/* Lista de conversaciones filtradas */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <MessageCircle className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">
              {conversaciones.length === 0
                ? 'Aún no hay conversaciones registradas por el Bot.'
                : 'No se encontraron conversaciones con esos filtros.'}
            </p>
            <p className="text-xs text-slate-500">
              {conversaciones.length === 0
                ? 'Cuando alguien escriba a tu WhatsApp conectado, cada mensaje se archivará automáticamente aquí para consulta y exportación a Excel.'
                : 'Prueba cambiar el rango de fechas o la palabra clave.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredItems.map(({ conv, activeMessages, matchingMessageCount }) => {
              const isExpanded = expandedConvId === conv.idConversacion || Boolean(normKeyword && matchingMessageCount > 0);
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
                        {normKeyword && matchingMessageCount > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-yellow-100 text-yellow-800 border border-yellow-300">
                            {matchingMessageCount} coincidencia{matchingMessageCount === 1 ? '' : 's'}
                          </span>
                        )}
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
                        onClick={() => onTogglePause(conv)}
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
                        onClick={() =>
                          setExpandedConvId(
                            expandedConvId === conv.idConversacion ? null : conv.idConversacion
                          )
                        }
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white cursor-pointer"
                      >
                        {expandedConvId === conv.idConversacion
                          ? 'Ocultar chat'
                          : `Ver histórico (${activeMessages.length})`}
                      </button>
                    </div>
                  </div>

                  {isExpanded && activeMessages.length > 0 && (
                    <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 max-h-80 overflow-y-auto">
                      {activeMessages.map((m, idx) => {
                        const isMatch =
                          Boolean(normKeyword) && normalizeSearch(m.mensaje).includes(normKeyword);
                        return (
                          <div
                            key={idx}
                            className={`text-xs p-2.5 rounded-lg ${
                              isMatch
                                ? 'bg-yellow-50 border-2 border-yellow-400 text-slate-900'
                                : m.emisor === 'Prospecto'
                                ? 'bg-white border border-slate-200 text-slate-800'
                                : 'bg-emerald-50 border border-emerald-200 text-emerald-950'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-0.5">
                              <span className="font-bold">
                                {m.emisor} ({m.fechaCompleta || m.fechaIso})
                              </span>
                              {isMatch && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-yellow-200 text-yellow-900">
                                  Coincidencia
                                </span>
                              )}
                            </div>
                            <span className="whitespace-pre-wrap">{m.mensaje}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
