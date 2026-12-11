import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { googleSheets } from "@/lib/google-sheets";

function filterNotificationsForUser(
  transferencias: any[],
  userEmail: string,
  userCampus: string,
  role: string
) {
  const emailLower = userEmail.trim().toLowerCase();

  return transferencias.filter(t => {
    const destinoEmail = (t.asesorDestino || "").trim().toLowerCase();

    if (role === "Dirección" || role === "Marketing") {
      // Dirección/Marketing ven todas las transferencias recientes (o asignadas directamente)
      return true;
    }

    if (role === "Campus") {
      // Coordinador de campus ve todas las recibidas en su campus
      return t.campusDestino === userCampus;
    }

    if (role === "Asesor") {
      // Asesor ve las asignadas directamente a él o las enviadas a todo su campus
      if (destinoEmail) {
        return destinoEmail === emailLower;
      }
      return t.campusDestino === userCampus;
    }

    return false;
  });
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const role = session.user.role || "";
    const userCampus = session.user.campus || "";
    const userEmail = session.user.email || "";

    const allTransferencias = await googleSheets.getTransferencias();
    const relevant = filterNotificationsForUser(allTransferencias, userEmail, userCampus, role);
    const unreadCount = relevant.filter(t => !t.leido).length;

    return NextResponse.json({
      unreadCount,
      notifications: relevant.slice(0, 20),
    });
  } catch (error: any) {
    console.error("Error al consultar notificaciones:", error);
    return NextResponse.json({ unreadCount: 0, notifications: [] }, { status: 200 });
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await req.json();

    if (body.idTransferencia) {
      await googleSheets.markTransferenciaLeida(body.idTransferencia);
      return NextResponse.json({ success: true });
    }

    if (body.markAll) {
      const role = session.user.role || "";
      const userCampus = session.user.campus || "";
      const userEmail = session.user.email || "";

      const allTransferencias = await googleSheets.getTransferencias();
      const relevantUnread = filterNotificationsForUser(
        allTransferencias,
        userEmail,
        userCampus,
        role
      )
        .filter(t => !t.leido)
        .map(t => t.idTransferencia);

      await googleSheets.markTransferenciasLeidasByIds(relevantUnread);
      return NextResponse.json({ success: true, marked: relevantUnread.length });
    }

    return NextResponse.json({ error: "Parámetro inválido" }, { status: 400 });
  } catch (error: any) {
    console.error("Error actualizando notificaciones:", error);
    return NextResponse.json({ error: error.message || "Error interno" }, { status: 500 });
  }
}
