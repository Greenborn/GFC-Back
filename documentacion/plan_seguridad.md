# Plan de remediación de vulnerabilidades — node_api

Auditoría estática del código de `node_api/` (fecha: 2026-11-14). Los hallazgos se agregan a medida que se revisan los archivos.
Severidad: 🔴 Crítica · 🟠 Alta · 🟡 Media · 🔵 Baja.

## Estado de cobertura
- [x] `server.js`, `sso.js`, `middleware/*`
- [x] `routes/auth.js`, `utils/images.js`, `utils/log.js`, `controllers/mailer.js`
- [x] `routes/user.js`, `role.js`, `log.js`, `operation-log.js`, librería `express-greenborn-sso-back`
- [x] `routes/images.js`, `utils/images.js`
- [x] `routes/contest.js`, `category.js`, `section.js`, `fotoclub.js`, `metrics.js`, `metric-abm.js`
- [x] `routes/profile.js`, `profile-registrable.js`, `contest-judge.js`, `contest-section.js`, `contest-category.js`, `user_preferences.js`, `footer.js`, `utils/filters.js`
- [x] `routes/contestrecord.js`, `profile-contest.js`, `contestresult.js`
- [x] `routes/results.js`, `contest-preselected-photo.js`, `contest-approve.js`, `contest-puntuacion.js`, `contest-authorized-participant.js`, `utils/judge-socket.js`, `utils/compressed-photos.js`, parser de participantes
- [x] `routes/ranking.js`, `controllers/foto_del_anio.js`, `knexfile.js`, `scripts/*`, nginx de ejemplo, dependencias (`npm audit`)
- Cobertura completa de `node_api/` (ver notas de alcance al final)

---

## Hallazgos

### V-01 🔴 Toma de cuenta sin autenticación vía `POST /api/auth/register` — ✅ CORREGIDO
**Estado:** Corregido en `routes/auth.js` `POST /register`: la rama de actualización de cuenta existente (`profile_completed = false`) ahora exige `sso` con token verificado (`verificarTokenSSO`) y que `verif.user.email` coincida (case-insensitive) con el email del body; sin SSO se responde 409 `El email ya está registrado`. El `password` solo se puede setear en esa rama con SSO verificado. Pendiente: el flujo de registro no-SSO con email existente queda en 409 (sin cambios); rate limit (V-04).
- **Dónde:** `routes/auth.js` (rama `if (existing)` ~L330-355).
- **Problema:** si el email ya existe con `profile_completed = false` (cuentas creadas por SSO sin completar perfil), cualquiera —sin token, sin `sso`— puede mandar `{email: <víctima>, username, password}` y el endpoint pisa `username` y `password_hash` de esa cuenta. Luego se loguea por `/auth/login`. No se verifica propiedad del email ni el `status`.
- **Corrección:**
  1. En la rama de actualización exigir token SSO válido (`verificarTokenSSO`) **y** que `verif.user.email` coincida con `email` del body.
  2. No permitir setear `password` en esa rama sin verificación; si se permite, exigir el código de verificación de email.
  3. No tomar el `email` del body como identidad cuando hay SSO: usar siempre el del token.

### V-02 🔴 Registro SSO no valida que el email del body coincida con el del token — ✅ CORREGIDO
**Estado:** Corregido en `routes/auth.js` `POST /register`: si `sso`, se compara `verif.user.email` con el email del body (403 si no coincide o si el token no trae email) y se usa el email del token como identidad (el body se renombró a `emailBody`). Decisión del usuario: se confía en SSO/Google como prueba de propiedad del email aun si pisa una cuenta existente.
- **Dónde:** `routes/auth.js` `POST /register` (`verificarTokenSSO` solo comprueba que el token sea válido).
- **Problema:** un usuario SSO legítimo puede registrar/actualizar un perfil con el email de otra persona (y quedar con `status = 1`). Combinado con V-01 permite suplantación.
- **Corrección:** comparar `verif.user.email.toLowerCase() === email.toLowerCase()` y rechazar si no coincide; ignorar `email` del body.

### V-03 🔴 Recuperación de contraseña: código de 6 hex sin expiración efectiva ni límite de intentos — ✅ CORREGIDO
**Estado:** Corregido en `routes/auth.js`: nuevo helper `validarCodigoRecuperacion` usado por `recupera_pass_confirm_code` y `recupera_pass_new_pass`; `recupera_pass` genera token `crypto.randomBytes(32).toString('hex')` (256 bits) y guarda `sha256:intentos` en `password_reset_token` (VARCHAR(100), sin migración; el contador de intentos va embebido en esa columna). Comparación con `crypto.timingSafeEqual`, expiración correcta (`Number(verify_code_time)`, rechaza si venció o fecha futura/nula, con default 180000 ms), máx. 5 intentos (`MAX_RECOVERY_ATTEMPTS`) con invalidación del token; actualización por `user.id` en vez de email; se quitó `console.log(user)` en confirm_code. Pendientes: (1) rate limit por IP/email no implementado (no existe infraestructura; ver V-04); (2) el código ahora es de 64 hex en el mail, el frontend debe permitir pegarlo/ingresarlo completo (revisar inputs limitados a 6 caracteres); (3) tokens en claro previos dejan de ser válidos (efecto deseado); (4) el incremento de intentos es atómico condicionado al valor leído, pero la columna `password_reset_token` no tiene contador dedicado: opcionalmente agregar `password_reset_attempts` en una migración futura.
- **Dónde:** `routes/auth.js` `recupera_pass`, `recupera_pass_confirm_code`, `recupera_pass_new_pass`.
- **Problemas:**
  - Token = 6 caracteres hex (24 bits) → ~16,7 M combinaciones, brute-forceable sin rate limit.
  - La condición de expiración `TIME_DIFF < 0 && TIME_DIFF > verify_code_time` **nunca es verdadera**, por lo que el código no expira. Además `verify_code_time` viene como string de `.env`.
  - No hay límite de intentos ni invalidación del token tras N fallos.
  - El token se guarda en claro y se compara con `where` (no tiempo constante).
- **Corrección:** token de ≥128 bits (`crypto.randomBytes(32).toString('hex')`) o código numérico de 8+ dígitos con límite de 5 intentos; expiración correcta (`TIME_DIFF > ttl → rechazar`, con `Number()`); guardar hash del token; rate limit por IP y por email.

