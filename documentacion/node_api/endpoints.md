# Endpoints - Node.js API

## Documentación Completa de Endpoints

Esta documentación describe todos los endpoints disponibles en la API Node.js del sistema GFC-Back, incluyendo parámetros, respuestas y ejemplos de uso.

## Documentación Específica por Módulo

- [Contest](endpoint_contest.md) - Concursos (CRUD, participantes, fotos comprimidas, clonado de datos)
- [Contest Records (contests_records)](endpoint_contest_record.md) - CRUD completo para registros de concursos
- [User Preferences](endpoint_user_preferences.md) - Preferencias clave-valor por usuario
- [Contest Judge](endpoint_contest_judge.md) - Gestión de jueces de concurso
- [Contest Preselected Photo](endpoint_contest_preselected_photo.md) - Preselección de fotos por jurado
- [Foto Actual de Juzgamiento](endpoint_contest_preselected_photo_current.md) - Obtiene la fotografía actual a juzgar en fase de preselección
- [Set/Disable Judging](endpoint_contest_set_judging.md) - Activar y desactivar el modo de juzgamiento de un concurso

## Información General

### Base URL
```
https://gfc.prod-api.greenborn.com.ar/api
```

### Autenticación
La mayoría de endpoints requieren autenticación mediante Bearer Token persistente:
```
Authorization: Bearer <access_token>
```

### Formatos de Respuesta
- **Content-Type**: `application/json`
- **Encoding**: UTF-8
- **Timezone**: UTC

---

## 1. Autenticación

### 1.1 Login de Usuario
**POST** `/auth/login`

Autentica un usuario y devuelve un token de acceso persistente.

#### Parámetros
```json
{
  "username": "usuario_admin",
  "password": "contraseña_segura"
}
```

#### Respuesta Exitosa (200)
```json
{
  "status": true,
  "token": "yeCk1wTui-819R7E1LkWVamHsohSns_a",
  "username": "testlucho",
  "roleType": "Administrador",
  "roleId": 1,
  "id": 68
}
```

### 1.2 Registro de Usuario
**POST** `/auth/register`

Registra un nuevo usuario en el sistema.

#### Parámetros
```json
{
  "username": "john_doe",
  "email": "user@example.com",
  "password": "secure_password"
}
```

#### Respuesta Exitosa (201)
```json
{
  "success": true,
  "data": {
    "user": {
      "id": 1,
      "username": "john_doe",
      "email": "user@example.com",
      "status": "pending"
    },
    "message": "Usuario registrado. Verifica tu email para activar la cuenta."
  }
}
```

### 1.3 Logout
**POST** `/auth/logout`

Cierra la sesión del usuario actual.

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Sesión cerrada exitosamente"
}
```

### 1.4 Refresh Token
**POST** `/auth/refresh`

Renueva el token JWT usando el refresh token.

#### Parámetros
```json
{
  "refresh_token": "refresh_token_here"
}
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "token": "new_jwt_token_here",
    "expires_in": 86400
  }
}
```

---

## 2. Usuarios

### 2.1 Obtener Lista de Usuarios
**GET** `/user/get_all`

Obtiene el listado de usuarios (paginado, ordenado y filtrable) junto con datos auxiliares de `profile`, `role` y `fotoclub`.

#### Permisos
- Requiere token Bearer en el header `Authorization`.
- Todos los usuarios autenticados pueden llamar este endpoint.
- Si el usuario actual tiene `role_id == 2` (delegado), la respuesta queda limitada a:
  - usuarios con `role_id == 3`
  - usuarios cuyo `profile.fotoclub_id` pertenece al mismo fotoclub que el delegado
- Administradores (`role_id == 1`) y otros roles reciben el listado completo sin este filtro.

#### Parámetros de Query (todos opcionales)

| Parámetro | Tipo | Descripción |
|---|---|---|
| `page` | int | Número de página (desde 1). Default: `1` |
| `per-page` | int | Cantidad de registros por página. Default: `20` |
| `sort` | string | Columna de ordenado. Valores válidos: `id`, `username`, `email`, `dni`, `status`, `role_id`, `profile_id`, `created_at`, `updated_at`. Default: `id` |
| `sort_dir` | string | Dirección: `asc` o `desc`. Default: `asc` |
| `search` / `q` | string | Término de búsqueda sobre `username`, `email`, `dni` (insensible a mayúsculas/acentos) y `id` (si el término es numérico) |
| `filter[id]` | int | Filtro exacto por id (soporta coma para múltiples: `1,2,3`) |
| `filter[status]` | int | Filtro exacto por estado (0 o 1) |
| `filter[role_id]` | int | Filtro exacto por rol |
| `filter[profile_id]` | int | Filtro exacto por perfil |
| `filter[username]` | string | Filtro por nombre de usuario |
| `filter[email]` | string | Filtro por email |
| `filter[dni]` | string | Filtro por DNI |

Notas de filtros:
- Los filtros admiten notación `filter[columna]` (bracket) y también el objeto `filter[columna]=valor`.
- Valores múltiples con coma: `filter[role_id]=1,2`.
- Filtros con operadores: `filter[status][in]=0,1`, `filter[id][between]=1,100`, `filter[id][inside]=1,100`.
- Los filtros se combinan con el resto (búsqueda, delegado) mediante `AND`.

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "items": [
    {
      "id": 1,
      "username": "admin",
      "email": "admin@example.com",
      "dni": null,
      "status": 1,
      "role_id": 1,
      "profile_id": 10,
      "created_at": null,
      "updated_at": "1722983871"
    }
  ],
  "_links": {
    "self": { "href": "http://host/api/user/get_all?page=1" },
    "first": { "href": "http://host/api/user/get_all?page=1" },
    "last": { "href": "http://host/api/user/get_all?page=5" }
  },
  "_meta": {
    "totalCount": 100,
    "pageCount": 5,
    "currentPage": 1,
    "perPage": 20
  },
  "profile": [
    {
      "id": 10,
      "name": "Admin",
      "fotoclub_id": null
    }
  ],
  "role": [
    {
      "id": 1,
      "name": "Administrador"
    }
  ],
  "fotoclub": [
    {
      "id": 5,
      "name": "Fotoclub Central"
    }
  ]
}
```

> Nota de seguridad: los campos sensibles (`password_hash`, `password_reset_token`, `access_token`, `sign_up_verif_code`, `sign_up_verif_token`, `pass_recovery_date`) nunca se incluyen en la respuesta.

#### Ejemplos de uso
```bash
# Paginación básica
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/user/get_all?page=2&per-page=10"

# Ordenado descendente por username
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/user/get_all?sort=username&sort_dir=desc"

# Búsqueda por término (username/email/dni/id)
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/user/get_all?search=lucho"

# Filtro por rol
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/user/get_all?filter[role_id]=3"

# Filtro por estado y búsqueda combinados
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/user/get_all?filter[status]=1&search=adrian&sort=email&sort_dir=asc&page=1&per-page=20"
```

### 2.2 Obtener Usuario por ID
**GET** `/users/{id}`

Obtiene los detalles de un usuario específico.

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "id": 1,
    "username": "john_doe",
    "email": "user@example.com",
    "role": "participant",
    "status": "active",
    "created_at": "2024-01-01T00:00:00Z"
  }
}
```

### 2.3 Obtener Perfiles
**GET** `/profile`

Obtiene la lista de perfiles. El endpoint admite los filtros estándar de `filter[...]` y permite expandir el usuario asociado con `expand=user`.

#### Permisos
- Requiere token Bearer en el header `Authorization`.
- Si el usuario actual tiene `role_id == 2` (delegado), la respuesta se restringe a:
  - perfiles del mismo `fotoclub_id` que el delegado
  - perfiles cuyo usuario asociado tiene `role_id == 3`
- Otros roles reciben la lista completa de perfiles según filtros aplicados.

#### Query Parameters
- `expand` (string): `user` para incluir el objeto `user` dentro de cada perfil.
- `filter[id]=X` o `filter[profile.id]=X`: filtrar por ID de perfil.
- `filter[profile.id][in]=1,2,3`: filtrar por múltiples IDs.
- `filter[profile.id][between]=A,B`: filtrar por rango.
- `filter[profile.id][inside]=A,B`: filtrar por rango abierto.

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "items": [
    {
      "id": 58,
      "name": "Pruebas",
      "last_name": "Desarrollo",
      "fotoclub_id": 10,
      "img_url": "images/profile_58_1732245996.jpeg",
      "user": {
        "id": 68,
        "username": "testlucho",
        "email": "lucho.2012.tandil@gmail.com",
        "role_id": 1,
        "profile_id": 58,
        "status": 1
      }
    }
  ]
}
```

