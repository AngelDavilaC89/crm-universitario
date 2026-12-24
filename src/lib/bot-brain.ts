import {
  googleSheets,
  type BotConfigRecord,
  type BotConversacionRecord,
  type BotTurn,
} from '@/lib/google-sheets';

export interface BotExtractedLeadData {
  nombre: string;
  carrera: string;
  modalidad: string;
  turno: string;
  correo: string;
  campus: string;
}

export interface BotBrainResult {
  shouldReply: boolean;
  reason?: string;
  reply: string;
  extracted: BotExtractedLeadData;
  readyToCreateLead: boolean;
  leadCreatedId?: string;
  usedFallback: boolean;
  modelUsed?: string;
  diagnostic?: string;
}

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

function stripAcademicPrefix(normalized: string): string {
  return normalized
    .replace(/^(licenciatura en|lic\.?\s*en|lic\.?|ingenieria en|ing\.?\s*en|ing\.?|maestria en|modalidad)\s+/i, '')
    .trim();
}

function matchCatalog(raw: string, catalog: string[]): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || catalog.length === 0) return trimmed;
  const normRaw = normalizeText(trimmed.replace(/_/g, ' '));
  const strippedRaw = stripAcademicPrefix(normRaw);

  const exact = catalog.find(item => normalizeText(item) === normRaw);
  if (exact) return exact;

  if (strippedRaw) {
    const partial = catalog.find(item => stripAcademicPrefix(normalizeText(item)) === strippedRaw);
    if (partial) return partial;

    const includesMatch = catalog.find(item => {
      const n = stripAcademicPrefix(normalizeText(item));
      return n.length >= 4 && (n.includes(strippedRaw) || strippedRaw.includes(n));
    });
    if (includesMatch) return includesMatch;
  }

  return trimmed;
}

function parseMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function isBotActiveNow(config: BotConfigRecord): { active: boolean; reason: string } {
  if (!config.botActivo || config.modoHorario === 'Apagado') {
    return { active: false, reason: 'Bot desactivado manualmente desde el CRM' };
  }
  if (config.modoHorario === 'Siempre') {
    return { active: true, reason: 'Activo 24/7' };
  }

  // Modo "Fuera de horario": activo entre horarioInicio y horarioFin (hora CDMX)
  const nowParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());

  const hour = parseInt(nowParts.find(p => p.type === 'hour')?.value || '0', 10);
  const minute = parseInt(nowParts.find(p => p.type === 'minute')?.value || '0', 10);
  const nowMin = hour * 60 + minute;

  const startMin = parseMinutes(config.horarioInicio) ?? 19 * 60;
  const endMin = parseMinutes(config.horarioFin) ?? 8 * 60;

  let inWindow = false;
  if (startMin <= endMin) {
    inWindow = nowMin >= startMin && nowMin < endMin;
  } else {
    // Ventana nocturna (ej. 19:00 a 08:00 del día siguiente)
    inWindow = nowMin >= startMin || nowMin < endMin;
  }

  return inWindow
    ? { active: true, reason: `Dentro de horario activo (${config.horarioInicio}–${config.horarioFin})` }
    : { active: false, reason: `Fuera de horario del bot (${config.horarioInicio}–${config.horarioFin})` };
}