### V-04 🟠 Sin rate limiting / bloqueo en login y endpoints públicos
- **Dónde:** `/auth/login`, `/auth/register`, `/auth/check-username`, `/auth/recupera_pass*`.
- **Problema:** fuerza bruta de contraseñas, enumeración de usuarios (`check-username`), spam de correos de recuperación (cada llamada dispara un mail).
- **Corrección:** `express-rate-limit` por IP + por usuario/email; backoff o bloqueo temporal tras N fallos; CAPTCHA en registro/recuperación.

### V-05 🟠 DoS: `bcrypt.hashSync/compareSync` con cost 13 bloquean el event loop
- **Dónde:** `routes/auth.js` (login, register, new_pass).
- **Problema:** cada request sin autenticar bloquea el único hilo ~0,5–1 s; unas pocas decenas de requests dejan la API caída.
- **Corrección:** usar `bcrypt.hash` / `bcrypt.compare` asíncronos + rate limit (V-04).

### V-06 🟠 Secreto de sesión hardcodeado y cookie sin flags de seguridad
- **Dónde:** `server.js` (`secret: 'admin_session_secret'`, `cookie`).
- **Problemas:** secreto público en el repo (permite forjar cookies firmadas); sin `httpOnly`, `secure`, `sameSite` explícitos; `rolling` está mal ubicado dentro de `cookie` (no tiene efecto); `resave: true`; el sessions store es de archivos en `./sessions`.
- **Corrección:** `secret: process.env.SESSION_SECRET` (fallar al arrancar si falta); `cookie: { httpOnly: true, secure: true, sameSite: 'lax' }`, `rolling: true` a nivel de opciones; `app.set('trust proxy', 1)` si está detrás de nginx; rotar el secreto actual.

### V-07 🟠 Sesión guarda el registro completo del usuario (incluye `password_hash`)
- **Dónde:** `routes/auth.js` login: `req.session.user = user` con `user.*`.
- **Problema:** hashes y tokens (`password_reset_token`, `sign_up_verif_*`, `access_token`) quedan en archivos de `./sessions` en disco.
- **Corrección:** guardar solo `{ id, role_id }` en la sesión.

### V-08 🟠 Sin regeneración de sesión al loguear (session fixation)
- **Dónde:** `routes/auth.js` login.
- **Corrección:** `req.session.regenerate()` antes de asignar `req.session.user`.

### V-09 🟠 Fuga de información sensible en logs
- **Dónde:** `server.js` (`console.log('Configuración cargada:', global.config)` imprime **todo el .env**, incluida la clave de BD y `TOKEN_NOTIFICADOR`); `routes/auth.js` `recupera_pass_confirm_code` (`console.log(user)` imprime `password_hash` y token de reseteo); `recupera_pass` (`console.log(proms_res)`).
- **Corrección:** eliminar esos logs; si se necesita, loguear solo claves no sensibles. Rotar credenciales que ya hayan quedado en logs.

### V-10 🟡 `GET /health` público expone infraestructura
- **Dónde:** `server.js`.
- **Problema:** devuelve host, puerto, nombre de BD, cliente, modo de escritura y `error.message` de la BD sin autenticación.
- **Corrección:** responder solo `{status}`; el detalle bajo `adminMiddleware` o solo en red interna.

### V-11 🟡 `bodyParser.json({ limit: '100mb' })` global
- **Problema:** cualquier endpoint (incluidos los públicos) acepta 100 MB de JSON en memoria → DoS por agotamiento de RAM.
- **Corrección:** límite por defecto de ~100 KB–1 MB y subir el límite solo en las rutas de carga de imágenes base64 que lo necesiten.

### V-12 🟡 Cola de logs sin límite
- **Dónde:** `utils/log.js`.
- **Problema:** `logAction` encola sin tope; los eventos públicos (login fallido, usuario no encontrado) crecen sin control mientras la cola se drena a 1 por cada 100 ms → memoria ilimitada bajo ataque.
- **Corrección:** tope de cola (descartar o agrupar al superarlo) y rate limit en endpoints que loguean.

### V-13 🟡 Datos de usuario concatenados en JSON de logs y HTML de correos
- **Dónde:** `routes/auth.js` (`'{"email":"'+email+'"}'`, `Hola ${user.username}` en HTML del correo).
- **Problema:** inyección en el JSON del log (falsificación de entradas) y HTML injection en el correo si el username contiene marcado.
- **Corrección:** `JSON.stringify({ email })`; escapar HTML del username.

### V-14 🟡 Almacenamiento en claro de tokens de sesión (`user_tokens.token`)
- **Corrección:** guardar `sha256(token)` y comparar el hash.

### V-15 🟡 `saveBase64Image` / `saveUploadedFile`: extensión y nombre controlados por el cliente
- **Dónde:** `utils/images.js`.
- **Problema:** `ext` sale de `data:image/(\w+)` y de `file.originalname` sin lista blanca, el contenido no se valida (se escribe tal cual): se pueden subir `.html`/`.svg` con scripts (XSS almacenado) si el directorio se sirve estáticamente.
- **Corrección:** lista blanca de extensiones (`jpg/png/webp`), reprocesar siempre con `sharp` (como hace `saveImageFromBase64`) y nombres generados en servidor.

### V-16 🔵 Credenciales de BD versionadas en `.env.dev`
- **Problema:** `.env.dev` está en git (con `db_pass`). Aunque sea de desarrollo, es mala práctica y el historial las conserva.
- **Corrección:** quitar del repo (`git rm --cached`), dejar solo `env.example`, rotar la contraseña si se reutiliza en otro entorno.

### V-17 🔵 Diferencias de respuesta en login permiten enumerar cuentas
- **Dónde:** `/auth/login` (usuario deshabilitado → 403 solo si la clave es correcta; usuario inexistente responde más rápido que uno existente por el bcrypt).
- **Corrección:** hash ficticio para igualar tiempos; mensaje uniforme.

