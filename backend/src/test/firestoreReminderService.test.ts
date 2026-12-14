import { describe, it, expect, vi } from 'vitest';
import {
  checkAndSendFirestoreReminders,
  resolveEmailsByUid,
  type AuthLike,
  type FirestoreDocLike,
  type FirestoreLike
} from '../services/firestoreReminderService.js';

function createMockDoc(
  id: string,
  data: Record<string, unknown>,
  updateImpl?: (payload: Record<string, unknown>) => Promise<unknown>
): { doc: FirestoreDocLike; updateMock: ReturnType<typeof vi.fn> } {
  const updateMock = vi.fn(updateImpl ?? (async () => undefined));
  return {
    doc: {
      id,
      data: () => data,
      ref: {
        update: updateMock
      }
    },
    updateMock
  };
}

describe('Firestore Reminder Service', () => {
  describe('resolveEmailsByUid', () => {
    it('consulta Firebase Auth en lotes de hasta 100 UIDs', async () => {
      const uids = Array.from({ length: 105 }, (_, i) => `uid-${i}`);
      const getUsersMock = vi.fn(async (identifiers: Array<{ uid: string }>) => ({
        users: identifiers.map(({ uid }) => ({
          uid,
          email: `${uid}@frro.utn.edu.ar`
        }))
      }));
      const auth: AuthLike = { getUsers: getUsersMock };

      const map = await resolveEmailsByUid(auth, [...uids, 'uid-0']);

      expect(getUsersMock).toHaveBeenCalledTimes(2);
      expect(getUsersMock.mock.calls[0]?.[0]).toHaveLength(100);
      expect(getUsersMock.mock.calls[1]?.[0]).toHaveLength(5);
      expect(map.size).toBe(105);
      expect(map.get('uid-104')).toBe('uid-104@frro.utn.edu.ar');
    });
  });

  describe('checkAndSendFirestoreReminders', () => {
    it('filtra usuarios sin metas, envía finales/globalizadores y actualiza Firestore atómicamente', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');

      const sinMetas = createMockDoc('uid-sin-metas', {
        estados: { 1: 'aprobada' },
        metasExamen: {},
        metasGlobalizador: {}
      });
      const conMetas = createMockDoc('uid-con-metas', {
        perfil: { nombre: 'Martín', legajo: '50000' },
        metasExamen: {
          14: {
            materiaId: 14,
            turnoId: 'dic-2026',
            turnoNombre: 'Turno Diciembre',
            fechaEstimada: '2026-12-17' // 3 días
          }
        },
        metasGlobalizador: {
          16: {
            materiaId: 16,
            fecha: '2026-12-18', // 4 días
            comentario: 'Parcial integrador'
          }
        }
      });
      const sinEmail = createMockDoc('uid-sin-email', {
        metasExamen: {
          15: {
            materiaId: 15,
            turnoId: 'dic-2026',
            turnoNombre: 'Turno Diciembre',
            fechaEstimada: '2026-12-17'
          }
        }
      });

      const db: FirestoreLike = {
        collection: () => ({
          get: async () => ({
            docs: [sinMetas.doc, conMetas.doc, sinEmail.doc]
          })
        })
      };

      const getUsersMock = vi.fn(async () => ({
        users: [
          { uid: 'uid-con-metas', email: 'martin@frro.utn.edu.ar' },
          { uid: 'uid-sin-email', email: undefined }
        ]
      }));
      const auth: AuthLike = { getUsers: getUsersMock };

      const sendEmailFn = vi.fn(async params => ({
        success: true,
        id: 'email-id',
        recipient: params.to
      }));

      const report = await checkAndSendFirestoreReminders({
        db,
        auth,
        referenceDate: ref,
        sendEmailFn
      });

      // Solo consultó a Auth por los 2 usuarios que tenían metas
      expect(getUsersMock).toHaveBeenCalledWith([
        { uid: 'uid-con-metas' },
        { uid: 'uid-sin-email' }
      ]);

      expect(report).toEqual({
        checkedUsers: 3,
        usersWithPendingMetas: 2,
        sentExamReminders: 1,
        sentGlobalizadorReminders: 1,
        sentReminders: 2,
        skippedNoEmail: 1,
        errors: 0,
        dryRun: false
      });

      expect(sendEmailFn).toHaveBeenCalledTimes(2);
      expect(sinMetas.updateMock).not.toHaveBeenCalled();
      expect(sinEmail.updateMock).not.toHaveBeenCalled();
      expect(conMetas.updateMock).toHaveBeenCalledTimes(1);
      expect(conMetas.updateMock).toHaveBeenCalledWith({
        'metasExamen.14.notificado7Dias': true,
        'metasGlobalizador.16.notificado7Dias': true
      });
    });

    it('en modo dryRun no envía correos ni modifica Firestore', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');
      const conMetas = createMockDoc('uid-1', {
        metasExamen: {
          14: {
            materiaId: 14,
            turnoId: 'dic-2026',
            turnoNombre: 'Diciembre',
            fechaEstimada: '2026-12-17'
          }
        }
      });

      const db: FirestoreLike = {
        collection: () => ({
          get: async () => ({ docs: [conMetas.doc] })
        })
      };
      const auth: AuthLike = {
        getUsers: async () => ({ users: [{ uid: 'uid-1', email: 'test@frro.utn.edu.ar' }] })
      };
      const sendEmailFn = vi.fn();

      const report = await checkAndSendFirestoreReminders({
        db,
        auth,
        referenceDate: ref,
        dryRun: true,
        sendEmailFn
      });

      expect(report.dryRun).toBe(true);
      expect(report.sentReminders).toBe(1);
      expect(sendEmailFn).not.toHaveBeenCalled();
      expect(conMetas.updateMock).not.toHaveBeenCalled();
    });

    it('aísla errores por usuario sin abortar el resto de la ejecución', async () => {
      const ref = new Date('2026-12-14T12:00:00Z');
      const userFailingUpdate = createMockDoc(
        'uid-fail',
        {
          metasExamen: {
            14: {
              materiaId: 14,
              turnoId: 'dic-2026',
              turnoNombre: 'Diciembre',
              fechaEstimada: '2026-12-17'
            }
          }
        },
        async () => {
          throw new Error('Firestore permission error');
        }
      );
      const userOk = createMockDoc('uid-ok', {
        metasGlobalizador: {
          16: {
            materiaId: 16,
            fecha: '2026-12-17'
          }
        }
      });

      const db: FirestoreLike = {
        collection: () => ({
          get: async () => ({ docs: [userFailingUpdate.doc, userOk.doc] })
        })
      };
      const auth: AuthLike = {
        getUsers: async () => ({
          users: [
            { uid: 'uid-fail', email: 'fail@frro.utn.edu.ar' },
            { uid: 'uid-ok', email: 'ok@frro.utn.edu.ar' }
          ]
        })
      };
      const sendEmailFn = vi.fn(async params => ({
        success: true,
        id: 'ok',
        recipient: params.to
      }));

      const report = await checkAndSendFirestoreReminders({
        db,
        auth,
        referenceDate: ref,
        sendEmailFn
      });

      expect(report.errors).toBe(1);
      expect(report.sentGlobalizadorReminders).toBe(1);
      expect(userOk.updateMock).toHaveBeenCalledWith({
        'metasGlobalizador.16.notificado7Dias': true
      });
    });
  });
});
