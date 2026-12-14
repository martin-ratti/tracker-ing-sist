import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MATERIAS_TRONCALES, MATERIAS_ELECTIVAS } from '../data/plan2023.js';
import { getProgress, saveProgress } from '../storage/progressStore.js';
import { getUserById } from '../auth/userService.js';
import { sendExamReminderEmail, type EmailResult } from './emailService.js';
import type { ExamReminderEmailParams, ExamReminderTipo } from './templates/examReminderEmail.js';
import type { MetaExamen, MetaGlobalizador, ProgresoUsuario } from '../types/plan.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROGRESS_DIR = path.join(__dirname, '../../data/progress');

export const REMINDER_MIN_DAYS = 1;
export const REMINDER_MAX_DAYS = 7;

export const MATERIA_NAMES_MAP = new Map<number, string>();
[...MATERIAS_TRONCALES, ...MATERIAS_ELECTIVAS].forEach(m => {
  const fullName = 'nombreCompleto' in m && m.nombreCompleto ? m.nombreCompleto : m.nombre;
  MATERIA_NAMES_MAP.set(m.id, fullName);
});

export type SendReminderEmailFn = (params: ExamReminderEmailParams) => Promise<EmailResult>;

export interface ReminderExecutionReport {
  checkedUsers: number;
  sentReminders: number;
}

export interface ProcessUserRemindersOptions {
  email: string;
  progress: ProgresoUsuario;
  referenceDate?: Date;
  dryRun?: boolean;
  delayMsBetweenEmails?: number;
  sendEmailFn?: SendReminderEmailFn;
}

export interface ProcessUserRemindersResult {
  sentExamReminders: number;
  sentGlobalizadorReminders: number;
  sentReminders: number;
  notifiedExamIds: number[];
  notifiedGlobalizadorIds: number[];
  updatedMetasExamen: Record<number, MetaExamen>;
  updatedMetasGlobalizador: Record<number, MetaGlobalizador>;
  changed: boolean;
}

/**
 * Calcula la diferencia en días enteros entre una fecha YYYY-MM-DD y una fecha de referencia
 */
export function calculateDaysRemaining(targetDateStr: string, referenceDate: Date = new Date()): number {
  const [year, month, day] = targetDateStr.split('-').map(Number);
  if (!year || !month || !day) return NaN;

  const target = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const ref = new Date(Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 12, 0, 0));

  const diffMs = target.getTime() - ref.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Indica si la cantidad de días faltantes está dentro de la ventana de recordatorio (1 a 7 días)
 */
export function isWithinReminderWindow(diffDays: number): boolean {
  return Number.isFinite(diffDays) && diffDays >= REMINDER_MIN_DAYS && diffDays <= REMINDER_MAX_DAYS;
}

/**
 * Verifica si la materia (troncal o electiva) ya figura como aprobada en el progreso del alumno
 */
export function isSubjectApproved(progress: ProgresoUsuario, materiaId: number): boolean {
  return progress.estados?.[materiaId] === 'aprobada' || progress.estadosElectivas?.[materiaId] === 'aprobada';
}

/**
 * Formatea una fecha YYYY-MM-DD a formato amigable en español (ej. "martes, 24 de noviembre de 2026")
 */
export function formatFriendlyDate(dateStr: string): string {
  try {
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => isNaN(n) || n <= 0)) {
      return dateStr;
    }
    const [year, month, day] = parts;
    const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (isNaN(date.getTime())) {
      return dateStr;
    }
    return date.toLocaleDateString('es-AR', {
      timeZone: 'UTC',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  } catch {
    return dateStr;
  }
}

interface ReminderCandidate {
  tipo: ExamReminderTipo;
  materiaId: number;
  dateStr: string;
  turnoNombre: string;
  llamado?: number;
  comentario?: string;
}

/**
 * Procesa las metas de examen final y globalizador de un usuario y despacha los recordatorios pendientes
 */