### V-18 🔴 Escalada de privilegios: un delegado (rol 2) puede volverse administrador — ✅ CORREGIDO
**Estado:** corregido en `node_api/routes/user.js`: nuevo helper `canManageUser(actor, target)` (admin: todos; delegado: solo `role_id = 3` de su mismo fotoclub) aplicado en `PUT /user/:id` y `PUT /user/:id/password`; un no-admin no puede editar a un admin; `role_id`, `status` y `profile_id` solo admin (el delegado puede editarse a sí mismo solo en username/email/dni; `is_test_enabled` ya era solo admin). Auditoría con `logAction` vía `auditSensitive` (actor, objetivo, campos, resultado EXITOSO/DENEGADO, sin contraseñas ni hashes) en cambios de rol/status/profile_id y contraseña. Pendientes: tests de autorización; `PUT /user/:id` no tiene `writeProtection` (fuera de alcance de V-18).
- **Dónde:** `routes/user.js` `PUT /user/:id` y `PUT /user/:id/password`.
- **Problema:**
  - `PUT /user/:id` permite a un delegado editar `role_id`, `status`, `profile_id`, `email`, `username` de **cualquier** usuario (incluido él mismo o un admin) sin restricción de fotoclub ni de rol destino. Un delegado puede enviar `{role_id: 1}` sobre su propio id.
  - `PUT /user/:id/password` permite a un delegado cambiar la contraseña de cualquier usuario, incluido un administrador → toma de cuenta admin.
  - Solo `POST /user` aplica la restricción "solo concursantes de su fotoclub"; las demás operaciones no.
- **Corrección:** para delegados exigir que el usuario objetivo sea `role_id = 3` y de su mismo fotoclub (reutilizar la lógica de `POST /user`); prohibir `role_id`, `status` y `profile_id` salvo a admin (o limitar `role_id` a 3); impedir que un no-admin edite a un admin; centralizar en un helper `canManageUser(actor, target)`.

### V-19 🟠 Control de acceso roto: cualquier usuario autenticado lista todos los usuarios y perfiles
- **Dónde:** `routes/user.js` `GET /user/get_all`.
- **Problema:** solo restringe a delegados; un concursante (rol 3) obtiene `items` (email, DNI, status, rol de todos los usuarios) y además las tablas completas `profile` (DNI, datos personales), `role` y `fotoclub`.
- **Corrección:** exigir admin/delegado (`403` para rol 3) y devolver `profile` solo de los usuarios listados, sin DNI para quien no corresponda.

### V-20 🟠 Usuarios inhabilitados / sin verificar siguen autenticándose por token y SSO
- **Dónde:** `middleware/authMiddleware.js` (usa `sso.authMiddleware` de `express-greenborn-sso-back`), `sso.js` `createUserFromSso`, `utils` del socket.
- **Problema:** el login local chequea `status !== 1`, pero el middleware que protege el resto de la API y el socket **no** verifica `status`. Un usuario deshabilitado conserva tokens válidos (24 h) y puede entrar por SSO (`createUserFromSso` devuelve la fila sin mirar `status`). Lo mismo ocurre con registros por email con `status = 0` (pendientes de verificación) si el mismo email tiene cuenta SSO.
- **Corrección:** envolver el middleware (o pasar `findLocalUserByToken` propio) para rechazar `status !== 1` con 403; en `createUserFromSso` devolver `null` si el usuario está inhabilitado; al deshabilitar un usuario, borrar sus filas de `user_tokens`.

### V-21 🟡 Caché de tokens SSO: no se revoca y no se valida `unique_id` en cache hit
- **Dónde:** `express-greenborn-sso-back` `middleware.js` (`loadFromCache`) con TTL de 12 h.
- **Problema:** un token SSO válido una vez queda aceptado hasta 12 h aunque el SSO lo revoque o el usuario haga logout, y en cache hit no se compara el `unique_id` enviado con el guardado, por lo que un token robado funciona sin el `unique_id` del dispositivo.
- **Corrección:** bajar `cacheTtlMs` (p. ej. 1–5 min), comparar `cached.uniqueId === normalizedId` y exigir revalidación si no coincide; actualizar/parchar la librería.

### V-22 🟡 Rutas del módulo SSO montadas en `/api/user` expuestas
- **Dónde:** `server.js` `app.use('/api/user', sso.router)`.
- **Problema:** expone `POST /api/user/register` de la librería (sin `sso:true` no verifica token; responde `409` si el email existe y `201` si no → **enumeración de emails**), `GET /api/user/sso-profile`, etc., duplicando y evadiendo `writeProtection`/validaciones propias.
- **Corrección:** montar solo las rutas necesarias (`/me`, `/logout`) o desactivar `register` de la librería; no depender de rutas de librería para el registro.

### V-23 🟡 `req.user` contiene la fila completa (con `password_hash`)
- **Dónde:** `findLocalUserByToken` de la librería devuelve `select *`.
- **Problema:** cualquier handler que haga `res.json(req.user)`/log de `req.user` filtra hash y tokens. (Verificar en el resto de rutas.)
- **Corrección:** `findLocalUserByToken` propio que seleccione columnas seguras.

### V-24 🟡 Cambios de email/username/contraseña sin reautenticación ni revocación de sesiones
- **Dónde:** `routes/user.js` (`PUT /:id`, `PUT /:id/password`).
- **Problema:** el propio usuario cambia su `email` sin verificar la propiedad del nuevo email (el email es la identidad SSO); al cambiar contraseña no se invalidan los `user_tokens` activos ni se aplica política de contraseña (longitud mínima). Para delegados/admins, no se exige `actual_password`.
- **Corrección:** verificación por email al cambiar email; borrar tokens activos al cambiar contraseña; mínimo de 10 caracteres.

### V-25 🟡 Caché con clave por query string sin límite
- **Dónde:** `routes/user.js` (`cacheKey = get_all:${JSON.stringify(req.query)}`), `utils/cache.js`.
- **Problema:** cualquier usuario autenticado puede generar entradas ilimitadas con parámetros arbitrarios (TTL 1 h) → crecimiento de memoria. Además `isDelegate`/`fotoclubId` en la clave es correcto pero el cache guarda también `profile`/`role`/`fotoclub` completos por clave.
- **Corrección:** normalizar y whitelistear los parámetros que entran a la clave, limitar tamaño máximo del cache (LRU).

