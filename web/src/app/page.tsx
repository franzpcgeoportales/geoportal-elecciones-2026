import { Suspense } from "react";
import Acceso from "@/components/Acceso";
import Geoportal from "@/components/Geoportal";
import { consultar, consultarUna } from "@/lib/servidor";
import { obtenerUsuarioSesion } from "@/lib/sesion";
import type { Dignidad, Kpi } from "@/lib/tipos";

async function Contenido() {
  const usuario = await obtenerUsuarioSesion();
  if (!usuario) {
    return <Acceso />;
  }

  const [dignidades, kpis, huella] = await Promise.all([
    consultar<Dignidad>(
      `SELECT cod_dignidad, dignidad, nivel_mapa, descripcion, orden
         FROM public.dignidades
        WHERE cod_dignidad = ANY($1::smallint[])
        ORDER BY orden`,
      [usuario.dignidades],
    ),
    consultar<Kpi>(
      `SELECT cod_dignidad,
              dignidad,
              nivel_mapa,
              territorios,
              votos_validos::float8     AS votos_validos,
              sufragantes::float8       AS sufragantes,
              electores::float8         AS electores,
              participacion::float8     AS participacion,
              actas_pendientes,
              actas_total,
              territorios_completos,
              corte_cne
         FROM public.v_kpis
        WHERE cod_dignidad = ANY($1::smallint[])
        ORDER BY cod_dignidad`,
      [usuario.dignidades],
    ),
    consultarUna<{ huella: string }>("SELECT huella FROM public.v_huella"),
  ]);

  return (
    <Geoportal
      key={usuario.usuario}
      usuario={usuario}
      dignidades={dignidades}
      kpis={kpis}
      huellaInicial={huella?.huella ?? null}
    />
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Esqueleto />}>
      <Contenido />
    </Suspense>
  );
}

function Esqueleto() {
  return (
    <div className="flex h-dvh flex-col bg-[#f4f6f8]">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 md:px-6">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-[13px] font-bold text-white">
          26
        </div>
        <div>
          <div className="text-[15px] font-semibold text-slate-900">
            Elecciones seccionales y CPCCS 2026
          </div>
          <div className="text-[11px] text-slate-500">
            Ecuador · resultados preliminares del CNE
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="order-2 w-full shrink-0 animate-pulse border-t border-slate-200 bg-white p-4 lg:order-1 lg:w-[400px] lg:border-r lg:border-t-0">
          <div className="h-9 w-full rounded-lg bg-slate-100" />
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-16 rounded-lg bg-slate-100" />
            ))}
          </div>
          <div className="mt-4 h-8 rounded-lg bg-slate-100" />
          <div className="mt-4 space-y-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-6 rounded bg-slate-100" />
            ))}
          </div>
        </aside>
        <main className="relative order-1 min-h-[46dvh] flex-1 bg-slate-200 lg:order-2 lg:min-h-0">
          <div className="absolute inset-0 grid place-items-center text-sm text-slate-500">
            Cargando el geoportal…
          </div>
        </main>
      </div>
    </div>
  );
}
