export interface MailResult {
  sent: boolean;
  provider?: string;
  error?: string;
}

export function isEmailServiceConfigured(): boolean {
  return Boolean(
    process.env.BREVO_API_KEY ||
      process.env.RESEND_API_KEY ||
      (process.env.SMTP_USER && process.env.SMTP_PASS)
  );
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br/>');
}

export async function sendEmail(params: {
  to: string[];
  subject: string;
  html: string;
  text: string;
}): Promise<MailResult> {
  const recipients = Array.from(
    new Set(params.to.map(e => String(e || '').trim()).filter(Boolean))
  );
  if (!recipients.length) {
    return { sent: false, error: 'Sin destinatarios de correo.' };
  }

  // 1. Brevo REST API (300 correos/día gratis a cualquier correo)
  if (process.env.BREVO_API_KEY) {
    try {
      const senderEmail =
        process.env.MAIL_FROM_EMAIL ||
        process.env.SMTP_USER ||
        'notificaciones@universidadinteramericana.edu.mx';
      const senderName = process.env.MAIL_FROM_NAME || 'CRM Universitario UIN';

      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: recipients.map(email => ({ email })),
          subject: params.subject,
          htmlContent: params.html,
          textContent: params.text,
        }),
      });
      if (res.ok) return { sent: true, provider: 'brevo' };
      const errBody = await res.text();
      console.error('[Mailer/Brevo] Error:', res.status, errBody);
    } catch (err) {
      console.error('[Mailer/Brevo] Excepción:', err);
    }
  }

  // 2. Resend REST API (100 correos/día gratis)
  if (process.env.RESEND_API_KEY) {
    try {
      const from =
        process.env.MAIL_FROM ||
        'CRM Universitario UIN <onboarding@resend.dev>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: recipients,
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
      });
      if (res.ok) return { sent: true, provider: 'resend' };
      const errBody = await res.text();
      console.error('[Mailer/Resend] Error:', res.status, errBody);
    } catch (err) {
      console.error('[Mailer/Resend] Excepción:', err);
    }
  }

  // 3. SMTP gratuito (Gmail App Password o Microsoft 365 / Outlook)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      // @ts-expect-error nodemailer no requiere @types instalado en build serverless
      const nodemailer = await import('nodemailer');
      const host = process.env.SMTP_HOST || 'smtp.gmail.com';
      const port = Number(process.env.SMTP_PORT || 465);
      const secure = process.env.SMTP_SECURE
        ? process.env.SMTP_SECURE === 'true'
        : port === 465;

      const transporter = nodemailer.default.createTransport({
        host,
        port,
        secure,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      const fromName = process.env.MAIL_FROM_NAME || 'CRM Universitario UIN';
      await transporter.sendMail({
        from: `"${fromName}" <${process.env.MAIL_FROM_EMAIL || process.env.SMTP_USER}>`,
        to: recipients.join(', '),
        subject: params.subject,
        text: params.text,
        html: params.html,
      });

      return { sent: true, provider: 'smtp' };
    } catch (err: any) {
      console.error('[Mailer/SMTP] Error:', err);
      return { sent: false, error: err?.message || 'Error enviando por SMTP' };
    }
  }

  return {
    sent: false,
    error: 'Servicio de correo aún no configurado en Vercel (SMTP_USER/SMTP_PASS o BREVO_API_KEY).',
  };
}