### V-26 🔵 `GET /api/log/get_all` sin paginación
- **Dónde:** `routes/log.js`: devuelve toda la tabla `log_operaciones` (solo admin). Riesgo de DoS por tamaño. Redirigir a `/operation-log/get_all` y retirar la ruta.

### V-27 🔴 Path traversal / lectura arbitraria de archivos vía `url` de imágenes — ⏳ PENDIENTE
- **Dónde:** `routes/images.js` `POST /` y `PUT /:id` (campo `url` del body) → `utils/images.js` `getThumbnailGuard` → `generateThumbnails`.
- **Problema:** `url` se guarda sin validar y luego se hace `path.join(uploadsBasePath, url)`; con `url: "../../../etc/algo.png"` (o cualquier imagen legible por el proceso) `fs.existsSync` pasa y `sharp` lee ese archivo, generando thumbnails dentro del directorio público de assets, desde donde se descargan. Permite exfiltrar cualquier imagen del servidor (y sondear existencia de archivos). Además `url` arbitraria (`javascript:`, dominios externos) se devuelve a otros usuarios (`IMG_BASE_PATH + url`).
- **Corrección:** ignorar `url` enviada por el cliente (solo aceptar el valor generado por `saveImageFromBase64`) o validar con regex `^images/[\w.-]+\.jpg$`; en `getThumbnailGuard` resolver con `path.resolve` y comprobar que el resultado empiece por el directorio base.

### V-28 🔴 IDOR en `PUT /api/images/:id`: cualquier usuario modifica imágenes ajenas — ⏳ PENDIENTE
- **Dónde:** `routes/images.js` `PUT /:id`.
- **Problema:** a diferencia de `DELETE`, no se comprueba que `existing.profile_id` pertenezca al usuario. Un concursante puede cambiar título, `url`/archivo de la foto de otro, o reasignarla a su perfil (`profile_id` propio está permitido). Un delegado/juez puede crear o editar imágenes de cualquier perfil.
- **Corrección:** replicar el chequeo de `DELETE` (concursante solo sobre `existing.profile_id === su profile_id`); definir qué hacen delegados (mismo fotoclub); impedir editar fotos que ya estén inscriptas en un concurso cerrado/juzgado.

### V-29 🟡 Mensajes de error internos devueltos al cliente
- **Dónde:** `routes/images.js` (`error: error.message` en 500), y probablemente otras rutas.
- **Corrección:** respuesta genérica; el detalle solo al log. Revisar todo `error.message` en `res.json`.

### V-30 🟡 `GET /api/images/all` público loguea cada llamada
- **Dónde:** `routes/images.js`.
- **Problema:** endpoint sin autenticación que encola un log por request (ver V-12) → inflado de `log_operaciones` y memoria; sin rate limit.
- **Corrección:** no loguear lecturas públicas; rate limit.

### V-31 🔴 `/api/metric` (POST, PUT /:id, DELETE /:id) sin control de rol: cualquier usuario altera premios y puntajes — ✅ CORREGIDO
**Estado:** `routes/metrics.js`: `POST /`, `PUT /:id` y `DELETE /:id` ahora usan `adminMiddleware` (+ `writeProtection`); `GET /get_all` sin cambios. Pendiente: `PUT /metric/edit` (en el mismo archivo, edita `metric_abm`) sigue permitiendo admin y delegado (decisión de negocio); auditar que el resto de la API no confíe en `metric` sin validar.
- **Dónde:** `routes/metrics.js` líneas `router.post('/')`, `router.put('/:id')`, `router.delete('/:id')` (solo `authMiddleware`).
- **Problema:** la tabla `metric` guarda el `prize`/`score` de cada resultado de concurso. Un concursante (rol 3) autenticado puede crear, modificar o borrar cualquier métrica → manipular resultados, ranking y la foto del año.
- **Corrección:** `adminMiddleware` (o admin/delegado según negocio) en las tres rutas; auditar que el resto de la API no confíe en `metric` sin validar.

### V-32 🔴 `/api/metric-abm` (POST, PUT /:id) sin control de rol — ✅ CORREGIDO
**Estado:** `routes/metric-abm.js`: `POST /` y `PUT /:id` ahora usan `adminMiddleware`; `DELETE` ya exigía admin. Los `GET` (`/` y `/:id`) se dejan para cualquier usuario autenticado porque el front los consume para mostrar premios/puntajes (no hay datos sensibles); queda como pendiente opcional restringirlos.
- **Dónde:** `routes/metric-abm.js`. Solo `DELETE` exige admin; `POST` y `PUT` los puede usar cualquier usuario autenticado, y `metric_abm` es la tabla que define premios/puntajes aplicados al finalizar un juzgamiento (`finalizar-judging`).
- **Corrección:** exigir admin en todas las operaciones de escritura (y, si corresponde, restringir `GET` a admin/delegado/juez).

### V-33 🟠 Subida de archivos con extensión controlada por el cliente en directorio público (posible RCE si el servidor ejecuta PHP)
- **Dónde:** `utils/images.js` `saveBase64Image` (`data:image/(\w+)` → `ext`) usado en `routes/fotoclub.js`; `saveUploadedFile` (extensión de `originalname`) usado en `routes/contest.js` (`image_file`, `rules_file`), `routes/profile.js`.
- **Problema:** se puede subir `foto_club_123.php`, `.html`, `.svg` al directorio público de assets (`GFC-PUBLIC-ASSETS`). El repo convive con una API PHP y nginx; si ese vhost interpreta `.php` o sirve HTML/SVG con el mismo origen, es ejecución de código o XSS almacenado. Hoy exige rol admin en fotoclub/contest, pero `profile.js` debe revisarse (V-39). `multer` se usa sin `limits` (DoS por tamaño).
- **Corrección:** lista blanca de extensiones/mimes (jpg/png/webp, y pdf para reglas), verificar magic bytes, regenerar con `sharp` para imágenes, nombre aleatorio, `multer({ limits: { fileSize: 10MB, files: 2 } })`, y deshabilitar ejecución de scripts y forzar `Content-Disposition`/`X-Content-Type-Options: nosniff` en el vhost de assets.

