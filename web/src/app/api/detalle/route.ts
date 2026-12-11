import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import { exigirDignidad } from "@/lib/sesion";
import type { Candidato, Detalle, PropiedadTerritorio } from "@/lib/tipos";

export async function GET(request: NextRequest) {
  const cod = Number(request.nextUrl.searchParams.get("dignidad") ?? 18);
  const id = request.nextUrl.searchParams.get("id");

  const acceso = await exigirDignidad(cod);
  if ("respuesta" in acceso) return acceso.respuesta;

  if (!id) {
    return Response.json(
      { error: "Faltan parámetros" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const [territorio, candidatos] = await Promise.all([
    consultarUna<PropiedadTerritorio>(
      `SELECT t.territorio_id AS id,
              t.territorio    AS nombre,
              t.provincia,
              t.canton,
              d.nivel_mapa    AS nivel,
              t.candidato_1,
              t.organizacion_1,
              COALESCE(o.color, '#c3c9d2') AS color,
              t.votos_1,
              t.porc_1::float8  AS porc_1,
              t.candidato_2,
              t.organizacion_2,
              t.votos_2,
              t.porc_2::float8  AS porc_2,
              (t.votos_1 - t.votos_2) AS diferencia,
              t.n_opciones,
              t.votos_validos,
              t.sufragantes,
              t.electores,
              t.participacion::float8 AS participacion,
              t.actas_validas,
              t.actas_novedad,
              t.actas_pendientes,
              (t.actas_validas + t.actas_novedad + t.actas_pendientes) AS actas_total,
              t.corte_cne
         FROM public.territorios t
         JOIN public.dignidades d ON d.cod_dignidad = t.cod_dignidad
         LEFT JOIN public.organizaciones o ON o.nombre = t.organizacion_1
        WHERE t.cod_dignidad = $1
          AND t.territorio_id = $2`,
      [cod, id],
    ),
    consultar<Candidato>(
      `SELECT puesto,
              candidato,
              organizacion,
              listas,
              votos,
              porcentaje::float8 AS porcentaje
         FROM public.resultados
        WHERE cod_dignidad = $1
          AND territorio_id = $2
        ORDER BY puesto
        LIMIT 12`,
      [cod, id],
    ),
  ]);

  const respuesta: Detalle = { territorio, candidatos };
  return Response.json(respuesta, { headers: { "Cache-Control": "private, no-store" } });
}
