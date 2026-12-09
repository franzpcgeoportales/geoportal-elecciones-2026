import type { NextRequest } from "next/server";
import { consultar } from "@/lib/servidor";
import type { Organizacion } from "@/lib/tipos";

export async function GET(request: NextRequest) {
  const cod = Number(request.nextUrl.searchParams.get("dignidad") ?? 18);
  if (!Number.isInteger(cod)) {
    return Response.json({ error: "Dignidad no válida" }, { status: 400 });
  }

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

  return Response.json({ organizaciones: filas }, { headers: { "Cache-Control": "no-store" } });
}
