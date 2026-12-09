import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";

type Fila = {
  candidato: string;
  organizacion: string;
  votos: number;
  territorios: number;
  puesto_medio: number;
};

/**
 * Ranking nacional de candidatos (se usa en CPCCS, donde el voto es
 * individual y no por organización). Suma los votos del nivel de mapa.
 */
export async function GET(request: NextRequest) {
  const cod = Number(request.nextUrl.searchParams.get("dignidad") ?? 23);
  if (!Number.isInteger(cod)) {
    return Response.json({ error: "Dignidad no válida" }, { status: 400 });
  }

  const [candidatos, kpi] = await Promise.all([
    consultar<Fila>(
      `SELECT r.candidato,
              r.organizacion,
              SUM(r.votos)::float8                AS votos,
              COUNT(DISTINCT r.territorio_id)::int AS territorios,
              AVG(r.puesto)::float8               AS puesto_medio
         FROM public.resultados r
         JOIN public.dignidades d
           ON d.cod_dignidad = r.cod_dignidad
          AND r.nivel = d.nivel_mapa
        WHERE r.cod_dignidad = $1
        GROUP BY r.candidato, r.organizacion
        ORDER BY votos DESC
        LIMIT 30`,
      [cod],
    ),
    consultarUna<{ votos_validos: number }>(
      "SELECT votos_validos::float8 AS votos_validos FROM public.v_kpis WHERE cod_dignidad = $1",
      [cod],
    ),
  ]);

  return Response.json(
    { candidatos, votos_validos: kpi?.votos_validos ?? 0 },
    { headers: { "Cache-Control": "no-store" } },
  );
}
