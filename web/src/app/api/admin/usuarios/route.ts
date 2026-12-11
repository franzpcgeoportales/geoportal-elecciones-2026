import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import {
  exigirAdmin,
  hashClave,
  normalizarDignidades,
  registrarBitacora,
} from "@/lib/sesion";
import type { UsuarioAdmin } from "@/lib/tipos";

const HEADERS = { "Cache-Control": "private, no-store" };
const RE_USUARIO = /^[a-z0-9_.-]{3,32}$/;

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

type FilaUsuario = {
  id: number;
  usuario: string;
  nombre: string;
  dignidades: (number | string)[] | null;
  origen: "sistema" | "registro";
  activo: boolean;
  es_admin: boolean;
  sesiones_activas: number;
  bloqueado: boolean;
  creado_en: string;
  actualizado_en: string;
};

function mapearUsuario(f: FilaUsuario): UsuarioAdmin {
  return {
    id: Number(f.id),
    usuario: f.usuario,
    nombre: f.nombre,
    dignidades: (f.dignidades ?? []).map(Number).filter(Number.isInteger),
    origen: f.origen,
    activo: Boolean(f.activo),
    es_admin: Boolean(f.es_admin),
    sesiones_activas: Number(f.sesiones_activas ?? 0),
    bloqueado: Boolean(f.bloqueado),
    creado_en: f.creado_en,
    actualizado_en: f.actualizado_en,
  };
}

/** Lista todas las cuentas con sus permisos, sesiones activas y estado de bloqueo. */
export async function GET() {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  try {
    const filas = await consultar<FilaUsuario>(`
      SELECT u.id::int AS id,
             u.usuario,
             u.nombre,
             u.dignidades,
             u.origen,
             u.activo,
             u.es_admin,
             (SELECT COUNT(*)::int
                FROM public.sesiones s
               WHERE s.usuario_id = u.id
                 AND s.expira_en > now()) AS sesiones_activas,
             COALESCE((
               SELECT (li.bloqueado_hasta IS NOT NULL AND li.bloqueado_hasta > now())
                 FROM public.login_intentos li
                WHERE li.clave = 'login:' || u.usuario
             ), false) AS bloqueado,
             u.creado_en,
             u.actualizado_en
        FROM public.usuarios u
       ORDER BY u.es_admin DESC, u.origen ASC, u.usuario ASC
    `);

    return Response.json(
      { usuarios: filas.map(mapearUsuario) },
      { headers: HEADERS },
    );
  } catch (error) {
    console.error("GET /api/admin/usuarios", error);
    return Response.json(
      { error: "No se pudieron listar los usuarios." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Crea una nueva cuenta de usuario con las dignidades seleccionadas por el admin. */
export async function POST(request: NextRequest) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400, headers: HEADERS });
  }

  const usuario = texto(cuerpo.usuario).toLowerCase();
  const nombre = texto(cuerpo.nombre);
  const clave = typeof cuerpo.clave === "string" ? cuerpo.clave : "";
  const esAdmin = Boolean(cuerpo.es_admin);
  const dignidades = normalizarDignidades(cuerpo.dignidades);

  if (!RE_USUARIO.test(usuario)) {
    return Response.json(
      { error: "El usuario debe tener entre 3 y 32 caracteres válidos (a-z, 0-9, ., _, -)." },
      { status: 400, headers: HEADERS },
    );
  }
  if (nombre.length < 2 || nombre.length > 120) {
    return Response.json(
      { error: "El nombre debe tener entre 2 y 120 caracteres." },
      { status: 400, headers: HEADERS },
    );
  }
  if (clave.length < 8 || clave.length > 128) {
    return Response.json(
      { error: "La contraseña debe tener al menos 8 caracteres." },
      { status: 400, headers: HEADERS },
    );
  }
  if (!dignidades) {
    return Response.json(
      { error: "Selecciona al menos una dignidad válida (17–25)." },
      { status: 400, headers: HEADERS },
    );
  }

  try {
    const claveHash = hashClave(clave);
    const creado = await consultarUna<FilaUsuario>(
      `INSERT INTO public.usuarios
         (usuario, nombre, clave_hash, dignidades, origen, activo, es_admin)
       VALUES ($1, $2, $3, $4::smallint[], 'sistema', true, $5)
       ON CONFLICT (usuario) DO NOTHING
       RETURNING id::int AS id,
                 usuario,
                 nombre,
                 dignidades,
                 origen,
                 activo,
                 es_admin,
                 0::int AS sesiones_activas,
                 false AS bloqueado,
                 creado_en,
                 actualizado_en`,
      [usuario, nombre, claveHash, dignidades, esAdmin],
    );

    if (!creado) {
      return Response.json(
        { error: "Ya existe un usuario con ese nombre." },
        { status: 409, headers: HEADERS },
      );
    }

    await registrarBitacora(
      acceso.usuario.usuario,
      "usuario.crear",
      `@${usuario}`,
      `Dignidades: [${dignidades.join(", ")}]${esAdmin ? " · Rol admin" : ""}`,
    );

    return Response.json(
      { usuario: mapearUsuario(creado) },
      { status: 201, headers: HEADERS },
    );
  } catch (error) {
    console.error("POST /api/admin/usuarios", error);
    return Response.json(
      { error: "No se pudo crear el usuario." },
      { status: 500, headers: HEADERS },
    );
  }
}