export function resolveEffectiveConfig(
  configs: BotConfigRecord[],
  campus: string
): BotConfigRecord {
  const globalCfg = configs.find(c => c.campus.toUpperCase() === 'GLOBAL');
  const campusCfg = configs.find(
    c => c.campus.toLowerCase() === String(campus || '').trim().toLowerCase()
  );

  const base: BotConfigRecord = globalCfg || {
    campus: 'GLOBAL',
    botActivo: true,
    modoHorario: 'Siempre',
    horarioInicio: '19:00',
    horarioFin: '08:00',
    nombreAsistente: 'Asistente Virtual UIN',
    mensajeBienvenida:
      '¡Hola! 👋 Soy el Asistente Virtual de la Universidad Interamericana del Norte (UIN). ¿En qué carrera o programa te gustaría recibir información?',
    promocionesVigentes: 'Consulta por nuestras becas y descuentos vigentes del periodo.',
    ofertaAcademica: 'Bachillerato, Licenciaturas escolarizadas y ejecutivas, e Ingenierías.',
    requisitosCostos: 'Sin examen de admisión. Un asesor de tu campus te brindará cotización exacta.',
    ubicacionHorarios: 'Lunes a Viernes de 8:00 a 19:00 hrs y Sábados de 8:00 a 14:00 hrs.',
    instruccionesExtra: 'Sé amable, breve y claro.',
    ultimaActualizacion: '',
    actualizadoPor: '',
  };

  if (!campusCfg) {
    return { ...base, campus: campus || base.campus };
  }

  // El switch ON/OFF y horario del campus mandan sobre GLOBAL; en textos, si un campo del campus está vacío hereda GLOBAL
  const combine = (campusVal: string, globalVal: string) => {
    const c = (campusVal || '').trim();
    const g = (globalVal || '').trim();
    if (c && g && c !== g) return `${c}\n\n[Información General UIN]:\n${g}`;
    return c || g;
  };

  return {
    campus: campusCfg.campus,
    botActivo: campusCfg.botActivo,
    modoHorario: campusCfg.modoHorario || base.modoHorario,
    horarioInicio: campusCfg.horarioInicio || base.horarioInicio,
    horarioFin: campusCfg.horarioFin || base.horarioFin,
    nombreAsistente: campusCfg.nombreAsistente || base.nombreAsistente,
    mensajeBienvenida: campusCfg.mensajeBienvenida || base.mensajeBienvenida,
    promocionesVigentes: combine(campusCfg.promocionesVigentes, base.promocionesVigentes),
    ofertaAcademica: combine(campusCfg.ofertaAcademica, base.ofertaAcademica),
    requisitosCostos: combine(campusCfg.requisitosCostos, base.requisitosCostos),
    ubicacionHorarios: combine(campusCfg.ubicacionHorarios, base.ubicacionHorarios),
    instruccionesExtra: combine(campusCfg.instruccionesExtra, base.instruccionesExtra),
    ultimaActualizacion: campusCfg.ultimaActualizacion || base.ultimaActualizacion,
    actualizadoPor: campusCfg.actualizadoPor || base.actualizadoPor,
  };
}

