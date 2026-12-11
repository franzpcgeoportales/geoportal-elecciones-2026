import type { NextRequest } from "next/server";
import { consultar } from "@/lib/servidor";
import { exigirDignidad } from "@/lib/sesion";
import type { Organizacion } from "@/lib/tipos";

export async function GET(request: NextRequest) {
  const cod = Number(request.nextUrl.searchParams.get("dignidad") ?? 18);
  const acceso = await exigirDignidad(cod);
  if ("respuesta" in acceso) return acceso.respuesta;

  const filas = await consultar<Organizacion>(
    `SELECT organizacion,
            color,
            votos,
            territorios_primero,
            territorios_top3,
            territorios_presente,
            pct::float8 AS pct
       FROM public.v_organizaciones
      WHERE cod_dignidad = $1
      ORDER BY votos DESC`,
    [cod],
  );

  return Response.json(
    { organizaciones: filas },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
