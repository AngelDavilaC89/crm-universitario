"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Users,
  CheckCircle2,
  AlertCircle,
  ArrowRightLeft,
  BarChart3,
  Building2,
  X,
  Loader2,
  Send,
  ShieldCheck,
  FilterX,
  UserCheck,
  LayoutGrid,
  Table2,
  Sparkles,
  Grid3X3,
} from "lucide-react";
import { normalizeSearch } from "@/lib/string-utils";
import { transferirLeadAction } from "@/app/actions/transferenciaActions";
import { TransferenciasAnalytics, TransferenciaRecord } from "./TransferenciasAnalytics";
import { RadarTableView, MatchByLeadView, MatrixGridView } from "./IntercampusViews";

export interface IntercampusGroup {
  id: string;
  campus: string;
  año: string;
  periodo: string;
  carrera: string;
  modalidad: string;
  turno: string;
  totalAlumnos: number;
  statusCalculado: "APERTURADO" | "PROBABLE" | "EN RIESGO";
}

export interface EligibleLead {
  idLead: string;
  prospecto: string;
  celular: string;
  campusInteres: string;
  carrera: string;
  modalidad: string;
  turno: string;
  periodoInteres: string;
  año: string;
  statusLead: string;
}

export interface AsesorOption {
  correo: string;
  nombre: string;
  campus: string;
  rol: string;
}

type ViewMode = "radar" | "match" | "matrix" | "cards";

interface Props {
  grupos: IntercampusGroup[];
  eligibleLeads: EligibleLead[];
  asesores: AsesorOption[];
  transferencias: TransferenciaRecord[];
  userCampus: string;
  userRole: string;
  initialTab?: "explorar" | "reporte";
}