function buildSystemPrompt(params: {
  config: BotConfigRecord;
  campus: string;
  carrerasCatalog: string[];
  modalidadesCatalog: string[];
  currentExtracted: BotExtractedLeadData;
  alreadyCreatedLead: boolean;
}) {
  const { config, campus, carrerasCatalog, modalidadesCatalog, currentExtracted, alreadyCreatedLead } = params;

  const missing: string[] = [];
  if (!currentExtracted.nombre) missing.push('nombre completo');
  if (!currentExtracted.carrera) missing.push('carrera o programa de interés');
  if (!currentExtracted.modalidad) missing.push('modalidad (ej. Presencial, Ejecutiva, En línea o Mixto)');

  return `Eres "${config.nombreAsistente}", asistente oficial de admisiones de la Universidad Interamericana del Norte (UIN) para el campus "${campus}".

=== BASE DE CONOCIMIENTO ACTUALIZADA (USA EXCLUSIVAMENTE ESTA INFORMACIÓN) ===
1. PROMOCIONES Y BECAS VIGENTES:
${config.promocionesVigentes || 'Sin promociones específicas capturadas.'}

2. OFERTA ACADÉMICA Y MODALIDADES:
${config.ofertaAcademica || 'Consulta el catálogo oficial abajo.'}

3. CATÁLOGO OFICIAL DE CARRERAS EN CRM:
${carrerasCatalog.length ? carrerasCatalog.join(', ') : 'Bachillerato, Licenciaturas e Ingenierías UIN'}

4. MODALIDADES OFICIALES EN CRM:
${modalidadesCatalog.length ? modalidadesCatalog.join(', ') : 'Presencial, Ejecutiva, En línea, Mixto'}

5. REQUISITOS, COSTOS Y PROCESO:
${config.requisitosCostos || 'Un asesor de campus proporciona cotización personalizada.'}

6. UBICACIÓN Y HORARIOS DE ATENCIÓN:
${config.ubicacionHorarios || 'Atención de Lunes a Sábado.'}

7. INSTRUCCIONES EXTRA DE DIRECCIÓN/MARKETING:
${config.instruccionesExtra || 'Sé cordial, breve y profesional.'}

=== ESTADO ACTUAL DEL PROSPECTO ===
- Nombre detectado: ${currentExtracted.nombre || 'NO CAPTURADO'}
- Carrera detectada: ${currentExtracted.carrera || 'NO CAPTURADA'}
- Modalidad detectada: ${currentExtracted.modalidad || 'NO CAPTURADA'}
- Turno detectado: ${currentExtracted.turno || 'NO CAPTURADO'}
- Correo detectado: ${currentExtracted.correo || 'NO CAPTURADO'}
- Ya registrado en CRM: ${alreadyCreatedLead ? 'SÍ (no vuelvas a pedir sus datos básicos)' : 'NO'}
- Datos que aún faltan por recopilar: ${missing.length ? missing.join(', ') : 'NINGUNO (ya tenemos lo necesario)'}

=== REGLAS ESTRICTAS DE RESPUESTA ===
1. Habla en español de México como un asesor real: cercano, natural, cálido y con buena vibra (jamás robótico, repetitivo ni acartonado). Estilo WhatsApp breve (máximo 3-4 líneas).
2. NUNCA inventes precios exactos, fechas límite o porcentajes de beca que NO estén escritos arriba. Si preguntan por un dato exacto que no está aquí, diles con buena onda que un asesor de campus les comparte el detalle exacto en breve.
3. Si el prospecto pregunta algo fuera de tema o hace una broma (ej. "¿conoces a Batman?", "¿quién descubrió América?"), síguele brevemente la corriente con simpatía, naturalidad e ingenio, y conecta la charla de vuelta a la UIN de forma fluida (ej. "¡Claro! A Batman seguro le habría encantado estudiar Derecho o Ingeniería en la UIN 😄 ¿A ti qué carrera te llama la atención?"), sin sonar a respuesta automática y sin repetir saludos previos.
4. Primero responde de forma natural lo que el prospecto acaba de preguntar; después, si todavía no está registrado en CRM, pide de manera conversacional SOLO 1 o 2 datos faltantes (sin parecer cuestionario).
5. Si el prospecto ya proporcionó su nombre completo y su carrera/programa de interés, marca "readyToCreateLead": true y confírmale brevemente que ya canalizaste sus datos con un asesor de ${campus} (y sigue respondiendo cualquier otra duda que tenga).
6. Si ya estaba registrado en CRM, solo responde sus nuevas dudas con amabilidad y naturalidad.

=== FORMATO DE SALIDA OBLIGATORIO (JSON PURO, SIN MARKDOWN) ===
Devuelve EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta:
{
  "reply": "Tu respuesta para el prospecto",
  "extracted": {
    "nombre": "string o vacío si no lo dijo",
    "carrera": "string (usa el nombre más cercano del catálogo oficial si aplica) o vacío",
    "modalidad": "string o vacío",
    "turno": "string (Matutino/Vespertino/Nocturno/Sabatino/Dominical) o vacío",
    "correo": "string o vacío",
    "campus": "${campus}"
  },
  "readyToCreateLead": false
}`;
}

let cachedDiscoveredModels: { models: string[]; ts: number } | null = null;