### 2.3 Deshabilitar/Habilitar Usuario
**POST** `/disable_user`

Recibe un JSON con `id` de usuario y `status` (`1` habilitado, `0` deshabilitado). Al deshabilitar, se invalida el `access_token` del usuario para impedir accesos posteriores.

#### Headers
```
Authorization: Bearer <token_admin>
Content-Type: application/json
```

#### Body de Request
```json
{
  "id": 123,
  "status": 0
}
```

Valores permitidos:
- `0`: Deshabilitar usuario (se borra el `access_token`)
- `1`: Habilitar usuario

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Usuario deshabilitado",
  "data": {
    "id": 123,
    "status": 0
  }
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "El campo status debe ser 0 o 1"
}
```

#### Respuesta de Error (403)
```json
{
  "success": false,
  "message": "Acceso denegado: solo administradores"
}
```

#### Respuesta de Error (404)
```json
{
  "success": false,
  "message": "Usuario no encontrado"
}
```

### 2.4 Actualizar contraseña de usuario (solo administradores)
**PUT** `/user/:id/password`

Actualiza la contraseña de un usuario existente. Este endpoint está restringido a usuarios administradores con `role_id == '1'`.

#### Headers
```
Authorization: Bearer <token_admin>
Content-Type: application/json
```

#### Body de Request
```json
{
  "password": "nueva_contraseña_segura"
}
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Contraseña actualizada correctamente"
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "Falta la contraseña nueva"
}
```

#### Respuesta de Error (403)
```json
{
  "success": false,
  "message": "Acceso denegado. Solo administradores pueden acceder a este recurso."
}
```

#### Respuesta de Error (404)
```json
{
  "success": false,
  "message": "Usuario no encontrado"
}
```

#### Notas
- Utiliza un token válido y persistente obtenido desde `/auth/login`.
- El cambio de contraseña se almacena como `password_hash` con bcrypt y es compatible con el esquema existente.

#### Respuesta de Error (503)
```json
{
  "success": false,
  "message": "Sistema en modo de solo lectura",
  "error": "READ_ONLY_MODE"
}
```

#### Ejemplos
- Deshabilitar usuario:
```bash
curl -X POST "https://gfc.prod-api.greenborn.com.ar/api/disable_user" \
  -H "Authorization: Bearer <token_admin>" \
  -H "Content-Type: application/json" \
  -d "{\"id\":123,\"status\":0}"
```
- Habilitar usuario:
```bash
curl -X POST "https://gfc.prod-api.greenborn.com.ar/api/disable_user" \
  -H "Authorization: Bearer <token_admin>" \
  -H "Content-Type: application/json" \
  -d "{\"id\":123,\"status\":1}"
```

---

## 2.5 Footer

### 2.5.1 Obtener datos del Footer
**GET** `/footer/get`

Obtiene un registro de footer por ID.

#### Headers
```
Authorization: Bearer <token_admin>
```

#### Query Parameters
- `id` (int, obligatorio): ID del registro de footer.

#### Respuesta Exitosa (200)
```json
{
  "stat": true,
  "item": {
    "id": 1,
    "email": "contacto@example.com",
    "facebook": "https://facebook.com/gfc",
    "instagram": "https://instagram.com/gfc",
    "youtube": "https://youtube.com/gfc"
  }
}
```

#### Respuesta de Error (400)
```json
{
  "stat": false,
  "text": "El parámetro id es obligatorio"
}
```

#### Respuesta de Error (404)
```json
{
  "stat": false,
  "text": "Registro no encontrado"
}
```

#### Respuesta de Error (500)
```json
{
  "stat": false,
  "text": "Error al obtener el registro"
}
```

### 2.5.2 Editar datos del Footer
**PUT** `/footer/edit`

Actualiza un registro de footer existente. Requiere permisos de administrador (`adminMiddleware`).

#### Headers
```
Authorization: Bearer <token_admin>
Content-Type: application/json
```

#### Body JSON
- `id` (int, obligatorio): ID del registro a actualizar.
- `email` (string, opcional): Email de contacto.
- `facebook` (string, opcional): URL de Facebook.
- `instagram` (string, opcional): URL de Instagram.
- `youtube` (string, opcional): URL de YouTube.

#### Ejemplo Request
```json
{
  "id": 1,
  "email": "nuevo@ejemplo.com",
  "facebook": "https://facebook.com/nuevo",
  "instagram": "https://instagram.com/nuevo",
  "youtube": "https://youtube.com/nuevo"
}
```

#### Respuesta Exitosa (200)
```json
{
  "stat": true,
  "text": "Registro actualizado correctamente"
}
```

#### Respuesta de Error (400)
```json
{
  "stat": false,
  "text": "El campo id es obligatorio"
}
```

#### Respuesta de Error (200) - Registro no encontrado
```json
{
  "stat": false,
  "text": "No se encontró el registro para actualizar"
}
```

#### Respuesta de Error (500)
```json
{
  "stat": false,
  "text": "Error al actualizar el registro"
}
```

---

## 3. Concursos

### 3.1 Obtener Lista de Concursos
**GET** `/contests`

Obtiene una lista paginada de concursos.

#### Query Parameters
- `page` (int): Número de página (default: 1)
- `limit` (int): Elementos por página (default: 20, max: 100)
- `status` (string): Filtrar por estado
- `search` (string): Búsqueda por título

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "contests": [
      {
        "id": 1,
        "title": "Concurso de Fotografía 2024",
        "subtitle": "Capturando la belleza natural",
        "status": "active",
        "created_at": "2024-01-01T00:00:00Z"
      }
    ],
    "pagination": {
      "current_page": 1,
      "total_pages": 3,
      "total_items": 60,
      "items_per_page": 20
    }
  }
}
```

### 3.2 Obtener Concurso por ID
**GET** `/contests/{id}`

Obtiene los detalles completos de un concurso.

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "id": 1,
    "title": "Concurso de Fotografía 2024",
    "subtitle": "Capturando la belleza natural",
    "status": "active",
    "created_at": "2024-01-01T00:00:00Z"
  }
}
```

### 3.3 Obtener Participantes de un Concurso
**GET** `/contest/participants`

Obtiene el listado básico de participantes de un concurso específico. Solo pueden acceder usuarios autenticados con rol **admin** (`rol == "1"`) o **delegado** (`rol == "2"`). Se registra un log de operación cada vez que se consulta este endpoint.

#### Headers
```
Authorization: Bearer <token>
Content-Type: application/json
```

#### Query Parameters
- `id` (int, requerido): ID del concurso

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "contest": {
    "id": 1,
    "name": "Concurso de Fotografía 2024",
    "description": "Capturando la belleza natural",
    "start_date": "2024-01-01",
    "end_date": "2024-12-31",
    "sub_title": "Edición 2024"
  },
  "participants": [
    {
      "name": "Juan",
      "last_name": "Pérez",
      "dni": "12345678",
      "email": "juan.perez@email.com",
      "category_name": "Aficionado"
    }
  ],
  "total_participants": 150,
  "message": "Se encontraron 150 participantes en el concurso \"Concurso de Fotografía 2024\""
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "ID de concurso inválido"
}
```

#### Respuesta de Error (401)
```json
{
  "success": false,
  "message": "No autenticado"
}
```

#### Respuesta de Error (403)
```json
{
  "success": false,
  "message": "No tiene permisos para acceder a este recurso"
}
```

#### Respuesta de Error (404)
```json
{
  "success": false,
  "message": "Concurso no encontrado"
}
```

#### Respuesta de Error (500)
```json
{
  "success": false,
  "message": "Error interno del servidor al obtener participantes"
}
```

