import { GoogleSpreadsheet } from 'google-spreadsheet';
import { JWT } from 'google-auth-library';

export class GoogleSheetsService {
  private doc: GoogleSpreadsheet;
  private initPromise: Promise<void> | null = null;
  private lastInitTime = 0;
  private rowsCache: Record<string, { time: number, promise: Promise<any[]> }> = {};
  private readonly CACHE_TTL = 30 * 1000; // 30 segundos

  constructor() {
    const serviceAccountAuth = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const sheetId = process.env.GOOGLE_SHEET_ID;
    if (!sheetId) throw new Error("GOOGLE_SHEET_ID no está configurado en .env.local");

    this.doc = new GoogleSpreadsheet(sheetId, serviceAccountAuth);
  }

  // Método para cargar la información del documento (con Caché Inteligente)
  async init() {
    const now = Date.now();
    if (this.initPromise && (now - this.lastInitTime < this.CACHE_TTL)) {
      return this.initPromise;
    }

    this.initPromise = this.doc.loadInfo().then(() => {
      this.lastInitTime = Date.now();
    }).catch(err => {
      this.initPromise = null;
      throw err;
    });

    return this.initPromise;
  }

  // Invalidar caché cuando hay escrituras
  invalidateCache(sheetTitle?: string) {
    if (sheetTitle) {
      delete this.rowsCache[sheetTitle];
    } else {
      this.rowsCache = {};
    }
  }

  // Obtener filas con caché
  async getCachedRows(sheetTitle: string) {
    await this.init();
    const sheet = this.doc.sheetsByTitle[sheetTitle];
    if (!sheet) return [];

    const now = Date.now();
    if (this.rowsCache[sheetTitle] && (now - this.rowsCache[sheetTitle].time < this.CACHE_TTL)) {
      return this.rowsCache[sheetTitle].promise;
    }

    // eslint-disable-next-line no-async-promise-executor
    const promise = new Promise<any[]>(async (resolve, reject) => {
      try {
        const rows = await sheet.getRows();
        resolve(rows);
      } catch (err) {
        delete this.rowsCache[sheetTitle];
        reject(err);
      }
    });

    this.rowsCache[sheetTitle] = {
      time: now,
      promise
    };

    return promise;
  }

  // Ejemplo: Obtener todos los Asesores (para validar login)
  async getAsesores() {
    const rows = await this.getCachedRows('Asesores');
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch (e) {
        return undefined;
      }
    };

