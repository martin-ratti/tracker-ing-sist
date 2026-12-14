import { applicationDefault, cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  processUserReminders,
  type SendReminderEmailFn
} from './reminderService.js';
import { sendWelcomeEmail, type EmailResult } from './emailService.js';
import type { WelcomeEmailParams } from './templates/welcomeEmail.js';
import type { ProgresoUsuario } from '../types/plan.js';

const AUTH_BATCH_SIZE = 100;

export interface FirestoreDocLike {
  id: string;
  data: () => Record<string, unknown>;
  ref: {
    update: (data: Record<string, unknown>) => Promise<unknown>;
  };
}

export interface FirestoreQuerySnapshotLike {
  docs: FirestoreDocLike[];
}

export interface FirestoreDocRefLike {
  set: (data: Record<string, unknown>, options?: { merge?: boolean }) => Promise<unknown>;
}

export interface FirestoreCollectionLike {
  get: () => Promise<FirestoreQuerySnapshotLike>;
  doc: (id: string) => FirestoreDocRefLike;
}

export interface FirestoreLike {
  collection: (path: string) => FirestoreCollectionLike;
}

export interface AuthUsersResultLike {
  users: Array<Pick<UserRecord, 'uid' | 'email'>>;
}

export interface AuthListUsersResultLike {
  users: Array<Pick<UserRecord, 'uid' | 'email' | 'displayName' | 'disabled'>>;
  pageToken?: string;
}

export interface AuthLike {
  getUsers: (identifiers: Array<{ uid: string }>) => Promise<AuthUsersResultLike>;
  listUsers?: (maxResults?: number, pageToken?: string) => Promise<AuthListUsersResultLike>;
}

export type SendWelcomeEmailFn = (params: WelcomeEmailParams) => Promise<EmailResult>;

export interface FirestoreWelcomeOptions {
  db?: FirestoreLike;
  auth?: AuthLike;
  dryRun?: boolean;
  delayMsBetweenEmails?: number;
  sendWelcomeFn?: SendWelcomeEmailFn;
}

export interface FirestoreWelcomeReport {
  totalAuthUsers: number;
  alreadyWelcomed: number;
  sentWelcomeEmails: number;
  failedWelcomeEmails: number;
  skippedNoEmailOrDisabled: number;
  errors: number;
  dryRun: boolean;
}

export interface FirestoreReminderOptions {
  db?: FirestoreLike;
  auth?: AuthLike;
  referenceDate?: Date;
  dryRun?: boolean;
  delayMsBetweenEmails?: number;
  sendEmailFn?: SendReminderEmailFn;
}

export interface FirestoreReminderReport {
  checkedUsers: number;
  usersWithPendingMetas: number;
  sentExamReminders: number;
  sentGlobalizadorReminders: number;
  sentReminders: number;
  skippedNoEmail: number;
  errors: number;
  dryRun: boolean;
}

function toProgresoUsuario(raw: Record<string, unknown> | undefined): ProgresoUsuario {
  const src = raw ?? {};
  return {
    estados: (src.estados as ProgresoUsuario['estados']) ?? {},
    estadosElectivas: (src.estadosElectivas as ProgresoUsuario['estadosElectivas']) ?? {},
    notas: (src.notas as ProgresoUsuario['notas']) ?? {},
    ppsHoras: typeof src.ppsHoras === 'number' ? src.ppsHoras : 0,
    perfil: src.perfil as ProgresoUsuario['perfil'],
    metasExamen: (src.metasExamen as ProgresoUsuario['metasExamen']) ?? {},
    metasGlobalizador: (src.metasGlobalizador as ProgresoUsuario['metasGlobalizador']) ?? {},
    actualizadoEn: typeof src.actualizadoEn === 'string' ? src.actualizadoEn : undefined
  };
}

function hasAnyMetaEntries(progress: ProgresoUsuario): boolean {
  const hasExamen = Boolean(progress.metasExamen && Object.keys(progress.metasExamen).length > 0);
  const hasGlobalizador = Boolean(progress.metasGlobalizador && Object.keys(progress.metasGlobalizador).length > 0);
  return hasExamen || hasGlobalizador;
}

