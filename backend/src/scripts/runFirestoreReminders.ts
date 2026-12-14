import path from 'path';
import dotenv from 'dotenv';
import { checkAndSendFirestoreReminders } from '../services/firestoreReminderService.js';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

async function main() {
  const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';

  if (!dryRun && (!apiKey || apiKey.startsWith('re_tu_api_key'))) {
    console.error('❌ RESEND_API_KEY no está configurada. Agrega el secret RESEND_API_KEY antes de ejecutar los recordatorios.');
    process.exit(1);
  }

  console.log(`🔔 Iniciando revisión de recordatorios en Cloud Firestore (${dryRun ? 'MODO DRY-RUN' : 'MODO PRODUCCIÓN'})...`);

  const report = await checkAndSendFirestoreReminders({
    dryRun,
    delayMsBetweenEmails: 600
  });

  console.log('====================================================');
  console.log('📊 RESUMEN DE RECORDATORIOS FIRESTORE');
  console.log(`- Modo: ${report.dryRun ? 'Dry-run (sin envíos ni escrituras)' : 'Producción'}`);
  console.log(`- Usuarios revisados: ${report.checkedUsers}`);
  console.log(`- Usuarios con metas configuradas: ${report.usersWithPendingMetas}`);
  console.log(`- Recordatorios de mesas finales: ${report.sentExamReminders}`);
  console.log(`- Recordatorios de globalizadores: ${report.sentGlobalizadorReminders}`);
  console.log(`- Total recordatorios procesados: ${report.sentReminders}`);
  console.log(`- Usuarios omitidos sin email en Auth: ${report.skippedNoEmail}`);
  console.log(`- Errores de procesamiento: ${report.errors}`);
  console.log('====================================================');

  if (report.errors > 0 && report.sentReminders === 0) {
    console.error('❌ Se produjeron errores y no se pudo enviar ningún recordatorio.');
    process.exit(1);
  }
}

main().catch(err => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('❌ Error fatal al ejecutar recordatorios de Firestore:', message);
  process.exit(1);
});
