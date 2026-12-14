import { describe, it, expect, vi } from 'vitest';
import {
  calculateDaysRemaining,
  formatFriendlyDate,
  isWithinReminderWindow,
  isSubjectApproved,
  processUserReminders
} from '../services/reminderService.js';
import type { ProgresoUsuario } from '../types/plan.js';

function createBaseProgress(overrides: Partial<ProgresoUsuario> = {}): ProgresoUsuario {
  return {
    estados: {},
    estadosElectivas: {},
    notas: {},
    ppsHoras: 0,
    perfil: { nombre: 'Martín', legajo: '51234' },
    metasExamen: {},
    metasGlobalizador: {},
    ...overrides
  };
}

describe('Reminder Service', () => {
  describe('calculateDaysRemaining', () => {
    it('debe devolver 7 si la fecha objetivo es en 7 días', () => {
      const ref = new Date('2026-11-10T12:00:00Z');
      const target = '2026-11-17';
      expect(calculateDaysRemaining(target, ref)).toBe(7);
    });

    it('debe devolver 0 si es el mismo día', () => {
      const ref = new Date('2026-11-10T08:00:00Z');
      const target = '2026-11-10';
      expect(calculateDaysRemaining(target, ref)).toBe(0);
    });

    it('debe devolver un número negativo si la fecha ya pasó', () => {
      const ref = new Date('2026-11-15T12:00:00Z');
      const target = '2026-11-10';
      expect(calculateDaysRemaining(target, ref)).toBe(-5);
    });

    it('debe devolver NaN para formatos de fecha inválidos', () => {
      expect(calculateDaysRemaining('fecha-invalida')).toBeNaN();
    });
  });

  describe('isWithinReminderWindow', () => {
    it('acepta días entre 1 y 7 inclusive y rechaza el resto', () => {
      expect(isWithinReminderWindow(1)).toBe(true);
      expect(isWithinReminderWindow(3)).toBe(true);
      expect(isWithinReminderWindow(4)).toBe(true);
      expect(isWithinReminderWindow(7)).toBe(true);
      expect(isWithinReminderWindow(0)).toBe(false);
      expect(isWithinReminderWindow(-1)).toBe(false);
      expect(isWithinReminderWindow(8)).toBe(false);
      expect(isWithinReminderWindow(NaN)).toBe(false);
    });
  });

  describe('isSubjectApproved', () => {
    it('detecta materias aprobadas troncales y electivas', () => {
      const progress = createBaseProgress({
        estados: { 14: 'aprobada', 15: 'regular' },
        estadosElectivas: { 201: 'aprobada' }
      });
      expect(isSubjectApproved(progress, 14)).toBe(true);
      expect(isSubjectApproved(progress, 15)).toBe(false);
      expect(isSubjectApproved(progress, 201)).toBe(true);
      expect(isSubjectApproved(progress, 999)).toBe(false);
    });
  });

  describe('formatFriendlyDate', () => {
    it('formatea la fecha en español correctamente sin correrse de día', () => {
      const formatted = formatFriendlyDate('2026-11-24');
      expect(formatted.toLowerCase()).toContain('24');
      expect(formatted.toLowerCase()).toContain('noviembre');
      expect(formatted).toContain('2026');
    });

    it('devuelve el string original si no se puede formatear', () => {
      expect(formatFriendlyDate('fecha-rara')).toBe('fecha-rara');
    });
  });

  describe('processUserReminders', () => {
    it('envía recordatorios para mesas finales (3 y 4 días) y globalizadores (1 y 7 días)', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');
      const sendEmailFn = vi.fn(async params => ({
        success: true,
        id: `msg-${params.tipo}-${params.diasFaltantes}`,
        recipient: params.to
      }));

      const progress = createBaseProgress({
        metasExamen: {
          14: {
            materiaId: 14,
            turnoId: 'dic-2026',
            turnoNombre: 'Turno Diciembre',
            fechaEstimada: '2026-12-17', // 3 días
            llamado: 2
          },
          15: {
            materiaId: 15,
            turnoId: 'dic-2026',
            turnoNombre: 'Turno Diciembre',
            fechaEstimada: '2026-12-18' // 4 días
          }
        },
        metasGlobalizador: {
          16: {
            materiaId: 16,
            fecha: '2026-12-15', // 1 día
            comentario: 'Repasar grafos'
          },
          17: {
            materiaId: 17,
            fecha: '2026-12-21' // 7 días
          }
        }
      });

      const result = await processUserReminders({
        email: 'alumno@frro.utn.edu.ar',
        progress,
        referenceDate: ref,
        sendEmailFn
      });

      expect(sendEmailFn).toHaveBeenCalledTimes(4);
      expect(result.sentExamReminders).toBe(2);
      expect(result.sentGlobalizadorReminders).toBe(2);
      expect(result.sentReminders).toBe(4);
      expect(result.notifiedExamIds).toEqual([14, 15]);
      expect(result.notifiedGlobalizadorIds).toEqual([16, 17]);
      expect(result.updatedMetasExamen[14]?.notificado7Dias).toBe(true);
      expect(result.updatedMetasExamen[15]?.notificado7Dias).toBe(true);
      expect(result.updatedMetasGlobalizador[16]?.notificado7Dias).toBe(true);
      expect(result.updatedMetasGlobalizador[17]?.notificado7Dias).toBe(true);
      expect(result.changed).toBe(true);

      const globCall = sendEmailFn.mock.calls.find(c => c[0].tipo === 'globalizador' && c[0].diasFaltantes === 1);
      expect(globCall?.[0].comentario).toBe('Repasar grafos');
    });

    it('omite materias ya aprobadas y metas ya notificadas', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');
      const sendEmailFn = vi.fn(async params => ({
        success: true,
        id: 'ok',
        recipient: params.to
      }));

      const progress = createBaseProgress({
        estados: { 14: 'aprobada' },
        estadosElectivas: { 201: 'aprobada' },
        metasExamen: {
          14: {
            materiaId: 14,
            turnoId: 'dic-2026',
            turnoNombre: 'Diciembre',
            fechaEstimada: '2026-12-17'
          },
          15: {
            materiaId: 15,
            turnoId: 'dic-2026',
            turnoNombre: 'Diciembre',
            fechaEstimada: '2026-12-17',
            notificado7Dias: true
          }
        },
        metasGlobalizador: {
          201: {
            materiaId: 201,
            fecha: '2026-12-17'
          },
          16: {
            materiaId: 16,
            fecha: '2026-12-17',
            notificado7Dias: true
          }
        }
      });

      const result = await processUserReminders({
        email: 'alumno@frro.utn.edu.ar',
        progress,
        referenceDate: ref,
        sendEmailFn
      });

      expect(sendEmailFn).not.toHaveBeenCalled();
      expect(result.sentReminders).toBe(0);
      expect(result.changed).toBe(false);
    });

    it('en modo dryRun contabiliza sin enviar emails ni marcar cambios', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');
      const sendEmailFn = vi.fn();

      const progress = createBaseProgress({
        metasExamen: {
          14: {
            materiaId: 14,
            turnoId: 'dic-2026',
            turnoNombre: 'Diciembre',
            fechaEstimada: '2026-12-17'
          }
        },
        metasGlobalizador: {
          16: {
            materiaId: 16,
            fecha: '2026-12-18'
          }
        }
      });

      const result = await processUserReminders({
        email: 'alumno@frro.utn.edu.ar',
        progress,
        referenceDate: ref,
        dryRun: true,
        sendEmailFn
      });

      expect(sendEmailFn).not.toHaveBeenCalled();
      expect(result.sentExamReminders).toBe(1);
      expect(result.sentGlobalizadorReminders).toBe(1);
      expect(result.sentReminders).toBe(2);
      expect(result.changed).toBe(false);
      expect(result.updatedMetasExamen[14]?.notificado7Dias).toBeUndefined();
      expect(result.updatedMetasGlobalizador[16]?.notificado7Dias).toBeUndefined();
    });

    it('no marca notificado7Dias si el envío de email falla', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');
      const sendEmailFn = vi.fn(async params => ({
        success: false,
        error: 'Rate limit',
        recipient: params.to
      }));

      const progress = createBaseProgress({
        metasExamen: {
          14: {
            materiaId: 14,
            turnoId: 'dic-2026',
            turnoNombre: 'Diciembre',
            fechaEstimada: '2026-12-17'
          }
        }
      });

      const result = await processUserReminders({
        email: 'alumno@frro.utn.edu.ar',
        progress,
        referenceDate: ref,
        sendEmailFn
      });

      expect(sendEmailFn).toHaveBeenCalledTimes(1);
      expect(result.sentReminders).toBe(0);
      expect(result.changed).toBe(false);
      expect(result.updatedMetasExamen[14]?.notificado7Dias).toBeUndefined();
    });
  });
});