### V-34 🟠 ZIP de fotos de concursos: cualquier usuario autenticado dispara trabajos pesados y la descarga es pública
- **Dónde:** `routes/contest.js` `GET /compressed-photos` y `/compressed-photos/progress` (solo `authMiddleware`), `utils/compressed-photos.js`.
- **Problema:** un concursante puede lanzar generación de ZIPs de cualquier concurso (los abiertos "se regeneran siempre", y `removeContestZipFiles` borra los ZIP existentes) → agotamiento de CPU/disco y borrado de archivos cacheados; los ZIP quedan en el directorio público con nombres predecibles (`concurso_<id>.zip`, `concurso_<id>_judged.zip`) accesibles sin autenticar, incluyendo fotos de concursos aún no juzgados.
- **Corrección:** restringir a admin/juez del concurso; límite de un job concurrente por concurso/usuario; nombres no predecibles o descarga autenticada por token temporal; limpiar ZIPs viejos.

### V-35 🟡 `GET /api/contest/get_all` público expone `contests_records` y `contest_result` completos
- **Dónde:** `routes/contest.js` `get_all` (`authMiddlewareOptional`).
- **Problema:** sin autenticación devuelve todas las filas de `contest_result` y `contests_records` (incluye resultados de concursos en juzgamiento o de prueba que el filtro `is_test` no oculta en esas tablas). Cache con 1 h.
- **Corrección:** exigir auth o filtrar `contest_result` a concursos `judged` y no de prueba; paginar.

### V-36 🟡 Paginación sin tope y `sort` libre en listados públicos
- **Dónde:** `routes/contest.js` `GET /` (`per-page` sin máximo, `orderBy(sortField)` con nombre de columna del cliente; `perPage=NaN`), `category.js`, `section.js`.
- **Problema:** `per-page=1000000` vuelca tablas y se cachea por clave arbitraria (V-25); `sort=<cualquier columna>` permite probar columnas por errores 500 que además devuelven `error.message`.
- **Corrección:** tope (ej. 100), whitelist de columnas, rechazar valores no numéricos.

### V-37 🟡 `routes/contest.js` `PUT /:id`: referencia a variable inexistente `is_judging`
- **Dónde:** bloque `is_judging` usa `String(is_judging)` pero no se destructura del body → `ReferenceError` (500) si el cliente lo envía. No es explotable pero rompe el flujo y expone `error.message`. Destructurar `is_judging` o eliminar el bloque.

### V-38 🟡 Escrituras sin `writeProtection` (modo READ_ONLY evadido)
- **Dónde:** `routes/section.js` (PUT, DELETE, POST), `routes/fotoclub.js` `POST /create`, `routes/contest.js` (POST, PUT, DELETE, set-judging, etc.), `routes/user.js` `PUT /:id` y `PUT /:id/password`.
- **Corrección:** aplicar `writeProtection` a todo método distinto de GET (middleware global por método).

### V-39 🔵 Rol de delegado puede editar catálogos globales (categorías, secciones, métricas ABM)
- **Dónde:** `category.js PUT /edit`, `section.js` (PUT/DELETE/POST), `metrics.js PUT /edit`. Son datos compartidos por todos los fotoclubes; confirmar si es regla de negocio. Si no, restringir a admin.

### V-40 🔵 `GET /api/fotoclub/*` sin autenticación y log de admin inalcanzable
- **Dónde:** `routes/fotoclub.js` `get_all` y `/:id` no usan middleware, por lo que `req.user` siempre es `undefined` (el `logAction` de admin nunca corre). Si la lista pública es intencional (registro), devolver solo campos necesarios (no `email` interno).

### V-41 🔴 Fuga sin autenticación de hashes de contraseña y tokens (`GET /api/profile?filter[executive]=true&expand=user`) — ✅ CORREGIDO
**Estado:** nuevo `utils/safe-user.js` (`SAFE_USER_COLUMNS` = id, username, role_id, status, profile_id; `getSafeUserColumns(requester)` agrega `email` solo a admin/delegado). `routes/profile.js`: `GET /` ignora `expand=user` para anónimos y en el acceso público selecciona solo `name, last_name, executive_rol, img_url`; con sesión usa columnas seguras (el delegado ya queda limitado a concursantes de su fotoclub); `GET /:id` usa columnas seguras (sin `select *`). Pendiente (acción manual del usuario): **rotar/invalidar tokens y hashes ya expuestos** (`password_reset_token`, `access_token`, contraseñas de admins/delegados/ejecutivos); no se hizo desde código. Dependencia front: el listado público ya no devuelve `id`/`fotoclub_id`/`dni` ni `user`; y `user` ya no trae `access_token`, `created_at`, `dni`, etc. Verificar que el front no los use.
- **Dónde:** `routes/profile.js` `GET /` (`authMiddlewareOptional`; `isPublicExecutive` permite acceso anónimo) con `expand=user` → `knex('user').select('*')`.
- **Problema:** cualquiera, sin token, obtiene la fila completa de `user` de los perfiles ejecutivos: `password_hash`, `password_reset_token`, `sign_up_verif_*`, `access_token` (token legacy usable como Bearer), email, rol. Con el token de reseteo de 6 hex (V-03) o el `access_token` se toma la cuenta directamente. Los ejecutivos suelen ser administradores o delegados.
- **Mismo patrón (autenticado):** `GET /api/profile/:id?expand=user` devuelve `user` completo al propio usuario/delegado/admin; `GET /api/profile?expand=user` a delegados (hashes de concursantes de su fotoclub).
- **Corrección:** (1) bloquear `expand=user` para anónimos; (2) en todos los `expand=user` seleccionar solo columnas seguras (`id, username, role_id, status` y email solo a admin/delegado) o aplicar la misma lista `password_hash/password_reset_token/access_token/sign_up_verif_*` que usa `routes/user.js`; (3) el acceso público a ejecutivos debe devolver solo `name, last_name, executive_rol, img_url`; (4) **rotar** tokens/hashes ya expuestos (invalidar `password_reset_token`, `access_token`, forzar cambio de contraseña a admins).

### V-42 🟠 IDOR en `PUT /api/profile/:id`: un delegado edita cualquier perfil
- **Dónde:** `routes/profile.js` `PUT /:id`.
- **Problema:** para delegados no se verifica que el perfil sea de su fotoclub ni que pertenezca a un concursante (el `GET` sí lo hace). Puede reescribir nombre, DNI, `fotoclub_id`, `executive`/`executive_rol` de perfiles de admins u otros fotoclubes; `executive=true` además publica el perfil en el listado anónimo (V-41).
- **Corrección:** reutilizar los chequeos del `GET /:id` (mismo fotoclub y `role_id = 3`); campos `executive*` solo admin.