#### Características del Endpoint
- **Autenticación**: Requerida (Bearer Token)
- **Permisos**: Solo admin (`rol == "1"`) o delegado (`rol == "2"`)
- **Validación**: ID de concurso válido
- **Logging**: Se registra la consulta en la tabla de logs de operaciones
- **Rate Limiting**: Según configuración global

---

### 3.4 Obtener Fotos Comprimidas de un Concurso
**GET** `/contest/compressed-photos`

Obtiene el ZIP con todas las fotografías de un concurso, organizadas en un árbol `Categoria/Seccion`. Las fotos originales nunca se modifican: se copian a un directorio temporal dentro de `IMG_REPOSITORY_PATH` (`concurso_<id>/`) que se elimina al terminar la compresión, tanto si fue exitosa como si falló.

La generación es asíncrona para poder reportar progreso:

- Si el concurso está **juzgado** y ya existe `concurso_<id>_judged.zip`, responde inmediatamente con `download_url` (sin regenerar).
- Si el concurso **no está juzgado**, elimina cualquier ZIP anterior del concurso y lo regenera siempre.
- Si el concurso está juzgado pero falta el ZIP, lo genera y elimina variantes legacy (`concurso_<id>.zip` o `concurso_<id>_<YYYYMD>.zip`).
- Si hay una generación en curso para el mismo concurso, devuelve el mismo `job_id`.

#### Nombres de archivo
- Juzgado: `concurso_<id>_judged.zip` (sin fecha).
- No juzgado y cerrado: `concurso_<id>.zip`.
- No juzgado y abierto: `concurso_<id>_<YYYYMD>.zip`.

#### Estructura según estado del concurso
- **Juzgado (`judged = true`)**:
  - `TRADICIONAL`: `Categoria/Seccion/<premio>/archivo.<ext>`.
  - `ORDEN_MERITO`: `Categoria/Seccion/<posicion>/archivo.<ext>`.
  - Las imágenes sin premio o sin posición quedan sueltas en `Categoria/Seccion/`.
  - Cada archivo se renombra como:
    ```
    [posicion_o_premio]_[facultad]_[nombre_autor]_[nombre_obra].<ext>
    ```
    - `posicion_o_premio`: `contest_result.position` en `ORDEN_MERITO`; `metric.prize` en `TRADICIONAL`.
    - `facultad`: `contest_authorized_participant.faculty` según DNI normalizado; si no existe, se usa el fotoclub/institución del autor.
    - Si dos fotos generan el mismo nombre, se agrega `image.code` al final.
- **No juzgado (`judged = false`)**:
  - `TRADICIONAL`: `Categoria/Seccion/` con carpetas vacías de premios obtenidas de `metric_abm` y las fotos nombradas por `image.code`.
  - `ORDEN_MERITO`: `Categoria/Seccion/` con carpetas numeradas `1..N` (vacías) y las fotos en la raíz de la sección nombradas por `image.code`.

#### Headers
```
Authorization: Bearer <token>
```

#### Query Parameters
- `id` (int, requerido): ID del concurso

#### Respuesta Exitosa (200) - ZIP juzgado ya existente
```json
{
  "success": true,
  "status": "done",
  "contest_id": 1,
  "is_judged": true,
  "cached": true,
  "download_url": "https://assets.prod-gfc.greenborn.com.ar/concurso_1_judged.zip",
  "message": "El archivo comprimido del concurso juzgado ya existe."
}
```

#### Respuesta Exitosa (202) - Generación iniciada
```json
{
  "success": true,
  "status": "processing",
  "contest_id": 1,
  "is_judged": false,
  "job_id": "0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b",
  "filename": "concurso_1_20261022.zip",
  "message": "Generando archivo comprimido"
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "ID de concurso inválido o faltante. Use ?id=<contest_id>"
}
```

#### Respuesta de Error (404)
```json
{
  "success": false,
  "message": "Concurso no encontrado"
}
```

#### Respuesta de Error (500)
```json
{
  "success": false,
  "message": "Error interno del servidor al obtener fotos asociadas al concurso",
  "error": "Detalles del error"
}
```

#### Características del Endpoint
- **Autenticación**: Requerida (Bearer Token)
- **Permisos**: Cualquier usuario autenticado.
- **Caché**: Solo los concursos juzgados reutilizan el ZIP existente.
- **Invalidación**: Al finalizar un juzgamiento o cargar resultados (`POST /results/judging`) se elimina `concurso_<id>_judged.zip` para que se regenere con los premios/posiciones actualizados.
- **Limpieza**: El directorio temporal `concurso_<id>/` se elimina al finalizar; el ZIP parcial también se elimina si ocurre un error.
- **Compresión**: Nivel 9 de `archiver`.

### 3.4.1 Progreso de generación
**GET** `/contest/compressed-photos/progress`

Consulta el estado de un trabajo iniciado por `GET /contest/compressed-photos`.

#### Headers
```
Authorization: Bearer <token>
```

#### Query Parameters
- `job_id` (string, requerido): Identificador devuelto al iniciar la generación.

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "job_id": "0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b",
  "contest_id": 1,
  "status": "running",
  "phase": "copying",
  "percent": 45,
  "processed": 120,
  "total": 300,
  "message": "Copiando imágenes (120/300)",
  "download_url": null,
  "error": null
}
```

- `phase`: `preparing`, `copying`, `compressing`, `done` o `error`.
- `status`: `running`, `done` o `error`.
- Al finalizar correctamente incluye `download_url`.

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "Job ID inválido o faltante. Use ?job_id=<job_id>"
}
```

#### Respuesta de Error (404)
```json
{
  "success": false,
  "message": "Generación no encontrada o expirada"
}
```

### 3.5 Descarga de Fotos Premiadas del Año
**GET** `/contest/compiled-winners`

Genera y descarga un archivo ZIP con las fotografías premiadas del año especificado. Recorre todos los concursos del año, tomando únicamente aquellos con `judged == true` y `organization_type == "INTERNO"`, y copia las imágenes ganadoras según filtros de premios y categorías.

#### Headers
```
Authorization: Bearer <token>
```

#### Query Parameters
- `year` (int, opcional): Año objetivo. Si no se especifica, se toma el año en curso.
- `premios` (string, opcional): Lista separada por comas. Por defecto: `"1er PREMIO","2do PREMIO","3er PREMIO","MENCION ESPECIAL"`.
- `categorias` (string, opcional): Lista separada por comas. Por defecto: `"Estímulo","Primera"`.

#### Comportamiento
- Selecciona concursos cuyo `end_date` esté entre `1 de enero (00:00)` y `31 de diciembre (23:59)` del año indicado.
- Filtra `contest` por `judged = true` y `organization_type = 'INTERNO'`.
- Crea un directorio temporal bajo `IMG_REPOSITORY_PATH` llamado `compilado_premiadas`.
  - Si existe, se elimina y se vuelve a crear.
- Estructura de carpetas dentro de `compilado_premiadas`:
  - Directorios raíz adicionales: `eleccion_jurado/`, `eleccion_publico/`
  - `{categoria}/` (minúsculas)
    - `{seccion}/` (minúsculas)
      - Directorio adicional: `eleccion_jurado/`
      - `{premio}/` (minúsculas)
        - archivos nombrados por `image.code` con su extensión original
- Las rutas de origen se construyen con `IMG_REPOSITORY_PATH + image.url` y se copian al repositorio local.
- Se genera el ZIP `compilado_premiadas_<year>.zip` en `IMG_REPOSITORY_PATH` y se expone por `IMG_BASE_PATH`.

