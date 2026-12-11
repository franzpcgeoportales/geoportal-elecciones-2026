# Geoportal Elecciones 2026 — Ecuador

Dashboard interactivo de los resultados preliminares de las **elecciones
seccionales y CPCCS 2026 del Ecuador** (corte CNE del 1 de diciembre de 2026).

**Sitio publicado:** <https://geoportal-elecciones-2026.vercel.app>

Muestra un mapa coroplético por dignidad, el detalle de cada territorio, el
ranking de organizaciones políticas y los candidatos más votados.

- **Frontend:** Next.js 16 (App Router) + React 19 + Tailwind CSS 4 + Leaflet.
- **Datos:** PostgreSQL/PostGIS (Supabase). El navegador nunca se conecta a la
  base: todo pasa por rutas API del servidor.
- **Mapa base:** teselas de Esri (claro y satélite), sin clave.

## Estructura

```
db/migrations/     Esquema, vistas y ajustes de zona horaria (SQL)
scripts/           Migraciones, carga de datos y verificación de secretos
web/               Aplicación Next.js
LEEME.txt          Diccionario y cobertura del paquete de datos del CNE
```

El detalle de columnas, dignidades y cobertura está en `LEEME.txt`.

## Requisitos

- Python 3.10+ con `requirements.txt` (`scripts/requirements.txt`).
- Node.js 20+.
- Una base PostgreSQL con PostGIS (probado en Supabase, puerto *pooler* 6543).

## Puesta en marcha local

1. Crear el archivo de entorno (nunca se versiona):

   ```bash
   cp web/.env.example web/.env.local
   ```

   Completar `DATABASE_URL` con la cadena del *connection pooler* de Supabase.
   No se usan variables `NEXT_PUBLIC_`: la credencial solo vive en el servidor.

2. Aplicar el esquema:

   ```bash
   python scripts/aplicar_migraciones.py
   ```

3. Cargar los datos del CNE (idempotente; `--recargar` vuelve a llenar) y crear los 5 usuarios del sistema:

   ```bash
   python scripts/cargar_datos.py
   python scripts/crear_usuarios.py
   ```

   `crear_usuarios.py` genera las contraseñas en `CREDENCIALES_USUARIOS.md` (ignorado por Git).

4. Levantar la aplicación:

   ```bash
   cd web
   npm install
   npm run dev -- --port 3100
   ```

   Abrir <http://localhost:3100>.

## Rutas API

| Ruta | Contenido |
|---|---|
| `/api/estado` | Salud de la conexión y huella de los datos (pública) |
| `/api/sesion` | Inicio, consulta y cierre de sesión con cookie `httpOnly` |
| `/api/registro` | Registro público de cuentas (solo acceso de lectura a Alcalde `18`) |
| `/api/mapa` | GeoJSON por dignidad y nivel, protegido por permisos de usuario |
| `/api/detalle` | Ficha de un territorio: primero, segundo y resto de candidatos |
| `/api/organizaciones` | Ranking de partidos o movimientos |
| `/api/candidatos` | Ranking nacional de candidatos (CPCCS) |
| `/api/validaciones` | Validaciones e impugnaciones de prefecto y alcalde |
| `/api/telegram` | Avisos: webhook del bot (POST) y datos del enlace (GET con sesión) |
| `/api/admin/*` | Panel de administración (`/admin`, solo `es_admin = true`): resumen, usuarios, validaciones, Telegram y bitácora |

## Panel de administración (`/admin`)

Las cuentas con `es_admin = true` (por defecto `admin`) disponen de un botón **Admin** en la cabecera que abre `/admin` con cinco módulos:

- **Resumen:** KPIs de cuentas/sesiones, cobertura CNE, validaciones, Telegram y matriz de las 9 dignidades.
- **Usuarios y permisos:** crear/editar cuentas, activar o suspender, asignar las 9 dignidades con plantillas rápidas, restablecer contraseñas, desbloquear cuentas, cerrar sesiones y eliminar usuarios (con autoprotección sobre la propia cuenta).
- **Validaciones:** filtrar, editar, eliminar registros y exportar CSV.
- **Telegram:** gestionar suscriptores y enviar comunicados institucionales.
- **Capas y auditoría:** monitoreo de tablas PostGIS y bitácora persistente (`public.bitacora_admin`).

## Usuarios y permisos por dignidad

El acceso al geoportal requiere sesión (`public.usuarios` y `public.sesiones`, contraseñas con `scrypt` y cookie `httpOnly`). Cada cuenta define el arreglo de `dignidades` que puede consultar; el permiso se verifica en el servidor tanto al cargar la página como en cada ruta API.

Perfiles creados con `python scripts/crear_usuarios.py`:

- `admin`: todas las dignidades (`17–25`).
- `autoridades`: Prefecto (`17`) y Alcalde (`18`).
- `concejales`: Concejales urbanos, rurales y por circunscripción (`19–21`).
- `parroquial`: Vocales de junta parroquial rural (`22`).
- `cpccs`: CPCCS Mujeres, Hombres y Pueblos/Exterior (`23–25`).

