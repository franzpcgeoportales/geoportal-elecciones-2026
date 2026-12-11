import "server-only";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { consultar, consultarUna } from "@/lib/servidor";
import type { UsuarioPublico } from "@/lib/tipos";

export const COOKIE_SESION = "geoportal_sesion";
export const DURACION_SESION_SEG = 60 * 60 * 24 * 7; // 7 días

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SALT_FICTICIO = Buffer.from("00112233445566778899aabbccddeeff", "hex");

const HEADERS_PRIVADOS = { "Cache-Control": "private, no-store" };
export const DIGNIDADES_VALIDAS = new Set([17, 18, 19, 20, 21, 22, 23, 24, 25]);

/** Valida y ordena una lista de códigos de dignidad (17..25). */
export function normalizarDignidades(entrada: unknown): number[] | null {
  if (!Array.isArray(entrada)) return null;
  const unicas = new Set<number>();
  for (const item of entrada) {
    const num = Number(item);
    if (!Number.isInteger(num) || !DIGNIDADES_VALIDAS.has(num)) return null;
    unicas.add(num);
  }
  if (unicas.size === 0) return null;
  return Array.from(unicas).sort((a, b) => a - b);
}

/** Genera un hash `scrypt$16384$8$1$<salt_hex>$<hash_hex>` compatible con Python. */
export function hashClave(clave: string): string {
  const salt = randomBytes(16);
  const derivado = scryptSync(clave, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${derivado.toString("hex")}`;
}

/** Verifica una contraseña contra un hash almacenado usando comparación en tiempo constante. */
export function verificarClave(clave: string, almacenado: string): boolean {
  try {
    const partes = almacenado.split("$");
    if (partes.length !== 6 || partes[0] !== "scrypt") return false;
    const N = Number(partes[1]);
    const r = Number(partes[2]);
    const p = Number(partes[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) {
      return false;
    }
    const salt = Buffer.from(partes[4], "hex");
    const esperado = Buffer.from(partes[5], "hex");
    if (salt.length === 0 || esperado.length === 0) return false;
    const derivado = scryptSync(clave, salt, esperado.length, { N, r, p });
    if (derivado.length !== esperado.length) return false;
    return timingSafeEqual(derivado, esperado);
  } catch {
    return false;
  }
}

/** Iguala el tiempo de respuesta cuando el usuario no existe. */
export function verificarClaveFicticia(clave: string): void {
  scryptSync(clave, SALT_FICTICIO, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Crea una sesión en la base y guarda el token aleatorio en una cookie httpOnly. */
export async function crearSesion(usuarioId: number): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);

  await consultar(
    `INSERT INTO public.sesiones (token_hash, usuario_id, expira_en)
     VALUES ($1, $2, now() + ($3::int * interval '1 second'))`,
    [tokenHash, usuarioId, DURACION_SESION_SEG],
  );

  const almacen = await cookies();
  almacen.set(COOKIE_SESION, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DURACION_SESION_SEG,
  });
}

/** Elimina la sesión actual en PostgreSQL y borra la cookie del navegador. */
export async function cerrarSesionActual(): Promise<void> {
  const almacen = await cookies();
  const token = almacen.get(COOKIE_SESION)?.value;
  if (token) {
    await consultar("DELETE FROM public.sesiones WHERE token_hash = $1", [
      hashToken(token),
    ]).catch((error) => console.error("Cerrar sesión:", error));
  }
  almacen.delete(COOKIE_SESION);
}

/** Lee la cookie y consulta los permisos vigentes del usuario directamente en la base. */
export async function obtenerUsuarioSesion(): Promise<UsuarioPublico | null> {
  const almacen = await cookies();
  const token = almacen.get(COOKIE_SESION)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;

  const fila = await consultarUna<{
    usuario: string;
    nombre: string;
    dignidades: (number | string)[] | null;
    origen: "sistema" | "registro";
    es_admin: boolean;
  }>(
    `SELECT u.usuario, u.nombre, u.dignidades, u.origen, u.es_admin
       FROM public.sesiones s
       JOIN public.usuarios u ON u.id = s.usuario_id
      WHERE s.token_hash = $1
        AND s.expira_en > now()
        AND u.activo`,
    [hashToken(token)],
  );

  if (!fila) return null;

  return {
    usuario: fila.usuario,
    nombre: fila.nombre,
    dignidades: (fila.dignidades ?? []).map(Number).filter(Number.isInteger),
    origen: fila.origen,
    es_admin: Boolean(fila.es_admin),
  };
}

/** Exige una sesión válida para cualquier ruta privada. */
export async function exigirSesion(): Promise<
  { usuario: UsuarioPublico } | { respuesta: Response }
> {
  const usuario = await obtenerUsuarioSesion();
  if (!usuario) {
    return {
      respuesta: Response.json(
        { error: "Debes iniciar sesión para consultar el geoportal." },
        { status: 401, headers: HEADERS_PRIVADOS },
      ),
    };
  }
  return { usuario };
}

/** Exige sesión válida de una cuenta administradora (`es_admin = true`). */
export async function exigirAdmin(): Promise<
  { usuario: UsuarioPublico } | { respuesta: Response }
> {
  const sesion = await exigirSesion();
  if ("respuesta" in sesion) return sesion;

  if (!sesion.usuario.es_admin) {
    return {
      respuesta: Response.json(
        { error: "Acceso restringido a administradores." },
        { status: 403, headers: HEADERS_PRIVADOS },
      ),
    };
  }

  return sesion;
}

/** Registra una acción administrativa en public.bitacora_admin. */
export async function registrarBitacora(
  actorUsuario: string,
  accion: string,
  objetivo: string,
  detalle = "",
): Promise<void> {
  await consultar(
    `INSERT INTO public.bitacora_admin (actor_usuario, accion, objetivo, detalle)
     VALUES ($1, $2, $3, $4)`,
    [actorUsuario.slice(0, 40), accion.slice(0, 64), objetivo.slice(0, 120), detalle.slice(0, 500)],
  ).catch((error) => console.error("Bitácora admin:", error));
}

/** Exige sesión válida y permiso explícito sobre el código de dignidad solicitado. */
export async function exigirDignidad(
  cod: number,
): Promise<{ usuario: UsuarioPublico } | { respuesta: Response }> {
  if (!Number.isInteger(cod)) {
    return {
      respuesta: Response.json(
        { error: "Dignidad no válida" },
        { status: 400, headers: HEADERS_PRIVADOS },
      ),
    };
  }

  const sesion = await exigirSesion();
  if ("respuesta" in sesion) return sesion;

  if (!sesion.usuario.dignidades.includes(cod)) {
    return {
      respuesta: Response.json(
        { error: "Tu usuario no tiene permiso para leer esta dignidad." },
        { status: 403, headers: HEADERS_PRIVADOS },
      ),
    };
  }

  return sesion;
}

/** Comprueba si una clave (login:<usuario> o reg:<ip>) está bloqueada temporalmente. */
export async function estaBloqueado(clave: string): Promise<boolean> {
  const fila = await consultarUna<{ bloqueado: boolean }>(
    `SELECT (bloqueado_hasta IS NOT NULL AND bloqueado_hasta > now()) AS bloqueado
       FROM public.login_intentos
      WHERE clave = $1`,
    [clave],
  );
  return Boolean(fila?.bloqueado);
}

/** Registra un intento en la ventana de 15 min y bloquea por 15 min al superar maxFallos. */
export async function registrarIntento(clave: string, maxFallos = 5): Promise<void> {
  await consultar(
    `INSERT INTO public.login_intentos (clave, fallos, ventana_desde, bloqueado_hasta)
     VALUES ($1, 1, now(), CASE WHEN $2 <= 1 THEN now() + interval '15 minutes' ELSE NULL END)
     ON CONFLICT (clave) DO UPDATE
       SET fallos = CASE
             WHEN public.login_intentos.ventana_desde < now() - interval '15 minutes'
             THEN 1
             ELSE public.login_intentos.fallos + 1
           END,
           ventana_desde = CASE
             WHEN public.login_intentos.ventana_desde < now() - interval '15 minutes'
             THEN now()
             ELSE public.login_intentos.ventana_desde
           END,
           bloqueado_hasta = CASE
             WHEN (
               CASE
                 WHEN public.login_intentos.ventana_desde < now() - interval '15 minutes'
                 THEN 1
                 ELSE public.login_intentos.fallos + 1
               END
             ) >= $2
             THEN now() + interval '15 minutes'
             ELSE NULL
           END`,
    [clave, maxFallos],
  );
}

export async function limpiarIntentos(clave: string): Promise<void> {
  await consultar("DELETE FROM public.login_intentos WHERE clave = $1", [clave]).catch(
    () => undefined,
  );
}
