import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { app } from '../server.js';
import { apiRouter } from '../routes/api.js';
import { signToken } from '../auth/jwtService.js';
import * as progressStore from '../storage/progressStore.js';
import * as userService from '../auth/userService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../../data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

describe('API REST Integration Tests', () => {
  beforeEach(() => {
    if (fs.existsSync(USERS_FILE)) {
      fs.writeFileSync(USERS_FILE, JSON.stringify({ users: [] }), 'utf-8');
    }
  });

  describe('GET /api/health', () => {
    it('debe responder 200 con status ok y timestamp', async () => {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.timestamp).toBeDefined();
    });

    it('el middleware de error global debe responder 500 ante excepciones no capturadas', () => {
      const errorMiddleware = (app as any)._router?.stack?.find((s: any) => s.handle?.length === 4)?.handle;
      if (errorMiddleware) {
        const statusFn = vi.fn().mockReturnThis();
        const jsonFn = vi.fn();
        const res = { status: statusFn, json: jsonFn } as any;
        errorMiddleware(new Error('Error de prueba'), {} as any, res, () => {});
        expect(statusFn).toHaveBeenCalledWith(500);
        expect(jsonFn).toHaveBeenCalledWith({ error: 'Error interno del servidor.' });
      }
    });
  });

  describe('GET /api/plan', () => {
    it('debe responder 200 con las materias troncales, electivas y requisitos de títulos', async () => {
      const res = await request(app).get('/api/plan');
      expect(res.status).toBe(200);
      expect(res.body.carrera).toBe('Ingeniería en Sistemas de Información');
      expect(res.body.materiasTroncales).toHaveLength(37);
      expect(res.body.titulos.adusi).toBeDefined();
      expect(res.body.titulos.ingenieria).toBeDefined();
    });
  });

  describe('Autenticación y Registro (/api/auth)', () => {
    it('debe rechazar registro con email inválido o contraseña corta', async () => {
      const badEmail = await request(app)
        .post('/api/auth/register')
        .send({ email: 'no-es-un-email', password: 'password123' });
      expect(badEmail.status).toBe(400);

      const shortPass = await request(app)
        .post('/api/auth/register')
        .send({ email: 'valido@utn.edu.ar', password: '123' });
      expect(shortPass.status).toBe(400);
    });

    it('debe registrar un usuario, iniciar sesión y obtener datos en /api/auth/me', async () => {
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({ email: 'estudiante@frro.utn.edu.ar', password: 'claveSegura123' });

      expect(regRes.status).toBe(201);
      expect(regRes.body.token).toBeDefined();
      expect(regRes.body.user.email).toBe('estudiante@frro.utn.edu.ar');

      // Intentar registrar el mismo email -> 409
      const dupRes = await request(app)
        .post('/api/auth/register')
        .send({ email: 'estudiante@frro.utn.edu.ar', password: 'claveSegura123' });
      expect(dupRes.status).toBe(409);

      // Error inesperado en register -> 500
      const regSpy = vi.spyOn(userService, 'registerUser').mockRejectedValueOnce(new Error('Fatal register error'));
      const fatalRes = await request(app)
        .post('/api/auth/register')
        .send({ email: 'fatal@utn.edu.ar', password: 'claveSegura123' });
      expect(fatalRes.status).toBe(500);
      expect(fatalRes.body.error).toBe('Error al procesar el registro.');
      regSpy.mockRestore();

      // Iniciar sesión
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'estudiante@frro.utn.edu.ar', password: 'claveSegura123' });
      expect(loginRes.status).toBe(200);
      const token = loginRes.body.token;

      // Obtener /api/auth/me
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.email).toBe('estudiante@frro.utn.edu.ar');
    });

    it('debe rechazar login con credenciales erróneas o faltantes', async () => {
      const missing = await request(app)
        .post('/api/auth/login')
        .send({ email: 'test@utn.edu.ar' });
      expect(missing.status).toBe(400);

      const invalid = await request(app)
        .post('/api/auth/login')
        .send({ email: 'noexiste@utn.edu.ar', password: 'wrong' });
      expect(invalid.status).toBe(401);
    });

    it('debe responder 500 en /api/auth/login si ocurre un error inesperado', async () => {
      const spy = vi.spyOn(userService, 'loginUser').mockRejectedValueOnce(new Error('DB failure'));
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'crash@utn.edu.ar', password: 'password123' });
      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Error al iniciar sesión.');
      spy.mockRestore();
    });

    it('debe rechazar /api/auth/me sin token', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('debe responder 404 en /api/auth/me si el token pertenece a un usuario inexistente', async () => {
      const fakeToken = signToken({ userId: 'usuario-inexistente-uuid', email: 'noexiste@utn.edu.ar' });
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fakeToken}`);
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Usuario no encontrado.');
    });

    it('el handler directo de /api/auth/me debe responder 401 si req.user es falsy', () => {
      const meLayer = apiRouter.stack.find(s => s.route?.path === '/auth/me');
      const meHandler = meLayer?.route?.stack?.[1]?.handle;
      if (meHandler) {
        const status = vi.fn().mockReturnThis();
        const json = vi.fn();
        meHandler({ user: undefined } as any, { status, json } as any, vi.fn());
        expect(status).toHaveBeenCalledWith(401);
        expect(json).toHaveBeenCalledWith(expect.objectContaining({ error: 'No autenticado.' }));
      }
    });
  });

  describe('Progreso de Usuario (/api/progress)', () => {
    it('debe rechazar con 401 peticiones sin autenticación en /api/progress y /api/progress/reset', async () => {
      const getRes = await request(app).get('/api/progress');
      expect(getRes.status).toBe(401);

      const postRes = await request(app).post('/api/progress').send({ ppsHoras: 10 });
      expect(postRes.status).toBe(401);

      const resetRes = await request(app).post('/api/progress/reset');
      expect(resetRes.status).toBe(401);
    });

    it('debe devolver progreso inicial vacío para usuario autenticado', async () => {
      const token = signToken({ userId: 'test-progress-init', email: 'progreso-inicial@utn.edu.ar' });

      const res = await request(app)
        .get('/api/progress')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.estados).toBeDefined();
    });

    it('debe validar tipos incorrectos y rangos inválidos al guardar progreso', async () => {
      const token = signToken({ userId: 'test-progress-val', email: 'validacion@utn.edu.ar' });
      const authHeader = `Bearer ${token}`;

      const badEstados = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ estados: 'invalido-no-objeto' });
      expect(badEstados.status).toBe(400);

      const nullEstados = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ estados: null });
      expect(nullEstados.status).toBe(400);

      const arrayEstados = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ estados: [] });
      expect(arrayEstados.status).toBe(400);

      const badPps = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ ppsHoras: 'no-es-numero' });
      expect(badPps.status).toBe(400);

      const negativePps = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ ppsHoras: -1 });
      expect(negativePps.status).toBe(400);

      const overflowPps = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ ppsHoras: 600 });
      expect(overflowPps.status).toBe(400);

      const badPerfil = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ perfil: 'invalido' });
      expect(badPerfil.status).toBe(400);

      const badElectivas = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ estadosElectivas: 'invalido' });
      expect(badElectivas.status).toBe(400);

      const badNotas = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ notas: 'invalido' });
      expect(badNotas.status).toBe(400);

      const badMetas = await request(app)
        .post('/api/progress')
        .set('Authorization', authHeader)
        .send({ metasExamen: 'invalido' });
      expect(badMetas.status).toBe(400);
    });

    it('debe responder 500 si saveProgress lanza un error no controlado', async () => {
      const token = signToken({ userId: 'test-progress-500', email: 'error500@utn.edu.ar' });

      const spy = vi.spyOn(progressStore, 'saveProgress').mockImplementation(() => {
        throw new Error('Disk write error');
      });
      const res = await request(app)
        .post('/api/progress')
        .set('Authorization', `Bearer ${token}`)
        .send({ ppsHoras: 50 });
      expect(res.status).toBe(500);
      expect(res.body.error).toBe('No se pudo guardar el progreso.');
      spy.mockRestore();
    });

    it('debe permitir guardar progreso y luego resetearlo para usuario autenticado', async () => {
      const token = signToken({ userId: 'test-progress-crud', email: 'autenticado@utn.edu.ar' });

      const saveAuthRes = await request(app)
        .post('/api/progress')
        .set('Authorization', `Bearer ${token}`)
        .send({
          estados: { 1: 'aprobada', 2: 'regular' },
          estadosElectivas: { 201: 'cursando' },
          notas: { 1: { nota: 8 } },
          ppsHoras: 200,
          perfil: { nombre: 'Juan Alumno', legajo: '12345' },
          metasExamen: { 1: { materiaId: 1, turnoId: 't1' } }
        });
      expect(saveAuthRes.status).toBe(200);
      expect(saveAuthRes.body.success).toBe(true);
      expect(saveAuthRes.body.data.estados[1]).toBe('aprobada');
      expect(saveAuthRes.body.data.perfil.nombre).toBe('Juan Alumno');

      const getAuthRes = await request(app)
        .get('/api/progress')
        .set('Authorization', `Bearer ${token}`);
      expect(getAuthRes.status).toBe(200);
      expect(getAuthRes.body.estados[1]).toBe('aprobada');

      const resetAuthRes = await request(app)
        .post('/api/progress/reset')
        .set('Authorization', `Bearer ${token}`);
      expect(resetAuthRes.status).toBe(200);
      expect(resetAuthRes.body.data.estados).toEqual({});
      expect(resetAuthRes.body.data.ppsHoras).toBe(0);
    });
  });

  describe('Seguridad en Rutas de Correo (/api/mail)', () => {
    it('debe rechazar /api/mail/welcome sin autenticación con 401', async () => {
      const res = await request(app)
        .post('/api/mail/welcome')
        .send({ email: 'anonimo@utn.edu.ar', name: 'Anónimo' });
      expect(res.status).toBe(401);
    });

    it('debe permitir /api/mail/welcome a usuario autenticado y usar su email de sesión', async () => {
      const prevOverride = process.env.EMAIL_OVERRIDE_TO;
      delete process.env.EMAIL_OVERRIDE_TO;
      const token = signToken({ userId: 'u-mail-1', email: 'autenticado@utn.edu.ar' });
      const res = await request(app)
        .post('/api/mail/welcome')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Alumno Autenticado' });
      expect(res.status).toBe(200);
      expect(res.body.recipient).toBe('autenticado@utn.edu.ar');
      if (prevOverride !== undefined) process.env.EMAIL_OVERRIDE_TO = prevOverride;
    });

    it('debe proteger /api/mail/check-reminders con CRON_SECRET y nunca exponer emails ni detalles de terceros', async () => {
      delete process.env.CRON_SECRET;
      const resNoConfig = await request(app).post('/api/mail/check-reminders');
      expect(resNoConfig.status).toBe(503);

      process.env.CRON_SECRET = 'super-secreto-cron-123';

      const resUnauthorized = await request(app)
        .post('/api/mail/check-reminders')
        .set('x-cron-secret', 'clave-incorrecta');
      expect(resUnauthorized.status).toBe(401);

      const resOk = await request(app)
        .post('/api/mail/check-reminders')
        .set('x-cron-secret', 'super-secreto-cron-123');
      expect(resOk.status).toBe(200);
      expect(resOk.body.success).toBe(true);
      expect(typeof resOk.body.report.checkedUsers).toBe('number');
      expect(typeof resOk.body.report.sentReminders).toBe('number');
      expect(resOk.body.report.details).toBeUndefined();
    });
  });
});
