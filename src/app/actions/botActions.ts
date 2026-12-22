'use server';

import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import {
  googleSheets,
  type BotConfigRecord,
  type BotConversacionEstado,
  type BotEditableField,
  type BotTurn,
} from '@/lib/google-sheets';
import {
  simulateBotTurn,
  type BotExtractedLeadData,
} from '@/lib/bot-brain';
import {
  sendSolicitudAprobacionEmail,
  sendSolicitudResolucionEmail,
} from '@/lib/mailer';

const FIELD_LABELS: Record<BotEditableField, string> = {
  promocionesVigentes: 'Promociones y Becas Vigentes',
  ofertaAcademica: 'Oferta Académica, Modalidades e Inicios',
  requisitosCostos: 'Requisitos, Costos y Proceso de Inscripción',
  ubicacionHorarios: 'Ubicación, Horarios y Contacto de Campus',
  mensajeBienvenida: 'Mensaje de Bienvenida',
  instruccionesExtra: 'Reglas e Instrucciones Extra para la IA',
};

function isMarketingAdmin(role: string): boolean {
  const r = String(role || '').trim().toLowerCase();
  return r === 'marketing' || r === 'dirección' || r === 'direccion';
}

function isMeridaCampus(campus: string): boolean {
  const norm = String(campus || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return norm.includes('merida');
}

function canEditCampusDirectly(role: string, userCampus: string, targetCampus: string): boolean {
  if (isMarketingAdmin(role)) return true;
  if (targetCampus.toUpperCase() === 'GLOBAL') return false;
  // En Mérida, el asesor/encargado de Mérida también puede editar directamente su propio campus
  if (isMeridaCampus(userCampus) && userCampus === targetCampus) return true;
  // Resto de los campus: solo Marketing edita directamente; asesores envían solicitud de aprobación
  return false;
}

export async function saveBotConfigAction(
  config: Omit<BotConfigRecord, 'ultimaActualizacion' | 'actualizadoPor'>
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { success: false, error: 'Sesión expirada. Inicia sesión nuevamente.' };
  }

  const role = session.user.role || '';
  const userCampus = session.user.campus || '';
  if (!canEditCampusDirectly(role, userCampus, config.campus)) {
    return {
      success: false,
      error:
        'Solo Marketing puede editar directamente este campus. Usa el botón "Solicitar aprobación de promoción" para enviar tu propuesta.',
    };
  }

  try {
    await googleSheets.upsertBotConfig({
      ...config,
      actualizadoPor: session.user.name || session.user.email || 'Usuario CRM',
    });
    revalidatePath('/asistente-ia');
    return { success: true };
  } catch (error: any) {
    console.error('[Bot Actions] Error guardando Bot_Config:', error);
    return { success: false, error: error.message || 'No se pudo guardar la configuración.' };
  }
}

export async function submitBotSolicitudAction(params: {
  campus: string;
  campo: BotEditableField;
  modoAplicacion: 'agregar' | 'reemplazar';
  textoPropuesto: string;
  motivo: string;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { success: false, error: 'Sesión expirada. Inicia sesión nuevamente.' };
  }

  const role = session.user.role || '';
  const userCampus = session.user.campus || '';
  const targetCampus = isMarketingAdmin(role) ? params.campus : userCampus;

  if (!targetCampus || targetCampus.toUpperCase() === 'GLOBAL') {
    return { success: false, error: 'Selecciona un campus válido para la solicitud.' };
  }
  if (!params.textoPropuesto.trim()) {
    return { success: false, error: 'Escribe el texto de la promoción o cambio que deseas proponer.' };
  }

  try {
    const campoEtiqueta = FIELD_LABELS[params.campo] || 'Promociones y Becas Vigentes';
    const solicitud = await googleSheets.createBotSolicitud({
      campus: targetCampus,
      solicitanteNombre: session.user.name || session.user.email || 'Asesor',
      solicitanteCorreo: session.user.email || '',
      campo: params.campo,
      campoEtiqueta,
      modoAplicacion: params.modoAplicacion,
      textoPropuesto: params.textoPropuesto.trim(),
      motivo: params.motivo.trim(),
    });

    // Enviar notificación por correo a todos los administradores con rol Marketing
    const adminEmails = await googleSheets.getMarketingAdminEmails();
    const mailResult = await sendSolicitudAprobacionEmail({
      adminEmails,
      idSolicitud: solicitud.idSolicitud,
      campus: solicitud.campus,
      solicitanteNombre: solicitud.solicitanteNombre,
      solicitanteCorreo: solicitud.solicitanteCorreo,
      campoEtiqueta,
      modoAplicacion: solicitud.modoAplicacion,
      textoPropuesto: solicitud.textoPropuesto,
      motivo: solicitud.motivo,
    });

    revalidatePath('/asistente-ia');
    return {
      success: true,
      solicitud,
      emailSent: mailResult.sent,
      emailAdminsCount: adminEmails.length,
      emailNote: mailResult.sent
        ? `Correo enviado a Marketing (${adminEmails.length} destinatario${adminEmails.length === 1 ? '' : 's'}).`
        : mailResult.error || 'Guardada en el CRM (correo pendiente de configurar en Vercel).',
    };
  } catch (error: any) {
    console.error('[Bot Actions] Error creando solicitud:', error);
    return { success: false, error: error.message || 'No se pudo enviar la solicitud.' };
  }
}

