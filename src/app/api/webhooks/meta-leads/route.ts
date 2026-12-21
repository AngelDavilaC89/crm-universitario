import { NextResponse } from 'next/server';
import { googleSheets } from '@/lib/google-sheets';

// Mapa de Page IDs de Meta → Campus oficial del CRM
const PAGE_ID_TO_CAMPUS: Record<string, string> = {
  '1762400594044653': 'MD-Mérida',       // UIN Campus Mérida
  '505390616482455': 'ST-Santiago',      // UIN Campus Santiago
};

function normalizeText(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function cleanPhoneLast10(val: string): string {
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function cleanPhoneDisplay(val: string): string {
  const trimmed = String(val || '').trim();
  if (!trimmed || trimmed.startsWith('<test lead:')) return trimmed;
  // Meta a veces antepone "p:+" o "+" a los números telefónicos
  const cleaned = trimmed.replace(/^p:/i, '').replace(/^\+/, '').trim();
  return cleaned || trimmed;
}

const SPANISH_LOWERCASE_WORDS = new Set([
  'a', 'al', 'con', 'de', 'del', 'e', 'el', 'en', 'la', 'las', 'los', 'o', 'para', 'por', 'sin', 'u', 'y'
]);

function formatMetaLabel(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.startsWith('<test lead:')) return trimmed;

  const spaced = trimmed.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced
    .split(' ')
    .map((word, index) => {
      if (!word) return '';
      const lower = word.toLowerCase();
      if (index > 0 && SPANISH_LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function stripAcademicPrefix(normalized: string): string {
  return normalized
    .replace(/^(licenciatura en|lic\.?\s*en|lic\.?|ingenieria en|ing\.?\s*en|ing\.?|maestria en|modalidad)\s+/i, '')
    .trim();
}

function matchCatalogValue(raw: string, catalog: string[]): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.startsWith('<test lead:')) return trimmed;

  const normRaw = normalizeText(trimmed.replace(/_/g, ' '));
  const strippedRaw = stripAcademicPrefix(normRaw);

  if (catalog.length > 0) {
    // 1. Coincidencia exacta normalizada
    const exactMatch = catalog.find(item => normalizeText(item.replace(/_/g, ' ')) === normRaw);
    if (exactMatch) return exactMatch;

    // 2. Coincidencia sin prefijos (ej. "administración_e_innovación_empresarial" → "Lic. en Administración e Innovación Empresarial")
    if (strippedRaw) {
      const strippedMatch = catalog.find(
        item => stripAcademicPrefix(normalizeText(item.replace(/_/g, ' '))) === strippedRaw
      );
      if (strippedMatch) return strippedMatch;
    }
  }

  return formatMetaLabel(trimmed);
}

function inferCampusFromText(text: string): string | null {
  const norm = normalizeText(text);
  if (!norm) return null;
  if (norm.includes('merida')) return 'MD-Mérida';
  if (norm.includes('valle alto')) return 'VA-Valle Alto';
  if (norm.includes('padre mier')) return 'PM-Padre Mier';
  if (norm.includes('eloy')) return 'EC-Eloy Cavazos';
  if (norm.includes('montemorelos')) return 'MM-Montemorelos';
  if (norm.includes('santiago')) return 'ST-Santiago';
  if (norm.includes('san nicolas')) return 'SN-San Nicolás';
  if (norm.includes('santa catarina')) return 'SC-Santa Catarina';
  if (norm.includes('reynosa')) return 'RY-Reynosa';
  if (norm.includes('tampico')) return 'TP-Tampico';
  return null;
}

/**
 * GET: Verificación inicial del Webhook por parte de Meta
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const verifyToken = process.env.META_VERIFY_TOKEN || 'uin_meta_leads_2026';

  if (mode === 'subscribe' && token === verifyToken && challenge) {
    console.log('[Meta Lead Ads] Webhook verificado exitosamente');
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({ error: 'Token de verificación inválido' }, { status: 403 });
}

/**
 * POST: Recepción en tiempo real de leads enviados por Meta Lead Ads (Facebook / Instagram)
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();

    if (body.object !== 'page' || !Array.isArray(body.entry)) {
      return NextResponse.json({ received: true, processed: 0 }, { status: 200 });
    }

    const accessToken = process.env.META_PAGE_ACCESS_TOKEN;
    if (!accessToken) {
      console.error('[Meta Lead Ads] Falta configurar META_PAGE_ACCESS_TOKEN en variables de entorno');
      return NextResponse.json({ received: true, error: 'META_PAGE_ACCESS_TOKEN no configurado' }, { status: 200 });
    }

    let processed = 0;

    // Invalidar caché una vez para checar duplicados contra datos frescos y cargar catálogos oficiales
    googleSheets.invalidateCache('Leads');
    const [existingLeads, carrerasCatalog, modalidadesCatalog] = await Promise.all([
      googleSheets.getLeads(),
      googleSheets.getCarreras().catch(() => [] as string[]),
      googleSheets.getModalidades().catch(() => [] as string[]),
    ]);
    const existingKeys = new Set(
      existingLeads.map((l: any) => `${normalizeText(l.prospecto)}|${cleanPhoneLast10(l.celular)}`)
    );
    const existingComments = existingLeads.map((l: any) => String(l.comentario || ''));

    for (const entry of body.entry) {
      const entryPageId = String(entry.id || '');
      const changes = Array.isArray(entry.changes) ? entry.changes : [];

      for (const change of changes) {
        if (change.field !== 'leadgen') continue;

        const val = change.value || {};
        const leadgenId = String(val.leadgen_id || '');
        const pageId = String(val.page_id || entryPageId || '');
        const formId = String(val.form_id || '');

        if (!leadgenId) continue;

        // Evitar duplicados si Meta reintenta el mismo leadgen_id
        if (existingComments.some(c => c.includes(`MetaID:${leadgenId}`))) {
          console.log(`[Meta Lead Ads] Lead ${leadgenId} ya existía en CRM, omitiendo.`);
          continue;
        }

        // 1. Consultar detalle real del lead en Graph API
        const leadUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(leadgenId)}?fields=id,created_time,field_data,ad_name,campaign_name,form_id,platform&access_token=${encodeURIComponent(accessToken)}`;
        const leadRes = await fetch(leadUrl, { cache: 'no-store' });
        const leadJson = await leadRes.json();

        if (!leadRes.ok || leadJson.error) {
          console.error('[Meta Lead Ads] Error leyendo lead en Graph API:', leadJson.error || leadRes.status);
          continue;
        }

        // 2. Consultar nombre del formulario (opcional, útil para trazabilidad y campus)
        let formName = '';
        if (formId) {
          try {
            const formRes = await fetch(
              `https://graph.facebook.com/v21.0/${encodeURIComponent(formId)}?fields=name&access_token=${encodeURIComponent(accessToken)}`,
              { cache: 'no-store' }
            );
            if (formRes.ok) {
              const formJson = await formRes.json();
              formName = String(formJson.name || '');
            }
          } catch {
            // No bloquear si no devuelve nombre del formulario
          }
        }

        // 3. Extraer campos del formulario (soporta nombres estándar y preguntas personalizadas)
        const fieldData: Array<{ name: string; values: string[] }> = Array.isArray(leadJson.field_data)
          ? leadJson.field_data
          : [];

        let fullName = '';
        let firstName = '';
        let lastName = '';
        let celular = '';
        let correo = '';
        let carrera = '';
        let modalidad = '';
        let turno = '';
        let ciudad = '';
        let campusField = '';
        const extraNotes: string[] = [];

        for (const item of fieldData) {
          const rawKey = String(item.name || '');
          const key = normalizeText(rawKey).replace(/_/g, ' ');
          const value = Array.isArray(item.values) ? String(item.values[0] || '').trim() : '';
          if (!value) continue;

          if (key === 'full name' || key === 'nombre completo' || key === 'nombre') {
            fullName = value;
          } else if (key === 'first name' || key === 'primer nombre') {
            firstName = value;
          } else if (key === 'last name' || key === 'apellido' || key === 'apellidos') {
            lastName = value;
          } else if (
            key.includes('whatsapp') ||
            key.includes('phone') ||
            key.includes('telefono') ||
            key.includes('celular')
          ) {
            celular = value;
          } else if (key.includes('email') || key.includes('correo')) {
            correo = value;
          } else if (key.includes('modalidad')) {
            modalidad = value;
          } else if (key.includes('turno') || key.includes('horario')) {
            turno = value;
          } else if (key.includes('campus') || key.includes('plantel')) {
            campusField = value;
          } else if (
            key.includes('licenciatura') ||
            key.includes('carrera') ||
            key.includes('maestria') ||
            key.includes('posgrado') ||
            key.includes('bachillerato') ||
            key.includes('prepa') ||
            key.includes('programa')
          ) {
            carrera = value;
          } else if (key === 'city' || key.includes('ciudad') || key.includes('municipio')) {
            ciudad = value;
          } else {
            extraNotes.push(`${rawKey}: ${value}`);
          }
        }

        const prospecto = (fullName || `${firstName} ${lastName}`.trim() || 'Lead Meta').trim();
        const celularLimpio = cleanPhoneDisplay(celular);
        const carreraLimpia = matchCatalogValue(carrera, carrerasCatalog);
        const modalidadLimpia = modalidad
          ? matchCatalogValue(modalidad, modalidadesCatalog)
          : 'Presencial';
        const turnoLimpio = formatMetaLabel(turno);
        const campaignName = String(leadJson.campaign_name || '');
        const adName = String(leadJson.ad_name || '');
        const platform = String(leadJson.platform || '').toLowerCase();

        // Determinar Campus de Interés (1. campo del formulario, 2. Page ID, 3. nombre del form/campaña)
        const campusInteres =
          inferCampusFromText(campusField) ||
          PAGE_ID_TO_CAMPUS[pageId] ||
          inferCampusFromText(formName) ||
          inferCampusFromText(campaignName) ||
          campusField ||
          'MD-Mérida';

        // Determinar Medio según plataforma (ig = Instagram, fb/default = Facebook)
        const medio = platform === 'ig' ? 'Instagram' : 'Facebook';

        // Evitar duplicados por nombre + últimos 10 dígitos de celular
        const phone10 = cleanPhoneLast10(celularLimpio);
        const dedupKey = `${normalizeText(prospecto)}|${phone10}`;
        if (phone10 && existingKeys.has(dedupKey)) {
          console.log(`[Meta Lead Ads] Duplicado omitido: ${prospecto} (${celularLimpio})`);
          continue;
        }

        // Construir comentario descriptivo para el asesor
        const comentarioPartes = [
          `Origen: Meta Lead Ads (${medio})`,
          formName ? `Formulario: ${formName}` : '',
          campaignName ? `Campaña: ${campaignName}` : '',
          adName ? `Anuncio: ${adName}` : '',
          ciudad ? `Ciudad: ${ciudad}` : '',
          ...extraNotes,
          `MetaID:${leadgenId}`,
        ].filter(Boolean);

        await googleSheets.addLead({
          prospecto,
          celular: celularLimpio || 'Sin teléfono',
          correo,
          campusInteres,
          carrera: carreraLimpia,
          modalidad: modalidadLimpia,
          turno: turnoLimpio,
          periodoInteres: '',
          año: new Date().getFullYear().toString(),
          medio,
          asesor: '',
          comentario: comentarioPartes.join(' | '),
        });

        existingKeys.add(dedupKey);
        existingComments.push(`MetaID:${leadgenId}`);
        processed += 1;
        console.log(`[Meta Lead Ads] Lead insertado en CRM: ${prospecto} → ${campusInteres} (${medio})`);
      }
    }

    return NextResponse.json({ received: true, processed }, { status: 200 });
  } catch (error: any) {
    console.error('[Meta Lead Ads] Error procesando webhook:', error);
    // Devolver 200 para evitar reintentos infinitos de Meta mientras se diagnostica
    return NextResponse.json({ received: true, error: error.message || 'Error interno' }, { status: 200 });
  }
}
