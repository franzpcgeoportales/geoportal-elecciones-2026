import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import { exigirAdmin, registrarBitacora } from "@/lib/sesion";
import type { ValidacionAdmin } from "@/lib/tipos";

const HEADERS = { "Cache-Control": "private, no-store" };

/** Lista todas las validaciones e impugnaciones registradas en prefecto (17) y alcalde (18). */
export async function GET() {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  try {
    const filas = await consultar<ValidacionAdmin>(`
      SELECT v.cod_dignidad,
             d.dignidad,
             v.territorio_id,
             t.territorio,
             t.provincia,
             t.canton,
             t.candidato_1,
             t.organizacion_1,
             v.estado,
             v.observacion,
             v.responsable,
             v.creado_en,
             v.actualizado_en
        FROM public.validaciones v
        JOIN public.territorios t
          ON t.cod_dignidad = v.cod_dignidad
         AND t.territorio_id = v.territorio_id
        JOIN public.dignidades d
          ON d.cod_dignidad = v.cod_dignidad
       ORDER BY v.actualizado_en DESC
    `);

    return Response.json({ validaciones: filas }, { headers: HEADERS });
  } catch (error) {
    console.error("GET /api/admin/validaciones", error);
    return Response.json(
      { error: "No se pudieron listar las validaciones." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Elimina una validación o impugnación (por ejemplo registros de prueba o erróneos). */
export async function DELETE(request: NextRequest) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  let cod = Number(request.nextUrl.searchParams.get("dignidad"));
  let territorioId = (request.nextUrl.searchParams.get("territorioId") ?? "").trim();

  if (!cod || !territorioId) {
    const cuerpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    cod = Number(cuerpo.dignidad);
    territorioId = typeof cuerpo.territorioId === "string" ? cuerpo.territorioId.trim() : "";
  }

  if ((cod !== 17 && cod !== 18) || !territorioId) {
    return Response.json(
      { error: "Indica dignidad (17 o 18) y territorioId." },
      { status: 400, headers: HEADERS },
    );
  }

  try {
    const eliminada = await consultarUna<{
      territorio_id: string;
      estado: string;
      responsable: string;
    }>(
      `DELETE FROM public.validaciones
        WHERE cod_dignidad = $1 AND territorio_id = $2
      RETURNING territorio_id, estado, responsable`,
      [cod, territorioId],
    );

    if (!eliminada) {
      return Response.json(
        { error: "Validación no encontrada." },
        { status: 404, headers: HEADERS },
      );
    }

    await registrarBitacora(
      acceso.usuario.usuario,
      "validacion.eliminar",
      `${territorioId} (dig. ${cod})`,
      `Era ${eliminada.estado} · Resp.: ${eliminada.responsable}`,
    );

    return Response.json({ ok: true }, { headers: HEADERS });
  } catch (error) {
    console.error("DELETE /api/admin/validaciones", error);
    return Response.json(
      { error: "No se pudo eliminar la validación." },
      { status: 500, headers: HEADERS },
    );
  }
}