/**
 * Inicializa Firebase Admin SDK usando FIREBASE_SERVICE_ACCOUNT (JSON inline) o GOOGLE_APPLICATION_CREDENTIALS
 */
export function initFirebaseAdmin(): { db: FirestoreLike; auth: AuthLike } {
  const app = (() => {
    if (getApps().length > 0) {
      return getApp();
    }

    const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (serviceAccountRaw) {
      let parsed: ServiceAccount;
      try {
        parsed = JSON.parse(serviceAccountRaw) as ServiceAccount;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`FIREBASE_SERVICE_ACCOUNT no contiene un JSON válido: ${message}`);
      }
      return initializeApp({
        credential: cert(parsed)
      });
    }

    if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
      return initializeApp({
        credential: applicationDefault()
      });
    }

    throw new Error(
      'Faltan credenciales de Firebase Admin. Define FIREBASE_SERVICE_ACCOUNT (JSON) o GOOGLE_APPLICATION_CREDENTIALS.'
    );
  })();

  return {
    db: getFirestore(app),
    auth: getAuth(app)
  };
}

/**
 * Resuelve los correos electrónicos de una lista de UIDs en lotes de hasta 100 usuarios
 */
export async function resolveEmailsByUid(auth: AuthLike, uids: string[]): Promise<Map<string, string>> {
  const emailMap = new Map<string, string>();
  const uniqueUids = Array.from(new Set(uids.filter(uid => Boolean(uid && uid.trim()))));

  for (let i = 0; i < uniqueUids.length; i += AUTH_BATCH_SIZE) {
    const chunk = uniqueUids.slice(i, i + AUTH_BATCH_SIZE);
    const result = await auth.getUsers(chunk.map(uid => ({ uid })));
    for (const user of result.users) {
      const cleanEmail = user.email?.trim();
      if (cleanEmail && cleanEmail.includes('@')) {
        emailMap.set(user.uid, cleanEmail);
      }
    }
  }

  return emailMap;
}

/**
 * Revisa la colección `users` en Cloud Firestore y envía recordatorios de mesas finales y globalizadores
 */
