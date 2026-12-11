import type { NextRequest } from "next/server";
import { consultar } from "@/lib/servidor";
import { exigirDignidad } from "@/lib/sesion";

const NIVELES: Record<
  string,
  { tabla: string; nombre: string; geometria: string; nivel: string }
> = {
  PROVINCIA: {
    tabla: "provincias",
    nombre: "provincia",
    geometria: "ST_AsGeoJSON(g.geom, 5)",
    nivel: "PROVINCIA",
  },
  CANTON: {
    tabla: "cantones",
    nombre: "canton",
    geometria: "ST_AsGeoJSON(ST_SimplifyPreserveTopology(g.geom, 0.002), 5)",
    nivel: "CANTON",
  },
  PARROQUIA: {
    tabla: "parroquias",
    nombre: "parroquia",
    geometria: "ST_AsGeoJSON(ST_SimplifyPreserveTopology(g.geom, 0.0015), 5)",
    nivel: "PARROQUIA",
  },
};

type Fila = {
  id: string;
  nombre: string;
  provincia: string | null;
  canton: string | null;
  candidato_1: string | null;
  organizacion_1: string | null;
  color: string | null;
  votos_1: number | null;
  porc_1: number | null;
  candidato_2: string | null;
  organizacion_2: string | null;
  votos_2: number | null;
  porc_2: number | null;
  diferencia: number | null;
  n_opciones: number | null;
  votos_validos: number | null;
  sufragantes: number | null;
  electores: number | null;
  participacion: number | null;
  actas_validas: number | null;
  actas_novedad: number | null;
  actas_pendientes: number | null;
  actas_total: number | null;
  corte_cne: string | null;
  geom: string;
};

export async function GET(request: NextRequest) {
  const cod = Number(request.nextUrl.searchParams.get("dignidad") ?? 18);
  const acceso = await exigirDignidad(cod);
  if ("respuesta" in acceso) return acceso.respuesta;

  const [dignidad] = await consultar<{ nivel_mapa: string; dignidad: string }>(
    "SELECT nivel_mapa, dignidad FROM public.dignidades WHERE cod_dignidad = $1",
    [cod],
  );
  if (!dignidad) {
    return Response.json({ error: "Dignidad desconocida" }, { status: 404 });
  }

  const nivel = NIVELES[dignidad.nivel_mapa];
  if (!nivel) {
    return Response.json(
      { error: `La dignidad ${cod} no tiene nivel de mapa` },
      { status: 400 },
    );
  }

  const filas = await consultar<Fila>(
    `SELECT g.id,
            g.${nivel.nombre} AS nombre,
            g.provincia,
            ${nivel.nivel === "PARROQUIA" ? "g.canton" : "NULL::text"} AS canton,
            m.candidato_1,
            m.organizacion_1,
            COALESCE(m.color, '#c3c9d2') AS color,
            m.votos_1,
            m.porc_1::float8  AS porc_1,
            m.candidato_2,
            m.organizacion_2,
            m.votos_2,
            m.porc_2::float8  AS porc_2,
            m.diferencia,
            m.n_opciones,
            m.votos_validos,
            m.sufragantes,
            m.electores,
            m.participacion::float8 AS participacion,
            m.actas_validas,
            m.actas_novedad,
            m.actas_pendientes,
            m.actas_total,
            m.corte_cne,
            ${nivel.geometria} AS geom
       FROM public.${nivel.tabla} g
       LEFT JOIN public.v_mapa m
              ON m.territorio_id = g.id
             AND m.cod_dignidad = $1
      WHERE g.publicado
      ORDER BY g.id`,
    [cod],
  );

  const features = filas.map((f) => ({
    type: "Feature" as const,
    geometry: JSON.parse(f.geom),
    properties: {
      id: f.id,
      nombre: f.nombre,
      provincia: f.provincia,
      canton: f.canton,
      nivel: nivel.nivel,
      candidato_1: f.candidato_1,
      organizacion_1: f.organizacion_1,
      color: f.color,
      votos_1: f.votos_1,
      porc_1: f.porc_1,
      candidato_2: f.candidato_2,
      organizacion_2: f.organizacion_2,
      votos_2: f.votos_2,
      porc_2: f.porc_2,
      diferencia: f.diferencia,
      n_opciones: f.n_opciones,
      votos_validos: f.votos_validos,
      sufragantes: f.sufragantes,
      electores: f.electores,
      participacion: f.participacion,
      actas_validas: f.actas_validas,
      actas_novedad: f.actas_novedad,
      actas_pendientes: f.actas_pendientes,
      actas_total: f.actas_total,
      corte_cne: f.corte_cne,
    },
  }));

  return Response.json(
    { type: "FeatureCollection", nivel: nivel.nivel, dignidad: dignidad.dignidad, features },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