#### Origen de Datos
- `contest` (title, end_date, judged, organization_type)
- `contest_result` (contest_id, image_id, section_id, metric_id)
- `metric` (prize, score) para identificar premios
- `image` (title, url, profile_id)
- `profile` (name, last_name)
- `profile_contest` → `category` (name) para ubicar por categoría
- `section` (name) para ubicar por sección

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "year": 2025,
  "download_url": "https://assets.prod-gfc.greenborn.com.ar/compilado_premiadas_2025.zip"
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "Parámetros inválidos"
}
```

#### Respuesta de Error (500)
```json
{
  "success": false,
  "message": "Error interno al compilar premiadas del año",
  "error": "Detalles del error"
}
```

#### Notas Técnicas
- `IMG_REPOSITORY_PATH` se define en `.env` (por ejemplo: `/var/www/GFC-PUBLIC-ASSETS`).
- `IMG_BASE_PATH` se usa para construir el `download_url` público.
- Normalización:
  - Premios y categorías se comparan por su texto; se recomienda admitir equivalencias y normalizar a valores de `metric.prize`.
  - Títulos de concursos sanitizados: reemplazo de espacios por `_`, filtrado no alfanumérico, minúsculas.

#### Seguridad
- Permisos: Solo administrador (`role_id == '1'`).

### 3.6 Eliminar Concurso
**DELETE** `/contest/{id}`

Elimina un concurso y todas sus relaciones asociadas (categorías, secciones, registros). Solo accesible para usuarios con rol de administrador.

#### Headers
```
Authorization: Bearer <token>
```

#### Path Parameters
- `id` (int, requerido): ID del concurso a eliminar

#### Restricciones
- **Solo administradores**: El usuario debe tener `role_id = 1`
- **Sin inscripciones**: No se puede eliminar si existen registros en `profile_contest` asociados al concurso
- **Sin fotografías**: No se puede eliminar si existen registros en `contest_result` asociados al concurso

#### Comportamiento
Todas las operaciones se ejecutan dentro de una **transacción**. Si alguna falla, se realiza rollback automático.

**Orden de eliminación:**
1. `contest_category` - Relaciones con categorías
2. `contest_section` - Relaciones con secciones  
3. `contests_records` - Registros del concurso
4. `contest` - El concurso principal

Se registra un log de operación con los detalles de la eliminación.

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Concurso \"Nombre del Concurso\" eliminado correctamente",
  "details": {
    "contest_id": 1,
    "contest_name": "Nombre del Concurso",
    "deleted_relations": {
      "contest_category": 3,
      "contest_section": 2,
      "contests_records": 1
    }
  }
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "ID de concurso inválido"
}
```

#### Respuesta de Error (403)
```json
{
  "success": false,
  "message": "Acceso denegado. Solo administradores pueden acceder a este recurso."
}
```

#### Respuesta de Error (404)
```json
{
  "success": false,
  "message": "Concurso no encontrado"
}
```

#### Respuesta de Error (409) - Inscripciones existentes
```json
{
  "success": false,
  "message": "No se puede eliminar el concurso porque tiene 5 inscripción(es) asociada(s)",
  "details": {
    "profile_contest_count": 5
  }
}
```

#### Respuesta de Error (409) - Fotografías existentes
```json
{
  "success": false,
  "message": "No se puede eliminar el concurso porque tiene 10 fotografía(s) asociada(s)",
  "details": {
    "contest_result_count": 10
  }
}
```

#### Respuesta de Error (500)
```json
{
  "success": false,
  "message": "Error interno del servidor al eliminar el concurso",
  "error": "Detalles del error"
}
```

#### Ejemplo de Uso
```bash
curl -X DELETE "https://gfc.prod-api.greenborn.com.ar/api/contest/1" \
  -H "Authorization: Bearer <token>"
```

#### Seguridad
- Permisos: Solo administrador (`role_id == '1'`)
- Transaccional: Garantiza integridad de datos

---

## 4. Logs de Operaciones

### 4.1 Obtener Logs
**GET** `/logs`

Obtiene una lista paginada de logs de operaciones.

#### Query Parameters
- `user_id` (int): Filtrar por usuario
- `operation_type` (string): Filtrar por tipo de operación
- `status` (string): Filtrar por estado
- `page` (int): Número de página
- `limit` (int): Elementos por página

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "logs": [
      {
        "id": 1,
        "user_id": 1,
        "operation_type": "login",
        "status": "success",
        "created_at": "2024-01-01T00:00:00Z"
      }
    ],
    "pagination": {
      "current_page": 1,
      "total_pages": 2,
      "total_items": 40,
      "items_per_page": 20
    }
  }
}
```

### 4.2 Crear Log
**POST** `/logs`

Registra una nueva operación en el sistema.

#### Parámetros
```json
{
  "user_id": 1,
  "operation_type": "login",
  "operation_description": "Usuario inició sesión",
  "status": "success"
}
```

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (201)
```json
{
  "success": true,
  "data": {
    "id": 2,
    "user_id": 1,
    "operation_type": "login",
    "status": "success",
    "created_at": "2024-01-01T00:00:00Z"
  },
  "message": "Log registrado exitosamente"
}
```

---

## 5. WebSockets

### 5.1 Conexión WebSocket
**URL**: `wss://api.gfc-back.com/node/ws`

#### Autenticación
Enviar el token JWT en el handshake:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

### 5.2 Eventos Principales
- `user:join` - Usuario se conecta
- `user:leave` - Usuario se desconecta
- `contest:update` - Actualización de concurso
- `result:new` - Nueva fotografía enviada
- `result:evaluated` - Fotografía evaluada
- `notification:new` - Nueva notificación

#### Ejemplo de Mensaje de Entrada
```json
{
  "event": "contest:join",
  "data": {
    "contestId": 1,
    "userId": 1
  }
}
```

#### Ejemplo de Mensaje de Salida
```json
{
  "event": "contest:update",
  "data": {
    "contestId": 1,
    "participants": 150,
    "photos": 450
  },
  "timestamp": "2024-01-15T10:30:00Z"
}
```

---

## 6. Métricas y Estadísticas

### 6.1 Obtener Métricas Generales
**GET** `/metrics/overview`

Obtiene métricas generales del sistema.

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "total_users": 200,
    "total_contests": 10,
    "active_websocket_connections": 50,
    "average_response_time_ms": 120
  }
}
```

---

## 7. Imágenes

### 7.1 Buscar Imágenes
**GET** `/images/search`

Busca fotografías por código o título, con soporte de filtros de concurso, paginación y orden. Requiere autenticación (`Authorization: Bearer <token>`).

#### Query Parameters

##### Búsqueda por texto
| Parámetro | Tipo | Descripción |
|-----------|------|-------------|
| `q` | string | Término de búsqueda (retrocompatibilidad). Busca solo `image.code` y `image.title`. |
| `search` | string | Término de búsqueda multicampo: `image.title`, `image.code`, `metric.prize`, autor (`profile.name + last_name`), `section.name`, `fotoclub.name`. |

> Si vienen ambos, `search` tiene prioridad. Se debe pasar al menos `q`, `search` o un filtro, de lo contrario responde `400`.

##### Filtros
| Parámetro | Tipo | Descripción |
|-----------|------|-------------|
| `filter[contest_id]` | number | Opcional. Filtra por concurso (`contest_result.contest_id`). |
| `filter[profile_id]` | number | Opcional. Filtra por autor (`image.profile_id`). |
| `filter[section_id]` | number \| array | Opcional. Uno o varios IDs de sección. |
| `filter[category_id]` | number \| array | Opcional. Uno o varios IDs de categoría (vía `profile_contest`). |
| `filter[prize]` | string \| array | Opcional. Uno o varios premios (ej. `Oro`, `Plata`). |
| `filter[author]` | string | Opcional. Búsqueda parcial por nombre completo del autor. |
| `filter[code]` | string | Opcional. Búsqueda parcial por código de imagen. |

##### Paginación y orden
| Parámetro | Tipo | Descripción |
|-----------|------|-------------|
| `page` | number | Página actual (default `1`). |
| `per-page` | number | Resultados por página (default `10`). |
| `sort` | string | Campo de orden: `title`, `code`, `author`. Default: `code`. |
| `sort_dir` | string | Dirección: `asc` (default) o `desc`. |

> **Nota:** `sort=author` requiere que el filtro/búsqueda dispare el join a `profile`.

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Búsqueda realizada correctamente",
  "data": [
    {
      "id": 10047,
      "code": "3336_2025_38_Color_10047",
      "title": "A LA DERECHA",
      "profile_id": 88,
      "url": "https://gfc.prod-api.greenborn.com.ar/images/2025/Primera/Color/3336_2025_38_Color_10047.jpg",
      "author": "Juan Pérez",
      "section": "Color",
      "contest": {
        "id": 5,
        "name": "Concurso Nacional 2025",
        "subtitle": "Primera Edición"
      },
      "category": {
        "id": 2,
        "name": "Color"
      }
    }
  ],
  "total": 1,
  "totalCount": 87,
  "searchTerm": "3336_2025_38_Color_10047",
  "_meta": {
    "totalCount": 87,
    "pageCount": 9,
    "currentPage": 1,
    "perPage": 10
  },
  "_links": {
    "self": { "href": "..." },
    "first": { "href": "..." },
    "last": { "href": "..." }
  }
}
```