    return rows.map(row => ({
      correo: safeGet(row, 'Correo'),
      nombre: safeGet(row, 'Nombre'),
      campus: safeGet(row, 'Campus'),
      rol: safeGet(row, 'Rol'),
      password: safeGet(row, 'Contraseña'), // Columna para la contraseña hasheada
      activo: String(safeGet(row, 'Activo')).trim().toLowerCase() === 'verdadero' || String(safeGet(row, 'Activo')).trim().toLowerCase() === 'true' || String(safeGet(row, 'Activo')).trim().toLowerCase() === 'sí' || String(safeGet(row, 'Activo')).trim().toLowerCase() === 'si' || String(safeGet(row, 'Activo')).trim() === '1',
    }));
  }

  async getAsesoresMap() {
    const asesores = await this.getAsesores();
    return asesores.reduce((acc: any, asesor: any) => {
      if (asesor.correo && asesor.nombre) {
        acc[asesor.correo.trim().toLowerCase()] = asesor.nombre;
      }
      return acc;
    }, {});
  }

  // Actualizar la contraseña de un Asesor
  async updateAsesorPassword(email: string, hashedPassword: string) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Asesores'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();

    const rows = await sheet.getRows();
    const row = rows.find(r => {
      try {
        return r.get('Correo')?.trim().toLowerCase() === email.trim().toLowerCase();
      } catch (e) {
        return false;
      }
    });
    
    if (row) {
      row.set('Contraseña', hashedPassword);
      await row.save();
      this.invalidateCache('Asesores'); // <-- INVALIDAR CACHÉ
      return true;
    }
    return false;
  }

  // Actualizar la fecha y hora de último acceso
  async updateLastAccess(email: string) {
    try {
      await this.init();
      const sheet = this.doc.sheetsByTitle['Asesores'];
      if (!sheet) return false;

      await sheet.loadHeaderRow(); // Asegurar que reconoce nuevas columnas

      const rows = await sheet.getRows();
      const row = rows.find(r => {
        try {
          return r.get('Correo')?.trim().toLowerCase() === email.trim().toLowerCase();
        } catch (e) {
          return false;
        }
      });
      
      if (row) {
        const now = new Date();
        const formattedDate = now.toLocaleString('es-MX', { 
          timeZone: 'America/Mexico_City',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        
        row.set('Ultimo acceso', formattedDate);
        await row.save();
        this.invalidateCache('Asesores'); // <-- INVALIDAR CACHÉ
        return true;
      }
      return false;
    } catch (error) {
      console.error("Error al actualizar último acceso:", error);
      return false;
    }
  }

  // Ejemplo: Obtener Leads
  async getLeads() {
    const [rows, asesorMap] = await Promise.all([
      this.getCachedRows('Leads'),
      this.getAsesoresMap()
    ]);
    const validRows = rows.filter(r => r.get('ID Lead') || r.get('Prospecto'));
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch (e) {
        return undefined;
      }
    };

    return validRows.map(row => ({
      idLead: safeGet(row, 'ID Lead'),
      fecha: safeGet(row, 'Fecha'),
      prospecto: safeGet(row, 'Prospecto'),
      celular: safeGet(row, 'Celular'),
      correo: safeGet(row, 'Correo'),
      campusInteres: safeGet(row, 'Campus de Interés'),
      carrera: safeGet(row, 'Carrera'),
      modalidad: safeGet(row, 'Modalidad'),
      turno: safeGet(row, 'Turno'),
      periodoInteres: safeGet(row, 'Periodo de Interés'),
      año: safeGet(row, 'Año'),
      medio: safeGet(row, 'Medio'),
      asesor: safeGet(row, 'Asesor'),
      etapa: safeGet(row, 'Etapa'),
      comentario: safeGet(row, 'Comentario'),
      ultimaActualizacion: safeGet(row, 'Fecha de última actualización'),
      statusLead: safeGet(row, 'Status Lead'),
      folioPapeleria: safeGet(row, 'Folio de Pago Papeleria'),
      montoPapeleria: safeGet(row, 'Monto Papelería'),
      folioColegiatura: safeGet(row, 'Folio de Pago Colegiatura'),
      montoColegiatura: safeGet(row, 'Monto Colegiatura'),
      turnoAsignado: safeGet(row, 'Turno Asignado'),
      carreraAsignada: safeGet(row, 'Carrera Asignada'),
      statusColegiatura: safeGet(row, 'Status Colegiatura'),
      llamadaCalidad: safeGet(row, 'Llamada de Calidad'),
      inscritoPor: safeGet(row, 'Inscrito Por'),
      asesorNombre: asesorMap[safeGet(row, 'Asesor')?.trim()?.toLowerCase()] || safeGet(row, 'Asesor'),
      inscritoPorNombre: asesorMap[safeGet(row, 'Inscrito Por')?.trim()?.toLowerCase()] || safeGet(row, 'Inscrito Por'),
      accionRecuperacion: safeGet(row, 'Acción de Recuperación'),
      fechaAccionRecuperacion: safeGet(row, 'Fecha de Acción de Recuperación'),
      accionVencidaSinSeguimiento: safeGet(row, 'Acción Vencida sin Seguimiento')
    }));
  }

  // Obtener catálogos para los formularios
  async getCampus() {
    const rows = await this.getCachedRows('Campus');
    return rows.filter(r => {
      const act = String(r.get('Activo')).trim().toLowerCase();
      return act === 'verdadero' || act === 'true' || act === 'sí' || act === 'si' || act === '1';
    }).map(r => r.get('Campus'));
  }

  async getCarreras() {
    const rows = await this.getCachedRows('Carreras');
    return rows.filter(r => {
      const act = String(r.get('Activo')).trim().toLowerCase();
      return act === 'verdadero' || act === 'true' || act === 'sí' || act === 'si' || act === '1';
    }).map(r => r.get('Carrera'));
  }

  async getModalidades() {
    const rows = await this.getCachedRows('Modalidades');
    const activas = rows.filter(r => {
      const act = String(r.get('Activo')).trim().toLowerCase();
      return act === 'verdadero' || act === 'true' || act === 'sí' || act === 'si' || act === '1';
    }).map(r => r.get('Modalidad'));
    // Eliminar duplicados para que "Mixto" solo salga una vez
    return Array.from(new Set(activas));
  }

  async getTurnos() {
    return ['Matutino', 'Vespertino', 'Nocturno', 'Sabatino', 'Dominical'];
  }

  async getMedios() {
    const rows = await this.getCachedRows('Medios');
    return rows.filter(r => {
      const act = String(r.get('Activo')).trim().toLowerCase();
      return act === 'verdadero' || act === 'true' || act === 'sí' || act === 'si' || act === '1';
    }).map(r => r.get('Medio'));
  }

  // Agregar un nuevo Lead
  async addLead(leadData: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) throw new Error("No se encontró la hoja 'Leads'");

    // Forzar lectura de encabezados por si el usuario acaba de agregar columnas
    await sheet.loadHeaderRow();

    // Generar ID de forma simple: L-Timestamp
    const newId = `L-${Date.now()}`;
    const fechaActual = new Date().toLocaleDateString('es-MX');

    await sheet.addRow({
      'ID Lead': newId,
      'Fecha': fechaActual,
      'Prospecto': leadData.prospecto,
      'Celular': leadData.celular,
      'Correo': leadData.correo,
      'Campus de Interés': leadData.campusInteres,
      'Carrera': leadData.carrera,
      'Modalidad': leadData.modalidad,
      'Turno': leadData.turno,
      'Periodo de Interés': leadData.periodoInteres,
      'Año': leadData.año,
      'Medio': leadData.medio,
      'Asesor': leadData.asesor,
      'Etapa': 'Nuevo lead',
      'Comentario': leadData.comentario,
      'Fecha de última actualización': fechaActual,
      'Status Lead': 'Nuevo lead'
    });

    this.invalidateCache('Leads'); // <-- INVALIDAR CACHÉ
    return newId;
  }

  // Obtener un Lead específico por su ID
  async getLeadById(idLead: string) {
    const leads = await this.getLeads();
    return leads.find(l => l.idLead === idLead) || null;
  }

  // Actualizar el estatus de un Lead
  async updateLeadStatus(idLead: string, newStatus: string) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) return false;

    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      row.set('Status Lead', newStatus);
      row.set('Fecha de última actualización', new Date().toLocaleDateString('es-MX'));
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Pre-inscribir un Lead (Etapa 1 - Guarda papelería y turno final)
  async preInscribirLead(idLead: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) return false;

    // Cargar encabezados para reconocer las nuevas columnas
    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      row.set('Status Lead', 'Pre-inscrito');
      row.set('Fecha de última actualización', new Date().toLocaleDateString('es-MX'));
      
      // Guardar las nuevas 4 columnas de la Etapa 1
      row.set('Folio de Pago Papeleria', data.folioPapeleria);
      row.set('Monto Papelería', data.montoPapeleria);
      row.set('Carrera Asignada', data.carreraAsignada);
      row.set('Turno Asignado', data.turnoAsignado);
      if (data.inscritoPor) {
        row.set('Inscrito Por', data.inscritoPor);
      }
      
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Editar Pre-inscripción (Etapa 1 - Modificar papelería y turno/carrera final)
  async updatePreInscripcion(idLead: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      if (data.montoPapeleria !== undefined) row.set('Monto Papelería', data.montoPapeleria);
      if (data.carreraAsignada) row.set('Carrera Asignada', data.carreraAsignada);
      if (data.turnoAsignado) row.set('Turno Asignado', data.turnoAsignado);
      // El folio normalmente no se cambia, pero por si acaso
      if (data.folioPapeleria) row.set('Folio de Pago Papeleria', data.folioPapeleria);
      if (data.inscritoPor) row.set('Inscrito Por', data.inscritoPor);
      
      row.set('Fecha de última actualización', new Date().toLocaleDateString('es-MX'));
      
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Actualizar datos de contacto e interés académico del lead
  async updateLeadInfo(idLead: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      if (data.prospecto !== undefined) row.set('Prospecto', data.prospecto);
      if (data.celular !== undefined) row.set('Celular', data.celular);
      if (data.correo !== undefined) row.set('Correo', data.correo);
      if (data.carrera) row.set('Carrera', data.carrera);
      if (data.campusInteres) row.set('Campus de Interés', data.campusInteres);
      if (data.periodoInteres) row.set('Periodo de Interés', data.periodoInteres);
      if (data.año) row.set('Año', data.año);
      if (data.modalidad) row.set('Modalidad', data.modalidad);
      
      row.set('Fecha de última actualización', new Date().toLocaleDateString('es-MX'));
      
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Completar Inscripción (Etapa 2 - Guarda colegiatura y resolución)
  async completarInscripcionLead(idLead: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      // Si la decisión fue positiva
      if (data.statusColegiatura === "Convenio de Pago Primera colegiatura" || data.statusColegiatura === "Pago Completado") {
        row.set('Status Lead', 'Inscrito');
      } else {
        // Si pidió devolución o decidió no continuar
        row.set('Status Lead', 'Baja');
      }
      
      row.set('Fecha de última actualización', new Date().toLocaleDateString('es-MX'));
      row.set('Folio de Pago Colegiatura', data.folioColegiatura);
      row.set('Monto Colegiatura', data.montoColegiatura);
      row.set('Status Colegiatura', data.statusColegiatura);
      if (data.inscritoPor) {
        row.set('Inscrito Por', data.inscritoPor);
      }
      
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Llamada de Calidad (Gate antes de pagar Colegiatura)
  async registrarLlamadaCalidad(idLead: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      if (data.decision === 'Confirmado') {
        row.set('Llamada de Calidad', 'Confirmado');
      } else {
        row.set('Llamada de Calidad', 'Declinó');
        row.set('Status Lead', 'Baja de Calidad');
        row.set('Status Colegiatura', data.motivo); // Guardamos el motivo aquí para reutilizar
      }
      
      row.set('Fecha de última actualización', new Date().toLocaleDateString('es-MX'));
      
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Obtener todos los seguimientos
  async getAllSeguimientos() {
    const [rows, asesorMap] = await Promise.all([
      this.getCachedRows('Seguimientos'),
      this.getAsesoresMap()
    ]);
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch (e) {
        return undefined;
      }
    };

    const validRows = rows.filter(r => safeGet(r, 'ID Seguimiento') || safeGet(r, 'ID Lead') || safeGet(r, 'Comentario'));
    return validRows.map(row => ({
      idSeguimiento: safeGet(row, 'ID Seguimiento'),
      idLead: safeGet(row, 'ID Lead'),
      fecha: safeGet(row, 'Fecha seguimiento'),
      tipoContacto: safeGet(row, 'Medio contacto'),
      comentario: safeGet(row, 'Comentario'),
      resultado: safeGet(row, 'Resultado'),
      proximaAccion: safeGet(row, 'Próxima acción'),
      fechaProxima: safeGet(row, 'Fecha próxima acción'),
      asesor: safeGet(row, 'Asesor'),
      asesorNombre: asesorMap[safeGet(row, 'Asesor')?.trim()?.toLowerCase()] || safeGet(row, 'Asesor')
    })).reverse();
  }

  // Obtener seguimientos de un Lead
  async getSeguimientos(idLead: string) {
    const [rows, asesorMap] = await Promise.all([
      this.getCachedRows('Seguimientos'),
      this.getAsesoresMap()
    ]);
    
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch (e) {
        return undefined;
      }
    };

    return rows
      .filter(r => safeGet(r, 'ID Lead') === idLead && (safeGet(r, 'ID Seguimiento') || safeGet(r, 'Comentario')))
      .map(row => ({
        idSeguimiento: safeGet(row, 'ID Seguimiento'),
        idLead: safeGet(row, 'ID Lead'),
        fecha: safeGet(row, 'Fecha seguimiento'),
        tipoContacto: safeGet(row, 'Medio contacto'),
        comentario: safeGet(row, 'Comentario'),
        resultado: safeGet(row, 'Resultado'),
        proximaAccion: safeGet(row, 'Próxima acción'),
        fechaProxima: safeGet(row, 'Fecha próxima acción'),
        asesor: safeGet(row, 'Asesor'),
        asesorNombre: asesorMap[safeGet(row, 'Asesor')?.trim()?.toLowerCase()] || safeGet(row, 'Asesor')
      }))
      .reverse(); // Para que salgan los más nuevos primero
  }

  // Agregar un Seguimiento
  async addSeguimiento(data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Seguimientos'];
    if (!sheet) throw new Error("No se encontró la hoja 'Seguimientos'");

    const newId = `S-${Date.now()}`;
    
    await sheet.addRow({
      'ID Seguimiento': newId,
      'ID Lead': data.idLead,
      'Fecha seguimiento': new Date().toLocaleDateString('es-MX') + ' ' + new Date().toLocaleTimeString('es-MX'),
      'Medio contacto': data.tipoContacto,
      'Comentario': data.comentario,
      'Resultado': data.resultado,
      'Próxima acción': data.proximaAccion,
      'Fecha próxima acción': data.fechaProxima,
      'Asesor': data.asesor
    });

    // Actualizar también la fecha de última actualización en el Lead principal y su estatus si es necesario
    await this.updateLeadStatus(data.idLead, data.nuevoEstatus || 'En seguimiento');

    this.invalidateCache('Seguimientos');
    return newId;
  }

  // Actualizar un Seguimiento existente
  async updateSeguimiento(idSeguimiento: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Seguimientos'];
    if (!sheet) return false;

    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Seguimiento') === idSeguimiento);
    
    if (row) {
      row.set('Medio contacto', data.tipoContacto);
      row.set('Comentario', data.comentario);
      row.set('Resultado', data.resultado);
      row.set('Próxima acción', data.proximaAccion);
      row.set('Fecha próxima acción', data.fechaProxima);
      await row.save();
      this.invalidateCache('Seguimientos');
      return true;
    }
    return false;
  }

  // ----- MÓDULO DE INSCRITOS Y GRUPOS -----

  async getInscritos() {
    const [rows, asesorMap] = await Promise.all([
      this.getCachedRows('Inscritos'),
      this.getAsesoresMap()
    ]);
    return rows.map(row => ({
      idInscrito: row.get('ID Inscrito'),
      idLead: row.get('ID Lead'),
      prospecto: row.get('Prospecto'),
      campus: row.get('Campus'),
      carrera: row.get('Carrera'),
      modalidad: row.get('Modalidad'),
      turno: row.get('Turno'),
      periodo: row.get('Periodo'),
      año: row.get('Año'),
      asesor: row.get('Asesor'),
      asesorNombre: asesorMap[row.get('Asesor')?.trim()?.toLowerCase()] || row.get('Asesor'),
      folioPago: row.get('Folio de Pago'),
      montoPagadoPapeleria: row.get('Monto Pagado Manejo Papeleria') || row.get('Monto Pagado'),
      montoPagadoInscripcion: row.get('Monto Pagado Inscripcion'),
      aplicaComision: row.get('Aplica Comisión'),
      fechaInscripcion: row.get('Fecha inscripción') || row.get('Fecha de inscripción') || row.get('fecha de inscripcion') || row.get('Fecha Inscripción') || row.get('Fecha de Inscripción')
    }));
  }

  async addInscrito(data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Inscritos'];
    if (!sheet) throw new Error("No se encontró la hoja 'Inscritos'");

    // Forzar la recarga de encabezados para reconocer nuevas columnas
    await sheet.loadHeaderRow();

    const newId = `INS-${Date.now()}`;
    const fechaActual = new Date().toLocaleDateString('es-MX');
    
    await sheet.addRow({
      'ID Inscrito': newId,
      'ID Lead': data.idLead,
      'Prospecto': data.prospecto,
      'Campus': data.campus,
      'Carrera': data.carrera,
      'Modalidad': data.modalidad,
      'Turno': data.turno,
      'Periodo': data.periodo,
      'Año': data.año,
      'Asesor': data.asesor,
      'Folio de Pago': data.folioPago,
      'Monto Pagado Manejo Papeleria': data.montoPagadoPapeleria,
      'Monto Pagado Inscripcion': data.montoPagadoInscripcion,
      'Monto Pagado': data.montoPagadoPapeleria, // Fallback por si acaso
      'Aplica Comisión': data.aplicaComision,
      'Fecha inscripción': fechaActual,
      'Fecha de inscripción': fechaActual,
      'Fecha Inscripción': fechaActual
    });

    // Automáticamente cambiar el estatus del Lead original a Inscrito
    await this.updateLeadStatus(data.idLead, 'Inscrito');

    this.invalidateCache('Inscritos');
    return newId;
  }
  // Actualizar un inscrito (solo campos generales)
  async updateInscrito(idInscrito: string, data: any) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Inscritos'];
    if (!sheet) return false;

    await sheet.loadHeaderRow(); // Asegurarnos de tener los headers frescos, especialmente "Año" y "Periodo"

    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Inscrito') === idInscrito);
    
    if (row) {
      if (data.prospecto) row.set('Prospecto', data.prospecto);
      if (data.campus) row.set('Campus', data.campus);
      if (data.carrera) row.set('Carrera', data.carrera);
      if (data.modalidad) row.set('Modalidad', data.modalidad);
      if (data.turno) row.set('Turno', data.turno);
      if (data.periodo) row.set('Periodo', data.periodo);
      if (data.año) row.set('Año', data.año);
      if (data.montoPagadoPapeleria !== undefined) {
        row.set('Monto Pagado Manejo Papeleria', data.montoPagadoPapeleria);
        // También actualizamos el campo genérico de Monto Pagado por compatibilidad
        row.set('Monto Pagado', data.montoPagadoPapeleria);
      }
      
      await row.save();
      this.invalidateCache('Inscritos');
      return true;
    }
    return false;
  }

  // Sincronizar leads de Mérida desde Excel externo (Feria de Becas)
  async syncMeridaLeads(sheetId: string, tabName: string) {
    const serviceAccountAuth = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const meridaDoc = new GoogleSpreadsheet(sheetId, serviceAccountAuth);
    await meridaDoc.loadInfo();
    const meridaSheet = meridaDoc.sheetsByTitle[tabName];
    if (!meridaSheet) throw new Error(`No se encontró la pestaña '${tabName}' en el documento de Mérida`);

    // Los encabezados están en la fila 3 del excel de la feria de becas
    await meridaSheet.loadHeaderRow(3);
    const meridaRows = await meridaSheet.getRows();

    await this.init();
    const mySheet = this.doc.sheetsByTitle['Leads'];
    if (!mySheet) throw new Error("No se encontró la hoja 'Leads' local");
    await mySheet.loadHeaderRow();
    
    const myRows = await this.getCachedRows('Leads');
    
    // Crear una llave compuesta de nombre (en minúsculas) y teléfono para evitar duplicados exactos
    const existingRecords = new Set(myRows.map(r => {
      const phone = String(r.get('Celular') || '').replace(/\D/g, '');
      const name = String(r.get('Prospecto') || '').trim().toLowerCase();
      return `${name}|${phone}`;
    }));

    const newRowsToInsert: any[] = [];

    for (const mRow of meridaRows) {
      // Ignorar si la columna CRM no dice "Si"
      const crmValue = String(mRow.get('CRM') || '').trim().toLowerCase();
      if (crmValue !== 'si' && crmValue !== 'sí') {
        continue;
      }

      const telefonoOriginal = mRow.get('TELEFONO') || '';
      const telefonoLimpio = String(telefonoOriginal).replace(/\D/g, '');
      const nombreLimpio = String(mRow.get('NOMBRE') || 'Sin Nombre').trim();
      
      const recordKey = `${nombreLimpio.toLowerCase()}|${telefonoLimpio}`;
      
      // Ignorar si ya existe un registro con exactamente el mismo nombre Y el mismo teléfono
      if (existingRecords.has(recordKey)) {
        continue;
      }

      const preparatoria = mRow.get('PREPARATORIA') || '';
      const premio = mRow.get('PREMIO') || '';
      const comentarioOriginal = mRow.get('COMENTARIO') || '';

      const comentarioUnido = [
        preparatoria ? `Preparatoria: ${preparatoria}` : '',
        premio ? `Premio: ${premio}` : '',
        comentarioOriginal ? `Nota: ${comentarioOriginal}` : ''
      ].filter(Boolean).join(' | ');

      const newId = `L-${Date.now()}-${Math.floor(Math.random() * 1000)}-${newRowsToInsert.length}`;
      const fechaActual = new Date().toLocaleDateString('es-MX');

      newRowsToInsert.push({
        'ID Lead': newId,
        'Fecha': fechaActual,
        'Prospecto': mRow.get('NOMBRE') || 'Sin Nombre',
        'Celular': telefonoOriginal,
        'Campus de Interés': 'MD-Mérida',
        'Carrera': mRow.get('LICENCIATURA') || '',
        'Medio': 'Evento especial',
        'Etapa': 'Nuevo lead',
        'Comentario': comentarioUnido,
        'Fecha de última actualización': fechaActual,
        'Status Lead': 'Nuevo lead'
      });
      
      existingRecords.add(recordKey);
    }

    if (newRowsToInsert.length > 0) {
      // Inserción masiva para evitar Timeouts en Vercel
      await mySheet.addRows(newRowsToInsert);
      this.invalidateCache('Leads');
    }
    
    return newRowsToInsert.length;
  }

  // Guardar Acción de Recuperación (Para Bajas)
  async updateAccionRecuperacion(idLead: string, data: { accion?: string; fecha?: string; vencida?: string }) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Leads'];
    await sheet.loadHeaderRow(); // Forzar recarga de encabezados por si se acaban de agregar
    
    const rows = await this.getCachedRows('Leads');
    const row = rows.find(r => r.get('ID Lead') === idLead);
    
    if (row) {
      if (data.accion !== undefined) row.set('Acción de Recuperación', data.accion);
      if (data.fecha !== undefined) row.set('Fecha de Acción de Recuperación', data.fecha);
      if (data.vencida !== undefined) row.set('Acción Vencida sin Seguimiento', data.vencida);
      
      await row.save();
      this.invalidateCache('Leads');
      return true;
    }
    return false;
  }

  // Alternativa 2: Extraer leads directamente desde un archivo .XLSX en Google Drive
  async syncExternalExcelLeads(
    fileId: string, 
    sheetName: string, 
    campusId: string,
    colMap: { prospecto: string, celular: string, correo?: string, carrera?: string, comentario?: string }
  ) {
    // Importamos dinámicamente para no romper el cliente
    const { google } = await import('googleapis');
    const XLSX = await import('xlsx');

    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
        private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      },
      scopes: ['https://www.googleapis.com/auth/drive.readonly'],
    });

    const drive = google.drive({ version: 'v3', auth });

    // Descargar el Excel crudo
    const response = await drive.files.get(
      { fileId, alt: 'media' },
      { responseType: 'arraybuffer' }
    );

    const buffer = Buffer.from(response.data as ArrayBuffer);
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    
    // Obtener la pestaña (o la primera si no se encuentra el nombre exacto)
    const worksheet = workbook.Sheets[sheetName] || workbook.Sheets[workbook.SheetNames[0]];
    if (!worksheet) throw new Error(`No se encontró la pestaña en el Excel`);

    // Convertir a JSON usando raw: true para evitar notación científica
    const data = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: true }) as any[][];

    // Inicializamos CRM central
    await this.init();
    const mySheet = this.doc.sheetsByTitle['Leads'];
    if (!mySheet) throw new Error("No se encontró la hoja 'Leads' local");
    await mySheet.loadHeaderRow();
    
    // 1. OBLIGAR a refrescar la memoria para tener la base de datos 100% actualizada
    this.invalidateCache('Leads');
    const myRows = await this.getCachedRows('Leads');
    
    const cleanPhone = (val: any) => {
      const d = String(val || '').replace(/\D/g, '');
      return d.length >= 10 ? d.slice(-10) : d;
    };
    const cleanName = (val: any) => {
      return String(val || '')
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, ' ');
    };

    // Set para evitar duplicados (mismo nombre y teléfono normalizados)
    const existingRecords = new Set(myRows.map(r => {
      return `${cleanName(r.get('Prospecto'))}|${cleanPhone(r.get('Celular'))}`;
    }));

    const newRowsToInsert: any[] = [];
    const fechaActual = new Date().toLocaleDateString('es-MX');

    // 1. Encontrar la última fila con datos reales
    let lastRow = -1;
    for (let r = data.length - 1; r >= 1; r--) {
      if (data[r] && (data[r][0] || data[r][1])) {
        lastRow = r;
        break;
      }
    }

    if (lastRow === -1) {
      return { success: true, message: "No se encontraron filas con datos", inserted: 0 };
    }

    const now = new Date();
    const targetMonth = now.getMonth() + 1; // Mes actual (1..12)
    const targetYear = now.getFullYear();   // Año actual (ej. 2026)

    // Mes y año anterior para calcular el corte exacto
    const prevMonth = targetMonth === 1 ? 12 : targetMonth - 1;
    const prevYear = targetMonth === 1 ? targetYear - 1 : targetYear;

    // 2. Encontrar el corte exacto de fin del mes anterior para aislar el bloque del mes en curso
    let currentMonthStartIndex = 1;
    for (let r = lastRow; r >= 1; r--) {
      const cellRef = XLSX.utils.encode_cell({ r, c: 0 });
      const raw = data[r]?.[0];
      const fmt = worksheet[cellRef]?.w;
      const str = String(fmt || raw || '').trim();

      const parts = str.split(/[\/\-]/).map(p => parseInt(p.trim()));
      let isEndOfPrevMonth = false;
      if (parts.length === 3) {
        const y = parts[2];
        const isYear = (y === (prevYear % 100) || y === prevYear);
        if (isYear) {
          // Si tiene prevMonth y un día >= 15, matemáticamente solo puede pertenecer al mes anterior
          if ((parts[0] === prevMonth && parts[1] >= 15 && parts[1] <= 31) || 
              (parts[1] === prevMonth && parts[0] >= 15 && parts[0] <= 31)) {
            isEndOfPrevMonth = true;
          }
        }
      } else if (typeof raw === 'number') {
        const dt = new Date(Math.round((raw - 25569) * 86400 * 1000));
        if (dt.getFullYear() === prevYear && dt.getMonth() === (prevMonth - 1) && dt.getDate() >= 15) {
          isEndOfPrevMonth = true;
        }
      }

      if (isEndOfPrevMonth) {
        currentMonthStartIndex = r + 1;
        break;
      }
    }

    for (let i = currentMonthStartIndex; i <= lastRow; i++) {
      const row = data[i];
      const cellRef = XLSX.utils.encode_cell({ r: i, c: 0 });
      if (!row || row.length === 0) continue;

      // ColMap ahora recibe índices (0 = A, 1 = B, 2 = C...)
      const prospecto = String(row[Number(colMap.prospecto)] || '').trim();
      
      // Convertir explícitamente el celular de Number a String (evita que raw: false nos traiga 5.28E+11)
      const celularRaw = row[Number(colMap.celular)];
      let celularOriginal = celularRaw ? String(celularRaw).trim() : '';
      
      // Si el parser lo trajo como notación científica a pesar de todo (ej. por ser un string en excel), lo limpiamos
      if (celularOriginal.includes('E+')) {
        celularOriginal = Number(celularRaw).toLocaleString('fullwide', {useGrouping:false});
      }
      
      const celularLimpio = celularOriginal.replace(/\D/g, '');
      
      if (!prospecto || !celularOriginal || celularOriginal === 'NA' || celularOriginal === '#ERROR!') continue;

      // Normalización inteligente de fechas (detecta M/D/Y vs D/M/Y)
      const cellFormatted = worksheet[cellRef]?.w;
      const rawCell = row[0];

      let isCurrentMonth = false;
      let fechaFinalString = fechaActual;

      // 1. Priorizar formato de texto (para manejar 3/10/26 vs 10/14/26)
      const fechaStr = cellFormatted || (typeof rawCell === 'string' ? rawCell : null);
      if (fechaStr && typeof fechaStr === 'string') {
        const parts = fechaStr.trim().split(/[\/\-]/).map((p: string) => p.trim());
        if (parts.length === 3) {
          const y = parseInt(parts[2]);
          if (y === (targetYear % 100) || y === targetYear) {
            const n0 = parseInt(parts[0]);
            const n1 = parseInt(parts[1]);
            let day = null;
            // Si el primer número es el mes objetivo (M/D/Y)
            if (n0 === targetMonth && n1 >= 1 && n1 <= 31) {
              day = n1;
            }
            // Si el segundo número es el mes objetivo (D/M/Y)
            else if (n1 === targetMonth && n0 >= 1 && n0 <= 31) {
              day = n0;
            }
            if (day !== null) {
              isCurrentMonth = true;
              fechaFinalString = `${day}/${targetMonth}/${targetYear}`;
            }
          }
        }
      }

      // 2. Si es número serial de Excel
      if (!isCurrentMonth && typeof rawCell === 'number') {
        const dt = new Date(Math.round((rawCell - 25569) * 86400 * 1000));
        if (!isNaN(dt.getTime()) && dt.getFullYear() === targetYear && dt.getMonth() === (targetMonth - 1)) {
          isCurrentMonth = true;
          fechaFinalString = `${dt.getDate()}/${targetMonth}/${targetYear}`;
        }
      }

      // 3. Si es objeto Date
      if (!isCurrentMonth && rawCell instanceof Date && !isNaN(rawCell.getTime())) {
        if (rawCell.getFullYear() === targetYear && rawCell.getMonth() === (targetMonth - 1)) {
          isCurrentMonth = true;
          fechaFinalString = `${rawCell.getDate()}/${targetMonth}/${targetYear}`;
        }
      }

      // Si no es del mes actual, lo ignoramos
      if (!isCurrentMonth) continue;

      const recordKey = `${cleanName(prospecto)}|${cleanPhone(celularLimpio)}`;
      if (existingRecords.has(recordKey)) continue; // Ya existe en CRM o en las filas de este mismo Excel

      // 2. Agregarlo a la memoria temporal para no insertar duplicados si vienen 2 iguales en el mismo archivo
      existingRecords.add(recordKey);

      const correo = colMap.correo !== undefined ? String(row[Number(colMap.correo)] || '').trim() : '';
      const carrera = colMap.carrera !== undefined ? String(row[Number(colMap.carrera)] || '').trim() : '';
      const comentario = colMap.comentario !== undefined ? String(row[Number(colMap.comentario)] || '').trim() : 'Lead de Excel';

      const newId = `L-${Date.now()}-${Math.floor(Math.random() * 1000)}-${newRowsToInsert.length}`;

      newRowsToInsert.push({
        'ID Lead': newId,
        'Fecha': fechaFinalString,
        'Prospecto': prospecto,
        'Celular': celularOriginal,
        'Correo': correo,
        'Campus de Interés': campusId,
        'Carrera': carrera,
        'Modalidad': 'Presencial',
        'Turno': '',
        'Periodo de Interés': '',
        'Año': new Date().getFullYear().toString(),
        'Medio': 'Redes Sociales',
        'Etapa': 'Nuevo lead',
        'Comentario': comentario,
        'Fecha de última actualización': fechaActual,
        'Status Lead': 'Nuevo lead'
      });
      
      existingRecords.add(recordKey);
    }

    if (newRowsToInsert.length > 0) {
      await mySheet.addRows(newRowsToInsert);
      this.invalidateCache('Leads');
    }
    
    return newRowsToInsert.length;
  }

  // =========================================================================
  // MÓDULO DE GRUPOS INTERCAMPUS Y TRANSFERENCIAS
  // =========================================================================

  private readonly TRANSFERENCIAS_HEADERS = [
    'ID Transferencia',
    'Fecha',
    'ID Lead',
    'Prospecto',
    'Periodo',
    'Año',
    'Campus Origen',
    'Campus Destino',
    'Carrera Origen',
    'Carrera Destino',
    'Modalidad Origen',
    'Modalidad Destino',
    'Turno Origen',
    'Turno Destino',
    'Asesor Origen',
    'Asesor Origen Nombre',
    'Asesor Destino',
    'Asesor Destino Nombre',
    'Motivo',
    'Leído'
  ];

  async ensureTransferenciasSheet() {
    await this.init();
    let sheet = this.doc.sheetsByTitle['Transferencias'];
    if (!sheet) {
      sheet = await this.doc.addSheet({
        title: 'Transferencias',
        headerValues: this.TRANSFERENCIAS_HEADERS,
      });
      this.lastInitTime = 0; // Refrescar metadata en próximas llamadas
    } else {
      await sheet.loadHeaderRow();
    }
    return sheet;
  }

  async getTransferencias() {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Transferencias'];
    if (!sheet) return [];

    const [rows, asesorMap] = await Promise.all([
      this.getCachedRows('Transferencias'),
      this.getAsesoresMap()
    ]);

    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch {
        return undefined;
      }
    };

    return rows
      .filter(r => safeGet(r, 'ID Transferencia') || safeGet(r, 'ID Lead'))
      .map(row => {
        const asesorOrigen = String(safeGet(row, 'Asesor Origen') || '').trim();
        const asesorDestino = String(safeGet(row, 'Asesor Destino') || '').trim();
        return {
          idTransferencia: String(safeGet(row, 'ID Transferencia') || ''),
          fecha: String(safeGet(row, 'Fecha') || ''),
          idLead: String(safeGet(row, 'ID Lead') || ''),
          prospecto: String(safeGet(row, 'Prospecto') || ''),
          periodo: String(safeGet(row, 'Periodo') || ''),
          año: String(safeGet(row, 'Año') || ''),
          campusOrigen: String(safeGet(row, 'Campus Origen') || ''),
          campusDestino: String(safeGet(row, 'Campus Destino') || ''),
          carreraOrigen: String(safeGet(row, 'Carrera Origen') || ''),
          carreraDestino: String(safeGet(row, 'Carrera Destino') || ''),
          modalidadOrigen: String(safeGet(row, 'Modalidad Origen') || ''),
          modalidadDestino: String(safeGet(row, 'Modalidad Destino') || ''),
          turnoOrigen: String(safeGet(row, 'Turno Origen') || ''),
          turnoDestino: String(safeGet(row, 'Turno Destino') || ''),
          asesorOrigen,
          asesorOrigenNombre: String(safeGet(row, 'Asesor Origen Nombre') || '') || asesorMap[asesorOrigen.toLowerCase()] || asesorOrigen || 'Sin asignar',
          asesorDestino,
          asesorDestinoNombre: String(safeGet(row, 'Asesor Destino Nombre') || '') || (asesorDestino ? (asesorMap[asesorDestino.toLowerCase()] || asesorDestino) : 'Todo el campus'),
          motivo: String(safeGet(row, 'Motivo') || ''),
          leido: String(safeGet(row, 'Leído') || 'No').trim().toLowerCase() === 'sí' || String(safeGet(row, 'Leído') || 'No').trim().toLowerCase() === 'si',
        };
      })
      .reverse();
  }

  async transferirLead(params: {
    idLead: string;
    campusDestino: string;
    carreraDestino: string;
    modalidadDestino: string;
    turnoDestino: string;
    periodoDestino: string;
    añoDestino: string;
    asesorOrigenEmail: string;
    asesorOrigenNombre: string;
    asesorDestinoEmail?: string;
    asesorDestinoNombre?: string;
    motivo?: string;
  }) {
    await this.init();
    const leadsSheet = this.doc.sheetsByTitle['Leads'];
    if (!leadsSheet) throw new Error("No se encontró la hoja 'Leads'");

    await leadsSheet.loadHeaderRow();
    const rows = await leadsSheet.getRows();
    const row = rows.find(r => r.get('ID Lead') === params.idLead);
    if (!row) throw new Error("No se encontró el lead seleccionado");

    const statusActual = String(row.get('Status Lead') || '').trim();
    const statusLower = statusActual.toLowerCase();
    const esElegible = statusLower === '' || statusLower === 'nuevo lead' || statusLower === 'en seguimiento';
    if (!esElegible) {
      throw new Error(`Solo se pueden transferir leads en estatus "Nuevo lead" o "En seguimiento". Estatus actual: ${statusActual}`);
    }

    const prospecto = String(row.get('Prospecto') || 'Sin Nombre').trim();
    const campusOrigen = String(row.get('Campus de Interés') || 'Sin campus').trim();
    const carreraOrigen = String(row.get('Carrera') || 'Sin carrera').trim();
    const modalidadOrigen = String(row.get('Modalidad') || 'Sin modalidad').trim();
    const turnoOrigen = String(row.get('Turno') || 'Sin turno').trim();
    const asesorPrevio = String(row.get('Asesor') || '').trim();

    const now = new Date();
    const fechaSoloDia = now.toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City' });
    const fechaCompleta = now.toLocaleString('es-MX', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    // 1. Actualizar Lead en hoja Leads
    row.set('Campus de Interés', params.campusDestino);
    row.set('Carrera', params.carreraDestino);
    row.set('Modalidad', params.modalidadDestino);
    row.set('Turno', params.turnoDestino);
    if (params.periodoDestino && params.periodoDestino !== 'Periodo ?') {
      row.set('Periodo de Interés', params.periodoDestino);
    }
    if (params.añoDestino && params.añoDestino !== 'Año ?') {
      row.set('Año', params.añoDestino);
    }
    row.set('Asesor', params.asesorDestinoEmail || '');
    row.set('Fecha de última actualización', fechaSoloDia);
    await row.save();
    this.invalidateCache('Leads');

    // 2. Registrar en hoja Transferencias (la crea automáticamente si no existe)
    const transSheet = await this.ensureTransferenciasSheet();
    const idTransferencia = `TRF-${Date.now()}`;
    const asesorOrigenFinal = params.asesorOrigenEmail || asesorPrevio;
    const asesorOrigenNombreFinal = params.asesorOrigenNombre || asesorOrigenFinal || 'Asesor';
    const asesorDestinoEmailFinal = params.asesorDestinoEmail || '';
    const asesorDestinoNombreFinal = params.asesorDestinoNombre || (asesorDestinoEmailFinal ? asesorDestinoEmailFinal : 'Todo el campus');

    await transSheet.addRow({
      'ID Transferencia': idTransferencia,
      'Fecha': fechaCompleta,
      'ID Lead': params.idLead,
      'Prospecto': prospecto,
      'Periodo': params.periodoDestino || String(row.get('Periodo de Interés') || ''),
      'Año': params.añoDestino || String(row.get('Año') || now.getFullYear().toString()),
      'Campus Origen': campusOrigen,
      'Campus Destino': params.campusDestino,
      'Carrera Origen': carreraOrigen,
      'Carrera Destino': params.carreraDestino,
      'Modalidad Origen': modalidadOrigen,
      'Modalidad Destino': params.modalidadDestino,
      'Turno Origen': turnoOrigen,
      'Turno Destino': params.turnoDestino,
      'Asesor Origen': asesorOrigenFinal,
      'Asesor Origen Nombre': asesorOrigenNombreFinal,
      'Asesor Destino': asesorDestinoEmailFinal,
      'Asesor Destino Nombre': asesorDestinoNombreFinal,
      'Motivo': params.motivo || '',
      'Leído': 'No'
    });
    this.invalidateCache('Transferencias');

    // 3. Registrar nota automática en el historial de Seguimientos (sin alterar Status Lead)
    try {
      const segSheet = this.doc.sheetsByTitle['Seguimientos'];
      if (segSheet) {
        const resumen = `Transferencia Intercampus: ${campusOrigen} → ${params.campusDestino} | ${carreraOrigen} (${turnoOrigen}) → ${params.carreraDestino} (${params.turnoDestino}) | Asignado a: ${asesorDestinoNombreFinal}${params.motivo ? ` | Nota: ${params.motivo}` : ''}`;
        await segSheet.addRow({
          'ID Seguimiento': `S-${Date.now()}`,
          'ID Lead': params.idLead,
          'Fecha seguimiento': fechaCompleta,
          'Medio contacto': 'Transferencia Intercampus',
          'Comentario': resumen,
          'Resultado': 'Transferido',
          'Próxima acción': 'Contactar alumno recibido por transferencia',
          'Fecha próxima acción': fechaSoloDia,
          'Asesor': asesorOrigenFinal
        });
        this.invalidateCache('Seguimientos');
      }
    } catch (err) {
      console.error("No se pudo registrar seguimiento de transferencia:", err);
    }

    return { idTransferencia, prospecto };
  }

  async markTransferenciaLeida(idTransferencia: string) {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Transferencias'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const row = rows.find(r => r.get('ID Transferencia') === idTransferencia);
    if (row) {
      row.set('Leído', 'Sí');
      await row.save();
      this.invalidateCache('Transferencias');
      return true;
    }
    return false;
  }

  async markTransferenciasLeidasByIds(ids: string[]) {
    if (!ids.length) return true;
    await this.init();
    const sheet = this.doc.sheetsByTitle['Transferencias'];
    if (!sheet) return false;

    await sheet.loadHeaderRow();
    const rows = await sheet.getRows();
    const idSet = new Set(ids);
    for (const row of rows) {
      if (idSet.has(row.get('ID Transferencia')) && String(row.get('Leído') || '').toLowerCase() !== 'sí') {
        row.set('Leído', 'Sí');
        await row.save();
      }
    }
    this.invalidateCache('Transferencias');
    return true;
  }

  // ==========================================
  // MÓDULO ASISTENTE IA (BOT WHATSAPP / INBOX)
  // ==========================================
  private readonly BOT_CONFIG_HEADERS = [
    'Campus',
    'Bot Activo',
    'Modo Horario',
    'Horario Inicio',
    'Horario Fin',
    'Nombre Asistente',
    'Mensaje Bienvenida',
    'Promociones Vigentes',
    'Oferta Academica',
    'Requisitos y Costos',
    'Ubicacion y Horarios',
    'Instrucciones Extra',
    'Ultima Actualizacion',
    'Actualizado Por'
  ];

  private readonly BOT_CONVERSACIONES_HEADERS = [
    'ID Conversacion',
    'Canal',
    'Campus',
    'Telefono',
    'Nombre Detectado',
    'Carrera Detectada',
    'Modalidad Detectada',
    'Turno Detectado',
    'Correo Detectado',
    'ID Lead CRM',
    'Estado',
    'Historial JSON',
    'Ultima Interaccion'
  ];

  async ensureBotConfigSheet() {
    await this.init();
    let sheet = this.doc.sheetsByTitle['Bot_Config'];
    if (!sheet) {
      sheet = await this.doc.addSheet({
        title: 'Bot_Config',
        headerValues: this.BOT_CONFIG_HEADERS,
      });
      this.lastInitTime = 0;
      const nowStr = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });
      await sheet.addRow({
        'Campus': 'GLOBAL',
        'Bot Activo': 'Sí',
        'Modo Horario': 'Siempre',
        'Horario Inicio': '19:00',
        'Horario Fin': '08:00',
        'Nombre Asistente': 'Asistente Virtual UIN',
        'Mensaje Bienvenida': '¡Hola! 👋 Soy el Asistente Virtual de la Universidad Interamericana del Norte (UIN). Con gusto te ayudo con información de carreras, becas, modalidades e inscripciones. ¿Qué programa te interesa?',
        'Promociones Vigentes': '• Becas y descuentos vigentes disponibles (pregunta por la promoción del mes).\n• Sin examen de admisión.\n• Sin pago de anualidad ni exámenes ordinarios.\n• Validez oficial ante la SEP.',
        'Oferta Academica': 'Contamos con Bachillerato, Licenciaturas escolarizadas y ejecutivas (turnos matutino, vespertino, nocturno y sabatino), e Ingenierías con validez oficial SEP.',
        'Requisitos y Costos': 'Requisitos básicos: Acta de nacimiento, CURP, Certificado de estudios previos e Identificación oficial. Para cotización exacta y aplicar tu beca vigente, un asesor de tu campus te contactará por WhatsApp o llamada.',
        'Ubicacion y Horarios': 'Horario habitual de atención en campus: Lunes a Viernes de 8:00 a 19:00 hrs y Sábados de 8:00 a 14:00 hrs.',
        'Instrucciones Extra': 'Sé amable, claro, breve (máximo 3-4 líneas por mensaje para WhatsApp). No inventes precios ni fechas que no estén aquí. Siempre busca recopilar de forma natural: nombre completo, carrera de interés y modalidad/turno preferido para registrar al prospecto.',
        'Ultima Actualizacion': nowStr,
        'Actualizado Por': 'Sistema'
      });
      this.invalidateCache('Bot_Config');
    } else {
      await sheet.loadHeaderRow();
    }
    return sheet;
  }

  async getBotConfigs(): Promise<BotConfigRecord[]> {
    await this.ensureBotConfigSheet();
    const rows = await this.getCachedRows('Bot_Config');
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch {
        return undefined;
      }
    };

    return rows
      .filter(r => safeGet(r, 'Campus'))
      .map(row => {
        const activoRaw = String(safeGet(row, 'Bot Activo') || 'No').trim().toLowerCase();
        return {
          campus: String(safeGet(row, 'Campus') || '').trim(),
          botActivo: activoRaw === 'sí' || activoRaw === 'si' || activoRaw === 'true' || activoRaw === '1',
          modoHorario: (String(safeGet(row, 'Modo Horario') || 'Siempre').trim() as BotHorarioMode),
          horarioInicio: String(safeGet(row, 'Horario Inicio') || '19:00').trim(),
          horarioFin: String(safeGet(row, 'Horario Fin') || '08:00').trim(),
          nombreAsistente: String(safeGet(row, 'Nombre Asistente') || 'Asistente Virtual UIN').trim(),
          mensajeBienvenida: String(safeGet(row, 'Mensaje Bienvenida') || '').trim(),
          promocionesVigentes: String(safeGet(row, 'Promociones Vigentes') || '').trim(),
          ofertaAcademica: String(safeGet(row, 'Oferta Academica') || '').trim(),
          requisitosCostos: String(safeGet(row, 'Requisitos y Costos') || '').trim(),
          ubicacionHorarios: String(safeGet(row, 'Ubicacion y Horarios') || '').trim(),
          instruccionesExtra: String(safeGet(row, 'Instrucciones Extra') || '').trim(),
          ultimaActualizacion: String(safeGet(row, 'Ultima Actualizacion') || '').trim(),
          actualizadoPor: String(safeGet(row, 'Actualizado Por') || '').trim(),
        };
      });
  }

  async upsertBotConfig(config: Partial<BotConfigRecord> & { campus: string }) {
    const sheet = await this.ensureBotConfigSheet();
    const rows = await sheet.getRows();
    const existing = rows.find(
      r => String(r.get('Campus') || '').trim().toLowerCase() === config.campus.trim().toLowerCase()
    );
    const nowStr = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });

    const payload: Record<string, string> = {
      'Campus': config.campus.trim(),
      'Bot Activo': config.botActivo ? 'Sí' : 'No',
      'Modo Horario': config.modoHorario || 'Siempre',
      'Horario Inicio': config.horarioInicio || '19:00',
      'Horario Fin': config.horarioFin || '08:00',
      'Nombre Asistente': config.nombreAsistente ?? 'Asistente Virtual UIN',
      'Mensaje Bienvenida': config.mensajeBienvenida ?? '',
      'Promociones Vigentes': config.promocionesVigentes ?? '',
      'Oferta Academica': config.ofertaAcademica ?? '',
      'Requisitos y Costos': config.requisitosCostos ?? '',
      'Ubicacion y Horarios': config.ubicacionHorarios ?? '',
      'Instrucciones Extra': config.instruccionesExtra ?? '',
      'Ultima Actualizacion': nowStr,
      'Actualizado Por': config.actualizadoPor || 'Usuario CRM',
    };

    if (existing) {
      Object.entries(payload).forEach(([k, v]) => existing.set(k, v));
      await existing.save();
    } else {
      await sheet.addRow(payload);
    }

    this.invalidateCache('Bot_Config');
    return true;
  }

  async ensureBotConversacionesSheet() {
    await this.init();
    let sheet = this.doc.sheetsByTitle['Bot_Conversaciones'];
    if (!sheet) {
      sheet = await this.doc.addSheet({
        title: 'Bot_Conversaciones',
        headerValues: this.BOT_CONVERSACIONES_HEADERS,
      });
      this.lastInitTime = 0;
    } else {
      await sheet.loadHeaderRow();
    }
    return sheet;
  }

  async getBotConversaciones(): Promise<BotConversacionRecord[]> {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Bot_Conversaciones'];
    if (!sheet) return [];

    const rows = await this.getCachedRows('Bot_Conversaciones');
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch {
        return undefined;
      }
    };

    return rows
      .filter(r => safeGet(r, 'ID Conversacion'))
      .map(row => {
        let historial: BotTurn[] = [];
        try {
          const parsed = JSON.parse(String(safeGet(row, 'Historial JSON') || '[]'));
          if (Array.isArray(parsed)) historial = parsed;
        } catch {
          historial = [];
        }
        return {
          idConversacion: String(safeGet(row, 'ID Conversacion') || '').trim(),
          canal: String(safeGet(row, 'Canal') || 'WhatsApp Bot').trim(),
          campus: String(safeGet(row, 'Campus') || 'MD-Mérida').trim(),
          telefono: String(safeGet(row, 'Telefono') || '').trim(),
          nombreDetectado: String(safeGet(row, 'Nombre Detectado') || '').trim(),
          carreraDetectada: String(safeGet(row, 'Carrera Detectada') || '').trim(),
          modalidadDetectada: String(safeGet(row, 'Modalidad Detectada') || '').trim(),
          turnoDetectado: String(safeGet(row, 'Turno Detectado') || '').trim(),
          correoDetectado: String(safeGet(row, 'Correo Detectado') || '').trim(),
          idLeadCrm: String(safeGet(row, 'ID Lead CRM') || '').trim(),
          estado: (String(safeGet(row, 'Estado') || 'Activa').trim() as BotConversacionEstado),
          historial,
          ultimaInteraccion: String(safeGet(row, 'Ultima Interaccion') || '').trim(),
        };
      })
      .reverse();
  }

  async getBotConversacionById(idConversacion: string): Promise<BotConversacionRecord | null> {
    this.invalidateCache('Bot_Conversaciones');
    const all = await this.getBotConversaciones();
    return all.find(c => c.idConversacion === idConversacion) || null;
  }

  async upsertBotConversacion(conv: BotConversacionRecord) {
    const sheet = await this.ensureBotConversacionesSheet();
    const rows = await sheet.getRows();
    const existing = rows.find(
      r => String(r.get('ID Conversacion') || '').trim() === conv.idConversacion
    );

    // Conservar solo los últimos 14 turnos para no exceder límites de celda en Sheets
    const trimmedHistory = (conv.historial || []).slice(-14);
    const payload: Record<string, string> = {
      'ID Conversacion': conv.idConversacion,
      'Canal': conv.canal,
      'Campus': conv.campus,
      'Telefono': conv.telefono,
      'Nombre Detectado': conv.nombreDetectado,
      'Carrera Detectada': conv.carreraDetectada,
      'Modalidad Detectada': conv.modalidadDetectada,
      'Turno Detectado': conv.turnoDetectado,
      'Correo Detectado': conv.correoDetectado,
      'ID Lead CRM': conv.idLeadCrm,
      'Estado': conv.estado,
      'Historial JSON': JSON.stringify(trimmedHistory),
      'Ultima Interaccion': conv.ultimaInteraccion || new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }),
    };

    if (existing) {
      Object.entries(payload).forEach(([k, v]) => existing.set(k, v));
      await existing.save();
    } else {
      await sheet.addRow(payload);
    }

    this.invalidateCache('Bot_Conversaciones');
    return true;
  }

  async setBotConversacionEstado(idConversacion: string, estado: BotConversacionEstado) {
    const sheet = await this.ensureBotConversacionesSheet();
    const rows = await sheet.getRows();
    const existing = rows.find(
      r => String(r.get('ID Conversacion') || '').trim() === idConversacion
    );
    if (!existing) return false;
    existing.set('Estado', estado);
    await existing.save();
    this.invalidateCache('Bot_Conversaciones');
    return true;
  }

  // ==========================================
  // SOLICITUDES DE APROBACIÓN DE PROMOS / INFO BOT
  // ==========================================
  private readonly BOT_SOLICITUDES_HEADERS = [
    'ID Solicitud',
    'Fecha Solicitud',
    'Campus',
    'Solicitante Nombre',
    'Solicitante Correo',
    'Campo',
    'Campo Etiqueta',
    'Modo Aplicacion',
    'Texto Propuesto',
    'Motivo',
    'Estatus',
    'Revisado Por',
    'Fecha Revision',
    'Comentario Revision',
  ];

  async ensureBotSolicitudesSheet() {
    await this.init();
    let sheet = this.doc.sheetsByTitle['Bot_Solicitudes'];
    if (!sheet) {
      sheet = await this.doc.addSheet({
        title: 'Bot_Solicitudes',
        headerValues: this.BOT_SOLICITUDES_HEADERS,
      });
      this.lastInitTime = 0;
    } else {
      await sheet.loadHeaderRow();
    }
    return sheet;
  }

  async getBotSolicitudes(): Promise<BotSolicitudRecord[]> {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Bot_Solicitudes'];
    if (!sheet) return [];

    const rows = await this.getCachedRows('Bot_Solicitudes');
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch {
        return undefined;
      }
    };

    return rows
      .filter(r => safeGet(r, 'ID Solicitud'))
      .map(row => ({
        idSolicitud: String(safeGet(row, 'ID Solicitud') || '').trim(),
        fechaSolicitud: String(safeGet(row, 'Fecha Solicitud') || '').trim(),
        campus: String(safeGet(row, 'Campus') || '').trim(),
        solicitanteNombre: String(safeGet(row, 'Solicitante Nombre') || '').trim(),
        solicitanteCorreo: String(safeGet(row, 'Solicitante Correo') || '').trim(),
        campo: String(safeGet(row, 'Campo') || 'promocionesVigentes').trim() as BotEditableField,
        campoEtiqueta: String(safeGet(row, 'Campo Etiqueta') || 'Promociones y Becas Vigentes').trim(),
        modoAplicacion: (String(safeGet(row, 'Modo Aplicacion') || 'agregar').trim() as 'agregar' | 'reemplazar'),
        textoPropuesto: String(safeGet(row, 'Texto Propuesto') || '').trim(),
        motivo: String(safeGet(row, 'Motivo') || '').trim(),
        estatus: (String(safeGet(row, 'Estatus') || 'Pendiente').trim() as BotSolicitudEstatus),
        revisadoPor: String(safeGet(row, 'Revisado Por') || '').trim(),
        fechaRevision: String(safeGet(row, 'Fecha Revision') || '').trim(),
        comentarioRevision: String(safeGet(row, 'Comentario Revision') || '').trim(),
      }))
      .reverse();
  }

  async createBotSolicitud(params: {
    campus: string;
    solicitanteNombre: string;
    solicitanteCorreo: string;
    campo: BotEditableField;
    campoEtiqueta: string;
    modoAplicacion: 'agregar' | 'reemplazar';
    textoPropuesto: string;
    motivo: string;
  }): Promise<BotSolicitudRecord> {
    const sheet = await this.ensureBotSolicitudesSheet();
    const idSolicitud = `SOL-${Date.now()}`;
    const fechaSolicitud = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });

    await sheet.addRow({
      'ID Solicitud': idSolicitud,
      'Fecha Solicitud': fechaSolicitud,
      'Campus': params.campus.trim(),
      'Solicitante Nombre': params.solicitanteNombre.trim(),
      'Solicitante Correo': params.solicitanteCorreo.trim(),
      'Campo': params.campo,
      'Campo Etiqueta': params.campoEtiqueta,
      'Modo Aplicacion': params.modoAplicacion,
      'Texto Propuesto': params.textoPropuesto.trim(),
      'Motivo': params.motivo.trim(),
      'Estatus': 'Pendiente',
      'Revisado Por': '',
      'Fecha Revision': '',
      'Comentario Revision': '',
    });

    this.invalidateCache('Bot_Solicitudes');
    return {
      idSolicitud,
      fechaSolicitud,
      campus: params.campus.trim(),
      solicitanteNombre: params.solicitanteNombre.trim(),
      solicitanteCorreo: params.solicitanteCorreo.trim(),
      campo: params.campo,
      campoEtiqueta: params.campoEtiqueta,
      modoAplicacion: params.modoAplicacion,
      textoPropuesto: params.textoPropuesto.trim(),
      motivo: params.motivo.trim(),
      estatus: 'Pendiente',
      revisadoPor: '',
      fechaRevision: '',
      comentarioRevision: '',
    };
  }

  async resolveBotSolicitud(params: {
    idSolicitud: string;
    decision: 'Aprobada' | 'Rechazada';
    revisadoPor: string;
    comentarioRevision?: string;
  }): Promise<BotSolicitudRecord> {
    const sheet = await this.ensureBotSolicitudesSheet();
    const rows = await sheet.getRows();
    const row = rows.find(r => String(r.get('ID Solicitud') || '').trim() === params.idSolicitud);
    if (!row) {
      throw new Error('No se encontró la solicitud seleccionada.');
    }

    const estatusActual = String(row.get('Estatus') || 'Pendiente').trim();
    if (estatusActual !== 'Pendiente') {
      throw new Error(`Esta solicitud ya fue procesada (${estatusActual}).`);
    }

    const campus = String(row.get('Campus') || '').trim();
    const campo = String(row.get('Campo') || 'promocionesVigentes').trim() as BotEditableField;
    const modo = String(row.get('Modo Aplicacion') || 'agregar').trim() as 'agregar' | 'reemplazar';
    const textoPropuesto = String(row.get('Texto Propuesto') || '').trim();
    const fechaRevision = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' });

    // Si es Aprobada, aplicar automáticamente a Bot_Config para ese campus
    if (params.decision === 'Aprobada' && campus && textoPropuesto) {
      this.invalidateCache('Bot_Config');
      const configs = await this.getBotConfigs();
      const existingCfg = configs.find(c => c.campus.toLowerCase() === campus.toLowerCase());
      const globalCfg = configs.find(c => c.campus.toUpperCase() === 'GLOBAL');

      const base: BotConfigRecord = existingCfg || {
        campus,
        botActivo: globalCfg ? globalCfg.botActivo : true,
        modoHorario: globalCfg?.modoHorario || 'Siempre',
        horarioInicio: globalCfg?.horarioInicio || '19:00',
        horarioFin: globalCfg?.horarioFin || '08:00',
        nombreAsistente: globalCfg?.nombreAsistente || 'Asistente Virtual UIN',
        mensajeBienvenida: '',
        promocionesVigentes: '',
        ofertaAcademica: '',
        requisitosCostos: '',
        ubicacionHorarios: '',
        instruccionesExtra: '',
        ultimaActualizacion: '',
        actualizadoPor: '',
      };

      const currentFieldVal = String(base[campo] || '').trim();
      const nextVal =
        modo === 'agregar' && currentFieldVal
          ? `${currentFieldVal}\n${textoPropuesto}`
          : textoPropuesto;

      await this.upsertBotConfig({
        ...base,
        [campo]: nextVal,
        actualizadoPor: `${params.revisadoPor} (Aprobó ${params.idSolicitud})`,
      });
    }

    row.set('Estatus', params.decision);
    row.set('Revisado Por', params.revisadoPor);
    row.set('Fecha Revision', fechaRevision);
    row.set('Comentario Revision', (params.comentarioRevision || '').trim());
    await row.save();
    this.invalidateCache('Bot_Solicitudes');

    return {
      idSolicitud: params.idSolicitud,
      fechaSolicitud: String(row.get('Fecha Solicitud') || '').trim(),
      campus,
      solicitanteNombre: String(row.get('Solicitante Nombre') || '').trim(),
      solicitanteCorreo: String(row.get('Solicitante Correo') || '').trim(),
      campo,
      campoEtiqueta: String(row.get('Campo Etiqueta') || '').trim(),
      modoAplicacion: modo,
      textoPropuesto,
      motivo: String(row.get('Motivo') || '').trim(),
      estatus: params.decision,
      revisadoPor: params.revisadoPor,
      fechaRevision,
      comentarioRevision: (params.comentarioRevision || '').trim(),
    };
  }

  async getMarketingAdminEmails(): Promise<string[]> {
    const emails = new Set<string>();

    // Correos adicionales opcionales por variable de entorno (separados por coma)
    const envRaw = process.env.BOT_APPROVER_EMAILS || '';
    envRaw
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
      .forEach(e => emails.add(e));

    try {
      const asesores = await this.getAsesores();
      for (const a of asesores) {
        const rol = String(a.rol || '').trim().toLowerCase();
        const correo = String(a.correo || '').trim().toLowerCase();
        if (a.activo && correo && rol === 'marketing') {
          emails.add(correo);
        }
      }
    } catch (err) {
      console.error('[GoogleSheets] Error obteniendo correos de Marketing:', err);
    }

    return Array.from(emails);
  }

  // ==========================================
  // HISTÓRICO PERMANENTE DE MENSAJES (SIN RECORTES, PARA ANÁLISIS)
  // ==========================================
  private readonly BOT_MENSAJES_HISTORICO_HEADERS = [
    'ID Mensaje',
    'Fecha ISO',
    'Hora',
    'Fecha Completa',
    'ID Conversacion',
    'Canal',
    'Campus',
    'Telefono',
    'Prospecto',
    'Carrera Detectada',
    'Modalidad Detectada',
    'ID Lead CRM',
    'Emisor',
    'Mensaje',
    'Motor IA',
  ];

  async ensureBotMensajesHistoricoSheet() {
    await this.init();
    let sheet = this.doc.sheetsByTitle['Bot_Mensajes_Historico'];
    if (!sheet) {
      sheet = await this.doc.addSheet({
        title: 'Bot_Mensajes_Historico',
        headerValues: this.BOT_MENSAJES_HISTORICO_HEADERS,
      });
      this.lastInitTime = 0;
    } else {
      await sheet.loadHeaderRow();
    }
    return sheet;
  }

  async appendBotMensajesHistorico(
    entries: Array<{
      idConversacion: string;
      canal: string;
      campus: string;
      telefono: string;
      prospecto: string;
      carreraDetectada: string;
      modalidadDetectada: string;
      idLeadCrm: string;
      emisor: 'Prospecto' | 'Asistente IA';
      mensaje: string;
      motorIa?: string;
    }>
  ) {
    if (!entries.length) return true;
    const sheet = await this.ensureBotMensajesHistoricoSheet();
    const now = new Date();
    const fechaIso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now); // YYYY-MM-DD
    const hora = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'America/Mexico_City',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(now);
    const fechaCompleta = now.toLocaleString('es-MX', {
      timeZone: 'America/Mexico_City',
    });
    const baseTs = Date.now();

    const rowsToAdd = entries.map((e, idx) => ({
      'ID Mensaje': `MSG-${baseTs}-${idx + 1}`,
      'Fecha ISO': fechaIso,
      'Hora': hora,
      'Fecha Completa': fechaCompleta,
      'ID Conversacion': e.idConversacion,
      'Canal': e.canal,
      'Campus': e.campus,
      'Telefono': e.telefono,
      'Prospecto': e.prospecto,
      'Carrera Detectada': e.carreraDetectada,
      'Modalidad Detectada': e.modalidadDetectada,
      'ID Lead CRM': e.idLeadCrm,
      'Emisor': e.emisor,
      'Mensaje': e.mensaje,
      'Motor IA': e.motorIa || '',
    }));

    await sheet.addRows(rowsToAdd);
    this.invalidateCache('Bot_Mensajes_Historico');
    return true;
  }

  async getBotMensajesHistorico(): Promise<BotMensajeHistoricoRecord[]> {
    await this.init();
    const sheet = this.doc.sheetsByTitle['Bot_Mensajes_Historico'];
    if (!sheet) return [];

    const rows = await this.getCachedRows('Bot_Mensajes_Historico');
    const safeGet = (row: any, key: string) => {
      try {
        return row.get(key);
      } catch {
        return undefined;
      }
    };

    return rows
      .filter(r => safeGet(r, 'ID Mensaje') || safeGet(r, 'Mensaje'))
      .map(row => ({
        idMensaje: String(safeGet(row, 'ID Mensaje') || '').trim(),
        fechaIso: String(safeGet(row, 'Fecha ISO') || '').trim(),
        hora: String(safeGet(row, 'Hora') || '').trim(),
        fechaCompleta: String(safeGet(row, 'Fecha Completa') || '').trim(),
        idConversacion: String(safeGet(row, 'ID Conversacion') || '').trim(),
        canal: String(safeGet(row, 'Canal') || 'WhatsApp Bot').trim(),
        campus: String(safeGet(row, 'Campus') || '').trim(),
        telefono: String(safeGet(row, 'Telefono') || '').trim(),
        prospecto: String(safeGet(row, 'Prospecto') || '').trim(),
        carreraDetectada: String(safeGet(row, 'Carrera Detectada') || '').trim(),
        modalidadDetectada: String(safeGet(row, 'Modalidad Detectada') || '').trim(),
        idLeadCrm: String(safeGet(row, 'ID Lead CRM') || '').trim(),
        emisor: (String(safeGet(row, 'Emisor') || 'Prospecto').trim() as 'Prospecto' | 'Asistente IA'),
        mensaje: String(safeGet(row, 'Mensaje') || ''),
        motorIa: String(safeGet(row, 'Motor IA') || '').trim(),
      }));
  }
}

