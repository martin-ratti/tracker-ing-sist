import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { MATERIAS_TRONCALES, MATERIAS_ELECTIVAS } from '../data/plan2023.js';
import { getProgress, saveProgress, resetProgress } from '../storage/progressStore.js';
import { registerUser, loginUser, getUserById } from '../auth/userService.js';
import { signToken } from '../auth/jwtService.js';
import { requireAuthMiddleware, AuthenticatedRequest } from '../auth/authMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';
import { sendWelcomeEmail } from '../services/emailService.js';
import { checkAndSendDueReminders } from '../services/reminderService.js';

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export const apiRouter = Router();

// Limitador de peticiones para rutas de autenticación
const authLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth',
  message: 'Demasiados intentos de autenticación. Por favor espera un minuto antes de reintentar.'
});

const mailLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 5,
  keyPrefix: 'mail',
  message: 'Demasiadas solicitudes de envío de correo. Por favor espera un minuto.'
});

// Health check
apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Plan de estudios UTN Sistemas 2023
apiRouter.get('/plan', (_req: Request, res: Response) => {
  res.json({
    carrera: 'Ingeniería en Sistemas de Información',
    facultad: 'UTN FRRo',
    plan: '2023',
    materiasTroncales: MATERIAS_TRONCALES,
    materiasElectivas: MATERIAS_ELECTIVAS,
    titulos: {
      adusi: {
        nombre: 'Analista Desarrollador Universitario en Sistemas de Información',
        requisitos: {
          nivelesCompletos: [1, 2, 3],
          requiereSeminario: true,
          horasElectivasMinimas: 4
        }
      },
      ingenieria: {
        nombre: 'Ingeniero/a en Sistemas de Información',
        requisitos: {
          todasTroncales: true,
          horasElectivasMinimas: 20,
          ppsHorasMinimas: 200
        }
      }
    }
  });
});

// --- RUTAS DE AUTENTICACIÓN ---

apiRouter.post('/auth/register', authLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (!email || typeof email !== 'string' || !email.includes('@')) {
    res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    return;
  }

  if (!password || typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    return;
  }

  try {
    const user = await registerUser(email, password);
    const token = signToken({ userId: user.id, email: user.email });

    // Enviar correo de bienvenida en segundo plano
    sendWelcomeEmail({ to: user.email }).catch(err => {
      console.warn('Error en segundo plano al enviar bienvenida tras registro:', err);
    });

    res.status(201).json({
      success: true,
      token,
      user: { id: user.id, email: user.email }
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'EMAIL_IN_USE') {
      res.status(409).json({ error: 'El correo electrónico ya se encuentra registrado.' });
      return;
    }
    console.error('Error al registrar usuario:', error);
    res.status(500).json({ error: 'Error al procesar el registro.' });
  }
});

apiRouter.post('/auth/login', authLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body;

  if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Email y contraseña requeridos.' });
    return;
  }

  try {
    const user = await loginUser(email, password);
    const token = signToken({ userId: user.id, email: user.email });
    res.json({
      success: true,
      token,
      user: { id: user.id, email: user.email }
    });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'INVALID_CREDENTIALS') {
      res.status(401).json({ error: 'Credenciales inválidas. Verifica tu correo y contraseña.' });
      return;
    }
    console.error('Error al autenticar usuario:', error);
    res.status(500).json({ error: 'Error al iniciar sesión.' });
  }
});

apiRouter.get('/auth/me', requireAuthMiddleware, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado.' });
    return;
  }
  const user = getUserById(req.user.userId);
  if (!user) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }
  res.json({
    user: { id: user.id, email: user.email }
  });
});

// --- RUTAS DE PROGRESO (autenticadas) ---

apiRouter.get('/progress', requireAuthMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.userId;
  const progress = getProgress(userId);
  res.json(progress);
});