export async function processUserReminders({
  email,
  progress,
  referenceDate = new Date(),
  dryRun = false,
  delayMsBetweenEmails = 0,
  sendEmailFn = sendExamReminderEmail
}: ProcessUserRemindersOptions): Promise<ProcessUserRemindersResult> {
  const updatedMetasExamen: Record<number, MetaExamen> = { ...(progress.metasExamen || {}) };
  const updatedMetasGlobalizador: Record<number, MetaGlobalizador> = { ...(progress.metasGlobalizador || {}) };
  const notifiedExamIds: number[] = [];
  const notifiedGlobalizadorIds: number[] = [];

  let sentExamReminders = 0;
  let sentGlobalizadorReminders = 0;
  let changed = false;

  const cleanEmail = email.trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      sentExamReminders: 0,
      sentGlobalizadorReminders: 0,
      sentReminders: 0,
      notifiedExamIds,
      notifiedGlobalizadorIds,
      updatedMetasExamen,
      updatedMetasGlobalizador,
      changed: false
    };
  }

  const studentName = progress.perfil?.nombre?.trim() || 'Estudiante';
  const candidates: ReminderCandidate[] = [];

  for (const [materiaIdStr, meta] of Object.entries(updatedMetasExamen)) {
    const materiaId = Number(materiaIdStr);
    if (!meta || !meta.fechaEstimada || meta.notificado7Dias || isSubjectApproved(progress, materiaId)) {
      continue;
    }
    candidates.push({
      tipo: 'final',
      materiaId,
      dateStr: meta.fechaEstimada,
      turnoNombre: meta.turnoNombre || 'Mesa de Examen Oficial',
      llamado: meta.llamado,
      comentario: meta.comentario
    });
  }

  for (const [materiaIdStr, meta] of Object.entries(updatedMetasGlobalizador)) {
    const materiaId = Number(materiaIdStr);
    if (!meta || !meta.fecha || meta.notificado7Dias || isSubjectApproved(progress, materiaId)) {
      continue;
    }
    candidates.push({
      tipo: 'globalizador',
      materiaId,
      dateStr: meta.fecha,
      turnoNombre: 'Evaluación Globalizadora',
      comentario: meta.comentario
    });
  }

  let sentInThisBatch = 0;

  for (const candidate of candidates) {
    const diffDays = calculateDaysRemaining(candidate.dateStr, referenceDate);
    if (!isWithinReminderWindow(diffDays)) {
      continue;
    }

    const subjectName = MATERIA_NAMES_MAP.get(candidate.materiaId) || `Materia #${candidate.materiaId}`;
    const tipoLabel = candidate.tipo === 'globalizador' ? 'globalizador' : 'final';

    if (dryRun) {
      console.log(`[ReminderService] [DRY-RUN] Recordatorio (${tipoLabel}) para "${subjectName}" (Faltan ${diffDays} días).`);
      if (candidate.tipo === 'final') {
        notifiedExamIds.push(candidate.materiaId);
        sentExamReminders++;
      } else {
        notifiedGlobalizadorIds.push(candidate.materiaId);
        sentGlobalizadorReminders++;
      }
      continue;
    }

    if (sentInThisBatch > 0 && delayMsBetweenEmails > 0) {
      await new Promise(resolve => setTimeout(resolve, delayMsBetweenEmails));
    }

    const friendlyDate = formatFriendlyDate(candidate.dateStr);
    console.log(`[ReminderService] Enviando recordatorio (${tipoLabel}) para "${subjectName}" (Faltan ${diffDays} días)...`);

    const sendResult = await sendEmailFn({
      to: cleanEmail,
      studentName,
      subjectName,
      examDate: friendlyDate,
      turnoNombre: candidate.turnoNombre,
      llamado: candidate.llamado,
      diasFaltantes: diffDays,
      tipo: candidate.tipo,
      comentario: candidate.comentario
    });
    sentInThisBatch++;

    if (sendResult.success) {
      if (candidate.tipo === 'final') {
        const current = updatedMetasExamen[candidate.materiaId];
        if (current) {
          updatedMetasExamen[candidate.materiaId] = { ...current, notificado7Dias: true };
        }
        notifiedExamIds.push(candidate.materiaId);
        sentExamReminders++;
      } else {
        const current = updatedMetasGlobalizador[candidate.materiaId];
        if (current) {
          updatedMetasGlobalizador[candidate.materiaId] = { ...current, notificado7Dias: true };
        }
        notifiedGlobalizadorIds.push(candidate.materiaId);
        sentGlobalizadorReminders++;
      }
      changed = true;
    }
  }

  return {
    sentExamReminders,
    sentGlobalizadorReminders,
    sentReminders: sentExamReminders + sentGlobalizadorReminders,
    notifiedExamIds,
    notifiedGlobalizadorIds,
    updatedMetasExamen,
    updatedMetasGlobalizador,
    changed
  };
}