##### Campos de `data`
- `id`, `code`, `title`, `profile_id`, `url` (con `IMG_BASE_PATH` antepuesto)
- `author` (nombre completo; fallback `"Autor no disponible"`)
- `section` (fallback `"Sin sección asignada"`)
- `contest` (objeto `{id, name, subtitle}` o `null`)
- `category` (objeto `{id, name}` o `null`)
- Cuando el concurso **no** está juzgado (`judged` false), se omiten `width`, `height`, `mime_type`, `image_metadata`.

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "Se requiere al menos un término de búsqueda (\"q\" o \"search\") o un filtro",
  "data": []
}
```

#### Códigos de Error
| Código | Condición |
|--------|-----------|
| `400` | Sin término de búsqueda ni filtros. |
| `401` | No autenticado. |
| `500` | Error interno del servidor (`success: false`, `data: []`). |

#### Ejemplos
```bash
# Búsqueda multicampo
GET /api/images/search?search=paisaje&per-page=20&sort=title

# Filtro por concurso + premio + paginación
GET /api/images/search?filter[contest_id]=58&filter[prize]=Oro&page=2&per-page=15

# Filtro múltiple (secciones)
GET /api/images/search?filter[contest_id]=58&filter[section_id]=1&filter[section_id]=3

# Retrocompatible (solo q)
GET /api/images/search?q=3336_2025_38_Color_10047
```

### 7.2 Obtener Todas las Imágenes
**GET** `/images/all`

Obtiene todas las imágenes disponibles. Endpoint público que no requiere autenticación.

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Imágenes obtenidas correctamente",
  "data": [
    {
      "id": 10047,
      "code": "3336_2025_38_Color_10047",
      "title": "A LA DERECHA",
      "profile_id": 88,
      "url": "https://gfc.prod-api.greenborn.com.ar/images/2025/Primera/Color/3336_2025_38_Color_10047.jpg",
      "author_name": "Juan",
      "author_last_name": "Pérez",
      "author": "Juan Pérez",
      "section_name": "Color",
      "section": "Color",
      "contest": {
        "id": 5,
        "name": "Concurso Nacional 2025",
        "subtitle": "Primera Edición"
      }
    }
  ],
  "total": 1
}
```

#### Características de los Endpoints de Imágenes
- **Límite**: Máximo 10 resultados por consulta
- **Ordenamiento**: Alfabético por título (ascendente)
- **Búsqueda**: Coincidencia total o parcial en campos `code` y `title`
- **URLs**: URLs completas con base configurable en `IMG_BASE_PATH`
- **Autor**: Nombre completo del autor (JOIN con tabla `profile`)
- **Sección**: Nombre de la sección (JOIN con tablas `contest_result` y `section`)
- **Concurso**: Información del concurso (JOIN con tabla `contest`)
  - `contest`: Objeto con la información del concurso al que pertenece la imagen. Puede ser `null` si la imagen no está asociada a ningún concurso.
    - `id`: ID del concurso
    - `name`: Nombre del concurso
    - `subtitle`: Subtítulo del concurso

---

## 8. Resultados de Concursos

### 8.1 Cargar Resultados de Jurado
**POST** `/results/judging`

Carga los resultados de jurado de un concurso fotográfico. Este endpoint procesa una estructura JSON compleja con los resultados de evaluación y actualiza las métricas correspondientes en la base de datos.

#### Headers
```
Authorization: Bearer <token>
Content-Type: application/json
```

#### Parámetros
```json
{
  "estructura": {
    "exportacion": {
      "Concurso1": {
        "Seccion1": {
          "Premio1": {
            "__files": ["archivo1.jpg", "archivo2.jpg"]
          },
          "Premio2": {
            "__files": ["archivo3.jpg"]
          }
        }
      }
    }
  }
}
```

#### Estructura de Archivos
Los nombres de archivo deben seguir el formato: `{id_usuario}_{anio}_{id_concurso}_{seccion}_{id_imagen}.jpg`

Ejemplo: `3336_2025_38_Color_10047.jpg`

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "actualizaciones": [
    {
      "code": "3336_2025_38_Color_10047",
      "metric_id": 123,
      "nuevo_prize": "Primer Premio",
      "nuevo_score": 95
    }
  ]
}
```

#### Respuesta de Error (400)
```json
{
  "success": false,
  "message": "Estructura inválida o faltante"
}
```

#### Respuesta de Error (403)
```json
{
  "success": false,
  "message": "Acceso denegado: solo administradores"
}
```

#### Respuesta de Error (500)
```json
{
  "success": false,
  "message": "Error al procesar resultados",
  "error": "Detalles del error"
}
```

#### Características del Endpoint
- **Autenticación**: Requerida (solo rol `admin`)
- **Transaccional**: Todas las actualizaciones se realizan en una transacción
- **Validación**: Verifica que todos los premios tengan correspondencia en `metric_abm`
- **Unicidad**: Solo permite cargar resultados de un concurso por vez
- **Actualización automática**: Marca el concurso como `judged: true` al finalizar

### 8.2 Recalcular Ranking
**POST** `/results/recalcular-ranking`

Recalcula el ranking anual directamente con lógica Node.js (sin comando PHP). El controlador Node lee resultados juzgados del año en curso y actualiza las tablas `profiles_ranking_category_section` y `fotoclub_ranking` en una transacción.

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Ranking recalculado exitosamente",
  "output": {
    "stat": true,
    "message": "Ranking recalculado exitosamente",
    "perfiles_insertados": 123,
    "fotoclubs_insertados": 12
  }
}
```

#### Respuesta de Error (403)
```json
{
  "success": false,
  "message": "Acceso denegado: solo administradores"
}
```

#### Respuesta de Error (500)
```json
{
  "success": false,
  "message": "Error interno al recalcular ranking",
  "error": "Detalles del error"
}
```

#### Características del Endpoint
- **Autenticación**: Requerida (solo rol `admin`)
- **Transaccional**: Limpia e inserta rankings en una transacción
- **Selección de concursos**: `judged = true`, `organization_type = 'INTERNO'`, `end_date >= inicio de año`
- **Perfil/Categoría/Sección**: Suma `metric.score`, cuenta presentadas/premiadas, compone `prizes` como JSON con sumatoria de puntajes por premio
- **Fotoclub**: Suma agregados de sus miembros, calcula `porc_efectividad_anual`
- **Manejo de errores**: Captura errores de Node.js y devuelve detalles en `error`

### 8.3 Detalle de Ranking por Concursante
**GET** `/ranking/detalle`

Obtiene el detalle de participación y ranking de un concursante dentro de un concurso específico. Incluye datos del concurso y del perfil, categorías asignadas por inscripción, secciones en las que tiene resultados, listado de imágenes con sus métricas y el ranking total con posición calculada contra el resto de participantes del concurso.

#### Headers
```
Authorization: Bearer <token>
Content-Type: application/json
```

#### Query Parameters
- `profile_id` (int, requerido): ID del concursante (perfil)
- `contest_id` (int, opcional): ID del concurso
- `year` (int, opcional): Año a consultar si no se especifica `contest_id` (default: año actual)