### V-43 🟡 `profile.img_url`, `fotoclub_id` y `dni` editables por el propio usuario sin validación
- **Dónde:** `routes/profile.js` `PUT /:id` (`allowedFields` incluye `img_url`, `fotoclub_id`, `dni`).
- **Problema:** `img_url` acepta cualquier cadena (URL externa, `javascript:`, ruta con `../` que luego usan otros módulos); un concursante puede cambiar su `fotoclub_id` y colarse en el alcance de otro delegado, o duplicar DNI (sin chequeo de unicidad, a diferencia de `user`).
- **Corrección:** quitar `img_url` del body (solo por `image_file`), validar `fotoclub_id` existente y que solo admin/delegado lo cambie, validar unicidad de DNI.

### V-44 🟠 `GET /api/profile-registrable` devuelve perfiles completos (`select *`, con DNI) a cualquier usuario
- **Dónde:** `routes/profile-registrable.js`. La restricción por fotoclub solo se aplica si el usuario es delegado; un concursante (rol 3) recibe todos los perfiles con usuario asociado y no inscriptos, con DNI y datos personales. También `role` del query se usa solo en un `if` (parámetro de confianza del cliente: `role=4` desactiva el filtro de fotoclub del delegado).
- **Corrección:** exigir admin/delegado, ignorar `role` del cliente y devolver columnas mínimas.

### V-45 🟡 `GET /api/contest-judge` expone email de los jueces a cualquier usuario autenticado
- **Dónde:** `routes/contest-judge.js` `GET /` (también `GET /active`, que sí valida acceso al concurso pero devuelve emails). `contest_id` sin `parseInt`.
- **Corrección:** limitar a admin/jueces del concurso, devolver solo `username` si el jurado debe ser conocido, parsear `contest_id`.

### V-46 🔵 `applyFilterObject` acepta nombres de columna del cliente
- **Dónde:** `utils/filters.js`, usado sin whitelist en `profile.js`, `profile-contest.js`, `contest-section.js`, `contest-category.js`.
- **Problema:** knex escapa identificadores (no hay inyección SQL), pero se puede filtrar por **cualquier columna** de la tabla (p. ej. oráculo sobre `profile.dni` con `filter[dni]=...` por un usuario autenticado, o sobre columnas de `profile` desde el listado público de ejecutivos) y provocar 500 con columnas inexistentes.
- **Corrección:** parámetro `allowedKeys` obligatorio en `applyFilterObject`.

### V-47 🔴 `POST/PUT/DELETE /api/contest-result` sin control de rol ni de pertenencia — ✅ CORREGIDO
**Estado:** `routes/contestresult.js`: nuevo helper `authorizeResultWrite` (admin o juez del concurso vía `canJudge` de `utils/judging-access`; concurso existente y no `judged`; bloquea además `is_judging` en POST/DELETE; en PUT se permite durante el juzgamiento porque es como el juez asienta `position`). `POST /contest-result` valida enteros, imagen existente cuyo perfil esté inscripto en el concurso (`profile_contest`), métrica existente y no usada por otro resultado, sección en `contest_section`, imagen no duplicada en el concurso, e inserta + genera código en transacción. `PUT` valida que `section_id` pertenezca al concurso. `DELETE` con control de rol/estado. Pendiente: sin tests de autorización; revisar con negocio si los jueces deben poder borrar/crear fuera de juzgamiento.
- **Dónde:** `routes/contestresult.js` líneas de `router.post('/contest-result')`, `router.put('/contest-result/:id')`, `router.delete('/contest-result/:id')` (solo `authMiddleware` + `writeProtection`).
- **Problema:** cualquier usuario autenticado (concursante incluido) puede: crear un resultado asociando **cualquier** `image_id` a **cualquier** concurso con **cualquier** `metric_id` (asignarse un premio ya existente de otra métrica), borrar resultados de otros participantes o de concursos ya juzgados, y cambiar `section_id`/`position` (orden de mérito) de cualquier foto. Sin chequeo de `judged`/`is_judging`. Rompe la integridad de resultados y del ranking.
- **Corrección:** solo admin (o jueces del concurso, según negocio) para las tres rutas; validar que el concurso no esté juzgado, que la imagen/métrica/sección existan y pertenezcan al concurso; todo dentro de transacción.

### V-48 🟠 PII expuesta por `GET /api/contest-result` (`expand=image.profile`/`profile.user`)
- **Dónde:** `routes/contestresult.js` `GET /contest-result`.
- **Problema:** cualquier usuario autenticado obtiene `profile.dni`, `user.email`, `user.dni` y `metric.dni` de todos los participantes de cualquier concurso (también de prueba/no juzgados: no se valida `is_test`, `deleted_at`, ni `judged` para la lista general).
- **Corrección:** quitar DNI/email de la respuesta salvo admin/delegado del fotoclub; aplicar las mismas reglas de visibilidad de `GET /contest/:id` (test/borrado); ocultar premios hasta que `judged = true`.

### V-49 🔴 `GET /api/profile-contest?expand=profile.user` devuelve la fila `user` completa (hashes y tokens) a cualquier usuario autenticado — ✅ CORREGIDO
**Estado:** `routes/profile-contest.js` `GET /` y `POST /`: `profile.user` se limita a `id, username, profile_id` (+ `email` solo admin/delegado; en el GET el delegado ve el email solo de perfiles de su fotoclub, ya que los concursos juzgados son visibles para todos). Además, en `GET /` se elimina `profile.dni` para quien no sea admin, el propio perfil o delegado del mismo fotoclub. Pendiente (acción manual del usuario): **rotar tokens, hashes y credenciales ya expuestos**. Dependencia front: pantallas que lean `profile.user.role_id/status/dni` o `profile.dni` de otros participantes en concursos juzgados dejarán de recibirlos. Resto de PII (`profile.fotoclub` con `select *`, V-48) no tocado.
- **Dónde:** `routes/profile-contest.js` `GET /` (`userRows … select('*')`) y `POST /` con `expand=profile.user`.
- **Problema:** las filas de concursos **juzgados** son visibles para todos los usuarios autenticados (`orWhereIn('contest_id', judgedContestIds)`), por lo que un concursante cualquiera obtiene `password_hash`, `password_reset_token`, `sign_up_verif_*` y `access_token` de todos los participantes (+ `profile.dni`). Con un `access_token` legacy o el token de reseteo de 6 hex (V-03) puede tomar las cuentas.
- **Corrección:** igual que V-41: no usar `select('*')` sobre `user`; devolver solo `id, username` (+ email para admin/delegado). Rotar tokens y credenciales expuestas.