/**
 * Revisa todas las metas de exámenes y globalizadores guardadas localmente y envía recordatorios (1 a 7 días antes)
 */
export async function checkAndSendDueReminders(referenceDate: Date = new Date()): Promise<ReminderExecutionReport> {
  const report: ReminderExecutionReport = {
    checkedUsers: 0,
    sentReminders: 0
  };

  if (!fs.existsSync(PROGRESS_DIR)) {
    return report;
  }

  const files = fs.readdirSync(PROGRESS_DIR).filter(f => f.endsWith('.json'));

  for (const file of files) {
    const userId = file.replace('.json', '');
    const user = getUserById(userId);
    const progress = getProgress(userId);

    report.checkedUsers++;

    const hasExamMetas = Boolean(progress.metasExamen && Object.keys(progress.metasExamen).length > 0);
    const hasGlobalizadorMetas = Boolean(progress.metasGlobalizador && Object.keys(progress.metasGlobalizador).length > 0);
    if (!hasExamMetas && !hasGlobalizadorMetas) {
      continue;
    }

    const email = (user?.email || process.env.EMAIL_OVERRIDE_TO || '').trim();
    if (!email || !email.includes('@')) {
      continue;
    }

    const result = await processUserReminders({
      email,
      progress,
      referenceDate
    });

    report.sentReminders += result.sentReminders;

    if (result.changed) {
      saveProgress(
        {
          metasExamen: result.updatedMetasExamen,
          metasGlobalizador: result.updatedMetasGlobalizador
        },
        userId
      );
    }
  }

  return report;
}

let scheduledInterval: NodeJS.Timeout | null = null;
let initialTimeout: NodeJS.Timeout | null = null;

/**
 * Inicia el cron / temporizador para revisar recordatorios una vez al día
 */
export function startReminderScheduler(): void {
  if (scheduledInterval || initialTimeout) return;

  // Ejecución inicial después de 5 segundos de levantar el servidor
  initialTimeout = setTimeout(() => {
    initialTimeout = null;
    checkAndSendDueReminders().catch(err => {
      console.error('[ReminderScheduler] Error en chequeo inicial de recordatorios:', err);
    });
  }, 5000);
  initialTimeout.unref();

  // Intervalo cada 24 horas (24 * 60 * 60 * 1000 ms)
  scheduledInterval = setInterval(() => {
    checkAndSendDueReminders().catch(err => {
      console.error('[ReminderScheduler] Error en chequeo diario de recordatorios:', err);
    });
  }, 24 * 60 * 60 * 1000);

  // Evitar que el timer impida cerrar Node limpiamente
  scheduledInterval.unref();
}

export function stopReminderScheduler(): void {
  if (initialTimeout) {
    clearTimeout(initialTimeout);
    initialTimeout = null;
  }
  if (scheduledInterval) {
    clearInterval(scheduledInterval);
    scheduledInterval = null;
  }
}