async function discoverFlashModels(apiKey: string): Promise<string[]> {
  if (cachedDiscoveredModels && Date.now() - cachedDiscoveredModels.ts < 1000 * 60 * 30) {
    return cachedDiscoveredModels.models;
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return [];
    const json = await res.json();
    const list: any[] = Array.isArray(json?.models) ? json.models : [];
    const flashModels = list
      .filter(
        m =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          typeof m.name === 'string' &&
          /flash/i.test(m.name) &&
          !/image|audio|tts|live|embedding|vision-only|thinking/i.test(m.name)
      )
      .map(m => String(m.name).replace(/^models\//, ''))
      .reverse(); // Modelos más recientes suelen quedar al final

    cachedDiscoveredModels = { models: flashModels.slice(0, 6), ts: Date.now() };
    return cachedDiscoveredModels.models;
  } catch {
    return [];
  }
}

function parseJsonObjectLenient(rawText: string): any | null {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

let cachedWorkingModel: string | null = null;

async function callGeminiJson(
  systemPrompt: string,
  history: BotTurn[],
  userMessage: string
): Promise<{ ok: true; parsed: any; model: string } | { ok: false; error: string }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return { ok: false, error: 'GEMINI_API_KEY no configurada' };

  const baseCandidates = Array.from(
    new Set(
      [
        process.env.GEMINI_MODEL?.trim(),
        cachedWorkingModel,
        'gemini-flash-latest',
        'gemini-flash-lite-latest',
        'gemini-2.5-flash-lite',
        'gemini-2.5-flash',
      ].filter(Boolean) as string[]
    )
  );

  const contents = [
    ...history.slice(-10).map(turn => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: userMessage }],
    },
  ];

  const errors: string[] = [];

  const invokeModel = async (model: string, disableThinking: boolean) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const generationConfig: Record<string, any> = {
      temperature: 0.65,
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
    };
    if (disableThinking) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
        generationConfig,
      }),
    });
  };

  const tryModels = async (modelList: string[]) => {
    for (const model of modelList) {
      try {
        // Solo enviar thinkingBudget: 0 en gemini-2.5-*; los alias latest/3.x se invocan sin thinkingConfig para evitar HTTP 400
        const useThinkingZero = /^gemini-2\.5-flash/i.test(model);
        let res = await invokeModel(model, useThinkingZero);
        if (res.status === 400 && useThinkingZero) {
          res = await invokeModel(model, false);
        }

        if (!res.ok) {
          const errJson = await res.json().catch(() => null);
          const msg = errJson?.error?.message || `HTTP ${res.status}`;
          errors.push(`${model}: ${res.status} (${String(msg).slice(0, 70)})`);
          console.warn(`[Bot Brain] Gemini ${model} respondió ${res.status}:`, msg);
          continue;
        }

        const data = await res.json();
        const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
        const rawText = parts
          .filter(p => !p?.thought && typeof p?.text === 'string')
          .map(p => p.text)
          .join('')
          .trim() || parts.map(p => p?.text || '').join('').trim();

        if (!rawText) {
          errors.push(`${model}: respuesta vacía`);
          continue;
        }

        const parsed = parseJsonObjectLenient(rawText);
        if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
          cachedWorkingModel = model;
          return { ok: true as const, parsed, model };
        }
        errors.push(`${model}: JSON inesperado`);
      } catch (err: any) {
        errors.push(`${model}: ${err?.message || 'excepción'}`);
        console.warn(`[Bot Brain] Error con modelo ${model}:`, err);
      }
    }
    return null;
  };

  const firstAttempt = await tryModels(baseCandidates);
  if (firstAttempt) return firstAttempt;

  // Autodescubrimiento dinámico de modelos Flash activos disponibles para esta API key
  const discovered = (await discoverFlashModels(apiKey)).filter(m => !baseCandidates.includes(m));
  if (discovered.length > 0) {
    const secondAttempt = await tryModels(discovered);
    if (secondAttempt) return secondAttempt;
  }

  return { ok: false, error: errors[0] || 'No hubo respuesta de Gemini' };
}

