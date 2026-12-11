"use client";

import { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  AlertCircle,
  Search,
  Sparkles,
  UserCheck,
  Users,
  ArrowUpDown,
  Flame,
} from "lucide-react";
import { normalizeSearch } from "@/lib/string-utils";
import type { IntercampusGroup, EligibleLead } from "./IntercampusWorkspace";

// =========================================================================
// VISTA 1: TABLA COMPACTA "RADAR DE COMPACTACIÓN"
// =========================================================================
export function RadarTableView({
  grupos,
  userCampus,
  onTransfer,
}: {
  grupos: IntercampusGroup[];
  userCampus: string;
  onTransfer: (grupo: IntercampusGroup) => void;
}) {
  const [sortBy, setSortBy] = useState<"compactacion" | "carrera" | "campus" | "total">("compactacion");

  const sorted = useMemo(() => {
    const copy = [...grupos];
    if (sortBy === "compactacion") {
      // Prioridad inteligente: primero los más cercanos a abrir (7/8, 6/8, 5/8, 4/8), luego aperturados (8+), luego en riesgo (3, 2, 1)
      const rank = (g: IntercampusGroup) => {
        if (g.totalAlumnos >= 4 && g.totalAlumnos < 8) return 100 + g.totalAlumnos; // 107, 106, 105, 104
        if (g.totalAlumnos >= 8) return 50 + Math.min(g.totalAlumnos, 49);
        return g.totalAlumnos;
      };
      copy.sort((a, b) => rank(b) - rank(a));
    } else if (sortBy === "carrera") {
      copy.sort((a, b) => a.carrera.localeCompare(b.carrera));
    } else if (sortBy === "campus") {
      copy.sort((a, b) => a.campus.localeCompare(b.campus));
    } else {
      copy.sort((a, b) => b.totalAlumnos - a.totalAlumnos);
    }
    return copy;
  }, [grupos, sortBy]);

  if (sorted.length === 0) {
    return (
      <div className="py-12 text-center bg-white rounded-2xl border border-slate-200 border-dashed">
        <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
        <p className="text-sm font-semibold text-slate-600">No hay grupos con los filtros seleccionados</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-500 font-medium flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5 text-amber-500" />
          Ordenando por:{" "}
          <strong className="text-slate-700">
            {sortBy === "compactacion"
              ? "Prioridad de compactación (más cercanos a 8 primero)"
              : sortBy === "carrera"
              ? "Carrera (A-Z)"
              : sortBy === "campus"
              ? "Campus (A-Z)"
              : "Mayor cantidad de alumnos"}
          </strong>
        </span>
        <div className="flex items-center gap-1.5">
          {(
            [
              ["compactacion", "Prioridad"],
              ["total", "Total"],
              ["carrera", "Carrera"],
              ["campus", "Campus"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSortBy(key)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors flex items-center gap-1 ${
                sortBy === key
                  ? "bg-slate-800 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
              }`}
            >
              <ArrowUpDown className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-700">
          <thead className="bg-slate-50/70 border-b border-slate-200 uppercase text-[11px] font-bold text-slate-500">
            <tr>
              <th className="px-4 py-3">Carrera</th>
              <th className="px-4 py-3">Campus</th>
              <th className="px-4 py-3">Turno</th>
              <th className="px-4 py-3">Modalidad</th>
              <th className="px-4 py-3">Periodo</th>
              <th className="px-4 py-3 w-48">Avance (Meta 8)</th>
              <th className="px-4 py-3">Estatus</th>
              <th className="px-4 py-3 text-right">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sorted.map(g => {
              const pct = Math.min((g.totalAlumnos / 8) * 100, 100);
              const faltan = Math.max(0, 8 - g.totalAlumnos);
              const isOwn = g.campus === userCampus;

              const barColor =
                g.statusCalculado === "APERTURADO"
                  ? "bg-green-500"
                  : g.statusCalculado === "PROBABLE"
                  ? "bg-amber-500"
                  : "bg-red-500";

              const badgeStyle =
                g.statusCalculado === "APERTURADO"
                  ? "bg-green-50 text-green-700 border-green-200"
                  : g.statusCalculado === "PROBABLE"
                  ? "bg-amber-50 text-amber-800 border-amber-200"
                  : "bg-red-50 text-red-700 border-red-200";

              return (
                <tr key={g.id} className="hover:bg-blue-50/30 transition-colors">
                  <td className="px-4 py-3 font-bold text-slate-800 text-sm">{g.carrera}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 font-bold border border-blue-100">
                      {g.campus}
                    </span>
                    {isOwn && (
                      <span className="ml-1.5 text-[10px] font-semibold text-slate-400">(tuyo)</span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap font-semibold text-slate-700">{g.turno}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-600">{g.modalidad}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-500">
                    {g.periodo} <span className="text-slate-400">{g.año}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-extrabold text-slate-800">{g.totalAlumnos} / 8</span>
                      <span className={faltan > 0 ? "text-slate-500" : "text-green-700 font-semibold"}>
                        {faltan > 0 ? `Falta${faltan === 1 ? "" : "n"} ${faltan}` : "Abierto"}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${badgeStyle}`}>
                      {g.statusCalculado === "APERTURADO" ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <AlertCircle className="w-3 h-3" />
                      )}
                      {g.statusCalculado}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onTransfer(g)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-blue-600 text-white font-semibold rounded-lg transition-colors text-xs shadow-sm"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Transferir
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =========================================================================
// VISTA 2: MATCH INSTANTÁNEO POR LEAD (Primero Lead → Mejores Coincidencias)
// =========================================================================
export function MatchByLeadView({
  grupos,
  eligibleLeads,
  userCampus,
  onTransferWithLead,
}: {
  grupos: IntercampusGroup[];
  eligibleLeads: EligibleLead[];
  userCampus: string;
  onTransferWithLead: (grupo: IntercampusGroup, leadId: string) => void;
}) {
  const [leadQuery, setLeadQuery] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState<string>(eligibleLeads[0]?.idLead || "");
  const [groupQuickSearch, setGroupQuickSearch] = useState("");

  const filteredLeads = useMemo(() => {
    const q = normalizeSearch(leadQuery);
    if (!q) return eligibleLeads;
    return eligibleLeads.filter(l =>
      normalizeSearch(`${l.prospecto} ${l.celular} ${l.carrera} ${l.turno} ${l.campusInteres}`).includes(q)
    );
  }, [eligibleLeads, leadQuery]);

  const selectedLead = useMemo(
    () => eligibleLeads.find(l => l.idLead === selectedLeadId) || filteredLeads[0] || null,
    [eligibleLeads, filteredLeads, selectedLeadId]
  );

  // Clasificar grupos en 3 niveles de coincidencia respecto al lead seleccionado
  const matchedBuckets = useMemo(() => {
    const gq = normalizeSearch(groupQuickSearch);
    const pool = gq
      ? grupos.filter(g =>
          normalizeSearch(`${g.carrera} ${g.campus} ${g.turno} ${g.modalidad} ${g.periodo}`).includes(gq)
        )
      : grupos;

    if (!selectedLead) {
      return { exact: [] as IntercampusGroup[], sameCareer: [] as IntercampusGroup[], others: pool };
    }

    const leadCarrera = normalizeSearch(selectedLead.carrera || "");
    const leadTurno = normalizeSearch(selectedLead.turno || "");

    const exact: IntercampusGroup[] = [];
    const sameCareer: IntercampusGroup[] = [];
    const others: IntercampusGroup[] = [];

    pool.forEach(g => {
      const gCarrera = normalizeSearch(g.carrera || "");
      const gTurno = normalizeSearch(g.turno || "");
      const carreraMatches =
        leadCarrera.length > 2 &&
        (gCarrera === leadCarrera || gCarrera.includes(leadCarrera) || leadCarrera.includes(gCarrera));
      const turnoMatches = leadTurno.length > 0 && gTurno === leadTurno;

      if (carreraMatches && (turnoMatches || !leadTurno)) {
        exact.push(g);
      } else if (carreraMatches) {
        sameCareer.push(g);
      } else {
        others.push(g);
      }
    });

    const sortCompact = (arr: IntercampusGroup[]) =>
      arr.sort((a, b) => {
        const ra = a.totalAlumnos >= 4 && a.totalAlumnos < 8 ? 100 + a.totalAlumnos : a.totalAlumnos;
        const rb = b.totalAlumnos >= 4 && b.totalAlumnos < 8 ? 100 + b.totalAlumnos : b.totalAlumnos;
        return rb - ra;
      });

    return {
      exact: sortCompact(exact),
      sameCareer: sortCompact(sameCareer),
      others: sortCompact(others),
    };
  }, [grupos, selectedLead, groupQuickSearch]);

  const renderGroupRow = (g: IntercampusGroup, highlight: "exact" | "career" | "other") => {
    const faltan = Math.max(0, 8 - g.totalAlumnos);
    const isOwn = g.campus === userCampus;

    const pillColor =
      g.statusCalculado === "APERTURADO"
        ? "bg-green-100 text-green-800"
        : g.statusCalculado === "PROBABLE"
        ? "bg-amber-100 text-amber-800"
        : "bg-red-100 text-red-700";

    const borderLeft =
      highlight === "exact"
        ? "border-l-4 border-l-green-500"
        : highlight === "career"
        ? "border-l-4 border-l-amber-400"
        : "border-l-4 border-l-slate-200";

    return (
      <div
        key={g.id}
        className={`bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:shadow-sm transition-all ${borderLeft}`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 text-xs font-bold border border-blue-100">
              {g.campus}
            </span>
            {isOwn && <span className="text-[10px] font-semibold text-slate-400">(Tu campus)</span>}
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${pillColor}`}>
              {g.totalAlumnos} / 8 {faltan > 0 ? `• Falta${faltan === 1 ? "" : "n"} ${faltan}` : "• Aperturado"}
            </span>
          </div>
          <p className="font-bold text-slate-800 text-sm mt-1 truncate">{g.carrera}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {g.turno} • {g.modalidad} • {g.periodo} {g.año}
          </p>
        </div>

        <button
          type="button"
          disabled={!selectedLead}
          onClick={() => selectedLead && onTransferWithLead(g, selectedLead.idLead)}
          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-bold rounded-xl transition-colors shadow-sm"
        >
          <ArrowRightLeft className="w-3.5 h-3.5" />
          Transferir aquí
        </button>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Panel Izquierdo: Elegir Lead */}
      <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold">
              1
            </span>
            Elige el Lead a transferir
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Solo leads en <strong>Nuevo lead</strong> o <strong>En seguimiento</strong> ({eligibleLeads.length})
          </p>
          <div className="relative mt-2.5">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={leadQuery}
              onChange={e => setLeadQuery(e.target.value)}
              placeholder="Buscar lead por nombre o tel..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none"
            />
          </div>
        </div>

        <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-100">
          {filteredLeads.length > 0 ? (
            filteredLeads.slice(0, 60).map(lead => {
              const active = selectedLead?.idLead === lead.idLead;
              return (
                <button
                  key={lead.idLead}
                  type="button"
                  onClick={() => setSelectedLeadId(lead.idLead)}
                  className={`w-full text-left px-4 py-3 transition-colors flex items-start justify-between gap-2 ${
                    active ? "bg-blue-50 border-r-4 border-r-blue-600" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <p className={`text-sm font-bold truncate ${active ? "text-blue-900" : "text-slate-800"}`}>
                      {lead.prospecto}
                    </p>
                    <p className="text-xs text-slate-600 truncate mt-0.5">
                      {lead.carrera || "Sin carrera definida"}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1 flex-wrap">
                      <span>{lead.campusInteres}</span>
                      {lead.turno && (
                        <>
                          <span>•</span>
                          <span>{lead.turno}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        (lead.statusLead || "").toLowerCase() === "en seguimiento"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-blue-100 text-blue-700"
                      }`}
                    >
                      {lead.statusLead || "Nuevo lead"}
                    </span>
                    {active && <UserCheck className="w-4 h-4 text-blue-600" />}
                  </div>
                </button>
              );
            })
          ) : (
            <div className="p-8 text-center text-xs text-slate-400">
              No se encontraron leads elegibles.
            </div>
          )}
        </div>
      </div>

      {/* Panel Derecho: Coincidencias Automáticas */}
      <div className="lg:col-span-8 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-xs flex items-center justify-center font-bold">
                2
              </span>
              {selectedLead ? (
                <span>
                  Mejores opciones para <span className="text-blue-700">{selectedLead.prospecto}</span>
                </span>
              ) : (
                "Selecciona un lead a la izquierda"
              )}
            </h3>
            {selectedLead && (
              <p className="text-xs text-slate-500 mt-0.5">
                Interés actual: <strong>{selectedLead.carrera || "Sin carrera"}</strong>
                {selectedLead.turno ? ` • Turno ${selectedLead.turno}` : ""}
                {selectedLead.modalidad ? ` • ${selectedLead.modalidad}` : ""} ({selectedLead.campusInteres})
              </p>
            )}
          </div>
          <div className="relative sm:w-56">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={groupQuickSearch}
              onChange={e => setGroupQuickSearch(e.target.value)}
              placeholder="Filtrar resultados..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none"
            />
          </div>
        </div>

        {/* Coincidencia Exacta */}
        {matchedBuckets.exact.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-green-700 flex items-center gap-1.5 px-1">
              <Sparkles className="w-3.5 h-3.5" />
              Coincidencia Exacta ({matchedBuckets.exact.length})
            </h4>
            <div className="space-y-2">
              {matchedBuckets.exact.map(g => renderGroupRow(g, "exact"))}
            </div>
          </div>
        )}

        {/* Misma Carrera, Otro Turno */}
        {matchedBuckets.sameCareer.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 px-1">
              Misma Carrera, Otro Turno ({matchedBuckets.sameCareer.length})
            </h4>
            <div className="space-y-2">
              {matchedBuckets.sameCareer.map(g => renderGroupRow(g, "career"))}
            </div>
          </div>
        )}

        {/* Otras Opciones */}
        <div className="space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 px-1">
            {matchedBuckets.exact.length > 0 || matchedBuckets.sameCareer.length > 0
              ? `Otras Carreras / Grupos Disponibles (${matchedBuckets.others.length})`
              : `Todos los Grupos Disponibles (${matchedBuckets.others.length})`}
          </h4>
          {matchedBuckets.others.length > 0 ? (
            <div className="space-y-2">
              {matchedBuckets.others.map(g => renderGroupRow(g, "other"))}
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-400">
              No hay más grupos con ese criterio.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// =========================================================================
// VISTA 3: MATRIZ VISUAL CARRERA × CAMPUS (Mapa de Disponibilidad)
// =========================================================================
export function MatrixGridView({
  grupos,
  userCampus,
  onTransfer,
}: {
  grupos: IntercampusGroup[];
  userCampus: string;
  onTransfer: (grupo: IntercampusGroup) => void;
}) {
  const { carreras, campuses, cellMap } = useMemo(() => {
    const carreraSet = new Set<string>();
    const campusSet = new Set<string>();
    const map = new Map<string, IntercampusGroup[]>();

    grupos.forEach(g => {
      carreraSet.add(g.carrera);
      campusSet.add(g.campus);
      const key = `${g.carrera}||${g.campus}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(g);
    });

    // Ordenar las píldoras dentro de cada celda por cantidad descendente
    map.forEach(arr => arr.sort((a, b) => b.totalAlumnos - a.totalAlumnos));

    return {
      carreras: Array.from(carreraSet).sort(),
      campuses: Array.from(campusSet).sort(),
      cellMap: map,
    };
  }, [grupos]);

  const shortTurno = (t: string) => {
    const low = t.toLowerCase();
    if (low.startsWith("mat")) return "Mat";
    if (low.startsWith("ves")) return "Vesp";
    if (low.startsWith("noc")) return "Noc";
    if (low.startsWith("sab")) return "Sab";
    if (low.startsWith("dom")) return "Dom";
    return t.slice(0, 4);
  };

  if (carreras.length === 0) {
    return (
      <div className="py-12 text-center bg-white rounded-2xl border border-slate-200 border-dashed">
        <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
        <p className="text-sm font-semibold text-slate-600">No hay grupos para mostrar en la matriz</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          Haz <strong>clic directo en cualquier píldora</strong> para transferir un alumno a ese campus y turno.
        </span>
        <div className="flex items-center gap-3 font-semibold">
          <span className="flex items-center gap-1 text-green-700">
            <span className="w-2.5 h-2.5 rounded-full bg-green-500" /> Aperturado (8+)
          </span>
          <span className="flex items-center gap-1 text-amber-700">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Probable (4-7)
          </span>
          <span className="flex items-center gap-1 text-red-700">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" /> En riesgo (1-3)
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-4 py-3 font-bold text-slate-600 uppercase sticky left-0 bg-slate-50 z-10 min-w-[230px] border-r border-slate-200">
                Carrera
              </th>
              {campuses.map(campus => (
                <th
                  key={campus}
                  className={`px-3 py-3 font-bold uppercase text-center min-w-[130px] border-r border-slate-100 last:border-r-0 ${
                    campus === userCampus ? "bg-blue-50/70 text-blue-800" : "text-slate-600"
                  }`}
                >
                  <div>{campus}</div>
                  {campus === userCampus && (
                    <span className="text-[9px] font-semibold text-blue-600 normal-case">Tu campus</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {carreras.map(carrera => (
              <tr key={carrera} className="hover:bg-slate-50/60 transition-colors">
                <td className="px-4 py-3 font-bold text-slate-800 sticky left-0 bg-white z-10 border-r border-slate-200">
                  {carrera}
                </td>
                {campuses.map(campus => {
                  const items = cellMap.get(`${carrera}||${campus}`) || [];
                  return (
                    <td
                      key={campus}
                      className={`px-2 py-2.5 text-center align-middle border-r border-slate-100 last:border-r-0 ${
                        campus === userCampus ? "bg-blue-50/20" : ""
                      }`}
                    >
                      {items.length > 0 ? (
                        <div className="flex flex-col gap-1.5 items-center">
                          {items.map(g => {
                            const pillStyle =
                              g.statusCalculado === "APERTURADO"
                                ? "bg-green-50 hover:bg-green-600 text-green-800 hover:text-white border-green-300"
                                : g.statusCalculado === "PROBABLE"
                                ? "bg-amber-50 hover:bg-amber-500 text-amber-900 hover:text-white border-amber-300"
                                : "bg-red-50 hover:bg-red-600 text-red-800 hover:text-white border-red-300";

                            return (
                              <button
                                key={g.id}
                                type="button"
                                onClick={() => onTransfer(g)}
                                title={`${g.campus} • ${g.carrera} • ${g.turno} • ${g.modalidad} • ${g.periodo} ${g.año} — Clic para transferir`}
                                className={`w-full max-w-[116px] px-2 py-1 rounded-lg border font-bold text-[11px] transition-all flex items-center justify-between gap-1 shadow-xs ${pillStyle}`}
                              >
                                <span className="opacity-85 font-semibold">{shortTurno(g.turno)}</span>
                                <span>{g.totalAlumnos}/8</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <span className="text-slate-300 select-none">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
