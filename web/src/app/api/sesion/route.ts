import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import {
  cerrarSesionActual,
  crearSesion,
  estaBloqueado,
  limpiarIntentos,
  obtenerUsuarioSesion,
  registrarIntento,
  verificarClave,
  verificarClaveFicticia,
} from "@/lib/sesion";

const HEADERS = { "Cache-Control": "private, no-store" };

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

/** Devuelve el usuario autenticado actual (o null si no hay sesión). */
export async function GET() {
  try {
    const usuario = await obtenerUsuarioSesion();
    return Response.json({ usuario }, { headers: HEADERS });
  } catch (error) {
    console.error("GET /api/sesion", error);
    return Response.json(
      { error: "No se pudo consultar la sesión." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Inicia sesión con usuario y contraseña, creando cookie httpOnly. */
export async function POST(request: NextRequest) {
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400, headers: HEADERS });
  }

  const usuario = texto(cuerpo.usuario).toLowerCase();
  const clave = typeof cuerpo.clave === "string" ? cuerpo.clave : "";

  if (!usuario || !clave || usuario.length > 40 || clave.length > 128) {
    return Response.json(
      { error: "Ingresa tu usuario y contraseña." },
      { status: 400, headers: HEADERS },
    );
  }

  const claveIntento = `login:${usuario}`;

  try {
    if (await estaBloqueado(claveIntento)) {
      return Response.json(
        { error: "Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo." },
        { status: 429, headers: HEADERS },
      );
    }

    const fila = await consultarUna<{
      id: number;
      usuario: string;
      nombre: string;
      clave_hash: string;
      dignidades: (number | string)[] | null;
      origen: "sistema" | "registro";
      activo: boolean;
      es_admin: boolean;
    }>(
      `SELECT id, usuario, nombre, clave_hash, dignidades, origen, activo, es_admin
         FROM public.usuarios
        WHERE usuario = $1`,
      [usuario],
    );

    if (!fila) {
      verificarClaveFicticia(clave);
      await registrarIntento(claveIntento, 5);
      return Response.json(
        { error: "Usuario o contraseña incorrectos." },
        { status: 401, headers: HEADERS },
      );
    }

    const valida = verificarClave(clave, fila.clave_hash);
    if (!valida || !fila.activo) {
      await registrarIntento(claveIntento, 5);
      return Response.json(
        { error: "Usuario o contraseña incorrectos." },
        { status: 401, headers: HEADERS },
      );
    }

    await limpiarIntentos(claveIntento);
    await consultar("DELETE FROM public.sesiones WHERE expira_en <= now()").catch(
      () => undefined,
    );
    await crearSesion(fila.id);

    return Response.json(
      {
        usuario: {
          usuario: fila.usuario,
          nombre: fila.nombre,
          dignidades: (fila.dignidades ?? []).map(Number).filter(Number.isInteger),
          origen: fila.origen,
          es_admin: Boolean(fila.es_admin),
        },
      },
      { headers: HEADERS },
    );
  } catch (error) {
    console.error("POST /api/sesion", error);
    return Response.json(
      { error: "No se pudo iniciar sesión." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Cierra la sesión actual. */
export async function DELETE() {
  try {
    await cerrarSesionActual();
    return Response.json({ ok: true }, { headers: HEADERS });
  } catch (error) {
    console.error("DELETE /api/sesion", error);
    return Response.json(
      { error: "No se pudo cerrar sesión." },
      { status: 500, headers: HEADERS },
    );
  }
}