apiRouter.post('/progress', requireAuthMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.userId;
  const { estados, estadosElectivas, notas, ppsHoras, perfil, metasExamen, metasGlobalizador } = req.body;

  // Validación estricta de tipos
  if (estados !== undefined && !isPlainObject(estados)) {
    res.status(400).json({ error: 'El campo estados debe ser un objeto.' });
    return;
  }
  if (estadosElectivas !== undefined && !isPlainObject(estadosElectivas)) {
    res.status(400).json({ error: 'El campo estadosElectivas debe ser un objeto.' });
    return;
  }
  if (notas !== undefined && !isPlainObject(notas)) {
    res.status(400).json({ error: 'El campo notas debe ser un objeto.' });
    return;
  }
  if (ppsHoras !== undefined && (typeof ppsHoras !== 'number' || !Number.isFinite(ppsHoras) || ppsHoras < 0 || ppsHoras > 500)) {
    res.status(400).json({ error: 'El campo ppsHoras debe ser un número finito entre 0 y 500.' });
    return;
  }
  if (perfil !== undefined && !isPlainObject(perfil)) {
    res.status(400).json({ error: 'El campo perfil debe ser un objeto.' });
    return;
  }
  if (metasExamen !== undefined && !isPlainObject(metasExamen)) {
    res.status(400).json({ error: 'El campo metasExamen debe ser un objeto.' });
    return;
  }
  if (metasGlobalizador !== undefined && !isPlainObject(metasGlobalizador)) {
    res.status(400).json({ error: 'El campo metasGlobalizador debe ser un objeto.' });
    return;
  }

  try {
    const updated = saveProgress({
      ...(estados !== undefined && { estados }),
      ...(estadosElectivas !== undefined && { estadosElectivas }),
      ...(notas !== undefined && { notas }),
      ...(ppsHoras !== undefined && { ppsHoras }),
      ...(perfil !== undefined && { perfil }),
      ...(metasExamen !== undefined && { metasExamen }),
      ...(metasGlobalizador !== undefined && { metasGlobalizador })
    }, userId);
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('Error guardando progreso:', err);
    res.status(500).json({ error: 'No se pudo guardar el progreso.' });
  }
});

apiRouter.post('/progress/reset', requireAuthMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.userId;
  const reset = resetProgress(userId);
  res.json({ success: true, data: reset });
});

// --- RUTAS DE CORREO (RESEND) ---

apiRouter.post('/mail/welcome', mailLimiter, requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const targetEmail = (req.user?.email || '').trim();
  const name = typeof req.body?.name === 'string' ? req.body.name.slice(0, 100) : undefined;

  if (!targetEmail || !targetEmail.includes('@')) {
    res.status(400).json({ error: 'Dirección de correo electrónico requerida.' });
    return;
  }

  try {
    const result = await sendWelcomeEmail({ to: targetEmail, name });
    res.json({
      success: result.success,
      recipient: result.recipient,
      id: result.id,
      error: result.error
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'Error al enviar correo de bienvenida.', details: message });
  }
});

apiRouter.post('/mail/check-reminders', mailLimiter, async (req: Request, res: Response) => {
  const configuredSecret = (process.env.CRON_SECRET || '').trim();
  if (!configuredSecret) {
    res.status(503).json({ error: 'CRON_SECRET no está configurado en el servidor.' });
    return;
  }

  const headerSecret = typeof req.headers['x-cron-secret'] === 'string' ? req.headers['x-cron-secret'].trim() : '';
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const providedSecret = headerSecret || bearerSecret;

  if (!providedSecret || !timingSafeSecretEquals(providedSecret, configuredSecret)) {
    res.status(401).json({ error: 'Clave de autorización de tarea programada inválida o faltante.' });
    return;
  }

  try {
    const report = await checkAndSendDueReminders();
    res.json({
      success: true,
      report: {
        checkedUsers: report.checkedUsers,
        sentReminders: report.sentReminders
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: 'Error al procesar recordatorios de examen.', details: message });
  }
});

