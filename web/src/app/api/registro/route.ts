import type { NextRequest } from "next/server";
import { consultarUna } from "@/lib/servidor";
import {
  crearSesion,
  estaBloqueado,
  hashClave,
  registrarIntento,
} from "@/lib/sesion";

const HEADERS = { "Cache-Control": "private, no-store" };
const RE_USUARIO = /^[a-z0-9_.-]{3,32}$/;

function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

function ipCliente(request: NextRequest): string {
  const reenviada = request.headers.get("x-forwarded-for");
  if (reenviada) {
    const primera = reenviada.split(",")[0]?.trim();
    if (primera) return primera.slice(0, 64);
  }
  const real = request.headers.get("x-real-ip")?.trim();
  return real ? real.slice(0, 64) : "local";
}

/**
 * Registro público de nuevos usuarios.
 * Por regla del servidor, toda cuenta creada aquí recibe permiso de lectura
 * únicamente sobre la dignidad de Alcalde (18).
 */
export async function POST(request: NextRequest) {
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400, headers: HEADERS });
  }

  const usuario = texto(cuerpo.usuario).toLowerCase();
  const nombre = texto(cuerpo.nombre);
  const clave = typeof cuerpo.clave === "string" ? cuerpo.clave : "";

  if (!RE_USUARIO.test(usuario)) {
    return Response.json(
      {
        error:
          "El usuario debe tener entre 3 y 32 caracteres (letras minúsculas, números, punto, guion o guion bajo).",
      },
      { status: 400, headers: HEADERS },
    );
  }

  if (nombre.length < 2 || nombre.length > 80) {
    return Response.json(
      { error: "Indica tu nombre (entre 2 y 80 caracteres)." },
      { status: 400, headers: HEADERS },
    );
  }

  if (clave.length < 8 || clave.length > 128) {
    return Response.json(
      { error: "La contraseña debe tener al menos 8 caracteres." },
      { status: 400, headers: HEADERS },
    );
  }

  const claveLimite = `reg:${ipCliente(request)}`;

  try {
    if (await estaBloqueado(claveLimite)) {
      return Response.json(
        { error: "Demasiados registros desde esta conexión. Inténtalo más tarde." },
        { status: 429, headers: HEADERS },
      );
    }

    const claveHash = hashClave(clave);

    const creado = await consultarUna<{
      id: number;
      usuario: string;
      nombre: string;
      dignidades: (number | string)[] | null;
      origen: "sistema" | "registro";
    }>(
      `INSERT INTO public.usuarios (usuario, nombre, clave_hash, dignidades, origen, activo)
       VALUES ($1, $2, $3, ARRAY[18]::smallint[], 'registro', true)
       ON CONFLICT (usuario) DO NOTHING
       RETURNING id, usuario, nombre, dignidades, origen`,
      [usuario, nombre, claveHash],
    );

    if (!creado) {
      return Response.json(
        { error: "Ese nombre de usuario ya está ocupado. Elige otro o inicia sesión." },
        { status: 409, headers: HEADERS },
      );
    }

    await registrarIntento(claveLimite, 5).catch(() => undefined);
    await crearSesion(creado.id);

    return Response.json(
      {
        usuario: {
          usuario: creado.usuario,
          nombre: creado.nombre,
          dignidades: (creado.dignidades ?? [18]).map(Number).filter(Number.isInteger),
          origen: creado.origen,
          es_admin: false,
        },
      },
      { status: 201, headers: HEADERS },
    );
  } catch (error) {
    console.error("POST /api/registro", error);
    return Response.json(
      { error: "No se pudo completar el registro." },
      { status: 500, headers: HEADERS },
    );
  }
}