export async function resolveBotSolicitudAction(params: {
  idSolicitud: string;
  decision: 'Aprobada' | 'Rechazada';
  comentarioRevision?: string;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { success: false, error: 'Sesión expirada.' };
  }

  const role = session.user.role || '';
  if (!isMarketingAdmin(role)) {
    return { success: false, error: 'Solo los administradores de Marketing pueden aprobar o rechazar solicitudes.' };
  }

  try {
    const revisadoPor = session.user.name || session.user.email || 'Marketing';
    const updated = await googleSheets.resolveBotSolicitud({
      idSolicitud: params.idSolicitud,
      decision: params.decision,
      revisadoPor,
      comentarioRevision: params.comentarioRevision,
    });

    // Notificar por correo al asesor solicitante
    const mailResult = await sendSolicitudResolucionEmail({
      solicitanteCorreo: updated.solicitanteCorreo,
      solicitanteNombre: updated.solicitanteNombre,
      idSolicitud: updated.idSolicitud,
      campus: updated.campus,
      campoEtiqueta: updated.campoEtiqueta,
      decision: params.decision,
      revisadoPor,
      comentarioRevision: params.comentarioRevision,
    });

    // Devolver también las configs frescas para actualizar la vista en vivo
    const refreshedConfigs = await googleSheets.getBotConfigs();

    revalidatePath('/asistente-ia');
    return {
      success: true,
      solicitud: updated,
      configs: refreshedConfigs,
      emailSent: mailResult.sent,
    };
  } catch (error: any) {
    console.error('[Bot Actions] Error resolviendo solicitud:', error);
    return { success: false, error: error.message || 'No se pudo resolver la solicitud.' };
  }
}

export async function toggleConversacionEstadoAction(
  idConversacion: string,
  nuevoEstado: BotConversacionEstado
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { success: false, error: 'Sesión expirada.' };
  }

  try {
    await googleSheets.setBotConversacionEstado(idConversacion, nuevoEstado);
    revalidatePath('/asistente-ia');
    return { success: true };
  } catch (error: any) {
    console.error('[Bot Actions] Error cambiando estado de conversación:', error);
    return { success: false, error: error.message || 'No se pudo actualizar el estado.' };
  }
}

export async function simulateBotChatAction(params: {
  campus: string;
  userMessage: string;
  history: BotTurn[];
  currentExtracted: BotExtractedLeadData;
  draftConfig?: BotConfigRecord;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { success: false, error: 'Sesión expirada.' };
  }

  try {
    const simCampus =
      params.campus === 'GLOBAL' ? 'Universidad Interamericana del Norte (GLOBAL)' : params.campus;
    const result = await simulateBotTurn({
      campus: simCampus,
      userMessage: params.userMessage,
      history: params.history,
      currentExtracted: params.currentExtracted,
      overrideConfig: params.draftConfig,
    });
    return { success: true, result };
  } catch (error: any) {
    console.error('[Bot Actions] Error en simulador:', error);
    return { success: false, error: error.message || 'Error ejecutando el simulador.' };
  }
}
