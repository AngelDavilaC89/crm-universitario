"use server";

import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { googleSheets } from "@/lib/google-sheets";
import { revalidatePath } from "next/cache";

export async function transferirLeadAction(input: {
  idLead: string;
  campusDestino: string;
  carreraDestino: string;
  modalidadDestino: string;
  turnoDestino: string;
  periodoDestino: string;
  añoDestino: string;
  asesorDestinoEmail?: string;
  asesorDestinoNombre?: string;
  motivo?: string;
}) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return { success: false, error: "No autorizado" };
    }

    const role = session.user.role || "";
    const userCampus = session.user.campus || "";
    const userEmail = session.user.email || "";
    const userName = session.user.name || userEmail;

    if (!input.idLead || !input.campusDestino || !input.carreraDestino) {
      return { success: false, error: "Faltan datos obligatorios para la transferencia." };
    }

    // Validar que el lead pertenece al campus del usuario (si es Asesor o Campus)
    const lead = await googleSheets.getLeadById(input.idLead);
    if (!lead) {
      return { success: false, error: "No se encontró el lead seleccionado." };
    }

    if ((role === "Asesor" || role === "Campus") && lead.campusInteres !== userCampus) {
      return { success: false, error: "Solo puedes transferir leads que pertenecen a tu campus." };
    }

    const statusLower = String(lead.statusLead || "").trim().toLowerCase();
    if (statusLower !== "" && statusLower !== "nuevo lead" && statusLower !== "en seguimiento") {
      return {
        success: false,
        error: `No se puede transferir este lead porque su estatus actual es "${lead.statusLead}". Solo se permiten leads en "Nuevo lead" o "En seguimiento".`
      };
    }

    const result = await googleSheets.transferirLead({
      idLead: input.idLead,
      campusDestino: input.campusDestino,
      carreraDestino: input.carreraDestino,
      modalidadDestino: input.modalidadDestino,
      turnoDestino: input.turnoDestino,
      periodoDestino: input.periodoDestino,
      añoDestino: input.añoDestino,
      asesorOrigenEmail: userEmail,
      asesorOrigenNombre: userName,
      asesorDestinoEmail: input.asesorDestinoEmail,
      asesorDestinoNombre: input.asesorDestinoNombre,
      motivo: input.motivo?.trim() || "",
    });

    revalidatePath("/intercampus");
    revalidatePath("/leads");
    revalidatePath(`/leads/${input.idLead}`);
    revalidatePath("/grupos");
    revalidatePath("/dashboard");

    return {
      success: true,
      idTransferencia: result.idTransferencia,
      prospecto: result.prospecto,
    };
  } catch (error: any) {
    console.error("Error al transferir lead:", error);
    return { success: false, error: error.message || "Error al realizar la transferencia." };
  }
}

export async function marcarTransferenciaLeidaAction(idTransferencia: string) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) return { success: false, error: "No autorizado" };

    await googleSheets.markTransferenciaLeida(idTransferencia);
    revalidatePath("/intercampus");
    revalidatePath("/leads");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