export async function sendSolicitudAprobacionEmail(params: {
  adminEmails: string[];
  idSolicitud: string;
  campus: string;
  solicitanteNombre: string;
  solicitanteCorreo: string;
  campoEtiqueta: string;
  modoAplicacion: 'agregar' | 'reemplazar';
  textoPropuesto: string;
  motivo: string;
}): Promise<MailResult> {
  const baseUrl =
    process.env.NEXTAUTH_URL || 'https://crm-universitario-m9gb.vercel.app';
  const reviewUrl = `${baseUrl.replace(/\/$/, '')}/asistente-ia`;

  const modoTexto =
    params.modoAplicacion === 'agregar'
      ? 'Agregar al texto actual'
      : 'Reemplazar texto completo';

  const subject = `[CRM UIN] Solicitud de aprobación (${params.campus}): ${params.campoEtiqueta}`;
  const text = [
    `Nueva solicitud de actualización para el Asistente IA`,
    `ID: ${params.idSolicitud}`,
    `Campus: ${params.campus}`,
    `Solicitado por: ${params.solicitanteNombre} (${params.solicitanteCorreo})`,
    `Sección: ${params.campoEtiqueta} (${modoTexto})`,
    `Motivo / Vigencia: ${params.motivo || 'Sin motivo adicional'}`,
    ``,
    `Texto propuesto:`,
    params.textoPropuesto,
    ``,
    `Revisa y aprueba en el CRM: ${reviewUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a;">
      <div style="background: #0f172a; color: #ffffff; padding: 18px 24px; border-radius: 12px 12px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">Nueva Solicitud de Aprobación — Asistente IA</h2>
        <p style="margin: 4px 0 0; font-size: 13px; color: #cbd5e1;">CRM Universitario UIN • ${escapeHtml(params.campus)}</p>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 24px; border-radius: 0 0 12px 12px; background: #ffffff;">
        <p style="margin-top: 0; font-size: 14px;">
          <strong>${escapeHtml(params.solicitanteNombre)}</strong> (${escapeHtml(params.solicitanteCorreo)}) solicitó actualizar la información del Asistente IA para <strong>${escapeHtml(params.campus)}</strong>.
        </p>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin: 16px 0;">
          <tr><td style="padding: 6px 0; color: #64748b; width: 140px;">Folio:</td><td style="padding: 6px 0; font-weight: bold;">${escapeHtml(params.idSolicitud)}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Sección:</td><td style="padding: 6px 0; font-weight: bold;">${escapeHtml(params.campoEtiqueta)}</td></tr>
          <tr><td style="padding: 6px 0; color: #64748b;">Acción:</td><td style="padding: 6px 0;">${escapeHtml(modoTexto)}</td></tr>
          ${params.motivo ? `<tr><td style="padding: 6px 0; color: #64748b;">Motivo / Vigencia:</td><td style="padding: 6px 0;">${escapeHtml(params.motivo)}</td></tr>` : ''}
        </table>
        <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 10px; padding: 14px; margin: 16px 0;">
          <div style="font-size: 12px; font-weight: bold; color: #c2410c; margin-bottom: 6px;">TEXTO PROPUESTO:</div>
          <div style="font-size: 14px; color: #1e293b; line-height: 1.5;">${escapeHtml(params.textoPropuesto)}</div>
        </div>
        <div style="text-align: center; margin-top: 22px;">
          <a href="${reviewUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 22px; border-radius: 10px; font-size: 14px;">
            Revisar y Aprobar en el CRM
          </a>
        </div>
      </div>
    </div>
  `;

  return sendEmail({ to: params.adminEmails, subject, html, text });
}

export async function sendSolicitudResolucionEmail(params: {
  solicitanteCorreo: string;
  solicitanteNombre: string;
  idSolicitud: string;
  campus: string;
  campoEtiqueta: string;
  decision: 'Aprobada' | 'Rechazada';
  revisadoPor: string;
  comentarioRevision?: string;
}): Promise<MailResult> {
  if (!params.solicitanteCorreo) return { sent: false };

  const baseUrl =
    process.env.NEXTAUTH_URL || 'https://crm-universitario-m9gb.vercel.app';
  const reviewUrl = `${baseUrl.replace(/\/$/, '')}/asistente-ia`;

  const approved = params.decision === 'Aprobada';
  const subject = `[CRM UIN] Tu solicitud ${params.idSolicitud} fue ${approved ? 'APROBADA' : 'RECHAZADA'} (${params.campus})`;
  const text = [
    `Hola ${params.solicitanteNombre},`,
    `Tu solicitud ${params.idSolicitud} (${params.campoEtiqueta} — ${params.campus}) fue ${params.decision.toUpperCase()} por ${params.revisadoPor}.`,
    approved
      ? 'El cambio ya fue publicado automáticamente en el Asistente IA de tu campus.'
      : 'El cambio no fue publicado.',
    params.comentarioRevision ? `Comentario: ${params.comentarioRevision}` : '',
    `Ver en CRM: ${reviewUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a;">
      <div style="background: ${approved ? '#059669' : '#dc2626'}; color: #ffffff; padding: 18px 24px; border-radius: 12px 12px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">Solicitud ${approved ? 'Aprobada y Publicada' : 'Rechazada'}</h2>
        <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">${escapeHtml(params.campus)} • ${escapeHtml(params.idSolicitud)}</p>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 24px; border-radius: 0 0 12px 12px; background: #ffffff;">
        <p style="margin-top: 0; font-size: 14px;">Hola <strong>${escapeHtml(params.solicitanteNombre)}</strong>,</p>
        <p style="font-size: 14px;">
          Tu propuesta para <strong>${escapeHtml(params.campoEtiqueta)}</strong> en <strong>${escapeHtml(params.campus)}</strong> fue <strong>${escapeHtml(params.decision.toUpperCase())}</strong> por <strong>${escapeHtml(params.revisadoPor)}</strong>.
        </p>
        ${
          approved
            ? '<p style="font-size: 14px; color: #047857; font-weight: bold;">✅ La información ya está activa en el Asistente IA de tu campus.</p>'
            : ''
        }
        ${
          params.comentarioRevision
            ? `<div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; font-size: 13px; margin: 14px 0;"><strong>Comentario de Marketing:</strong><br/>${escapeHtml(params.comentarioRevision)}</div>`
            : ''
        }
        <div style="text-align: center; margin-top: 20px;">
          <a href="${reviewUrl}" style="display: inline-block; background: #0f172a; color: #ffffff; text-decoration: none; font-weight: bold; padding: 10px 20px; border-radius: 10px; font-size: 13px;">
            Abrir Asistente IA en CRM
          </a>
        </div>
      </div>
    </div>
  `;

  return sendEmail({ to: [params.solicitanteCorreo], subject, html, text });
}
