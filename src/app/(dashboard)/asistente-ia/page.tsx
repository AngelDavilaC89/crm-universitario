import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { googleSheets } from '@/lib/google-sheets';
import { isEmailServiceConfigured } from '@/lib/mailer';
import { AsistenteIAWorkspace } from '@/components/bot/AsistenteIAWorkspace';

export const dynamic = 'force-dynamic';

export default async function AsistenteIAPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect('/login');
  }

  const role = session.user.role || '';
  const campus = session.user.campus || '';
  const isMarketingAdmin =
    role.trim().toLowerCase() === 'marketing' ||
    role.trim().toLowerCase() === 'dirección' ||
    role.trim().toLowerCase() === 'direccion';

  const [allConfigs, allConversaciones, allMensajesHistorico, allSolicitudes, campusOptions, carreras] = await Promise.all([
    googleSheets.getBotConfigs().catch(() => []),
    googleSheets.getBotConversaciones().catch(() => []),
    googleSheets.getBotMensajesHistorico().catch(() => []),
    googleSheets.getBotSolicitudes().catch(() => []),
    googleSheets.getCampus().catch(() => []),
    googleSheets.getCarreras().catch(() => []),
  ]);

  // Visibilidad estricta desde el servidor: usuarios de campus solo reciben la info de su propio campus
  const visibleConfigs = isMarketingAdmin
    ? allConfigs
    : allConfigs.filter(
        c =>
          c.campus.toLowerCase() === campus.trim().toLowerCase() ||
          c.campus.toUpperCase() === 'GLOBAL'
      );

  const visibleConversaciones = isMarketingAdmin
    ? allConversaciones
    : allConversaciones.filter(c => c.campus.toLowerCase() === campus.trim().toLowerCase());

  const visibleMensajesHistorico = isMarketingAdmin
    ? allMensajesHistorico
    : allMensajesHistorico.filter(m => m.campus.toLowerCase() === campus.trim().toLowerCase());

  const visibleSolicitudes = isMarketingAdmin
    ? allSolicitudes
    : allSolicitudes.filter(s => s.campus.toLowerCase() === campus.trim().toLowerCase());

  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  const whatsappConfigured = Boolean(process.env.WHATSAPP_ACCESS_TOKEN);
  const emailConfigured = isEmailServiceConfigured();

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <AsistenteIAWorkspace
        initialConfigs={visibleConfigs}
        initialConversaciones={visibleConversaciones}
        initialMensajesHistorico={visibleMensajesHistorico}
        initialSolicitudes={visibleSolicitudes}
        campusOptions={isMarketingAdmin ? campusOptions : (campus ? [campus] : [])}
        carrerasCount={carreras.length}
        userRole={role}
        userCampus={campus}
        geminiConfigured={geminiConfigured}
        whatsappConfigured={whatsappConfigured}
        emailConfigured={emailConfigured}
      />
    </div>
  );
}