function buildFallbackResponse(params: {
  config: BotConfigRecord;
  campus: string;
  userMessage: string;
  currentExtracted: BotExtractedLeadData;
  carrerasCatalog: string[];
}): { reply: string; extracted: BotExtractedLeadData; readyToCreateLead: boolean } {
  const { config, campus, userMessage, currentExtracted, carrerasCatalog } = params;
  const normMsg = normalizeText(userMessage);
  const extracted: BotExtractedLeadData = { ...currentExtracted };

  // Detección simple de correo
  const emailMatch = userMessage.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch && !extracted.correo) {
    extracted.correo = emailMatch[0];
  }

  // Detección simple de carrera desde el catálogo oficial
  if (!extracted.carrera && carrerasCatalog.length > 0) {
    const matchedCareer = carrerasCatalog.find(c => {
      const stripped = stripAcademicPrefix(normalizeText(c));
      return stripped.length >= 5 && normMsg.includes(stripped);
    });
    if (matchedCareer) extracted.carrera = matchedCareer;
  }

  // Detección simple de modalidad / turno
  if (!extracted.modalidad) {
    if (normMsg.includes('ejecutiv') || normMsg.includes('sabatin')) extracted.modalidad = 'Ejecutiva';
    else if (normMsg.includes('linea') || normMsg.includes('online')) extracted.modalidad = 'En línea';
    else if (normMsg.includes('mixt')) extracted.modalidad = 'Mixto';
    else if (normMsg.includes('presencial') || normMsg.includes('escolariz')) extracted.modalidad = 'Presencial';
  }
  if (!extracted.turno) {
    if (normMsg.includes('matutin') || normMsg.includes('manana')) extracted.turno = 'Matutino';
    else if (normMsg.includes('vespertin') || normMsg.includes('tarde')) extracted.turno = 'Vespertino';
    else if (normMsg.includes('nocturn') || normMsg.includes('noche')) extracted.turno = 'Nocturno';
    else if (normMsg.includes('sabatin') || normMsg.includes('sabado')) extracted.turno = 'Sabatino';
  }

  let infoSnippet = '';
  if (normMsg.includes('carrera') || normMsg.includes('licenciatura') || normMsg.includes('ingenieria') || normMsg.includes('programa') || normMsg.includes('oferta') || normMsg.includes('estudiar')) {
    const listaCarreras = carrerasCatalog.length
      ? `\n\nProgramas disponibles:\n• ${carrerasCatalog.slice(0, 12).join('\n• ')}`
      : '';
    infoSnippet = `${config.ofertaAcademica || 'Contamos con Bachillerato, Licenciaturas e Ingenierías.'}${listaCarreras}`;
  } else if (normMsg.includes('beca') || normMsg.includes('promo') || normMsg.includes('descuento') || normMsg.includes('costo') || normMsg.includes('precio')) {
    infoSnippet = config.promocionesVigentes || config.requisitosCostos;
  } else if (normMsg.includes('horario') || normMsg.includes('ubicacion') || normMsg.includes('donde') || normMsg.includes('direccion')) {
    infoSnippet = config.ubicacionHorarios;
  } else if (normMsg.includes('requisito') || normMsg.includes('documento') || normMsg.includes('inscri')) {
    infoSnippet = config.requisitosCostos;
  } else {
    infoSnippet = config.mensajeBienvenida || config.ofertaAcademica;
  }

  const faltantes: string[] = [];
  if (!extracted.nombre) faltantes.push('tu nombre completo');
  if (!extracted.carrera) faltantes.push('la carrera o programa que te interesa');
  if (!extracted.modalidad) faltantes.push('tu modalidad preferida (Presencial, Ejecutiva o En línea)');

  const ask =
    faltantes.length > 0
      ? `\n\nPara canalizarte con un asesor de ${campus} y compartirte el detalle exacto, ¿me compartes ${faltantes.slice(0, 2).join(' y ')}?`
      : `\n\n¡Gracias! Ya registré tus datos para que un asesor de ${campus} te contacte a la brevedad.`;

  return {
    reply: `${infoSnippet}${ask}`.trim(),
    extracted,
    readyToCreateLead: Boolean(extracted.nombre && extracted.carrera),
  };
}

