import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { googleSheets } from '@/lib/google-sheets';
import { AsistenteIAWorkspace } from '@/components/bot/AsistenteIAWorkspace';

export const dynamic = 'force-dynamic';

export default async function AsistenteIAPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    redirect('/login');
  }

  const role = session.user.role || '';
  const campus = session.user.campus || '';

  const [configs, conversaciones, campusOptions, carreras] = await Promise.all([
    googleSheets.getBotConfigs().catch(() => []),
    googleSheets.getBotConversaciones().catch(() => []),
    googleSheets.getCampus().catch(() => []),
    googleSheets.getCarreras().catch(() => []),
  ]);

  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  const whatsappConfigured = Boolean(process.env.WHATSAPP_ACCESS_TOKEN);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <AsistenteIAWorkspace
        initialConfigs={configs}
        initialConversaciones={conversaciones}
        campusOptions={campusOptions}
        carrerasCount={carreras.length}
        userRole={role}
        userCampus={campus}
        geminiConfigured={geminiConfigured}
        whatsappConfigured={whatsappConfigured}
      />
    </div>
  );
}
