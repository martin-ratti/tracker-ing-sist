import path from 'path';
import dotenv from 'dotenv';
import {
  initFirebaseAdmin,
  checkAndSendFirestoreReminders,
  checkAndSendFirestoreWelcomeEmails
} from '../services/firestoreReminderService.js';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

async function main() {
  const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === 'true';
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';

  if (!dryRun && (!apiKey || apiKey.startsWith('re_tu_api_key'))) {
    console.error('❌ RESEND_API_KEY no está configurada. Agrega el secret RESEND_API_KEY antes de ejecutar los envíos.');
    process.exit(1);
  }

  console.log(`🔔 Iniciando revisión de correos en Firebase/Firestore (${dryRun ? 'MODO DRY-RUN' : 'MODO PRODUCCIÓN'})...`);

  const { db, auth } = initFirebaseAdmin();

  const welcomeReport = await checkAndSendFirestoreWelcomeEmails({
    db,
    auth,
    dryRun,
    delayMsBetweenEmails: 600
  });

  if (!dryRun && welcomeReport.sentWelcomeEmails > 0) {
    await new Promise(resolve => setTimeout(resolve, 600));
  }

  const reminderReport = await checkAndSendFirestoreReminders({
    db,
    auth,
    dryRun,
    delayMsBetweenEmails: 600
  });

  console.log('====================================================');
  console.log('👋 RESUMEN DE BIENVENIDAS (FIREBASE AUTH)');
  console.log(`- Modo: ${welcomeReport.dryRun ? 'Dry-run (sin envíos ni escrituras)' : 'Producción'}`);
  console.log(`- Usuarios totales en Auth: ${welcomeReport.totalAuthUsers}`);
  console.log(`- Ya tenían bienvenida: ${welcomeReport.alreadyWelcomed}`);
  console.log(`- Bienvenidas enviadas: ${welcomeReport.sentWelcomeEmails}`);
  console.log(`- Bienvenidas rechazadas (ej. sandbox Resend): ${welcomeReport.failedWelcomeEmails}`);
  console.log(`- Omitidos sin email o deshabilitados: ${welcomeReport.skippedNoEmailOrDisabled}`);
  console.log(`- Errores inesperados: ${welcomeReport.errors}`);
  console.log('----------------------------------------------------');
  console.log('📊 RESUMEN DE RECORDATORIOS FIRESTORE');
  console.log(`- Modo: ${reminderReport.dryRun ? 'Dry-run (sin envíos ni escrituras)' : 'Producción'}`);
  console.log(`- Usuarios revisados: ${reminderReport.checkedUsers}`);
  console.log(`- Usuarios con metas configuradas: ${reminderReport.usersWithPendingMetas}`);
  console.log(`- Recordatorios de mesas finales: ${reminderReport.sentExamReminders}`);
  console.log(`- Recordatorios de globalizadores: ${reminderReport.sentGlobalizadorReminders}`);
  console.log(`- Total recordatorios procesados: ${reminderReport.sentReminders}`);
  console.log(`- Usuarios omitidos sin email en Auth: ${reminderReport.skippedNoEmail}`);
  console.log(`- Errores de procesamiento: ${reminderReport.errors}`);
  console.log('====================================================');

  const totalErrors = welcomeReport.errors + reminderReport.errors;
  const totalSent = welcomeReport.sentWelcomeEmails + reminderReport.sentReminders;
  if (totalErrors > 0 && totalSent === 0) {
    console.error('❌ Se produjeron errores y no se pudo enviar ningún correo.');
    process.exit(1);
  }
}

main().catch(err => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('❌ Error fatal al ejecutar envíos de Firestore:', message);
  process.exit(1);
});
