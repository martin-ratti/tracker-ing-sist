# Cómo configurar un dominio propio en Resend para producción 📧

Esta guía explica cómo habilitar el envío real de correos (**bienvenidas, mesas finales y globalizadores**) hacia **cualquier estudiante** registrado en **Tracker UTN Sistemas**.

---

## ¿Por qué hoy solo te llegan mails a vos?

Cuando no se configura un dominio propio, el servicio usa el remitente de pruebas por defecto (`onboarding@resend.dev`):

- **Modo Sandbox de Resend:** permite enviar correos **únicamente a la casilla de email con la que creaste tu cuenta de Resend**.
- Cualquier intento de envío a otro estudiante devuelve HTTP `403` (`You can only send testing emails to your own email address...`).
- Los dominios `*.web.app` y `*.firebaseapp.com` pertenecen a Google/Firebase, por lo que **no se pueden verificar en Resend** (no tenés control sobre sus registros DNS).

> **Importante:** Los correos rechazados por el sandbox `403` **no se marcan como enviados** en Firestore (`mail_logs/{uid}` ni `notificado7Dias: true`). Apenas verifiques tu dominio y cargues `RESEND_FROM`, el job diario reintentará automáticamente esos envíos pendientes sin perder ningún usuario.

---

## Paso 1: Conseguir o elegir un dominio propio

Necesitás un dominio o subdominio cuyos registros DNS puedas editar. Opciones habituales:

- **Dominio `.com.ar` (NIC Argentina):** económico y se puede delegar gratis a **Cloudflare DNS** para gestionar registros al instante.
- **Dominios internacionales (Cloudflare Registrar, Porkbun, Namecheap):** suelen incluir panel DNS integrado.
- **Subdominio recomendado:** para aislar la reputación de correo de un dominio principal que ya uses, podés verificar un subdominio dedicado como `mail.tudominio.com` o `notificaciones.tudominio.com`.

---

## Paso 2: Agregar y verificar el dominio en Resend

1. Ingresá a **[Resend → Domains](https://resend.com/domains)** y hacé clic en **Add Domain**.
2. Escribí tu dominio (o subdominio, ej. `mail.tudominio.com`) y elegí la región más cercana (ej. `sa-east-1` São Paulo o `us-east-1`).
3. Resend te mostrará los registros DNS a crear en tu proveedor DNS (Cloudflare, NIC, Namecheap, etc.):
   - **DKIM (`TXT`)**: firma criptográfica del remitente (obligatorio).
   - **SPF (`MX` y `TXT`)**: autoriza a los servidores de Resend a enviar en nombre de tu dominio (obligatorio).
   - **DMARC (`TXT`, recomendado)**: mejora la entregabilidad para que Gmail/Outlook no manden los avisos a Spam (por ejemplo `v=DMARC1; p=none;`).
4. Si usás **Cloudflare**, dejá los registros de correo con la nube en **gris (DNS Only)**, nunca proxied.
5. Volvé a Resend y presioná **Verify DNS Records** hasta que el estado figure en verde como **Verified** (suele tardar entre 1 y 15 minutos según propagación DNS).

---

## Paso 3: Cargar el secret `RESEND_FROM` en GitHub Actions

El workflow diario [`.github/workflows/exam-reminders.yml`](../../.github/workflows/exam-reminders.yml) lee los siguientes secrets del repositorio:

| Secret en GitHub | Obligatorio | Uso en producción |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT_TRACKER_ISI_UTN_6F213` | Sí | Ya configurado. Lee `users/{uid}`, `mail_logs/{uid}` y emails de Firebase Auth. |
| `RESEND_API_KEY` | Sí | Ya configurado. Clave `re_...` de tu cuenta de Resend. |
| `RESEND_FROM` | **Para otros alumnos** | Dirección con tu dominio verificado. Ej: `Tracker UTN Sistemas <notificaciones@tudominio.com>` |
| `EMAIL_OVERRIDE_TO` | **No definir en prod** | Solo para pruebas locales/staging. Si lo cargás en GitHub, **todos** los mails del país irían a esa única casilla. |

Para cargarlo desde la web de GitHub:
1. Abrí el repositorio → **Settings → Secrets and variables → Actions**.
2. Hacé clic en **New repository secret**.
3. **Name:** `RESEND_FROM`
4. **Secret:** `Tracker UTN Sistemas <notificaciones@tudominio.com>` (reemplazando `tudominio.com` por el dominio que verificaste).

O desde la terminal con GitHub CLI:

```bash
gh secret set RESEND_FROM --body "Tracker UTN Sistemas <notificaciones@tudominio.com>"
```

---

## Paso 4: Probar el envío real

1. En GitHub, andá a **Actions → Exam Reminders → Run workflow**.
2. Dejá `dry_run` en `false` (o probá primero con `true` para simular sin enviar) y ejecutá el workflow.
3. Revisá los logs del paso **Ejecutar revisión y envío de bienvenidas y recordatorios en Firestore**:
   - Las bienvenidas pendientes deberían salir sin errores `403`.
   - En cada log verás las direcciones enmascaradas (ej. `al***@gmail.com`).
   - Cada bienvenida enviada queda registrada en Firestore bajo la colección privada `mail_logs/{uid}` (inaccesible desde el navegador por `firestore.rules`) y cada recordatorio de mesa o globalizador marca `notificado7Dias: true`, garantizando **1 único envío por evento**.

---

## Límites del plan gratuito y troubleshooting

- **Cuota gratuita de Resend:** 100 correos por día y 3.000 por mes. El script espera `600ms` entre envíos para respetar el límite por segundo.
- **Sigue dando `403` después de cargar `RESEND_FROM`:** verificá que la parte después del `@` en `RESEND_FROM` coincida exactamente con el dominio o subdominio que figura como **Verified** en Resend (si verificaste `mail.tudominio.com`, el remitente debe ser `@mail.tudominio.com`, no `@tudominio.com`).
- **Llegan a Spam en Gmail/Outlook:** agregá el registro `DMARC` (`TXT` en `_dmarc`) y asegurate de usar un nombre claro en `RESEND_FROM` (ej. `Tracker UTN Sistemas <notificaciones@...>`).
- **Prueba rápida desde local:** podés validar las 3 plantillas (bienvenida, mesa final y globalizador) ejecutando:

```bash
pnpm --filter tracker-backend test:email
```