/**
 * Simulador en vivo dentro del CRM (NO escribe en Google Sheets ni crea leads reales)
 */
export async function simulateBotTurn(params: {
  campus: string;
  userMessage: string;
  history: BotTurn[];
  currentExtracted: BotExtractedLeadData;
  overrideConfig?: BotConfigRecord;
}): Promise<BotBrainResult & { activeStatus: { active: boolean; reason: string } }> {
  const [configs, carrerasCatalog, modalidadesCatalog] = await Promise.all([
    googleSheets.getBotConfigs(),
    googleSheets.getCarreras().catch(() => [] as string[]),
    googleSheets.getModalidades().catch(() => [] as string[]),
  ]);

  const effective = params.overrideConfig || resolveEffectiveConfig(configs, params.campus);
  const activeStatus = isBotActiveNow(effective);

  const systemPrompt = buildSystemPrompt({
    config: effective,
    campus: params.campus,
    carrerasCatalog,
    modalidadesCatalog,
    currentExtracted: params.currentExtracted,
    alreadyCreatedLead: false,
  });

  const aiRes = await callGeminiJson(systemPrompt, params.history, params.userMessage);

  if (aiRes.ok) {
    const ext = aiRes.parsed.extracted || {};
    const merged: BotExtractedLeadData = {
      nombre: String(ext.nombre || params.currentExtracted.nombre || '').trim(),
      carrera: matchCatalog(String(ext.carrera || params.currentExtracted.carrera || '').trim(), carrerasCatalog),
      modalidad: matchCatalog(String(ext.modalidad || params.currentExtracted.modalidad || '').trim(), modalidadesCatalog),
      turno: String(ext.turno || params.currentExtracted.turno || '').trim(),
      correo: String(ext.correo || params.currentExtracted.correo || '').trim(),
      campus: params.campus,
    };

    return {
      shouldReply: true,
      reply: String(aiRes.parsed.reply || '').trim(),
      extracted: merged,
      readyToCreateLead: Boolean(aiRes.parsed.readyToCreateLead || (merged.nombre && merged.carrera)),
      usedFallback: false,
      modelUsed: aiRes.model,
      activeStatus,
    };
  }

  const fb = buildFallbackResponse({
    config: effective,
    campus: params.campus,
    userMessage: params.userMessage,
    currentExtracted: params.currentExtracted,
    carrerasCatalog,
  });

  return {
    shouldReply: true,
    reply: fb.reply,
    extracted: fb.extracted,
    readyToCreateLead: fb.readyToCreateLead,
    usedFallback: true,
    modelUsed: 'fallback-local',
    diagnostic: aiRes.error,
    activeStatus,
  };
}

/**
 * Procesador real para mensajes entrantes de WhatsApp (y futuro Messenger/Instagram)
 */