export interface BotMensajeHistoricoRecord {
  idMensaje: string;
  fechaIso: string;
  hora: string;
  fechaCompleta: string;
  idConversacion: string;
  canal: string;
  campus: string;
  telefono: string;
  prospecto: string;
  carreraDetectada: string;
  modalidadDetectada: string;
  idLeadCrm: string;
  emisor: 'Prospecto' | 'Asistente IA';
  mensaje: string;
  motorIa: string;
}

export type BotHorarioMode = 'Siempre' | 'Fuera de horario' | 'Apagado';
export type BotConversacionEstado = 'Activa' | 'Lead Registrado' | 'Pausada';
export type BotSolicitudEstatus = 'Pendiente' | 'Aprobada' | 'Rechazada';
export type BotEditableField =
  | 'promocionesVigentes'
  | 'ofertaAcademica'
  | 'requisitosCostos'
  | 'ubicacionHorarios'
  | 'mensajeBienvenida'
  | 'instruccionesExtra';

export interface BotSolicitudRecord {
  idSolicitud: string;
  fechaSolicitud: string;
  campus: string;
  solicitanteNombre: string;
  solicitanteCorreo: string;
  campo: BotEditableField;
  campoEtiqueta: string;
  modoAplicacion: 'agregar' | 'reemplazar';
  textoPropuesto: string;
  motivo: string;
  estatus: BotSolicitudEstatus;
  revisadoPor: string;
  fechaRevision: string;
  comentarioRevision: string;
}

export interface BotTurn {
  role: 'user' | 'assistant';
  text: string;
  at: string;
}

export interface BotConfigRecord {
  campus: string;
  botActivo: boolean;
  modoHorario: BotHorarioMode;
  horarioInicio: string;
  horarioFin: string;
  nombreAsistente: string;
  mensajeBienvenida: string;
  promocionesVigentes: string;
  ofertaAcademica: string;
  requisitosCostos: string;
  ubicacionHorarios: string;
  instruccionesExtra: string;
  ultimaActualizacion: string;
  actualizadoPor: string;
}

export interface BotConversacionRecord {
  idConversacion: string;
  canal: string;
  campus: string;
  telefono: string;
  nombreDetectado: string;
  carreraDetectada: string;
  modalidadDetectada: string;
  turnoDetectado: string;
  correoDetectado: string;
  idLeadCrm: string;
  estado: BotConversacionEstado;
  historial: BotTurn[];
  ultimaInteraccion: string;
}

export const googleSheets = new GoogleSheetsService();