export function IntercampusWorkspace({
  grupos,
  eligibleLeads,
  asesores,
  transferencias,
  userCampus,
  userRole,
  initialTab = "explorar",
}: Props) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"explorar" | "reporte">(initialTab);
  const [viewMode, setViewMode] = useState<ViewMode>("radar");

  // Cargar vista preferida guardada por el asesor
  useEffect(() => {
    try {
      const saved = localStorage.getItem("intercampus_view_mode") as ViewMode | null;
      if (saved && ["radar", "match", "matrix", "cards"].includes(saved)) {
        setViewMode(saved);
      }
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }, []);

  const handleSelectView = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem("intercampus_view_mode", mode);
    } catch {
      // Ignorar
    }
  };

  // Filtros de Explorar Grupos
  const [search, setSearch] = useState("");
  const [campusFilter, setCampusFilter] = useState("Todos");
  const [carreraFilter, setCarreraFilter] = useState("Todas");
  const [turnoFilter, setTurnoFilter] = useState("Todos");
  const [modalidadFilter, setModalidadFilter] = useState("Todas");
  const [periodoFilter, setPeriodoFilter] = useState("Todos");
  const [añoFilter, setAñoFilter] = useState("Todos");
  const [statusFilter, setStatusFilter] = useState("Todos");

  // Modal de Transferencia
  const [selectedGroup, setSelectedGroup] = useState<IntercampusGroup | null>(null);
  const [leadSearch, setLeadSearch] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [selectedAsesorDestino, setSelectedAsesorDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Opciones dinámicas de filtros a partir de los grupos activos
  const filterOptions = useMemo(() => {
    const campuses = new Set<string>();
    const carreras = new Set<string>();
    const turnos = new Set<string>();
    const modalidades = new Set<string>();
    const periodos = new Set<string>();
    const años = new Set<string>();

    grupos.forEach(g => {
      if (g.campus) campuses.add(g.campus);
      if (g.carrera) carreras.add(g.carrera);
      if (g.turno) turnos.add(g.turno);
      if (g.modalidad) modalidades.add(g.modalidad);
      if (g.periodo) periodos.add(g.periodo);
      if (g.año) años.add(g.año);
    });

    return {
      campuses: Array.from(campuses).sort(),
      carreras: Array.from(carreras).sort(),
      turnos: Array.from(turnos).sort(),
      modalidades: Array.from(modalidades).sort(),
      periodos: Array.from(periodos).sort(),
      años: Array.from(años).sort().reverse(),
    };
  }, [grupos]);

  const filteredGrupos = useMemo(() => {
    const q = normalizeSearch(search);
    return grupos.filter(g => {
      if (campusFilter !== "Todos" && g.campus !== campusFilter) return false;
      if (carreraFilter !== "Todas" && g.carrera !== carreraFilter) return false;
      if (turnoFilter !== "Todos" && g.turno !== turnoFilter) return false;
      if (modalidadFilter !== "Todas" && g.modalidad !== modalidadFilter) return false;
      if (periodoFilter !== "Todos" && g.periodo !== periodoFilter) return false;
      if (añoFilter !== "Todos" && g.año !== añoFilter) return false;
      if (statusFilter !== "Todos" && g.statusCalculado !== statusFilter) return false;

      if (q) {
        const text = normalizeSearch(
          `${g.campus} ${g.carrera} ${g.turno} ${g.modalidad} ${g.periodo} ${g.año} ${g.statusCalculado}`
        );
        if (!text.includes(q)) return false;
      }

      return true;
    });
  }, [
    grupos,
    search,
    campusFilter,
    carreraFilter,
    turnoFilter,
    modalidadFilter,
    periodoFilter,
    añoFilter,
    statusFilter,
  ]);

  const hasActiveFilters =
    search !== "" ||
    campusFilter !== "Todos" ||
    carreraFilter !== "Todas" ||
    turnoFilter !== "Todos" ||
    modalidadFilter !== "Todas" ||
    periodoFilter !== "Todos" ||
    añoFilter !== "Todos" ||
    statusFilter !== "Todos";

  const clearFilters = () => {
    setSearch("");
    setCampusFilter("Todos");
    setCarreraFilter("Todas");
    setTurnoFilter("Todos");
    setModalidadFilter("Todas");
    setPeriodoFilter("Todos");
    setAñoFilter("Todos");
    setStatusFilter("Todos");
  };

  // Asesores activos del campus destino seleccionado
  const asesoresDestino = useMemo(() => {
    if (!selectedGroup) return [];
    return asesores.filter(a => a.campus === selectedGroup.campus);
  }, [asesores, selectedGroup]);

  // Leads elegibles filtrados en el modal
  const filteredEligibleLeads = useMemo(() => {
    const q = normalizeSearch(leadSearch);
    return eligibleLeads.filter(l => {
      if (!q) return true;
      const haystack = normalizeSearch(
        `${l.prospecto} ${l.celular} ${l.carrera} ${l.campusInteres} ${l.turno}`
      );
      return haystack.includes(q);
    });
  }, [eligibleLeads, leadSearch]);

  const openTransferModal = (grupo: IntercampusGroup, preselectedLeadId?: string) => {
    setSelectedGroup(grupo);
    setLeadSearch("");
    setSelectedLeadId(preselectedLeadId || "");
    setSelectedAsesorDestino("");
    setMotivo("");
    setFeedbackError(null);
  };

  const selectedLeadObj = useMemo(
    () => eligibleLeads.find(l => l.idLead === selectedLeadId) || null,
    [eligibleLeads, selectedLeadId]
  );

  const handleConfirmTransfer = () => {
    if (!selectedGroup || !selectedLeadId) {
      setFeedbackError("Selecciona el alumno que deseas transferir.");
      return;
    }

    const asesorObj = asesoresDestino.find(a => a.correo === selectedAsesorDestino);
    setFeedbackError(null);

    startTransition(async () => {
      const res = await transferirLeadAction({
        idLead: selectedLeadId,
        campusDestino: selectedGroup.campus,
        carreraDestino: selectedGroup.carrera,
        modalidadDestino: selectedGroup.modalidad,
        turnoDestino: selectedGroup.turno,
        periodoDestino: selectedGroup.periodo,
        añoDestino: selectedGroup.año,
        asesorDestinoEmail: asesorObj?.correo || "",
        asesorDestinoNombre: asesorObj?.nombre || "Todo el campus",
        motivo,
      });

      if (res.success) {
        const destLabel = asesorObj ? `${selectedGroup.campus} (${asesorObj.nombre})` : selectedGroup.campus;
        setSuccessBanner(
          `Se transfirió a ${res.prospecto} hacia ${destLabel} (${selectedGroup.carrera} • ${selectedGroup.turno}). El asesor destino ya recibió la notificación con todos sus datos.`
        );
        setSelectedGroup(null);
        router.refresh();
        setTimeout(() => setSuccessBanner(null), 8000);
      } else {
        setFeedbackError(res.error || "No se pudo completar la transferencia.");
      }
    });
  };

  const viewOptions: { id: ViewMode; label: string; icon: any; hint: string }[] = [
    { id: "radar", label: "Tabla Radar", icon: Table2, hint: "Lista compacta ordenada por cercanía a apertura" },
    { id: "match", label: "Match por Lead", icon: Sparkles, hint: "Elige el alumno y ve coincidencias automáticas" },
    { id: "matrix", label: "Matriz Carrera × Campus", icon: Grid3X3, hint: "Cuadrícula visual comparando campus lado a lado" },
    { id: "cards", label: "Tarjetas", icon: LayoutGrid, hint: "Vista clásica en tarjetas" },
  ];

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2.5">
            <ArrowRightLeft className="w-6 h-6 text-blue-600" />
            Grupos Intercampus
          </h1>
          <p className="text-slate-500 mt-1 text-sm">
            Consulta grupos en formación y aperturados en todos los campus para compactar grupos y transferir leads sin perder inscripciones.
          </p>
        </div>

        {/* Selector de pestañas principales */}
        <div className="inline-flex bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm self-start">
          <button
            type="button"
            onClick={() => setActiveTab("explorar")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === "explorar"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <Users className="w-4 h-4" />
            Explorar Grupos
            <span
              className={`px-2 py-0.5 text-xs rounded-full ${
                activeTab === "explorar"
                  ? "bg-blue-500 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {grupos.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("reporte")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === "reporte"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            Reporte y Gráficas
            <span
              className={`px-2 py-0.5 text-xs rounded-full ${
                activeTab === "reporte"
                  ? "bg-blue-500 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {transferencias.length}
            </span>
          </button>
        </div>
      </div>

      {/* Banner de éxito tras transferencia */}
      {successBanner && (
        <div className="bg-green-50 border border-green-200 text-green-800 px-5 py-4 rounded-2xl flex items-start justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0 mt-0.5" />
            <p className="text-sm font-medium">{successBanner}</p>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-green-600 hover:text-green-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeTab === "explorar" ? (
        <>
          {/* Selector de Vista (4 opciones intercambiables al gusto) + Nota de privacidad */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 mr-1">
                Elige tu vista:
              </span>
              {viewOptions.map(opt => {
                const Icon = opt.icon;
                const active = viewMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectView(opt.id)}
                    title={opt.hint}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${
                      active
                        ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                Privacidad activa (meta: <strong>8</strong>) •{" "}
                <strong className="text-blue-700">{eligibleLeads.length}</strong> leads elegibles
              </span>
            </div>
          </div>

          {/* Barra de Filtros con Chips de 1 clic (visible en Radar, Matriz y Tarjetas) */}
          {viewMode !== "match" && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              {/* Fila 1: Chips rápidos de Turno y Estatus (1 clic) */}
              <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-slate-100">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                  Turno:
                </span>
                <button
                  type="button"
                  onClick={() => setTurnoFilter("Todos")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    turnoFilter === "Todos"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  Todos
                </button>
                {filterOptions.turnos.map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTurnoFilter(turnoFilter === t ? "Todos" : t)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      turnoFilter === t
                        ? "bg-blue-600 text-white shadow-xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {t}
                  </button>
                ))}

                <div className="h-4 w-px bg-slate-200 mx-1 hidden sm:block" />

                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                  Estatus:
                </span>
                {(
                  [
                    ["Todos", "Todos"],
                    ["PROBABLE", "Casi llenos (4-7)"],
                    ["APERTURADO", "Aperturados (8+)"],
                    ["EN RIESGO", "En riesgo (1-3)"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setStatusFilter(statusFilter === val ? "Todos" : val)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      statusFilter === val
                        ? val === "PROBABLE"
                          ? "bg-amber-500 text-white"
                          : val === "APERTURADO"
                          ? "bg-green-600 text-white"
                          : val === "EN RIESGO"
                          ? "bg-red-600 text-white"
                          : "bg-slate-800 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Fila 2: Buscador + selectores complementarios */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <div className="relative lg:col-span-2">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Buscar carrera, campus, turno..."
                    className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-slate-900 bg-white"
                  />
                </div>

                <select
                  value={campusFilter}
                  onChange={e => setCampusFilter(e.target.value)}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Todos">Todos los Campus</option>
                  {filterOptions.campuses.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>

                <select
                  value={carreraFilter}
                  onChange={e => setCarreraFilter(e.target.value)}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Todas">Todas las Carreras</option>
                  {filterOptions.carreras.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>

                <select
                  value={modalidadFilter}
                  onChange={e => setModalidadFilter(e.target.value)}
                  className="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Todas">Todas Modalidades</option>
                  {filterOptions.modalidades.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>

                <div className="flex gap-1.5">
                  <select
                    value={periodoFilter}
                    onChange={e => setPeriodoFilter(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Todos">Periodos</option>
                    {filterOptions.periodos.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>

                  <select
                    value={añoFilter}
                    onChange={e => setAñoFilter(e.target.value)}
                    className="w-20 px-2 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Todos">Año</option>
                    {filterOptions.años.map(a => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="px-2.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                      title="Limpiar filtros"
                    >
                      <FilterX className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Renderizado de la Vista Seleccionada */}
          {viewMode === "radar" && (
            <RadarTableView
              grupos={filteredGrupos}
              userCampus={userCampus}
              onTransfer={g => openTransferModal(g)}
            />
          )}

          {viewMode === "match" && (
            <MatchByLeadView
              grupos={grupos}
              eligibleLeads={eligibleLeads}
              userCampus={userCampus}
              onTransferWithLead={(g, leadId) => openTransferModal(g, leadId)}
            />
          )}

          {viewMode === "matrix" && (
            <MatrixGridView
              grupos={filteredGrupos}
              userCampus={userCampus}
              onTransfer={g => openTransferModal(g)}
            />
          )}

          {viewMode === "cards" && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredGrupos.length > 0 ? (
                filteredGrupos.map(grupo => {
                  const meta = 8;
                  const cantidad = grupo.totalAlumnos;
                  const porcentaje = Math.min((cantidad / meta) * 100, 100);
                  const faltan = Math.max(0, meta - cantidad);
                  const isOwnCampus = grupo.campus === userCampus;

                  let badgeClasses = "bg-red-100 text-red-700";
                  let cardBorder = "border-red-200 hover:border-red-300";
                  let barColor = "bg-red-500";
                  let iconBg = "bg-red-50 text-red-600";
                  let StatusIcon = AlertCircle;

                  if (grupo.statusCalculado === "APERTURADO") {
                    badgeClasses = "bg-green-100 text-green-700";
                    cardBorder = "border-green-200 hover:border-green-300";
                    barColor = "bg-green-500";
                    iconBg = "bg-green-50 text-green-600";
                    StatusIcon = CheckCircle2;
                  } else if (grupo.statusCalculado === "PROBABLE") {
                    badgeClasses = "bg-amber-100 text-amber-700";
                    cardBorder = "border-amber-200 hover:border-amber-300";
                    barColor = "bg-amber-500";
                    iconBg = "bg-amber-50 text-amber-600";
                  }

                  return (
                    <div
                      key={grupo.id}
                      className={`bg-white rounded-2xl shadow-sm border p-6 flex flex-col justify-between transition-all hover:shadow-md relative ${cardBorder}`}
                    >
                      <div>
                        <div
                          className={`absolute top-4 right-4 px-2.5 py-1 text-[11px] font-bold rounded-full flex items-center gap-1 ${badgeClasses}`}
                        >
                          <StatusIcon className="w-3.5 h-3.5" />
                          {grupo.statusCalculado}
                        </div>

                        <div className="flex items-start gap-3 mb-4 pr-24">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
                            <Building2 className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                                {grupo.campus}
                              </span>
                              {isOwnCampus && (
                                <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                  Tu campus
                                </span>
                              )}
                            </div>
                            <h3 className="font-bold text-slate-800 text-base leading-snug mt-1.5">
                              {grupo.carrera}
                            </h3>
                          </div>
                        </div>

                        <div className="space-y-1.5 text-sm mb-5 bg-slate-50/70 rounded-xl p-3 border border-slate-100">
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Periodo</span>
                            <span className="font-semibold text-slate-700 text-right">
                              {grupo.periodo} {grupo.año}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Modalidad</span>
                            <span className="font-semibold text-slate-700 text-right">
                              {grupo.modalidad}
                            </span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Turno</span>
                            <span className="font-semibold text-slate-700 text-right">
                              {grupo.turno}
                            </span>
                          </div>
                        </div>

                        <div className="mb-5">
                          <div className="flex justify-between items-baseline mb-1.5">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                              Alumnos en grupo
                            </span>
                            <span className="text-lg font-extrabold text-slate-800">
                              {cantidad}{" "}
                              <span className="text-xs font-semibold text-slate-400">/ {meta} min.</span>
                            </span>
                          </div>
                          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${barColor}`}
                              style={{ width: `${porcentaje}%` }}
                            />
                          </div>
                          <p className="text-xs mt-1.5 font-medium text-slate-500">
                            {faltan > 0 ? (
                              <span>
                                Faltan <strong className="text-slate-700">{faltan}</strong> alumno{faltan === 1 ? "" : "s"} para aperturar
                              </span>
                            ) : (
                              <span className="text-green-700 font-semibold">
                                Meta de apertura alcanzada ({cantidad} alumnos)
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openTransferModal(grupo)}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-blue-600 text-white text-sm font-semibold rounded-xl transition-colors shadow-sm"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                        Transferir alumno aquí
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-full py-14 text-center bg-white rounded-2xl border border-slate-200 border-dashed">
                  <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <p className="text-lg font-semibold text-slate-600">
                    No se encontraron grupos con esos filtros
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="mt-4 px-4 py-2 bg-slate-800 text-white text-xs font-semibold rounded-xl hover:bg-slate-700 transition-colors"
                    >
                      Ver todos los grupos
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <TransferenciasAnalytics
          transferencias={transferencias}
          userRole={userRole}
          userCampus={userCampus}
        />
      )}

      {/* Modal de Transferencia */}
      {selectedGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Header del Modal */}
            <div className="bg-slate-900 px-6 py-5 flex items-start justify-between text-white">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <ArrowRightLeft className="w-5 h-5 text-blue-400" />
                  Transferir Alumno a Grupo
                </h2>
                <p className="text-xs text-slate-300 mt-1">
                  El asesor receptor recibirá el expediente completo (nombre, celular, correo e historial).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedGroup(null)}
                className="text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Contenido del Modal */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Resumen del Grupo Destino */}
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
                    Grupo Destino
                  </span>
                  <span className="text-xs font-bold text-blue-800 bg-white px-2.5 py-0.5 rounded-full border border-blue-200">
                    {selectedGroup.totalAlumnos} / 8 alumnos
                  </span>
                </div>
                <p className="font-bold text-slate-900 text-base">{selectedGroup.carrera}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-700 mt-1.5">
                  <span><strong>Campus:</strong> {selectedGroup.campus}</span>
                  <span>•</span>
                  <span><strong>Turno:</strong> {selectedGroup.turno}</span>
                  <span>•</span>
                  <span><strong>Modalidad:</strong> {selectedGroup.modalidad}</span>
                  <span>•</span>
                  <span><strong>Periodo:</strong> {selectedGroup.periodo} {selectedGroup.año}</span>
                </div>
              </div>

              {feedbackError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
                  {feedbackError}
                </div>
              )}

              {/* Paso 1: Seleccionar Lead */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-bold text-slate-700">
                    1. Lead a transferir *
                  </label>
                  {selectedLeadObj && (
                    <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                      Seleccionado: {selectedLeadObj.prospecto}
                    </span>
                  )}
                </div>

                <div className="relative mb-2">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={leadSearch}
                    onChange={e => setLeadSearch(e.target.value)}
                    placeholder="Buscar por nombre, celular o carrera..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-slate-900 bg-white"
                  />
                </div>

                <div className="border border-slate-200 rounded-xl max-h-44 overflow-y-auto divide-y divide-slate-100">
                  {filteredEligibleLeads.length > 0 ? (
                    filteredEligibleLeads.slice(0, 50).map(lead => {
                      const isSelected = selectedLeadId === lead.idLead;
                      return (
                        <button
                          key={lead.idLead}
                          type="button"
                          onClick={() => setSelectedLeadId(lead.idLead)}
                          className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2 ${
                            isSelected ? "bg-blue-50" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 text-sm truncate">
                              {lead.prospecto}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {lead.campusInteres} • {lead.carrera || "Sin carrera"} • {lead.celular}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                (lead.statusLead || "").toLowerCase() === "en seguimiento"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-blue-100 text-blue-700"
                              }`}
                            >
                              {lead.statusLead || "Nuevo lead"}
                            </span>
                            {isSelected && <UserCheck className="w-4 h-4 text-blue-600" />}
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No hay leads elegibles (Nuevo lead / En seguimiento) que coincidan con tu búsqueda.
                    </div>
                  )}
                </div>
              </div>

              {/* Paso 2: Asesor Destino */}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  2. Asesor destino en {selectedGroup.campus}
                </label>
                <select
                  value={selectedAsesorDestino}
                  onChange={e => setSelectedAsesorDestino(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  <option value="">Todo el campus (sin asignar a un asesor específico)</option>
                  {asesoresDestino.map(a => (
                    <option key={a.correo} value={a.correo}>
                      {a.nombre} ({a.rol})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-400 mt-1">
                  El asesor seleccionado (o el coordinador del campus destino) recibirá una notificación en su campana del CRM.
                </p>
              </div>

              {/* Paso 3: Motivo / Nota */}
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1.5">
                  3. Nota para el asesor receptor (opcional)
                </label>
                <textarea
                  rows={3}
                  value={motivo}
                  onChange={e => setMotivo(e.target.value)}
                  placeholder="Ej. Alumno busca turno matutino, vive cerca de este campus y ya está listo para iniciar trámite..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none resize-none"
                />
              </div>
            </div>

            {/* Footer del Modal */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isPending}
                onClick={() => setSelectedGroup(null)}
                className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:text-slate-900 rounded-xl hover:bg-slate-200/70 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isPending || !selectedLeadId}
                onClick={handleConfirmTransfer}
                className="px-5 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-xl transition-colors flex items-center gap-2 shadow-sm"
              >
                {isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Transfiriendo...
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    Confirmar Transferencia
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
