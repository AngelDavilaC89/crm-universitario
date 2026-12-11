import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { googleSheets } from "@/lib/google-sheets";
import {
  IntercampusWorkspace,
  IntercampusGroup,
  EligibleLead,
  AsesorOption,
} from "@/components/intercampus/IntercampusWorkspace";

export default async function IntercampusPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session) return null;

  const role = session.user.role || "";
  const userCampus = session.user.campus || "";
  const resolvedParams = await searchParams;
  const initialTab = resolvedParams.tab === "reporte" ? "reporte" : "explorar";

  const [allLeads, allAsesores, transferencias] = await Promise.all([
    googleSheets.getLeads(),
    googleSheets.getAsesores(),
    googleSheets.getTransferencias(),
  ]);

  // 1. Construir grupos de TODOS los campus (solo grupos en formación o aperturados: Pre-inscrito / Inscrito)
  // PRIVACIDAD: Solo se envían contadores y características del grupo, jamás nombres/teléfonos de alumnos ajenos.
  const gruposMap = new Map<string, IntercampusGroup>();

  allLeads.forEach((lead: any) => {
    if (lead.statusLead !== "Pre-inscrito" && lead.statusLead !== "Inscrito") return;

    const año = String(lead.año || "Año ?").trim();
    const periodo = String(lead.periodoInteres || "Periodo ?").trim();
    const carrera = String(lead.carreraAsignada || lead.carrera || "Carrera ?").trim();
    const turno = String(lead.turnoAsignado || lead.turno || "Turno ?").trim();
    const modalidad = String(lead.modalidad || "Modalidad ?").trim();
    const campusStr = String(lead.campusInteres || "Campus ?").trim();

    const key = `${campusStr}|${año}|${periodo}|${carrera}|${modalidad}|${turno}`;
    if (!gruposMap.has(key)) {
      gruposMap.set(key, {
        id: key,
        campus: campusStr,
        año,
        periodo,
        carrera,
        modalidad,
        turno,
        totalAlumnos: 0,
        statusCalculado: "EN RIESGO",
      });
    }

    gruposMap.get(key)!.totalAlumnos += 1;
  });

  const grupos: IntercampusGroup[] = Array.from(gruposMap.values())
    .map(g => {
      let statusCalculado: "APERTURADO" | "PROBABLE" | "EN RIESGO" = "EN RIESGO";
      if (g.totalAlumnos >= 8) statusCalculado = "APERTURADO";
      else if (g.totalAlumnos >= 4) statusCalculado = "PROBABLE";
      return { ...g, statusCalculado };
    })
    .sort((a, b) => b.totalAlumnos - a.totalAlumnos);

  // 2. Leads elegibles para transferir: ÚNICAMENTE "Nuevo lead" o "En seguimiento"
  // Si el usuario es Campus o Asesor, solo puede transferir leads de su propio campus.
  const eligibleLeads: EligibleLead[] = allLeads
    .filter((lead: any) => {
      const statusLower = String(lead.statusLead || "").trim().toLowerCase();
      const esElegible =
        statusLower === "" || statusLower === "nuevo lead" || statusLower === "en seguimiento";
      if (!esElegible) return false;

      if (role === "Campus" || role === "Asesor") {
        return lead.campusInteres === userCampus;
      }
      return true;
    })
    .map((lead: any) => ({
      idLead: String(lead.idLead || ""),
      prospecto: String(lead.prospecto || "Sin Nombre"),
      celular: String(lead.celular || ""),
      campusInteres: String(lead.campusInteres || ""),
      carrera: String(lead.carrera || ""),
      modalidad: String(lead.modalidad || ""),
      turno: String(lead.turno || ""),
      periodoInteres: String(lead.periodoInteres || ""),
      año: String(lead.año || ""),
      statusLead: String(lead.statusLead || "Nuevo lead"),
    }))
    .reverse();

  // 3. Asesores activos (sin contraseñas) para elegir asesor destino
  const asesores: AsesorOption[] = allAsesores
    .filter((a: any) => a.activo && a.correo && a.nombre)
    .map((a: any) => ({
      correo: String(a.correo),
      nombre: String(a.nombre),
      campus: String(a.campus || ""),
      rol: String(a.rol || ""),
    }));

  return (
    <IntercampusWorkspace
      grupos={grupos}
      eligibleLeads={eligibleLeads}
      asesores={asesores}
      transferencias={transferencias}
      userCampus={userCampus}
      userRole={role}
      initialTab={initialTab}
    />
  );
}
