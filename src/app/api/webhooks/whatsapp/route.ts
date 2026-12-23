import { NextResponse } from 'next/server';
import { processIncomingBotMessage } from '@/lib/bot-brain';

// Deduplicación en memoria para evitar doble respuesta si Meta reintenta el mismo webhook
const processedMessageIds = new Map<string, number>();
const DEDUP_TTL_MS = 1000 * 60 * 10; // 10 minutos

function isDuplicateMessageId(msgId: string): boolean {
  const now = Date.now();
  for (const [k, ts] of processedMessageIds.entries()) {
    if (now - ts > DEDUP_TTL_MS) processedMessageIds.delete(k);
  }
  if (processedMessageIds.has(msgId)) return true;
  processedMessageIds.set(msgId, now);
  return false;
}

function isPhoneNumberIdAllowed(incomingPhoneNumberId: string): boolean {
  const allowed = new Set<string>();
  const singleId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  if (singleId) allowed.add(singleId);

  const multiRaw = (process.env.WHATSAPP_ALLOWED_PHONE_IDS || '').trim();
  if (multiRaw) {
    multiRaw
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .forEach(id => allowed.add(id));
  }

  try {
    const rawMap = process.env.WHATSAPP_PHONE_CAMPUS_MAP;
    if (rawMap) {
      const parsed = JSON.parse(rawMap) as Record<string, string>;
      Object.keys(parsed).forEach(k => allowed.add(k.trim()));
    }
  } catch {
    // Ignorar
  }

  // Candado de seguridad: si no hay ningún Phone Number ID autorizado explícitamente, no responder a ningún número productivo
  if (allowed.size === 0) return false;
  return allowed.has(incomingPhoneNumberId.trim());
}

function resolveCampusForPhoneNumberId(phoneNumberId: string): string {
  try {
    const rawMap = process.env.WHATSAPP_PHONE_CAMPUS_MAP;
    if (rawMap) {
      const parsed = JSON.parse(rawMap) as Record<string, string>;
      if (parsed[phoneNumberId]) return parsed[phoneNumberId];
    }
  } catch {
    // Ignorar si el JSON no está definido o tiene formato distinto
  }
  return process.env.WHATSAPP_DEFAULT_CAMPUS || 'MD-Mérida';
}

function normalizeMexicanPhoneForStorage(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  // En México, WhatsApp suele enviar 521 + 10 dígitos; guardamos 52 + 10 dígitos para consistencia con el CRM
  if (digits.length === 13 && digits.startsWith('521')) {
    return `52${digits.slice(3)}`;
  }
  return digits;
}

async function sendWhatsAppText(params: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  text: string;
}): Promise<boolean> {
  const { phoneNumberId, accessToken, to, text } = params;
  const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`;

  const attemptSend = async (recipient: string) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient,
        type: 'text',
        text: {
          preview_url: false,
          body: text,
        },
      }),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, json };
  };

  const first = await attemptSend(to);
  if (first.ok) return true;

  // Quirk clásico de WhatsApp Cloud API en México (521XXXXXXXXXX vs 52XXXXXXXXXX)
  const digits = String(to).replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('521')) {
    const altRecipient = `52${digits.slice(3)}`;
    const retry = await attemptSend(altRecipient);
    if (retry.ok) return true;
    console.error('[WhatsApp Bot] Error enviando respuesta (reintento 52):', retry.status, retry.json);
    return false;
  }

  console.error('[WhatsApp Bot] Error enviando respuesta:', first.status, first.json);
  return false;
}

async function markWhatsAppAsRead(phoneNumberId: string, accessToken: string, messageId: string) {
  try {
    await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
      }),
    });
  } catch {
    // No bloquear el flujo si falla el check azul
  }
}

/**
 * GET: Verificación del Webhook de WhatsApp Cloud API en Meta Developers
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const expectedToken =
    process.env.WHATSAPP_VERIFY_TOKEN ||
    process.env.META_VERIFY_TOKEN ||
    'uin_meta_leads_2026';

  if (mode === 'subscribe' && token === expectedToken && challenge) {
    console.log('[WhatsApp Bot] Webhook verificado exitosamente');
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({ error: 'Token de verificación inválido' }, { status: 403 });
}

/**
 * POST: Recepción en tiempo real de mensajes de WhatsApp Cloud API
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) {
      return NextResponse.json({ received: true, processed: 0 }, { status: 200 });
    }

    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
    let processed = 0;

    for (const entry of body.entry) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        if (change.field !== 'messages') continue;
        const value = change.value || {};
        const phoneNumberId = String(value?.metadata?.phone_number_id || '');
        const messages = Array.isArray(value.messages) ? value.messages : [];
        const contacts = Array.isArray(value.contacts) ? value.contacts : [];

        if (!messages.length || !phoneNumberId) continue;

        // Candado estricto: ignorar completamente cualquier número de WhatsApp de la UIN que NO esté autorizado explícitamente
        if (!isPhoneNumberIdAllowed(phoneNumberId)) {
          console.log(`[WhatsApp Bot] Ignorando mensaje de phone_number_id no autorizado: ${phoneNumberId}`);
          continue;
        }

        for (const msg of messages) {
          const msgId = String(msg.id || '');
          const from = String(msg.from || '');
          if (!msgId || !from) continue;

          if (isDuplicateMessageId(msgId)) {
            continue;
          }

          // Extraer texto según el tipo de mensaje
          let userText = '';
          if (msg.type === 'text') {
            userText = String(msg?.text?.body || '').trim();
          } else if (msg.type === 'button') {
            userText = String(msg?.button?.text || '').trim();
          } else if (msg.type === 'interactive') {
            userText = String(
              msg?.interactive?.button_reply?.title ||
                msg?.interactive?.list_reply?.title ||
                ''
            ).trim();
          } else {
            userText = '[El prospecto envió un archivo o nota de voz]';
          }

          if (!userText) continue;

          const contactObj = contacts.find((c: any) => String(c.wa_id || '') === from) || contacts[0];
          const profileName = String(contactObj?.profile?.name || '').trim();
          const campus = resolveCampusForPhoneNumberId(phoneNumberId);
          const cleanPhone = normalizeMexicanPhoneForStorage(from);

          if (accessToken && phoneNumberId) {
            void markWhatsAppAsRead(phoneNumberId, accessToken, msgId);
          }

          const brainResult = await processIncomingBotMessage({
            idConversacion: `wa:${cleanPhone}`,
            canal: 'WhatsApp Bot',
            campus,
            telefono: cleanPhone,
            profileName,
            userMessage: userText,
          });

          if (brainResult.shouldReply && brainResult.reply) {
            if (!accessToken || !phoneNumberId) {
              console.warn('[WhatsApp Bot] Falta WHATSAPP_ACCESS_TOKEN o phoneNumberId para responder');
            } else {
              await sendWhatsAppText({
                phoneNumberId,
                accessToken,
                to: from,
                text: brainResult.reply,
              });
            }
          }

          processed += 1;
        }
      }
    }

    return NextResponse.json({ received: true, processed }, { status: 200 });
  } catch (error: any) {
    console.error('[WhatsApp Bot] Error procesando webhook:', error);
    // Siempre responder 200 para evitar tormentas de reintentos de Meta
    return NextResponse.json({ received: true, error: error.message || 'Error interno' }, { status: 200 });
  }
}