export async function checkAndSendFirestoreReminders(
  options: FirestoreReminderOptions = {}
): Promise<FirestoreReminderReport> {
  const {
    referenceDate = new Date(),
    dryRun = false,
    delayMsBetweenEmails = 0,
    sendEmailFn
  } = options;

  let db = options.db;
  let auth = options.auth;
  if (!db || !auth) {
    const initialized = initFirebaseAdmin();
    db = db || initialized.db;
    auth = auth || initialized.auth;
  }

  const snapshot = await db.collection('users').get();
  const report: FirestoreReminderReport = {
    checkedUsers: snapshot.docs.length,
    usersWithPendingMetas: 0,
    sentExamReminders: 0,
    sentGlobalizadorReminders: 0,
    sentReminders: 0,
    skippedNoEmail: 0,
    errors: 0,
    dryRun
  };

  const candidates: Array<{ doc: FirestoreDocLike; progress: ProgresoUsuario }> = [];
  for (const doc of snapshot.docs) {
    const progress = toProgresoUsuario(doc.data());
    if (hasAnyMetaEntries(progress)) {
      candidates.push({ doc, progress });
    }
  }

  report.usersWithPendingMetas = candidates.length;
  if (candidates.length === 0) {
    return report;
  }

  const emailMap = await resolveEmailsByUid(
    auth,
    candidates.map(c => c.doc.id)
  );

  let sentPriorUser = false;

  for (const { doc, progress } of candidates) {
    try {
      const email = emailMap.get(doc.id);
      if (!email) {
        report.skippedNoEmail++;
        continue;
      }

      if (!dryRun && sentPriorUser && delayMsBetweenEmails > 0) {
        await new Promise(resolve => setTimeout(resolve, delayMsBetweenEmails));
      }

      const result = await processUserReminders({
        email,
        progress,
        referenceDate,
        dryRun,
        delayMsBetweenEmails,
        sendEmailFn
      });

      report.sentExamReminders += result.sentExamReminders;
      report.sentGlobalizadorReminders += result.sentGlobalizadorReminders;
      report.sentReminders += result.sentReminders;

      if (!dryRun && result.sentReminders > 0) {
        sentPriorUser = true;
      }

      if (!dryRun && result.changed) {
        const fieldUpdates: Record<string, unknown> = {};
        for (const materiaId of result.notifiedExamIds) {
          fieldUpdates[`metasExamen.${materiaId}.notificado7Dias`] = true;
        }
        for (const materiaId of result.notifiedGlobalizadorIds) {
          fieldUpdates[`metasGlobalizador.${materiaId}.notificado7Dias`] = true;
        }
        if (Object.keys(fieldUpdates).length > 0) {
          await doc.ref.update(fieldUpdates);
        }
      }
    } catch (err: unknown) {
      report.errors++;
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[FirestoreReminderService] Error procesando usuario ${doc.id}:`, message);
    }
  }

  return report;
}

/**
 * Lista usuarios de Firebase Auth y envía el correo de bienvenida una única vez
 * registrando la fecha de envío en la colección privada `mail_logs/{uid}` de Firestore.
 */
export async function checkAndSendFirestoreWelcomeEmails(
  options: FirestoreWelcomeOptions = {}
): Promise<FirestoreWelcomeReport> {
  const {
    dryRun = false,
    delayMsBetweenEmails = 0,
    sendWelcomeFn = sendWelcomeEmail
  } = options;

  let db = options.db;
  let auth = options.auth;
  if (!db || !auth) {
    const initialized = initFirebaseAdmin();
    db = db || initialized.db;
    auth = auth || initialized.auth;
  }

  if (typeof auth.listUsers !== 'function') {
    throw new Error('La instancia de Firebase Auth no soporta listUsers.');
  }

  const mailLogsCollection = db.collection('mail_logs');
  const mailLogsSnapshot = await mailLogsCollection.get();
  const alreadyWelcomedUids = new Set<string>();
  for (const doc of mailLogsSnapshot.docs) {
    const data = doc.data();
    if (data && Boolean(data.welcomeSentAt)) {
      alreadyWelcomedUids.add(doc.id);
    }
  }

  const report: FirestoreWelcomeReport = {
    totalAuthUsers: 0,
    alreadyWelcomed: 0,
    sentWelcomeEmails: 0,
    failedWelcomeEmails: 0,
    skippedNoEmailOrDisabled: 0,
    errors: 0,
    dryRun
  };

  let pageToken: string | undefined;
  let sentPriorEmail = false;

  do {
    const listResult = await auth.listUsers(1000, pageToken);
    pageToken = listResult.pageToken;

    for (const user of listResult.users) {
      report.totalAuthUsers++;
      try {
        const cleanEmail = user.email?.trim() || '';
        if (user.disabled || !cleanEmail || !cleanEmail.includes('@')) {
          report.skippedNoEmailOrDisabled++;
          continue;
        }

        if (alreadyWelcomedUids.has(user.uid)) {
          report.alreadyWelcomed++;
          continue;
        }

        const name = user.displayName?.trim() || undefined;

        if (dryRun) {
          console.log(`[WelcomeService] [DRY-RUN] Enviaría correo de bienvenida (uid: ${user.uid.slice(0, 6)}...).`);
          report.sentWelcomeEmails++;
          continue;
        }

        if (sentPriorEmail && delayMsBetweenEmails > 0) {
          await new Promise(resolve => setTimeout(resolve, delayMsBetweenEmails));
        }

        const result = await sendWelcomeFn({ to: cleanEmail, name });
        sentPriorEmail = true;

        if (result.success) {
          await mailLogsCollection.doc(user.uid).set(
            {
              welcomeSentAt: new Date().toISOString(),
              ...(result.id ? { welcomeEmailId: result.id } : {})
            },
            { merge: true }
          );
          alreadyWelcomedUids.add(user.uid);
          report.sentWelcomeEmails++;
        } else {
          report.failedWelcomeEmails++;
        }
      } catch (err: unknown) {
        report.errors++;
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[WelcomeService] Error procesando bienvenida para uid ${user.uid.slice(0, 6)}...:`, message);
      }
    }
  } while (pageToken);

  return report;
}
