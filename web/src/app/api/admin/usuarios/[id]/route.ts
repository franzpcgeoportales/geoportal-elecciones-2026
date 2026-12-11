import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import {
  exigirAdmin,
  hashClave,
  limpiarIntentos,
  normalizarDignidades,
  registrarBitacora,
} from "@/lib/sesion";
import type { UsuarioAdmin } from "@/lib/tipos";

const HEADERS = { "Cache-Control": "private, no-store" };

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

type Contexto = { params: Promise<{ id: string }> };

/** Actualiza permisos, datos, estado, contraseña o sesiones de un usuario. */
export async function PATCH(request: NextRequest, { params }: Contexto) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "ID de usuario no válido." }, { status: 400, headers: HEADERS });
  }

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400, headers: HEADERS });
  }

  try {
    const actual = await consultarUna<{
      id: number;
      usuario: string;
      nombre: string;
      dignidades: (number | string)[] | null;
      origen: "sistema" | "registro";
      activo: boolean;
      es_admin: boolean;
    }>(
      `SELECT id::int AS id, usuario, nombre, dignidades, origen, activo, es_admin
         FROM public.usuarios
        WHERE id = $1`,
      [id],
    );

    if (!actual) {
      return Response.json({ error: "Usuario no encontrado." }, { status: 404, headers: HEADERS });
    }

    const esPropio = actual.usuario === acceso.usuario.usuario;

    const nuevoNombre =
      cuerpo.nombre !== undefined ? texto(cuerpo.nombre) : actual.nombre;
    if (nuevoNombre.length < 2 || nuevoNombre.length > 120) {
      return Response.json(
        { error: "El nombre debe tener entre 2 y 120 caracteres." },
        { status: 400, headers: HEADERS },
      );
    }

    const nuevasDignidades =
      cuerpo.dignidades !== undefined
        ? normalizarDignidades(cuerpo.dignidades)
        : (actual.dignidades ?? []).map(Number);

    if (!nuevasDignidades) {
      return Response.json(
        { error: "Selecciona al menos una dignidad válida (17–25)." },
        { status: 400, headers: HEADERS },
      );
    }

    const nuevoActivo =
      cuerpo.activo !== undefined ? Boolean(cuerpo.activo) : Boolean(actual.activo);
    const nuevoEsAdmin =
      cuerpo.es_admin !== undefined ? Boolean(cuerpo.es_admin) : Boolean(actual.es_admin);

    if (esPropio && !nuevoActivo) {
      return Response.json(
        { error: "No puedes suspender tu propia cuenta." },
        { status: 400, headers: HEADERS },
      );
    }
    if (esPropio && !nuevoEsAdmin) {
      return Response.json(
        { error: "No puedes quitarte el rol de administrador a ti mismo." },
        { status: 400, headers: HEADERS },
      );
    }

    const nuevaClave =
      typeof cuerpo.nuevaClave === "string" && cuerpo.nuevaClave.length > 0
        ? cuerpo.nuevaClave
        : null;
    if (nuevaClave && (nuevaClave.length < 8 || nuevaClave.length > 128)) {
      return Response.json(
        { error: "La nueva contraseña debe tener entre 8 y 128 caracteres." },
        { status: 400, headers: HEADERS },
      );
    }

    const cerrarSesiones = Boolean(cuerpo.cerrarSesiones) || !nuevoActivo;
    const desbloquear = Boolean(cuerpo.desbloquear);

    const cambios: string[] = [];
    if (nuevoNombre !== actual.nombre) cambios.push(`nombre="${nuevoNombre}"`);
    const prevDig = (actual.dignidades ?? []).map(Number).sort((a, b) => a - b).join(",");
    const nextDig = nuevasDignidades.join(",");
    if (prevDig !== nextDig) cambios.push(`dignidades=[${nextDig}]`);
    if (nuevoActivo !== Boolean(actual.activo)) {
      cambios.push(nuevoActivo ? "activado" : "suspendido");
    }
    if (nuevoEsAdmin !== Boolean(actual.es_admin)) {
      cambios.push(nuevoEsAdmin ? "rol=admin" : "rol=estándar");
    }
    if (nuevaClave) cambios.push("contraseña restablecida");

    if (nuevaClave) {
      await consultar(
        `UPDATE public.usuarios
            SET nombre = $1,
                dignidades = $2::smallint[],
                activo = $3,
                es_admin = $4,
                clave_hash = $5
          WHERE id = $6`,
        [nuevoNombre, nuevasDignidades, nuevoActivo, nuevoEsAdmin, hashClave(nuevaClave), id],
      );
    } else {
      await consultar(
        `UPDATE public.usuarios
            SET nombre = $1,
                dignidades = $2::smallint[],
                activo = $3,
                es_admin = $4
          WHERE id = $5`,
        [nuevoNombre, nuevasDignidades, nuevoActivo, nuevoEsAdmin, id],
      );
    }

    if (cerrarSesiones) {
      await consultar("DELETE FROM public.sesiones WHERE usuario_id = $1", [id]);
      cambios.push("sesiones cerradas");
    }

    if (desbloquear) {
      await limpiarIntentos(`login:${actual.usuario}`);
      cambios.push("bloqueo limpiado");
    }

    const actualizado = await consultarUna<{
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
    }>(
      `SELECT u.id::int AS id,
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
        WHERE u.id = $1`,
      [id],
    );

    if (cambios.length > 0) {
      await registrarBitacora(
        acceso.usuario.usuario,
        "usuario.editar",
        `@${actual.usuario}`,
        cambios.join(" · "),
      );
    }

    const respuesta: UsuarioAdmin | null = actualizado
      ? {
          id: Number(actualizado.id),
          usuario: actualizado.usuario,
          nombre: actualizado.nombre,
          dignidades: (actualizado.dignidades ?? []).map(Number).filter(Number.isInteger),
          origen: actualizado.origen,
          activo: Boolean(actualizado.activo),
          es_admin: Boolean(actualizado.es_admin),
          sesiones_activas: Number(actualizado.sesiones_activas ?? 0),
          bloqueado: Boolean(actualizado.bloqueado),
          creado_en: actualizado.creado_en,
          actualizado_en: actualizado.actualizado_en,
        }
      : null;

    return Response.json({ usuario: respuesta }, { headers: HEADERS });
  } catch (error) {
    console.error("PATCH /api/admin/usuarios/[id]", error);
    return Response.json(
      { error: "No se pudo actualizar el usuario." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Elimina una cuenta (nunca la propia del administrador en sesión). */
export async function DELETE(_request: NextRequest, { params }: Contexto) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  const { id: idStr } = await params;
  const id = Number(idStr);
  if (!Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "ID de usuario no válido." }, { status: 400, headers: HEADERS });
  }

  try {
    const objetivo = await consultarUna<{ id: number; usuario: string; origen: string }>(
      "SELECT id::int AS id, usuario, origen FROM public.usuarios WHERE id = $1",
      [id],
    );

    if (!objetivo) {
      return Response.json({ error: "Usuario no encontrado." }, { status: 404, headers: HEADERS });
    }

    if (objetivo.usuario === acceso.usuario.usuario) {
      return Response.json(
        { error: "No puedes eliminar tu propia cuenta." },
        { status: 400, headers: HEADERS },
      );
    }

    await consultar("DELETE FROM public.usuarios WHERE id = $1", [id]);
    await limpiarIntentos(`login:${objetivo.usuario}`);

    await registrarBitacora(
      acceso.usuario.usuario,
      "usuario.eliminar",
      `@${objetivo.usuario}`,
      `Cuenta de origen ${objetivo.origen} eliminada`,
    );

    return Response.json({ ok: true }, { headers: HEADERS });
  } catch (error) {
    console.error("DELETE /api/admin/usuarios/[id]", error);
    return Response.json(
      { error: "No se pudo eliminar el usuario." },
      { status: 500, headers: HEADERS },
    );
  }
}
