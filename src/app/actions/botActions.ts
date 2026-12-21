'use server';

import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import {
  googleSheets,
  type BotConfigRecord,
  type BotConversacionEstado,
  type BotTurn,
} from '@/lib/google-sheets';
import {
  simulateBotTurn,
  type BotExtractedLeadData,
} from '@/lib/bot-brain';

function canEditCampusConfig(role: string, userCampus: string, targetCampus: string): boolean {
  if (role === 'Dirección' || role === 'Marketing') return true;
  if (targetCampus.toUpperCase() === 'GLOBAL') return false;
  return (role === 'Campus' || role === 'Asesor') && userCampus === targetCampus;
}

export async function saveBotConfigAction(config: Omit<BotConfigRecord, 'ultimaActualizacion' | 'actualizadoPor'>) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return { success: false, error: 'Sesión expirada. Inicia sesión nuevamente.' };
  }

  const role = session.user.role || '';
  const userCampus = session.user.campus || '';
  if (!canEditCampusConfig(role, userCampus, config.campus)) {
    return { success: false, error: 'No tienes permisos para modificar la configuración de este campus.' };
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
    const result = await simulateBotTurn({
      campus: params.campus === 'GLOBAL' ? 'MD-Mérida' : params.campus,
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
