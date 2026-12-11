import { after } from "next/server";
import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import { exigirDignidad, exigirSesion } from "@/lib/sesion";
import { notificarValidacion } from "@/lib/telegram";
import type { EstadoValidacion, Validacion } from "@/lib/tipos";

const DIGNIDADES_VALIDABLES = new Set([17, 18]);
const ESTADOS = new Set<EstadoValidacion>(["VALIDADO", "IMPUGNADO"]);

const SELECT_VALIDACION = `
  SELECT v.cod_dignidad,
         v.territorio_id,
         t.territorio,
         t.provincia,
         t.canton,
         v.estado,
         v.observacion,
         v.responsable,
         v.creado_en,
         v.actualizado_en
    FROM public.validaciones v
    JOIN public.territorios t
      ON t.cod_dignidad = v.cod_dignidad
     AND t.territorio_id = v.territorio_id`;

/** Normaliza un texto recibido del formulario. */
function texto(valor: unknown): string {
  return typeof valor === "string" ? valor.trim() : "";
}

export async function GET(request: NextRequest) {
  const sesion = await exigirSesion();
  if ("respuesta" in sesion) return sesion.respuesta;

  const cod = Number(request.nextUrl.searchParams.get("dignidad"));
  const id = request.nextUrl.searchParams.get("id");

  if (!DIGNIDADES_VALIDABLES.has(cod)) {
    return Response.json(
      { error: "La validación solo aplica a prefecto (17) y alcalde (18)." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const acceso = await exigirDignidad(cod);
  if ("respuesta" in acceso) return acceso.respuesta;

  try {
    const filas = id
      ? await consultar<Validacion>(`${SELECT_VALIDACION}
           WHERE v.cod_dignidad = $1 AND v.territorio_id = $2`, [cod, id])
      : await consultar<Validacion>(`${SELECT_VALIDACION}
           WHERE v.cod_dignidad = $1
           ORDER BY t.provincia NULLS FIRST, t.canton NULLS FIRST, t.territorio`, [cod]);

    return Response.json(
      { validaciones: filas },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("GET /api/validaciones", error);
    return Response.json(
      { error: "No se pudieron leer las validaciones." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const sesion = await exigirSesion();
  if ("respuesta" in sesion) return sesion.respuesta;

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: "Cuerpo inválido." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const cod = Number(cuerpo.dignidad);
  const territorioId = texto(cuerpo.territorioId);
  const estado = texto(cuerpo.estado).toUpperCase() as EstadoValidacion;
  const observacion = texto(cuerpo.observacion);
  const responsable = texto(cuerpo.responsable);

  if (!DIGNIDADES_VALIDABLES.has(cod)) {
    return Response.json(
      { error: "La validación solo aplica a prefecto (17) y alcalde (18)." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const acceso = await exigirDignidad(cod);
  if ("respuesta" in acceso) return acceso.respuesta;
  if (!territorioId) {
    return Response.json({ error: "Falta el territorio." }, { status: 400 });
  }
  if (!ESTADOS.has(estado)) {
    return Response.json(
      { error: "El estado debe ser VALIDADO o IMPUGNADO." },
      { status: 400 },
    );
  }
  if (!responsable || responsable.length > 120) {
    return Response.json(
      { error: "Indica quién registra la validación (máximo 120 caracteres)." },
      { status: 400 },
    );
  }
  if (observacion.length > 1000) {
    return Response.json(
      { error: "La observación no puede superar 1000 caracteres." },
      { status: 400 },
    );
  }
  if (estado === "IMPUGNADO" && observacion.length < 5) {
    return Response.json(
      { error: "Para impugnar, explica el motivo en la observación." },
      { status: 400 },
    );
  }

  try {
    const territorio = await consultarUna<{ territorio: string }>(
      `SELECT territorio
         FROM public.territorios
        WHERE cod_dignidad = $1 AND territorio_id = $2`,
      [cod, territorioId],
    );
    if (!territorio) {
      return Response.json(
        { error: "El territorio no existe para esa dignidad." },
        { status: 404 },
      );
    }

    const guardada = await consultarUna<Validacion>(
      `WITH guardada AS (
         INSERT INTO public.validaciones
           (cod_dignidad, territorio_id, estado, observacion, responsable)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (cod_dignidad, territorio_id) DO UPDATE
           SET estado = EXCLUDED.estado,
               observacion = EXCLUDED.observacion,
               responsable = EXCLUDED.responsable,
               actualizado_en = now()
         RETURNING *
       )
       SELECT g.cod_dignidad,
              g.territorio_id,
              t.territorio,
              t.provincia,
              t.canton,
              g.estado,
              g.observacion,
              g.responsable,
              g.creado_en,
              g.actualizado_en
         FROM guardada g
         JOIN public.territorios t
           ON t.cod_dignidad = g.cod_dignidad
          AND t.territorio_id = g.territorio_id`,
      [cod, territorioId, estado, observacion, responsable],
    );

    // El aviso a Telegram no debe retrasar ni romper el guardado.
    if (guardada) {
      after(() =>
        notificarValidacion(guardada).catch((error) =>
          console.error("Aviso de Telegram:", error),
        ),
      );
    }

    return Response.json(
      { validacion: guardada },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("POST /api/validaciones", error);
    return Response.json(
      { error: "No se pudo guardar la validación." },
      { status: 500 },
    );
  }
}