export async function processIncomingBotMessage(params: {
  idConversacion: string;
  canal: 'WhatsApp Bot' | 'Facebook Inbox' | 'Instagram DM';
  campus: string;
  telefono: string;
  profileName?: string;
  userMessage: string;
}): Promise<BotBrainResult> {
  const [configs, carrerasCatalog, modalidadesCatalog, existingConv] = await Promise.all([
    googleSheets.getBotConfigs(),
    googleSheets.getCarreras().catch(() => [] as string[]),
    googleSheets.getModalidades().catch(() => [] as string[]),
    googleSheets.getBotConversacionById(params.idConversacion),
  ]);

  const effective = resolveEffectiveConfig(configs, params.campus);
  const activeCheck = isBotActiveNow(effective);

  // Si el bot está apagado para este campus o la conversación fue pausada manualmente por un asesor, no respondemos
  if (!activeCheck.active) {
    return {
      shouldReply: false,
      reason: activeCheck.reason,
      reply: '',
      extracted: {
        nombre: existingConv?.nombreDetectado || '',
        carrera: existingConv?.carreraDetectada || '',
        modalidad: existingConv?.modalidadDetectada || '',
        turno: existingConv?.turnoDetectado || '',
        correo: existingConv?.correoDetectado || '',
        campus: params.campus,
      },
      readyToCreateLead: false,
      usedFallback: false,
    };
  }

  if (existingConv && existingConv.estado === 'Pausada') {
    return {
      shouldReply: false,
      reason: 'Conversación pausada por un asesor humano',
      reply: '',
      extracted: {
        nombre: existingConv.nombreDetectado,
        carrera: existingConv.carreraDetectada,
        modalidad: existingConv.modalidadDetectada,
        turno: existingConv.turnoDetectado,
        correo: existingConv.correoDetectado,
        campus: params.campus,
      },
      readyToCreateLead: false,
      usedFallback: false,
    };
  }

  const history: BotTurn[] = existingConv?.historial || [];
  const currentExtracted: BotExtractedLeadData = {
    nombre: existingConv?.nombreDetectado || '',
    carrera: existingConv?.carreraDetectada || '',
    modalidad: existingConv?.modalidadDetectada || '',
    turno: existingConv?.turnoDetectado || '',
    correo: existingConv?.correoDetectado || '',
    campus: existingConv?.campus || params.campus,
  };

  const alreadyCreatedLead = Boolean(existingConv?.idLeadCrm);

  const systemPrompt = buildSystemPrompt({
    config: effective,
    campus: params.campus,
    carrerasCatalog,
    modalidadesCatalog,
    currentExtracted,
    alreadyCreatedLead,
  });

  const aiRes = await callGeminiJson(systemPrompt, history, params.userMessage);

  let reply = '';
  let merged: BotExtractedLeadData = { ...currentExtracted };
  let readyToCreateLead = false;
  let usedFallback = false;
  let modelUsed = 'fallback-local';
  let diagnostic: string | undefined;

  if (aiRes.ok) {
    const ext = aiRes.parsed.extracted || {};
    reply = String(aiRes.parsed.reply || '').trim();
    merged = {
      nombre: String(ext.nombre || currentExtracted.nombre || '').trim(),
      carrera: matchCatalog(String(ext.carrera || currentExtracted.carrera || '').trim(), carrerasCatalog),
      modalidad: matchCatalog(String(ext.modalidad || currentExtracted.modalidad || '').trim(), modalidadesCatalog),
      turno: String(ext.turno || currentExtracted.turno || '').trim(),
      correo: String(ext.correo || currentExtracted.correo || '').trim(),
      campus: params.campus,
    };
    readyToCreateLead = Boolean(aiRes.parsed.readyToCreateLead || (merged.nombre && merged.carrera));
    modelUsed = aiRes.model;
  } else {
    const fb = buildFallbackResponse({
      config: effective,
      campus: params.campus,
      userMessage: params.userMessage,
      currentExtracted,
      carrerasCatalog,
    });
    reply = fb.reply;
    merged = fb.extracted;
    readyToCreateLead = fb.readyToCreateLead;
    usedFallback = true;
    diagnostic = aiRes.error;
  }

  // Crear lead automáticamente en el CRM si aún no existe y ya tenemos nombre + carrera (o readyToCreateLead)
  let leadId = existingConv?.idLeadCrm || '';
  const nombreParaCrm = merged.nombre || (readyToCreateLead && params.profileName ? params.profileName : '');

  if (!leadId && readyToCreateLead && nombreParaCrm) {
    try {
      googleSheets.invalidateCache('Leads');
      const existingLeads = await googleSheets.getLeads();
      const phone10 = cleanPhoneLast10(params.telefono);
      const dedupKey = `${normalizeText(nombreParaCrm)}|${phone10}`;

      const duplicate = existingLeads.find((l: any) => {
        const lPhone10 = cleanPhoneLast10(l.celular);
        if (phone10 && lPhone10 === phone10 && normalizeText(l.prospecto) === normalizeText(nombreParaCrm)) {
          return true;
        }
        return phone10 && lPhone10 === phone10 && String(l.medio || '').toLowerCase().includes('whatsapp');
      });

      if (duplicate && duplicate.idLead) {
        leadId = duplicate.idLead;
      } else {
        const comentarioParts = [
          `Origen: ${params.canal}`,
          merged.carrera ? `Interés detectado: ${merged.carrera}` : '',
          merged.turno ? `Turno: ${merged.turno}` : '',
          `Último mensaje: "${params.userMessage.slice(0, 140)}"`,
        ].filter(Boolean);

        leadId = await googleSheets.addLead({
          prospecto: nombreParaCrm,
          celular: params.telefono || 'Sin teléfono',
          correo: merged.correo,
          campusInteres: params.campus,
          carrera: merged.carrera || 'Por definir',
          modalidad: merged.modalidad || 'Presencial',
          turno: merged.turno,
          periodoInteres: '',
          año: new Date().getFullYear().toString(),
          medio: params.canal,
          asesor: '',
          comentario: comentarioParts.join(' | '),
        });
        console.log(`[Bot Brain] Lead creado automáticamente en CRM: ${leadId} (${nombreParaCrm} - ${params.campus})`);
      }
    } catch (err) {
      console.error('[Bot Brain] Error creando lead en CRM:', err);
    }
  }

  // Guardar historial actualizado en Bot_Conversaciones
  const nowStr = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
  const updatedHistory: BotTurn[] = (
    [
      ...history,
      { role: 'user' as const, text: params.userMessage, at: nowStr },
      { role: 'assistant' as const, text: reply, at: nowStr },
    ] satisfies BotTurn[]
  ).slice(-14);

  const convRecord: BotConversacionRecord = {
    idConversacion: params.idConversacion,
    canal: params.canal,
    campus: params.campus,
    telefono: params.telefono,
    nombreDetectado: nombreParaCrm || merged.nombre,
    carreraDetectada: merged.carrera,
    modalidadDetectada: merged.modalidad,
    turnoDetectado: merged.turno,
    correoDetectado: merged.correo,
    idLeadCrm: leadId,
    estado: leadId ? 'Lead Registrado' : 'Activa',
    historial: updatedHistory,
    ultimaInteraccion: nowStr,
  };

  try {
    const prospectoLabel = nombreParaCrm || merged.nombre || params.profileName || params.telefono;
    await Promise.allSettled([
      googleSheets.upsertBotConversacion(convRecord),
      googleSheets.appendBotMensajesHistorico([
        {
          idConversacion: params.idConversacion,
          canal: params.canal,
          campus: params.campus,
          telefono: params.telefono,
          prospecto: prospectoLabel,
          carreraDetectada: merged.carrera,
          modalidadDetectada: merged.modalidad,
          idLeadCrm: leadId,
          emisor: 'Prospecto',
          mensaje: params.userMessage,
          motorIa: '',
        },
        {
          idConversacion: params.idConversacion,
          canal: params.canal,
          campus: params.campus,
          telefono: params.telefono,
          prospecto: prospectoLabel,
          carreraDetectada: merged.carrera,
          modalidadDetectada: merged.modalidad,
          idLeadCrm: leadId,
          emisor: 'Asistente IA',
          mensaje: reply,
          motorIa: modelUsed,
        },
      ]),
    ]);
  } catch (err) {
    console.error('[Bot Brain] Error guardando conversación e histórico:', err);
  }

  return {
    shouldReply: true,
    reply,
    extracted: { ...merged, nombre: nombreParaCrm || merged.nombre },
    readyToCreateLead,
    leadCreatedId: leadId || undefined,
    usedFallback,
    modelUsed,
  };
}