### V-50 🟡 Inscripción a concursos sin validar fechas, categoría ni existencia del concurso
- **Dónde:** `routes/profile-contest.js` `POST /`.
- **Problema:** no verifica `start_date/end_date`, `deleted_at`, `is_test` ni que `category_id` pertenezca al concurso (el concursante elige su categoría libremente, p. ej. "Estímulo" vs "Primera"); si el concurso no existe pasa el chequeo (`contest &&`) y falla por FK con `error.message` expuesto.
- **Corrección:** validar existencia, ventana de inscripción, `contest_category` y que la categoría corresponda a su nivel.

### V-51 🔵 `POST /contest-upload`: condición de carrera en límites
- **Dónde:** `routes/contestresult.js`. El conteo `max_img_section` y el chequeo de título duplicado se hacen fuera de la transacción: solicitudes paralelas superan el límite. Mover los chequeos a la transacción con bloqueo (`FOR UPDATE`) o constraint única. También limitar longitud de `title` y tamaño de `photo_base64` (ver V-11).

### V-52 🟠 Datos del juzgamiento en curso visibles para cualquier usuario autenticado (HTTP y WebSocket)
- **Dónde:** `utils/judging-access.js` `canViewJudging` (solo descarta concursos de prueba/borrados), usado por `GET /contest-preselected-photo`, `/current`, `GET /contest-approve`, `GET /contest-puntuacion`; `utils/judge-socket.js` `contest:join` (`canViewContest`).
- **Problema:** un concursante (o cualquier usuario) puede leer `judge_votes` (voto, usuario, nombre y apellido de cada juez), el estado de la puntuación y recibir en tiempo real `contest:preselect`, `contest:puntuacion`, `contest:approve`, `contest:stage` y la lista de jueces con **email** (`contest:judges:update`). Rompe la confidencialidad del jurado y permite presionar a los jueces o conocer resultados antes de publicarlos.
- **Corrección:** `canViewJudging` = admin o juez del concurso; en `contest:join` rechazar (o unir a una sala de solo lectura sin votos) a quien no sea admin/juez; no emitir emails ni ids de voto a no jueces.

### V-53 🟡 `POST /contest-preselected-photo` no valida fase ni pertenencia de la foto
- **Dónde:** `routes/contest-preselected-photo.js` `POST /`.
- **Problema:** un juez puede votar con el concurso fuera de juzgamiento, en fase `puntuacion` o ya `judged`, y con `image_id` que no pertenece al concurso (se crean filas basura). El patrón leer-modificar-escribir sobre el JSON `votes` pierde votos si dos jueces votan la misma foto a la vez.
- **Corrección:** exigir `is_judging && judging_stage = 'preseleccion'` y que la foto esté en `contest_result`; actualizar dentro de transacción con `SELECT … FOR UPDATE` o modelar los votos en una tabla con clave única `(contest_id, image_id, user_id)` como ya se hizo para la puntuación.

### V-54 🟠 `GET /api/contest-authorized-participants` expone padrón con DNI a cualquier usuario autenticado
- **Dónde:** `routes/contest-authorized-participant.js` `GET /` y `/status`.
- **Problema:** devuelve nombre, apellido, DNI, fecha de nacimiento, facultad y disciplina del padrón de autorizados del concurso a cualquier usuario autenticado (solo la carga/confirmación está protegida con admin). Además `contest_id` sin parsear y `error.message` expuesto.
- **Corrección:** limitar a admin (el endpoint `/status` puede quedar para autenticados, sin datos personales); minimizar columnas.

### V-55 🔵 Procesamiento de archivos subidos sin límites de recursos
- **Dónde:** `utils/contest-authorized-participant-parser.js` (`spawn('pdftotext')` sin timeout ni límite de salida; `exceljs`/`pdf-parse`/`csv-parse` sobre archivos de hasta 5 MB). Solo admin, riesgo bajo. Agregar timeout al proceso hijo, límite de filas y `maxBuffer`.

### V-56 🔴 Cadena de lectura arbitraria de archivos del servidor (ampliación de V-27)
- **Dónde:** `routes/images.js` (`url` libre) + `routes/contestresult.js` `POST /contest-result` (V-47) + `routes/contest.js` `GET /compressed-photos` (V-34) y `/compiled-winners` + `utils/compressed-photos.js` / `contest.js` (`path.join(assetsPath, img.url)` con `url` de la BD).
- **Problema:** un usuario autenticado crea una imagen con `url: "../../etc/…"` (o cualquier archivo legible por el proceso, no solo imágenes), la asocia a un concurso con `POST /contest-result`, y pide `GET /contest/compressed-photos?id=…`: el archivo se copia al ZIP del concurso, que queda en el directorio público de assets con nombre predecible. Esto permite leer `.env`, claves, `sessions/*` (que contienen `password_hash` y tokens, V-07), etc.
- **Corrección:** además de V-27/V-47/V-34: en `compressed-photos.js` y `compiled-winners` resolver la ruta con `path.resolve` y verificar que quede dentro de `getAssetsPath()`; ignorar entradas cuya `url` no cumpla la regex de URL generada por el servidor; correr el proceso con un usuario sin acceso a `.env`/`sessions`.