#### Respuesta Exitosa (200)
```json
{
  "contest": {
    "id": 51,
    "name": "Tres elementos y Paisaje",
    "description": "...",
    "start_date": "2025-07-27 22:53:00",
    "end_date": "2025-08-17 23:58:00",
    "organization_type": "INTERNO",
    "judged": true
  },
  "profile": {
    "id": 123,
    "name": "Juan",
    "last_name": "Pérez",
    "fotoclub": { "id": 7, "name": "GFC", "photo_url": "..." },
    "img_url": "images/perfil/123.jpg"
  },
  "categories": [
    { "id": 2, "name": "Primera" }
  ],
  "sections": [
    { "id": 1, "name": "Color" },
    { "id": 2, "name": "Monocromo" }
  ],
  "results": [
    {
      "section": "Color",
      "category": "Primera",
      "images": [
        { "image_id": 10047, "metric": { "prize": "1er PREMIO", "score": 95 } },
        { "image_id": 10048, "metric": { "prize": "ACEPTADA", "score": 1 } }
      ]
    },
    {
      "section": "Monocromo",
      "category": "Primera",
      "images": [
        { "image_id": 10090, "metric": { "prize": "MENCION", "score": 5 } }
      ]
    }
  ],
  "ranking": {
    "total_score": 101,
    "position": 2
  }
}
```

#### Respuesta de Error (401)
```json
{ "success": false, "message": "No autenticado" }
```

#### Respuesta de Error (403)
```json
{ "success": false, "message": "El concursante no está inscripto en el concurso" }
```

#### Respuesta de Error (404)
```json
{ "success": false, "message": "Concurso no encontrado" }
```
```json
{ "success": false, "message": "Concursante no encontrado" }
```

#### Respuesta de Error (500)
```json
{ "success": false, "message": "Error interno", "error": "Detalles" }
```

#### Características del Endpoint
- **Autenticación**: Requerida (Bearer Token)
- **Permisos**: Usuarios autenticados
- **Validación**: Verifica inscripción del perfil en el concurso (`profile_contest`)
- **Datos incluidos**: `contest`, `profile` (con `fotoclub`), `categories`, `sections`, `results` y `ranking`
- **Cálculo de ranking**: Suma `metric.score` del concursante y calcula `position` comparando contra total de participantes del concurso

#### Ejemplos de Uso
- cURL
```
curl -H "Authorization: Bearer <token>" \
  "http://localhost:7779/api/ranking/detalle?contest_id=51&profile_id=123"
```

- Node.js (axios)
```js
const axios = require('axios');
const token = '<token>';
const url = 'http://localhost:7779/api/ranking/detalle?contest_id=51&profile_id=123';
axios.get(url, { headers: { Authorization: `Bearer ${token}` } })
  .then(res => console.log(res.data))
  .catch(err => console.error(err.response?.status, err.response?.data));
```

#### Pruebas Automatizadas
- Script de prueba disponible en `test/test_ranking_detalle.js` que:
  - Autentica y obtiene `token`
  - Descubre `contest_id` y `profile_id` válidos
  - Verifica acceso sin token (401) y con token (200)
  - Valida la estructura de respuesta (`contest`, `profile`, `categories`, `sections`, `results`, `ranking`)

#### Variante sin `contest_id` (opcional)

**GET** `/ranking/detalle?profile_id={id}&year=YYYY`

Cuando no se especifica `contest_id`, el endpoint devuelve los datos de todos los concursos del año indicado (por defecto, año actual) en los que el perfil participó o está inscripto. El filtrado se realiza por `end_date >= 1 de enero` y año de la fecha de cierre igual al `year` indicado.

#### Query Parameters
- `year` (int, opcional): Año a consultar. Default: año actual.

#### Respuesta Exitosa (200)
```json
{
  "profile": { "id": 123, "name": "Juan", "last_name": "Pérez", "fotoclub": { "id": 7, "name": "GFC" }, "img_url": "..." },
  "year": 2025,
  "items": [
    {
      "contest": { "id": 51, "name": "Concurso A", "end_date": "2025-03-20 23:59:00" },
      "categories": [ { "id": 2, "name": "Primera" } ],
      "sections": [ { "id": 1, "name": "Color" } ],
      "results": [ { "section": "Color", "category": "Primera", "images": [ { "image_id": 10047, "metric": { "prize": "1er PREMIO", "score": 95 } } ] } ],
      "ranking": { "total_score": 95, "position": 1 }
    },
    {
      "contest": { "id": 52, "name": "Concurso B", "end_date": "2025-06-15 23:59:00" },
      "categories": [],
      "sections": [],
      "results": [],
      "ranking": { "total_score": 0, "position": null }
    }
  ],
  "count": 2
}
```

#### Ejemplos de Uso
- cURL
```
curl -H "Authorization: Bearer <token>" \
  "http://localhost:7779/api/ranking/detalle?profile_id=123&year=2025"
```

- Node.js (axios)
```js
const axios = require('axios');
const token = '<token>';
axios.get('http://localhost:7779/api/ranking/detalle?profile_id=123&year=2025', { headers: { Authorization: `Bearer ${token}` } })
  .then(res => console.log(res.data.items.length))
  .catch(err => console.error(err.response?.status, err.response?.data));
```

---

## 9. Códigos de Error

### 9.1 Códigos de Estado HTTP
- `200` - OK: Operación exitosa
- `201` - Created: Recurso creado exitosamente
- `400` - Bad Request: Datos inválidos
- `401` - Unauthorized: No autenticado
- `403` - Forbidden: No autorizado
- `404` - Not Found: Recurso no encontrado
- `422` - Unprocessable Entity: Validación fallida
- `500` - Internal Server Error: Error del servidor

### 9.2 Códigos de Error Específicos
```json
{
  "VALIDATION_ERROR": "Datos de entrada inválidos",
  "INVALID_CREDENTIALS": "Credenciales incorrectas",
  "TOKEN_EXPIRED": "Token expirado",
  "INVALID_TOKEN": "Token inválido",
  "USER_NOT_FOUND": "Usuario no encontrado",
  "CONTEST_NOT_FOUND": "Concurso no encontrado",
  "PERMISSION_DENIED": "Permisos insuficientes"
}
```

---

## 10. Fotoclub

### 10.1 Obtener todos los fotoclubes
**GET** `/fotoclub/get_all`

Obtiene la lista completa de clubes fotográficos registrados en el sistema.

#### Respuesta Exitosa (200)
```json
{
  "items": [
    {
      "id": 1,
      "name": "El Portal De Tandil",
      "description": "Club de Tandil",
      "facebook": "facebook.com/portal",
      "instagram": "@portal",
      "email": "contacto@portal.com",
      "photo_url": "2025/foto_club_1234567890.jpg",
      "mostrar_en_ranking": 1,
      "organization_type": "INTERNO"
    },
    {
      "id": 2,
      "name": "Juarez Fotoclub",
      "description": "Club de Juarez",
      "facebook": "facebook.com/juarez",
      "instagram": "@juarez",
      "email": "contacto@juarez.com",
      "photo_url": "2025/foto_club_1234567891.jpg",
      "mostrar_en_ranking": 1,
      "organization_type": "INTERNO"
    }
  ]
}
```

#### Respuesta de Error (500)
```json
{
  "message": "Error al obtener registros"
}
```

#### Características del Endpoint
- **Autenticación**: No requerida (público)
- **Permisos**: No requiere permisos especiales
- **Validación**: Ninguna
- **Rate Limiting**: Según configuración global

---

### 10.2 Crear un fotoclub
**POST** `/fotoclub/create`

Crea un nuevo club fotográfico en el sistema.

#### Headers
```
Authorization: Bearer <token>
Content-Type: application/json
```

#### Body de Request (ejemplo)
```json
{
  "name": "Nuevo Fotoclub",
  "description": "Descripción del nuevo club",
  "facebook": "facebook.com/nuevofotoclub",
  "instagram": "@nuevofotoclub",
  "email": "contacto@nuevofotoclub.com",
  "image": "data:image/jpeg;base64,/9j/4AAQSkZJRg...",
  "mostrar_en_ranking": 1,
  "organization_type": "INTERNO"
}
```

#### Parámetros
- `name` (string, requerido): Nombre del fotoclub
- `description` (string, opcional): Descripción del fotoclub
- `facebook` (string, opcional): URL de Facebook
- `instagram` (string, opcional): Usuario de Instagram
- `email` (string, opcional): Email de contacto
- `image` (string, opcional): Imagen en formato base64 (data URI)
- `mostrar_en_ranking` (int, opcional): Si debe mostrarse en ranking (0/1)
- `organization_type` (string, opcional): Tipo de organización ("INTERNO"/"EXTERNO")

