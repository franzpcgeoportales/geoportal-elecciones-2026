import { Suspense } from "react";
import { redirect } from "next/navigation";
import PanelAdmin from "@/components/PanelAdmin";
import { consultar } from "@/lib/servidor";
import { obtenerUsuarioSesion } from "@/lib/sesion";
import type { Dignidad } from "@/lib/tipos";

async function ContenidoAdmin() {
  const usuario = await obtenerUsuarioSesion();
  if (!usuario || !usuario.es_admin) {
    redirect("/");
  }

  const dignidades = await consultar<Dignidad>(
    `SELECT cod_dignidad, dignidad, nivel_mapa, descripcion, orden
       FROM public.dignidades
      ORDER BY orden`,
  );

  return <PanelAdmin admin={usuario} catalogoDignidades={dignidades} />;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<EsqueletoAdmin />}>
      <ContenidoAdmin />
    </Suspense>
  );
}

function EsqueletoAdmin() {
  return (
    <div className="min-h-dvh bg-[#f4f6f8]">
      <header className="flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 md:px-6">
        <div className="flex items-center gap-3">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-slate-900 text-[13px] font-bold text-white">
            26
          </div>
          <div>
            <div className="text-[15px] font-semibold text-slate-900">
              Panel de Administración
            </div>
            <div className="text-[11px] text-slate-500">
              Geoportal Elecciones 2026
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl animate-pulse p-4 md:p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="mt-6 h-80 rounded-xl border border-slate-200 bg-white" />
      </main>
    </div>
  );
}