### V-57 🟠 Dependencias con vulnerabilidades conocidas (`npm audit --omit=dev`: 2 críticas, 12 altas, 5 moderadas, 2 bajas)
- **Directas:** `express` (≤4.22.2), `body-parser` (2.x ≤2.3.0), `axios` (≤1.19.0), `multer` (≤2.4.0), `sharp` 0.32.6 (libvips; fix 0.35.5), `exceljs`, `uuid`, `express-session`.
- **Transitivas críticas/altas:** `form-data`, `proxy-addr`, `engine.io`, `ws`, `path-to-regexp`, `lodash`, `minimatch`, `glob`, `brace-expansion`; moderadas `qs`, `follow-redirects`, `bn.js`.
- **Corrección:** `npm audit fix` + subir `sharp` a ≥0.35.5 (el procesa imágenes subidas por usuarios) y revisar `exceljs`/`uuid` (el fix propuesto es un downgrade/major: evaluar manualmente); fijar `npm audit --omit=dev --audit-level=high` en el pipeline de deploy. Revisar también `express-greenborn-sso-back` (V-21).

### V-58 🟡 Scripts de deploy/backup: contraseñas por línea de comandos y SSH sin verificación de host
- **Dónde:** `scripts/deploy-update.sh` (`--password=`, `sshpass -p`, `StrictHostKeyChecking=no`), `scripts/backup.sh` (`SSH_PASS` como argumento posicional).
- **Problema:** la clave SSH queda visible en `ps`, historial de shell y logs de CI; sin verificación de host key es posible MITM.
- **Corrección:** usar solo clave SSH (`--key`) o `SSHPASS` por variable de entorno; `StrictHostKeyChecking=yes` con `known_hosts` pre-cargado; no pasar secretos como argumentos.

### V-59 🔵 Configuración nginx de ejemplo (`documentacion/nginx_config_gfc_api_updated.conf`)
- `Access-Control-Allow-Origin: *` (sin credenciales, aceptable para la API de tokens Bearer, pero conviene limitar a los orígenes del front); regex `location ~* .(woff|…)` con punto sin escapar; falta `try_files $uri =404` en `location ~ \.php$` (riesgo de path-info injection si algún directorio de uploads queda bajo `root`); sin cabeceras de seguridad (`X-Content-Type-Options`, `Strict-Transport-Security`, CSP) ni `limit_req` para login/recuperación (apoyo a V-04). Revisar además el vhost de `GFC-PUBLIC-ASSETS` (V-33).

---
## Orden de ejecución sugerido

| Fase | Ítems | Motivo |
|---|---|---|
| **0 — Inmediata (contención)** | V-41, V-49 (sacar `select *` de `user` en `expand`), V-47, V-31, V-32 (control de rol en escrituras), V-18 (delegado → admin), V-01/V-02 (registro), V-09 (logs con secretos), rotar tokens/hashes/credenciales expuestos y `session secret` | Toma de cuentas, escalada y manipulación de resultados explotables hoy por usuarios de bajo privilegio o anónimos |
| **1 — Corta** | V-03, V-04, V-05, V-06, V-07, V-08, V-20, V-27, V-56, V-28, V-33, V-34, V-19, V-44, V-48, V-52, V-54, V-57 | Recuperación de contraseña, rate limiting, sesiones, subida de archivos, fugas de PII, dependencias |
| **2 — Media** | V-10 a V-15, V-21 a V-25, V-35 a V-38, V-42, V-43, V-45, V-50, V-53, V-58 | Endurecimiento, validaciones, DoS, consistencia |
| **3 — Mejora continua** | V-16, V-17, V-26, V-39, V-40, V-46, V-51, V-55, V-59 | Bajo riesgo / deuda técnica |

### Medidas transversales recomendadas
1. **Matriz de permisos centralizada:** un helper `requireRole('admin'|'admin,delegado'|…)` y un `canManageUser/Profile/Image(actor, target)`; ningún handler debería decidir permisos con `req.user.role_id` suelto.
2. **Lista de columnas segura para `user`** (`SAFE_USER_COLUMNS`) reutilizada en todas las consultas/expansiones; prohibir `select('*')` sobre `user` en code review (regla de lint).
3. **Middleware global**: `writeProtection` por método, `express-rate-limit`, límite de body por ruta, cabeceras con `helmet`, y manejador de errores que nunca devuelva `error.message`.
4. **Tests de autorización** (el repo ya tiene `tests/integration`): para cada ruta, casos "concursante", "delegado de otro fotoclub" y "anónimo" que esperen 401/403.
5. **Revisión de la librería `express-greenborn-sso-back`:** validar `status`, `unique_id` en caché y TTL (V-20, V-21).

---
## Notas de alcance
- Revisión estática de `node_api/` (no se ejecutó la aplicación ni se probaron los exploits). No se auditó `php_api/` (no está en este repositorio), ni el vhost real de assets, ni la base de datos.
- `.env.dev` solo contiene credenciales de desarrollo local (host `localhost`); su riesgo es la mala práctica (V-16).

---
## Casos de prueba

Tests unitarios en `node_api/tests/unit/` (sin DB; `npm run test:unit`). Helper compartido: `_fake-knex.js` (knex falso en memoria).

- **V-03** — `tests/unit/recovery_code.test.js` — 12 casos (hash sha256, TTL, límite de 5 intentos, contador, limpieza de token, token corrupto) — unit OK / integración pendiente (flujo HTTP `/auth` recuperación y rate limiting)
- **V-18** — `tests/unit/user_can_manage.test.js` — 9 casos (`canManageUser`: admin, delegado mismo/otro fotoclub, escalada a admin/delegado, perfiles inexistentes) — unit OK / integración pendiente (PUT/DELETE `/user` con delegado)
- **V-41** — `tests/unit/safe_user.test.js` — 15 casos (lista blanca de columnas, email solo admin/delegado, sin mutación) — unit OK (helper) / integración pendiente (`GET /api/profile?expand=user` anónimo no filtra hashes)
- **V-49** — `tests/unit/safe_user.test.js` (comparte casos con V-41, `MINIMAL_USER_COLUMNS`) — incluido en los 15 — unit OK (helper) / integración pendiente (`GET /api/profile-contest?expand=profile.user`)
- **V-47** — `tests/unit/contest_result_write.test.js` (11 casos, `authorizeResultWrite`) y `tests/unit/judging_access.test.js` (4 casos, `canJudge`/`canViewJudging`) — unit OK / integración pendiente (POST/PUT/DELETE `/api/contest-result` con distintos roles)
- **V-01, V-02, V-31, V-32** — sin helper puro aislable (lógica inline en handlers) — integración pendiente (`/auth/register`, SSO email mismatch, `/api/metric*` con rol no admin)
