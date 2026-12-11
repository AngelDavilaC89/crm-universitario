"use client";

import { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  ArrowRightLeft,
  ArrowRight,
  Building2,
  GraduationCap,
  Calendar,
  Search,
  ExternalLink,
  CheckCircle2,
  Clock,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { normalizeSearch } from "@/lib/string-utils";

export interface TransferenciaRecord {
  idTransferencia: string;
  fecha: string;
  idLead: string;
  prospecto: string;
  periodo: string;
  año: string;
  campusOrigen: string;
  campusDestino: string;
  carreraOrigen: string;
  carreraDestino: string;
  modalidadOrigen: string;
  modalidadDestino: string;
  turnoOrigen: string;
  turnoDestino: string;
  asesorOrigen: string;
  asesorOrigenNombre: string;
  asesorDestino: string;
  asesorDestinoNombre: string;
  motivo: string;
  leido: boolean;
}

interface Props {
  transferencias: TransferenciaRecord[];
  userRole: string;
  userCampus: string;
}

export function TransferenciasAnalytics({ transferencias, userRole, userCampus }: Props) {
  const [search, setSearch] = useState("");
  const [periodoFilter, setPeriodoFilter] = useState("Todos");
  const [añoFilter, setAñoFilter] = useState("Todos");
  const [campusOrigenFilter, setCampusOrigenFilter] = useState("Todos");
  const [campusDestinoFilter, setCampusDestinoFilter] = useState("Todos");
  const [chartDimension, setChartDimension] = useState<"carrera" | "turno" | "periodo">("carrera");

  const isGlobalRole = userRole === "Dirección" || userRole === "Marketing";

  const filterOptions = useMemo(() => {
    const periodos = new Set<string>();
    const años = new Set<string>();
    const origenes = new Set<string>();
    const destinos = new Set<string>();

    transferencias.forEach(t => {
      if (t.periodo) periodos.add(t.periodo);
      if (t.año) años.add(t.año);
      if (t.campusOrigen) origenes.add(t.campusOrigen);
      if (t.campusDestino) destinos.add(t.campusDestino);
    });

    return {
      periodos: Array.from(periodos).sort(),
      años: Array.from(años).sort().reverse(),
      origenes: Array.from(origenes).sort(),
      destinos: Array.from(destinos).sort(),
    };
  }, [transferencias]);

  const filtered = useMemo(() => {
    const q = normalizeSearch(search);
    return transferencias.filter(t => {
      if (periodoFilter !== "Todos" && t.periodo !== periodoFilter) return false;
      if (añoFilter !== "Todos" && t.año !== añoFilter) return false;
      if (campusOrigenFilter !== "Todos" && t.campusOrigen !== campusOrigenFilter) return false;
      if (campusDestinoFilter !== "Todos" && t.campusDestino !== campusDestinoFilter) return false;

      if (q) {
        const haystack = [
          t.prospecto,
          t.campusOrigen,
          t.campusDestino,
          t.carreraOrigen,
          t.carreraDestino,
          t.turnoOrigen,
          t.turnoDestino,
          t.asesorOrigenNombre,
          t.asesorDestinoNombre,
          t.periodo,
          t.año,
          t.motivo,
        ]
          .map(v => normalizeSearch(v || ""))
          .join(" ");
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [transferencias, search, periodoFilter, añoFilter, campusOrigenFilter, campusDestinoFilter]);

  // Datos para gráfica 1: Enviados vs Recibidos por Campus
  const campusChartData = useMemo(() => {
    const map = new Map<string, { campus: string; enviados: number; recibidos: number }>();

    filtered.forEach(t => {
      if (t.campusOrigen) {
        if (!map.has(t.campusOrigen)) {
          map.set(t.campusOrigen, { campus: t.campusOrigen, enviados: 0, recibidos: 0 });
        }
        map.get(t.campusOrigen)!.enviados += 1;
      }
      if (t.campusDestino) {
        if (!map.has(t.campusDestino)) {
          map.set(t.campusDestino, { campus: t.campusDestino, enviados: 0, recibidos: 0 });
        }
        map.get(t.campusDestino)!.recibidos += 1;
      }
    });

    return Array.from(map.values()).sort(
      (a, b) => b.recibidos + b.enviados - (a.recibidos + a.enviados)
    );
  }, [filtered]);

  // Datos para gráfica 2: por Carrera Destino / Turno Destino / Periodo
  const breakdownChartData = useMemo(() => {
    const counts = new Map<string, number>();

    filtered.forEach(t => {
      let key = "Sin definir";
      if (chartDimension === "carrera") key = t.carreraDestino || "Sin carrera";
      else if (chartDimension === "turno") key = t.turnoDestino || "Sin turno";
      else key = `${t.periodo || "Sin periodo"} ${t.año || ""}`.trim();

      counts.set(key, (counts.get(key) || 0) + 1);
    });

    return Array.from(counts.entries())
      .map(([name, total]) => ({
        name: name.length > 26 ? name.slice(0, 24) + "…" : name,
        fullName: name,
        total,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [filtered, chartDimension]);

  // KPIs
  const kpis = useMemo(() => {
    const topRecibe = [...campusChartData].sort((a, b) => b.recibidos - a.recibidos)[0];
    const topEnvia = [...campusChartData].sort((a, b) => b.enviados - a.enviados)[0];

    const carreraCounts = new Map<string, number>();
    filtered.forEach(t => {
      if (t.carreraDestino) {
        carreraCounts.set(t.carreraDestino, (carreraCounts.get(t.carreraDestino) || 0) + 1);
      }
    });
    const topCarrera = Array.from(carreraCounts.entries()).sort((a, b) => b[1] - a[1])[0];

    return {
      total: filtered.length,
      topRecibe: topRecibe && topRecibe.recibidos > 0 ? `${topRecibe.campus} (${topRecibe.recibidos})` : "—",
      topEnvia: topEnvia && topEnvia.enviados > 0 ? `${topEnvia.campus} (${topEnvia.enviados})` : "—",
      topCarrera: topCarrera ? `${topCarrera[0]} (${topCarrera[1]})` : "—",
    };
  }, [filtered, campusChartData]);

  const canOpenLead = (t: TransferenciaRecord) => {
    if (isGlobalRole) return true;
    return t.campusDestino === userCampus;
  };

  return (
    <div className="space-y-6">
      {/* Filtros de Analítica */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar alumno, asesor, carrera..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-slate-900 bg-white"
            />
          </div>

          <select
            value={periodoFilter}
            onChange={e => setPeriodoFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="Todos">Todos los Periodos</option>
            {filterOptions.periodos.map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>

          <select
            value={añoFilter}
            onChange={e => setAñoFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="Todos">Todos los Años</option>
            {filterOptions.años.map(a => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>

          <select
            value={campusOrigenFilter}
            onChange={e => setCampusOrigenFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="Todos">Campus Origen (Todos)</option>
            {filterOptions.origenes.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={campusDestinoFilter}
            onChange={e => setCampusDestinoFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="Todos">Campus Destino (Todos)</option>
            {filterOptions.destinos.map(c => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Total Transferidos
            </span>
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-800 mt-2">{kpis.total}</p>
          <p className="text-xs text-slate-500 mt-1">Alumnos canalizados entre campus</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Campus que Más Recibe
            </span>
            <div className="w-9 h-9 rounded-xl bg-green-50 text-green-600 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-base font-bold text-slate-800 mt-3 truncate" title={kpis.topRecibe}>
            {kpis.topRecibe}
          </p>
          <p className="text-xs text-slate-500 mt-1">Mayor captación intercampus</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Campus que Más Canaliza
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <p className="text-base font-bold text-slate-800 mt-3 truncate" title={kpis.topEnvia}>
            {kpis.topEnvia}
          </p>
          <p className="text-xs text-slate-500 mt-1">Mayor envío a otros campus</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Carrera Más Demandada
            </span>
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <GraduationCap className="w-5 h-5" />
            </div>
          </div>
          <p className="text-base font-bold text-slate-800 mt-3 truncate" title={kpis.topCarrera}>
            {kpis.topCarrera}
          </p>
          <p className="text-xs text-slate-500 mt-1">Destino más frecuente</p>
        </div>
      </div>

      {/* Gráficas */}
      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Gráfica 1: Enviados vs Recibidos por Campus */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h3 className="text-base font-bold text-slate-800 mb-1">
              Transferencias por Campus (Enviados vs. Recibidos)
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Comparativa de alumnos canalizados hacia fuera vs. recibidos para compactar grupos
            </p>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={campusChartData} margin={{ top: 10, right: 16, left: -10, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis
                    dataKey="campus"
                    tick={{ fontSize: 11, fill: "#475569" }}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={50}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="enviados" name="Enviados (Origen)" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="recibidos" name="Recibidos (Destino)" fill="#2563eb" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Gráfica 2: Desglose dinámico */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  Distribución de Transferencias
                </h3>
                <p className="text-xs text-slate-500">Agrupado por destino o periodo</p>
              </div>
              <div className="inline-flex bg-slate-100 p-1 rounded-xl">
                {(["carrera", "turno", "periodo"] as const).map(dim => (
                  <button
                    key={dim}
                    type="button"
                    onClick={() => setChartDimension(dim)}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg capitalize transition-colors ${
                      chartDimension === dim
                        ? "bg-white text-blue-700 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {dim}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={breakdownChartData}
                  layout="vertical"
                  margin={{ top: 5, right: 24, left: 10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={150}
                    tick={{ fontSize: 11, fill: "#334155" }}
                  />
                  <Tooltip
                    formatter={(value: any) => [value, "Alumnos transferidos"]}
                    labelFormatter={(_, payload: any) => payload?.[0]?.payload?.fullName || ""}
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #e2e8f0",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="total" name="Transferidos" fill="#6366f1" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : null}

      {/* Tabla detallada de auditoría */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-800 text-base">Bitácora Detallada de Transferencias</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Trazabilidad exacta: de qué campus, carrera, turno y asesor salió cada alumno y hacia dónde se canalizó
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
            {filtered.length} registro{filtered.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-3">Alumno y Fecha</th>
                <th className="px-4 py-3">Periodo</th>
                <th className="px-4 py-3">Campus (Origen → Destino)</th>
                <th className="px-4 py-3">Carrera (Origen → Destino)</th>
                <th className="px-4 py-3">Turno (Origen → Destino)</th>
                <th className="px-4 py-3">Asesor (Origen → Destino)</th>
                <th className="px-4 py-3">Estatus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length > 0 ? (
                filtered.map(t => (
                  <tr key={t.idTransferencia} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                        {canOpenLead(t) ? (
                          <Link
                            href={`/leads/${t.idLead}`}
                            className="hover:text-blue-600 inline-flex items-center gap-1"
                          >
                            {t.prospecto}
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </Link>
                        ) : (
                          <span>{t.prospecto}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {t.fecha}
                      </div>
                      {t.motivo && (
                        <p className="text-[11px] text-slate-500 italic mt-1 max-w-[220px] truncate" title={t.motivo}>
                          Nota: {t.motivo}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="font-medium text-slate-700">{t.periodo || "—"}</span>
                      <div className="text-[11px] text-slate-400">{t.año}</div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 font-medium border border-amber-200">
                          {t.campusOrigen || "—"}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 font-bold border border-blue-200">
                          {t.campusDestino || "—"}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 max-w-[240px]">
                      <div className="text-slate-500 truncate" title={t.carreraOrigen}>
                        {t.carreraOrigen || "Sin carrera"}
                      </div>
                      <div className="text-slate-800 font-semibold flex items-center gap-1 mt-0.5 truncate" title={t.carreraDestino}>
                        <ArrowRight className="w-3 h-3 text-blue-500 shrink-0" />
                        {t.carreraDestino || "—"}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="text-slate-500">{t.turnoOrigen || "Sin turno"}</span>
                      <div className="text-slate-800 font-semibold flex items-center gap-1 mt-0.5">
                        <ArrowRight className="w-3 h-3 text-blue-500 shrink-0" />
                        {t.turnoDestino || "—"}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="text-slate-600">{t.asesorOrigenNombre}</div>
                      <div className="text-slate-800 font-semibold flex items-center gap-1 mt-0.5">
                        <ArrowRight className="w-3 h-3 text-blue-500 shrink-0" />
                        {t.asesorDestinoNombre}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {t.leido ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-green-50 text-green-700 font-semibold border border-green-200">
                          <CheckCircle2 className="w-3 h-3" />
                          Visto
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-orange-50 text-orange-700 font-semibold border border-orange-200">
                          <Clock className="w-3 h-3" />
                          Pendiente
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center">
                    <ArrowRightLeft className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-600">
                      Aún no hay transferencias registradas
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Cuando transfieras un alumno desde la pestaña &ldquo;Explorar Grupos&rdquo;, aquí aparecerán las gráficas y la bitácora completa.
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