Además, la pantalla de acceso incluye la pestaña **Registrarse**, donde cualquier persona puede crear una cuenta propia con acceso de lectura **exclusivamente a Alcalde (`18`)**.

## Validaciones e impugnaciones

Solo para **prefecto (17)** y **alcalde (18)**. Al tocar una provincia o cantón
en el mapa se abre una ventana emergente con el formulario; el mismo bloque
aparece en la ficha lateral. Se registra el estado (validado o impugnado), la
observación y el responsable. Los territorios con una validación muestran una
insignia en las listas y en *Más votados*; el panel resume cuántas están
validadas, impugnadas y sin revisar.

- Lectura: pública a través de `/api/validaciones?dignidad=18`.
- Escritura: `POST /api/validaciones`; no requiere clave ni cuenta.
- El **responsable** es obligatorio y queda visible junto con la observación.
- Al ser una escritura pública, cualquier visitante puede registrar o corregir
  una validación; el nombre del responsable queda a la vista.
- Para impugnar se exige explicar el motivo en la observación.
- Cada territorio tiene una sola validación vigente: al guardar de nuevo se
  actualiza (no se duplica).
- La tabla `public.validaciones` no permite escritura directa a `anon` ni
  `authenticated`; el sitio escribe con la conexión del servidor.

## Avisos por Telegram

Cada vez que se guarda una validación o impugnación, el servidor manda un
mensaje a los chats suscritos al bot. En la cabecera del sitio, el botón
**Avisos** abre el enlace para compartir y muestra cuántos están suscritos.

Flujo:

1. Quien quiera recibir avisos abre `https://t.me/<bot>?start=elecciones2026`.
2. Pulsa **Iniciar**. El webhook (`POST /api/telegram`) guarda su `chat_id` en
   `public.telegram_suscriptores`.
3. Desde ese momento recibe el aviso de cada validación o impugnación.

Comandos del bot: `/start` (suscribirse), `/resultados` (resultados de
prefecto por provincia), `/stop` (dejar de recibir) y `/estado` (cuántos están
suscritos).

Al pulsar **Iniciar** o `/resultados`, el bot muestra un botón por provincia.
Al elegir una se ven los tres primeros candidatos con votos y porcentaje, la
participación y el estado de las actas; los botones permiten volver a la lista
o actualizar el dato.

Variables de servidor (nunca con `NEXT_PUBLIC_`):

```
TELEGRAM_BOT_TOKEN=<token de @BotFather>
TELEGRAM_BOT_USUARIO=<usuario del bot, sin @>
TELEGRAM_WEBHOOK_SECRET=<cadena larga aleatoria>
```

Configurar el webhook y probar el envío:

```bash
python scripts/telegram_configurar.py            # apunta a producción
python scripts/telegram_configurar.py --info
python scripts/telegram_configurar.py --probar <chat_id>
```

El script lee los valores de `web/.env.local`. Telegram solo puede llamar a una
URL pública: en local el webhook no recibe mensajes, pero `--probar` sí envía.

## Desplegar en Vercel

El sitio está publicado en <https://geoportal-elecciones-2026.vercel.app>.

Para volver a desplegar por CLI desde una copia local:

```bash
cd web
npx vercel@latest deploy --prod --yes
```

Si se importa el repositorio en un proyecto nuevo de Vercel:

1. Importar este repositorio en Vercel.
2. Configurar **Root Directory** = `web/`.
3. En *Environment Variables* definir, para **Production**, **Preview** y
   **Development**:

   ```
   DATABASE_URL = <cadena del pooler de Supabase, puerto 6543>
   TELEGRAM_BOT_TOKEN = <token de @BotFather>
   TELEGRAM_BOT_USUARIO = <usuario del bot, sin @>
   TELEGRAM_WEBHOOK_SECRET = <cadena larga aleatoria>
   ```

4. Desplegar. El comando de build es el estándar (`npm run build`).

El despliegue actual se hizo por CLI desde `web/`, por eso su *Root Directory*
es `.`. Si se conecta el repositorio para publicar en cada push, hay que
cambiarlo a `web/`.

Antes del primer despliegue hay que haber aplicado las migraciones y cargado
los datos en la base. El plan gratuito de Supabase pausa el proyecto tras
7 días sin actividad; `/api/estado` puede usarse como *ping* programado.

## Verificación

```bash
python scripts/verificar_secretos.py   # archivos e historial Git
cd web && npm run build                # build de producción
```

## Fuente de los datos

Resultados preliminares publicados por el Consejo Nacional Electoral del
Ecuador: <https://elecciones.cne.gob.ec/>. Los límites territoriales son
referenciales y los colores de las organizaciones son una ayuda visual, no
colores institucionales.