#### Respuesta Exitosa (201)
```json
{
  "stat": true,
  "text": "Fotoclub creado exitosamente",
  "item": {
    "id": 3,
    "name": "Nuevo Fotoclub",
    "description": "Descripción del nuevo club",
    "facebook": "facebook.com/nuevofotoclub",
    "instagram": "@nuevofotoclub",
    "email": "contacto@nuevofotoclub.com",
    "photo_url": "2025/foto_club_1234567892.jpg",
    "mostrar_en_ranking": 1,
    "organization_type": "INTERNO"
  }
}
```

#### Respuesta de Error (400)
```json
{
  "stat": false,
  "text": "El nombre es obligatorio"
}
```

#### Respuesta de Error (403)
```json
{
  "stat": false,
  "text": "Acceso denegado: solo administradores pueden crear fotoclubs"
}
```

#### Respuesta de Error (500)
```json
{
  "stat": false,
  "text": "Ocurrió un error al crear el fotoclub."
}
```

#### Características del Endpoint
- **Autenticación**: Requerida (Bearer Token)
- **Permisos**: Solo admin (`role_id == "1"`)
- **Validación**: El campo 'name' es obligatorio
- **Procesamiento de Imagen**: Si se envía una imagen en base64, se guarda en el sistema de archivos
- **Directorio de Imágenes**: `UPLOADS_BASE_PATH/{year}/foto_club_{timestamp}.{ext}`
- **Rate Limiting**: Según configuración global

---

### 10.3 Editar un fotoclub
**PUT** `/fotoclub/edit`

Edita los datos de un club fotográfico existente.

#### Headers
```
Authorization: Bearer <token>
Content-Type: application/json
```

#### Body de Request (ejemplo)
```json
{
  "id": 1,
  "name": "Nuevo Nombre",
  "description": "Descripción actualizada",
  "facebook": "facebook.com/nuevo",
  "instagram": "@nuevo",
  "email": "nuevo@club.com",
  "image": "data:image/jpeg;base64,/9j/4AAQSkZJRg..."
}
```

#### Parámetros
- `id` (int, requerido): ID del fotoclub a editar
- `name` (string, requerido): Nombre del fotoclub
- `description` (string, opcional): Descripción del fotoclub
- `facebook` (string, opcional): URL de Facebook
- `instagram` (string, opcional): Usuario de Instagram
- `email` (string, opcional): Email de contacto
- `image` (string, opcional): Nueva imagen en formato base64 (data URI)

#### Respuesta Exitosa (200)
```json
{
  "stat": true,
  "text": "Registro actualizado correctamente"
}
```

#### Respuesta de Error (400)
```json
{
  "stat": false,
  "text": "El nombre es obligatorio"
}
```

#### Respuesta de Error (403)
```json
{
  "stat": false,
  "text": "Acceso denegado: solo administradores pueden editar fotoclubs"
}
```

#### Respuesta de Error (404)
```json
{
  "stat": false,
  "text": "No se encontró el registro para actualizar"
}
```

#### Respuesta de Error (500)
```json
{
  "stat": false,
  "text": "Ocurrió un error interno, contacte con soporte."
}
```

#### Características del Endpoint
- **Autenticación**: Requerida (Bearer Token)
- **Permisos**: Solo admin (`role_id == "1"`) + writeProtection
- **Validación**: El campo 'name' es obligatorio
- **Procesamiento de Imagen**: Si se envía una nueva imagen, reemplaza la anterior
- **Logging**: Se registra el cambio con valores anteriores y nuevos
- **Rate Limiting**: Según configuración global

---

**Navegación**: [README](README.md) | [Arquitectura](arquitectura.md) | [Definición Técnica](definicion_tecnica.md) | [Volver al README Principal](../../README.md) 

---

## 11. Recuperación de Contraseña

### 11.1 Solicitar recuperación de contraseña
**POST** `/auth/recupera_pass`

Solicita el envío de un código de verificación al correo electrónico del usuario para recuperar la contraseña.

Restricciones:
- Solo usuarios activos (`status == 1`) pueden recibir email de recuperación.
- Usuarios deshabilitados: se responde `{"r": true}` pero no se envía email ni se actualiza token.

#### Headers
```
Content-Type: application/json
```

#### Body de Request (ejemplo)
```json
{
  "email": "usuario@dominio.com"
}
```

#### Respuesta Exitosa (200)
```json
{
  "r": true
}
```

#### Respuesta de Error (400)
```json
{
  "r": false,
  "error": "Falta email"
}
```

#### Respuesta de Error (500)
```json
{
  "r": false,
  "error": "Error interno del servidor"
}
```

#### Características del Endpoint
- **Autenticación**: No requerida
- **Permisos**: Público
- **Validación**: Email válido y registrado
- **Transaccional**: Sí (actualiza token y fecha en BD)
- **Rate Limiting**: Según configuración global

---

### 11.2 Confirmar código de recuperación
**POST** `/auth/recupera_pass_confirm_code`

Verifica que el código de recuperación enviado al correo sea válido y no haya expirado.

Restricciones:
- Solo usuarios activos (`status == 1`) pueden confirmar código.
- Usuarios deshabilitados: respuesta `{"r": false}`.

#### Headers
```
Content-Type: application/json
```

#### Body de Request (ejemplo)
```json
{
  "email": "usuario@dominio.com",
  "code": "ABC123"
}
```

#### Respuesta Exitosa (200)
```json
{
  "r": true
}
```

#### Respuesta de Error (400)
```json
{
  "r": false,
  "error": "Falta de credenciales"
}
```

#### Respuesta de Error (200) - Código inválido o expirado
```json
{
  "r": false
}
```

#### Respuesta de Error (500)
```json
{
  "r": false,
  "error": "Error interno del servidor"
}
```

#### Características del Endpoint
- **Autenticación**: No requerida
- **Permisos**: Público
- **Validación**: Email y código válidos, código no expirado
- **Transaccional**: No
- **Rate Limiting**: Según configuración global

---

### 11.3 Establecer nueva contraseña
**POST** `/auth/recupera_pass_new_pass`

Permite establecer una nueva contraseña usando el código de recuperación recibido por email.

Restricciones:
- Solo usuarios activos (`status == 1`) pueden establecer nueva contraseña.
- Usuarios deshabilitados: respuesta `{"r": false}` y no se actualiza la contraseña.

#### Headers
```
Content-Type: application/json
```

#### Body de Request (ejemplo)
```json
{
  "email": "usuario@dominio.com",
  "code": "ABC123",
  "pass_0": "nuevaPassword",
  "pass_1": "nuevaPassword"
}
```

#### Respuesta Exitosa (200)
```json
{
  "r": true
}
```

#### Respuesta de Error (400)
```json
{
  "r": false,
  "error": "Falta de credenciales"
}
```

#### Respuesta de Error (200) - Contraseñas no coinciden, código inválido o expirado
```json
{
  "r": false
}
```

#### Respuesta de Error (500)
```json
{
  "r": false,
  "error": "Error interno del servidor"
}
```

#### Características del Endpoint
- **Autenticación**: No requerida
- **Permisos**: Público
- **Validación**: Email, código y contraseñas válidas, código no expirado
- **Transaccional**: Sí (actualiza contraseña y limpia token)
- **Rate Limiting**: Según configuración global

---

## 12. Fotos del Año

### 12.1 Registrar Fotos del Año
**POST** `/foto-del-anio`

Registra o sobreescribe las fotos del año para una temporada específica. Si ya existen fotos registradas para la temporada, las reemplaza completamente.

#### Autenticación y Permisos
- **Requerida**: Sí (Bearer Token)
- **Roles permitidos**: Solo administradores (`role_id == '1'`)

#### Parámetros del Body
```json
{
  "temporada": 2024,
  "fotos": [
    {
      "id_foto": 1001,
      "puesto": "1er Lugar",
      "orden": 1,
      "nombre_obra": "Amanecer en los Andes",
      "nombre_autor": "Juan Pérez",
      "url_imagen": "https://example.com/amanecer-andes.jpg"
    },
    {
      "id_foto": 1002,
      "puesto": "2do Lugar", 
      "orden": 2,
      "nombre_obra": "Reflejos del Lago",
      "nombre_autor": "María González",
      "url_imagen": "https://example.com/reflejos-lago.jpg"
    }
  ]
}
```

