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

3. Cargar los datos del CNE (idempotente; `--recargar` vuelve a llenar):

   ```bash
   python scripts/cargar_datos.py
   ```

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
| `/api/estado` | Salud de la conexión y huella de los datos |
| `/api/mapa` | GeoJSON por dignidad y nivel, con el ganador de cada territorio |
| `/api/detalle` | Ficha de un territorio: primero, segundo y resto de candidatos |
| `/api/organizaciones` | Ranking de partidos o movimientos |
| `/api/candidatos` | Ranking nacional de candidatos (CPCCS) |
| `/api/validaciones` | Validaciones e impugnaciones de prefecto y alcalde (lectura pública; escritura con clave) |

## Validaciones e impugnaciones

Solo para **prefecto (17)** y **alcalde (18)**. Al abrir la ficha de una
provincia o cantón aparece el bloque *Validación del resultado*, donde se
registra el estado (validado o impugnado), la observación y el responsable.
Los territorios con una validación muestran una insignia en las listas y en
*Más votados*; el panel resume cuántas están validadas, impugnadas y sin
revisar.

- Lectura: pública a través de `/api/validaciones?dignidad=18`.
- Escritura: `POST /api/validaciones` con la cabecera `x-clave-edicion`.
- La clave se configura en la variable de servidor **`CLAVE_EDICION`**, nunca
  con prefijo `NEXT_PUBLIC_`.
- Cada territorio tiene una sola validación vigente: al guardar de nuevo se
  actualiza (no se duplica).
- La tabla `public.validaciones` no permite escritura directa a `anon` ni
  `authenticated`; el sitio escribe con la conexión del servidor.

```bash
# local: agregar a web/.env.local
CLAVE_EDICION=<clave larga y privada>
```

En Vercel, cargar `CLAVE_EDICION` como *Secret* en Production, Preview y
Development, igual que `DATABASE_URL`.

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
   CLAVE_EDICION = <clave larga para registrar validaciones>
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
