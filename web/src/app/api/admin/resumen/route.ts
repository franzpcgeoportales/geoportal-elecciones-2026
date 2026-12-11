import { consultar, consultarUna } from "@/lib/servidor";
import { exigirAdmin } from "@/lib/sesion";
import { configurado, enlaceBot, usuarioBot } from "@/lib/telegram";
import type {
  CapaEstado,
  DignidadResumenAdmin,
  EntradaBitacora,
  ResumenAdmin,
} from "@/lib/tipos";

const HEADERS = { "Cache-Control": "private, no-store" };

/** Resumen ejecutivo del geoportal para el panel de administración. */
export async function GET() {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  try {
    const [
      usuariosStats,
      sesionesRow,
      bloqueosRow,
      datosStats,
      capas,
      validacionesStats,
      telegramStats,
      dignidades,
      bitacora,
      botUsuario,
    ] = await Promise.all([
      consultarUna<{
        total: number;
        activos: number;
        inactivos: number;
        sistema: number;
        registro: number;
        admins: number;
      }>(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE activo)::int AS activos,
               COUNT(*) FILTER (WHERE NOT activo)::int AS inactivos,
               COUNT(*) FILTER (WHERE origen = 'sistema')::int AS sistema,
               COUNT(*) FILTER (WHERE origen = 'registro')::int AS registro,
               COUNT(*) FILTER (WHERE es_admin)::int AS admins
          FROM public.usuarios
      `),
      consultarUna<{ total: number }>(
        `SELECT COUNT(*)::int AS total
           FROM public.sesiones
          WHERE expira_en > now()`,
      ),
      consultarUna<{ total: number }>(
        `SELECT COUNT(*)::int AS total
           FROM public.login_intentos
          WHERE bloqueado_hasta IS NOT NULL
            AND bloqueado_hasta > now()`,
      ),
      consultarUna<{
        territorios: number;
        resultados: number;
        organizaciones: number;
        huella: string | null;
      }>(`
        SELECT (SELECT COUNT(*)::int FROM public.territorios) AS territorios,
               (SELECT COUNT(*)::int FROM public.resultados) AS resultados,
               (SELECT COUNT(*)::int FROM public.organizaciones) AS organizaciones,
               (SELECT huella FROM public.v_huella LIMIT 1) AS huella
      `),
      consultar<CapaEstado>(`
        SELECT 'provincias' AS capa,
               COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE publicado)::int AS publicados,
               COUNT(*) FILTER (WHERE NOT publicado)::int AS ocultos,
               MAX(actualizado_en) AS actualizado_en
          FROM public.provincias
        UNION ALL
        SELECT 'cantones' AS capa,
               COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE publicado)::int AS publicados,
               COUNT(*) FILTER (WHERE NOT publicado)::int AS ocultos,
               MAX(actualizado_en) AS actualizado_en
          FROM public.cantones
        UNION ALL
        SELECT 'parroquias' AS capa,
               COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE publicado)::int AS publicados,
               COUNT(*) FILTER (WHERE NOT publicado)::int AS ocultos,
               MAX(actualizado_en) AS actualizado_en
          FROM public.parroquias
      `),
      consultarUna<{
        total: number;
        validadas: number;
        impugnadas: number;
        validables: number;
      }>(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE estado = 'VALIDADO')::int AS validadas,
               COUNT(*) FILTER (WHERE estado = 'IMPUGNADO')::int AS impugnadas,
               COALESCE((SELECT SUM(territorios)::int FROM public.v_kpis WHERE cod_dignidad IN (17, 18)), 0) AS validables
          FROM public.validaciones
      `),
      consultarUna<{ activos: number; inactivos: number }>(`
        SELECT COUNT(*) FILTER (WHERE activo)::int AS activos,
               COUNT(*) FILTER (WHERE NOT activo)::int AS inactivos
          FROM public.telegram_suscriptores
      `),
      consultar<DignidadResumenAdmin>(`
        SELECT d.cod_dignidad,
               d.dignidad,
               d.nivel_mapa,
               COALESCE(k.territorios, 0)::int AS territorios,
               COALESCE(k.votos_validos, 0)::float8 AS votos_validos,
               k.participacion::float8 AS participacion,
               COALESCE(k.actas_pendientes, 0)::int AS actas_pendientes,
               COALESCE(k.actas_total, 0)::int AS actas_total,
               COALESCE(k.territorios_completos, 0)::int AS territorios_completos,
               (SELECT COUNT(*)::int
                  FROM public.usuarios u
                 WHERE u.activo
                   AND d.cod_dignidad = ANY(u.dignidades)) AS usuarios_habilitados,
               k.corte_cne
          FROM public.dignidades d
          LEFT JOIN public.v_kpis k ON k.cod_dignidad = d.cod_dignidad
         ORDER BY d.orden
      `),
      consultar<EntradaBitacora>(`
        SELECT id::int AS id, actor_usuario, accion, objetivo, detalle, creado_en
          FROM public.bitacora_admin
         ORDER BY creado_en DESC, id DESC
         LIMIT 80
      `),
      configurado() ? usuarioBot() : Promise.resolve(null),
    ]);

    const respuesta: ResumenAdmin = {
      usuarios: {
        total: usuariosStats?.total ?? 0,
        activos: usuariosStats?.activos ?? 0,
        inactivos: usuariosStats?.inactivos ?? 0,
        sistema: usuariosStats?.sistema ?? 0,
        registro: usuariosStats?.registro ?? 0,
        admins: usuariosStats?.admins ?? 0,
        sesiones_activas: sesionesRow?.total ?? 0,
        bloqueos_activos: bloqueosRow?.total ?? 0,
      },
      datos: {
        territorios: datosStats?.territorios ?? 0,
        resultados: datosStats?.resultados ?? 0,
        organizaciones: datosStats?.organizaciones ?? 0,
        huella: datosStats?.huella ?? null,
        capas,
      },
      validaciones: {
        total: validacionesStats?.total ?? 0,
        validadas: validacionesStats?.validadas ?? 0,
        impugnadas: validacionesStats?.impugnadas ?? 0,
        validables: validacionesStats?.validables ?? 0,
      },
      telegram: {
        configurado: Boolean(configurado() && botUsuario),
        usuario: botUsuario,
        enlace: botUsuario ? enlaceBot(botUsuario) : null,
        activos: telegramStats?.activos ?? 0,
        inactivos: telegramStats?.inactivos ?? 0,
      },
      dignidades,
      bitacora,
    };

    return Response.json(respuesta, { headers: HEADERS });
  } catch (error) {
    console.error("GET /api/admin/resumen", error);
    return Response.json(
      { error: "No se pudo cargar el resumen administrativo." },
      { status: 500, headers: HEADERS },
    );
  }
}