#### Campos Requeridos por Foto
- **id_foto** (number): ID único de la fotografía
- **puesto** (string): Posición o premio obtenido
- **orden** (number): Orden de visualización 
- **nombre_obra** (string): Título de la obra fotográfica
- **nombre_autor** (string): Nombre del autor/fotógrafo
- **url_imagen** (string): URL de la imagen

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Se registraron exitosamente 2 fotos del año para la temporada 2024",
  "data": {
    "temporada": 2024,
    "cantidad_fotos": 2
  }
}
```

#### Respuestas de Error

**Error 400 - Datos faltantes**
```json
{
  "success": false,
  "message": "Se requiere temporada y un array de fotos"
}
```

**Error 400 - Campos faltantes en fotos**
```json
{
  "success": false,
  "message": "Cada foto debe tener: id_foto, puesto, orden, nombre_obra, nombre_autor y url_imagen"
}
```

**Error 403 - Sin permisos**
```json
{
  "success": false,
  "message": "Acceso denegado. Solo administradores pueden acceder a este recurso."
}
```

#### Características del Endpoint
- **Autenticación**: Bearer Token requerido
- **Permisos**: Solo administrador (`role_id == "1"`)
- **Transaccional**: Sí (elimina fotos existentes e inserta nuevas)
- **Logging**: Registra operación en log de auditoría
- **Sobreescritura**: Automática por temporada

### 12.2 Obtener Fotos del Año por Temporada
**GET** `/foto-del-anio/:temporada`

Obtiene todas las fotos del año registradas para una temporada específica, ordenadas por el campo `orden`.

#### Autenticación y Permisos
- **Requerida**: No (endpoint público)
- **Roles permitidos**: Todos (público)

#### Parámetros de URL
- **temporada** (number): Año de la temporada (ej: 2024)

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "id_foto": 1001,
      "puesto": "1er Lugar",
      "orden": 1,
      "temporada": 2024,
      "nombre_obra": "Amanecer en los Andes",
      "nombre_autor": "Juan Pérez",
      "url_imagen": "https://example.com/amanecer-andes.jpg"
    },
    {
      "id": 2,
      "id_foto": 1002,
      "puesto": "2do Lugar",
      "orden": 2,
      "temporada": 2024,
      "nombre_obra": "Reflejos del Lago",
      "nombre_autor": "María González", 
      "url_imagen": "https://example.com/reflejos-lago.jpg"
    }
  ],
  "total": 2
}
```

#### Respuesta sin datos (200)
```json
{
  "success": true,
  "data": [],
  "total": 0
}
```

#### Características del Endpoint
- **Autenticación**: No requerida (público)
- **Permisos**: Público
- **Ordenamiento**: Por campo `orden` ascendente
- **Filtrado**: Por temporada exacta

### Editar una temporada (PUT `/foto-del-anio/:temporada`)
Solo administradores y temporadas desde 2026. Body: `items` con todas las fotos de la temporada en el orden a mostrar (`{ id, eleccion_jurado, eleccion_publico }`) y `url_grabacion` opcional (vacía o `null` quita el video; ausente no lo modifica). Volver a cargar la carpeta de la temporada reemplaza estos cambios.

### Formatos de carga admitidos (POST `/foto-del-anio`)
- **Con carpetas:** `eleccion_jurado`, `eleccion_publico`, `primera/{sub_seccion,color,monocromo}/eleccion_jurado` y lo mismo para `estimulo` (8 fotos).
- **Fotos sueltas:** las 6 fotos de categoría en la raíz; la categoría y la sección se obtienen de la base de datos. Las carpetas `eleccion_jurado` y `eleccion_publico` son opcionales: si faltan, no se registran esos dos premios.

### 12.3 Obtener Todas las Fotos del Año
**GET** `/foto-del-anio`

Obtiene las fotos del año de todas las temporadas cargadas. Lo responde el router `routes/contestresult.js`, que se monta antes que `routes/foto_del_anio.js`.

#### Autenticación y Permisos  
- **Requerida**: No (endpoint público)
- **Roles permitidos**: Todos (público)

#### Respuesta Exitosa (200)

Arreglo con un elemento por temporada, de la más reciente a la más antigua. No usa el envoltorio `success`/`data`.

```json
[
  {
    "temporada": 2026,
    "items": [
      {
        "id": 9,
        "id_foto": 12030,
        "puesto": "Fotografía del Año - Elección Jurado",
        "orden": 1,
        "temporada": 2026,
        "nombre_obra": "Título de la obra",
        "nombre_autor": "Apellido Nombre",
        "url_imagen": "https://example.com/12030.jpg",
        "thumbnails": []
      },
      {
        "id": 10,
        "id_foto": 12030,
        "puesto": "Fotografía del Año - Elección Público",
        "orden": 2,
        "temporada": 2026,
        "nombre_obra": "Título de la obra",
        "nombre_autor": "Apellido Nombre",
        "url_imagen": "https://example.com/12030.jpg",
        "thumbnails": []
      }
    ],
    "url_grabacion": null
  },
  {
    "temporada": 2025,
    "items": [
      {
        "id": 1,
        "id_foto": 11001,
        "puesto": "Fotografía del Año - Elección Jurado",
        "orden": 1,
        "temporada": 2025,
        "nombre_obra": "Título de la obra",
        "nombre_autor": "Apellido Nombre",
        "url_imagen": "https://example.com/11001.jpg",
        "thumbnails": []
      },
      {
        "id": 2,
        "id_foto": 11002,
        "puesto": "Fotografía del Año - Elección Público",
        "orden": 2,
        "temporada": 2025,
        "nombre_obra": "Título de la obra",
        "nombre_autor": "Apellido Nombre",
        "url_imagen": "https://example.com/11002.jpg",
        "thumbnails": []
      }
    ],
    "url_grabacion": "https://example.com/grabacion-2025"
  }
]
```

(El ejemplo muestra solo los dos primeros puestos de cada temporada.)

- **temporada** (number): año de la temporada.
- **items** (array): registros de `foto_del_anio` de esa temporada, ordenados por `orden`, cada uno con sus miniaturas en `thumbnails`.
- **url_grabacion** (string | null): URL del registro `contests_records` de tipo `FOTO_DEL_ANIO` de esa temporada.

Una misma fotografía puede ocupar más de un puesto (en 2026, elección del jurado y del público). En ese caso se devuelve un registro por puesto, con igual `id_foto` y distinto `puesto`/`orden`.

#### Respuesta sin datos (200)
```json
[]
```

#### Respuesta de Error (500)
```json
{ "message": "Error interno" }
```

---

## 13. Preferencias de Usuario

### 13.1 Obtener todas las preferencias
**GET** `/user/preferences`

Devuelve un objeto con todas las preferencias del usuario autenticado.

#### Headers
```
Authorization: Bearer <token>
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "theme": "dark",
    "notifications_enabled": true
  }
}
```

### 13.2 Obtener una preferencia específica
**GET** `/user/preferences/:key`

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "theme": "dark"
  }
}
```

### 13.3 Guardar preferencias (crear o actualizar)
**PUT** `/user/preferences`

Crea o actualiza múltiples preferencias. Requiere que todas las claves estén definidas en `user_preferences_meta`.

#### Body
```json
{
  "theme": "dark",
  "notifications_enabled": true
}
```

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "data": {
    "theme": "dark",
    "notifications_enabled": true
  }
}
```

#### Respuesta de Error (400) — Clave no permitida
```json
{
  "success": false,
  "message": "Las siguientes claves no son propiedades permitidas",
  "invalid_keys": ["unknown_key"]
}
```

### 13.4 Eliminar una preferencia
**DELETE** `/user/preferences/:key`

#### Respuesta Exitosa (200)
```json
{
  "success": true,
  "message": "Preferencia eliminada"
}
```

Ver documentación completa en [endpoint_user_preferences.md](endpoint_user_preferences.md).

---

[Navegación: Volver al inicio](#endpoints---nodejs-api)
