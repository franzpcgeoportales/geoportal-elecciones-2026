"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FeatureCollection, Geometry } from "geojson";
import Mapa from "@/components/Mapa";
import type {
  Candidato,
  CandidatoNacional,
  Detalle,
  Dignidad,
  EstadoValidacion,
  Kpi,
  NivelMapa,
  Organizacion,
  PropiedadTerritorio,
  TelegramInfo,
  UsuarioPublico,
  Validacion,
} from "@/lib/tipos";

type Props = {
  usuario: UsuarioPublico;
  dignidades: Dignidad[];
  kpis: Kpi[];
  huellaInicial: string | null;
};

const NOMBRE_NIVEL: Record<NivelMapa, string> = {
  PROVINCIA: "provincias",
  CANTON: "cantones",
  PARROQUIA: "parroquias",
};

const nf = new Intl.NumberFormat("es-EC");

function numero(v: number | null | undefined) {
  return v == null ? "—" : nf.format(v);
}

function porcentaje(v: number | null | undefined, decimales = 1) {
  return v == null ? "—" : `${v.toFixed(decimales)}%`;
}

function fechaCorte(v: string | Date | null | undefined) {
  if (!v) return "sin fecha";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "sin fecha";
  return new Intl.DateTimeFormat("es-EC", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Guayaquil",
  }).format(d);
}

function capitalizar(texto: string) {
  return texto
    .toLowerCase()
    .replace(/^([a-záéíóúñ])/, (m) => m.toUpperCase())
    .replace(/\bcpccs\b/g, "CPCCS");
}

type Tab = "leyenda" | "ranking" | "territorios" | "mas";

export default function Geoportal({ usuario, dignidades, kpis, huellaInicial }: Props) {
  const router = useRouter();
  const codInicial = dignidades.some((d) => d.cod_dignidad === 18)
    ? 18
    : (dignidades[0]?.cod_dignidad ?? 18);
  const [cod, setCod] = useState(codInicial);
  const [saliendo, setSaliendo] = useState(false);
  const [version, setVersion] = useState(0);
  const [datos, setDatos] = useState<FeatureCollection<Geometry, Record<string, unknown>> | null>(null);
  const [orgs, setOrgs] = useState<Organizacion[]>([]);
  const [candidatos, setCandidatos] = useState<CandidatoNacional[]>([]);
  const [votosValidosNacional, setVotosValidosNacional] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("leyenda");
  const [filtro, setFiltro] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [validacionAbierta, setValidacionAbierta] = useState<string | null>(null);
  const [enfocar, setEnfocar] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [validaciones, setValidaciones] = useState<Validacion[]>([]);
  const [telegramAbierto, setTelegramAbierto] = useState(false);
  const [telegram, setTelegram] = useState<TelegramInfo | null>(null);
  const [telegramCargando, setTelegramCargando] = useState(false);
  const huella = useRef(huellaInicial);

  const dignidad = dignidades.find((d) => d.cod_dignidad === cod);
  const kpi = kpis.find((k) => k.cod_dignidad === cod);
  const modo = cod >= 23 ? "intensidad" : "partido";
  // El ranking de autoridades más votadas solo tiene sentido cuando el
  // ganador es una persona (prefecto o alcalde); en concejales y juntas el
  // primer lugar es una lista y en CPCCS se usa la pestaña Candidatos.
  const tieneMasVotados = cod === 17 || cod === 18;
  const validable = tieneMasVotados;

  // Cargar mapa y organizaciones de la dignidad elegida
  useEffect(() => {
    const control = new AbortController();
    setCargando(true);
    setError(null);
    Promise.all([
      fetch(`/api/mapa?dignidad=${cod}`, {
        signal: control.signal,
        cache: "no-store",
      }).then((r) => {
        if (r.status === 401) {
          router.refresh();
          throw new Error("Sesión expirada");
        }
        if (!r.ok) throw new Error("No se pudo cargar el mapa");
        return r.json();
      }),
      fetch(`/api/organizaciones?dignidad=${cod}`, {
        signal: control.signal,
        cache: "no-store",
      }).then((r) => (r.ok ? r.json() : { organizaciones: [] })),
      cod >= 23
        ? fetch(`/api/candidatos?dignidad=${cod}`, {
            signal: control.signal,
            cache: "no-store",
          }).then((r) => (r.ok ? r.json() : { candidatos: [], votos_validos: 0 }))
        : Promise.resolve(null),
    ])
      .then(([mapa, orgsResp, candResp]) => {
        setDatos(mapa);
        setOrgs(orgsResp.organizaciones ?? []);
        setCandidatos(candResp?.candidatos ?? []);
        setVotosValidosNacional(candResp?.votos_validos ?? 0);
      })
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!control.signal.aborted) setCargando(false);
      });
    return () => control.abort();
  }, [cod, version, router]);

  // Detalle del territorio seleccionado
  useEffect(() => {
    if (!seleccion) {
      setDetalle(null);
      return;
    }
    let vivo = true;
    setCargandoDetalle(true);
    fetch(`/api/detalle?dignidad=${cod}&id=${encodeURIComponent(seleccion)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Detalle | null) => {
        if (vivo) setDetalle(d);
      })
      .catch(() => {
        if (vivo) setDetalle(null);
      })
      .finally(() => {
        if (vivo) setCargandoDetalle(false);
      });
    return () => {
      vivo = false;
    };
  }, [seleccion, cod]);

  // Validaciones e impugnaciones (solo prefecto y alcalde)
  useEffect(() => {
    if (cod !== 17 && cod !== 18) return;
    let vivo = true;
    fetch(`/api/validaciones?dignidad=${cod}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { validaciones: [] }))
      .then((d: { validaciones?: Validacion[] }) => {
        if (vivo) setValidaciones(d.validaciones ?? []);
      })
      .catch(() => {
        if (vivo) setValidaciones([]);
      });
    return () => {
      vivo = false;
    };
  }, [cod]);

  // Huella: si QGIS edita la base, se recargan los datos solos
  useEffect(() => {
    if (!huellaInicial) return;
    const id = setInterval(async () => {
      try {
        const r = await fetch("/api/estado", { cache: "no-store" });
        if (!r.ok) return;
        const d: { huella?: string } = await r.json();
        if (d.huella && d.huella !== huella.current) {
          huella.current = d.huella;
          setVersion((v) => v + 1);
        }
      } catch {
        /* sin conexión: se reintenta en el próximo ciclo */
      }
    }, 10_000);
    return () => clearInterval(id);
  }, [huellaInicial]);

  const features = datos?.features ?? [];
  const diferencia = features.length - (kpi?.territorios ?? 0);

  const rangoPorc = useMemo(() => {
    const valores = features
      .map((f) => Number(f.properties?.porc_1 ?? 0))
      .filter((v) => v > 0);
    return valores.length
      ? { min: Math.min(...valores), max: Math.max(...valores) }
      : { min: 0, max: 1 };
  }, [features]);

  const organizacionesPresentes = useMemo(
    () =>
      orgs
        .filter((o) => o.territorios_presente > 0)
        .sort(
          (a, b) =>
            b.territorios_primero - a.territorios_primero || b.votos - a.votos,
        ),
    [orgs],
  );

  const territoriosOrdenados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return features
      .map((f) => f.properties as PropiedadTerritorio)
      .filter((p) => p.organizacion_1)
      .filter((p) =>
        texto
          ? `${p.nombre} ${p.provincia ?? ""} ${p.canton ?? ""}`
              .toLowerCase()
              .includes(texto)
          : true,
      )
      .sort((a, b) => (b.votos_1 ?? 0) - (a.votos_1 ?? 0));
  }, [features, busqueda]);

  const ganadores = useMemo(
    () =>
      (datos?.features ?? []).map(
        (f) => f.properties as PropiedadTerritorio,
      ),
    [datos],
  );

  const validacionPorTerritorio = useMemo(
    () => new Map(validaciones.map((v) => [v.territorio_id, v])),
    [validaciones],
  );

  const territorioModal = validacionAbierta
    ? detalle?.territorio?.id === validacionAbierta
      ? detalle.territorio
      : ganadores.find((t) => t.id === validacionAbierta) ?? null
    : null;

  const validacionModal = validacionAbierta
    ? validacionPorTerritorio.get(validacionAbierta) ?? null
    : null;

  const resumenValidacion = useMemo(() => {
    const validadas = validaciones.filter((v) => v.estado === "VALIDADO").length;
    const impugnadas = validaciones.filter((v) => v.estado === "IMPUGNADO").length;
    const total = kpi?.territorios ?? 0;
    return {
      validadas,
      impugnadas,
      sinRevisar: Math.max(0, total - validadas - impugnadas),
    };
  }, [validaciones, kpi?.territorios]);

  const pestanas: { valor: Tab; etiqueta: string }[] = [
    { valor: "leyenda", etiqueta: "Leyenda" },
    {
      valor: "ranking",
      etiqueta: cod >= 23 ? "Candidatos" : tieneMasVotados ? "Partidos" : "Organizaciones",
    },
    { valor: "territorios", etiqueta: "Territorios" },
  ];
  if (tieneMasVotados) {
    pestanas.push({ valor: "mas", etiqueta: "Más votados" });
  }

  const alElegir = (props: Record<string, unknown>) => {
    const id = String(props.id ?? "");
    if (!id) return;
    setSeleccion(id);
    setEnfocar(null);
    if (validable) setValidacionAbierta(id);
  };

  const alElegirDeLista = (id: string) => {
    setSeleccion(id);
    setEnfocar(id);
  };

  const volver = () => {
    setSeleccion(null);
    setEnfocar(null);
    setDetalle(null);
    setValidacionAbierta(null);
  };

  const alGuardarValidacion = (v: Validacion) => {
    setValidaciones((prev) => [
      ...prev.filter((x) => x.territorio_id !== v.territorio_id),
      v,
    ]);
  };

  const abrirTelegram = async () => {
    setTelegramAbierto(true);
    setTelegramCargando(true);
    try {
      const respuesta = await fetch("/api/telegram", { cache: "no-store" });
      if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
      setTelegram((await respuesta.json()) as TelegramInfo);
    } catch {
      setTelegram(null);
    } finally {
      setTelegramCargando(false);
    }
  };

  const cerrarSesion = async () => {
    setSaliendo(true);
    try {
      await fetch("/api/sesion", { method: "DELETE" });
    } finally {
      router.refresh();
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-[#f4f6f8]">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-900 text-[13px] font-bold text-white">
            26
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold leading-tight text-slate-900">
              Elecciones seccionales y CPCCS 2026
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              Ecuador · resultados preliminares del CNE
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 md:gap-3">
          <button
            onClick={abrirTelegram}
            className="flex items-center gap-1.5 rounded-full border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-sky-500 hover:text-sky-700"
            title="Recibir avisos por Telegram"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M21.9 4.3 18.6 20c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-4.9 9-8.2c.4-.3-.1-.5-.6-.2L6.1 12.1l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.6.2 1.9 2.3Z" />
            </svg>
            <span className="hidden sm:inline">Avisos</span>
          </button>
          <span className="hidden text-[12px] tabular-nums text-slate-600 md:inline">
            Corte: {fechaCorte(kpi?.corte_cne)}
          </span>
          <span className="hidden rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200 sm:inline">
            PRELIMINAR
          </span>
          <span
            className="max-w-[140px] truncate rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700"
            title={`${usuario.nombre} (@${usuario.usuario})`}
          >
            @{usuario.usuario}
          </span>
          {usuario.es_admin && (
            <Link
              href="/admin"
              prefetch={false}
              className="flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-700"
              title="Abrir panel de administración"
            >
              <svg
                viewBox="0 0 20 20"
                className="h-3 w-3"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M10 1.5a.75.75 0 0 1 .33.076l6.25 3.125a.75.75 0 0 1 .42.674V9.5c0 4.24-2.8 7.57-6.77 8.95a.75.75 0 0 1-.46 0C5.8 17.07 3 13.74 3 9.5V5.375a.75.75 0 0 1 .42-.674l6.25-3.125A.75.75 0 0 1 10 1.5Z"
                  clipRule="evenodd"
                />
              </svg>
              <span>Admin</span>
            </Link>
          )}
          <button
            onClick={cerrarSesion}
            disabled={saliendo}
            className="rounded-full border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-slate-900 hover:text-slate-900 disabled:opacity-50"
          >
            {saliendo ? "…" : "Salir"}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="order-2 w-full shrink-0 overflow-y-auto border-t border-slate-200 bg-white md:order-1 md:w-[380px] md:shrink-0 md:border-r md:border-t-0 lg:w-[400px]">
          <div className="flex flex-col gap-4 p-4">
            <label className="block">
              <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Dignidad
              </span>
              <select
                value={cod}
                onChange={(e) => {
                  const nuevo = Number(e.target.value);
                  setCod(nuevo);
                  setSeleccion(null);
                  setEnfocar(null);
                  setFiltro(null);
                  setBusqueda("");
                  setDetalle(null);
                  setValidaciones([]);
                  setValidacionAbierta(null);
                  if (nuevo !== 17 && nuevo !== 18 && tab === "mas") {
                    setTab("leyenda");
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none focus:border-slate-900"
              >
                {dignidades.map((d) => (
                  <option key={d.cod_dignidad} value={d.cod_dignidad}>
                    {capitalizar(d.dignidad)}
                  </option>
                ))}
              </select>
              {dignidad?.descripcion && (
                <span className="mt-1 block text-[11px] text-slate-500">
                  {dignidad.descripcion}
                </span>
              )}
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {dignidades.length} de 9 dignidad{dignidades.length === 1 ? "" : "es"}{" "}
                habilitada{dignidades.length === 1 ? "" : "s"} para @{usuario.usuario}
              </span>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <KpiCard
                titulo="Territorios"
                valor={numero(kpi?.territorios ?? features.length)}
                nota={
                  diferencia < 0
                    ? `${-diferencia} sin polígono`
                    : diferencia > 0
                      ? `${diferencia} sin resultados`
                      : `${NOMBRE_NIVEL[dignidad?.nivel_mapa ?? "CANTON"]} en el mapa`
                }
              />
              <KpiCard
                titulo="Votos válidos"
                valor={numero(kpi?.votos_validos)}
                nota="total del nivel"
              />
              <KpiCard
                titulo="Participación"
                valor={porcentaje(kpi?.participacion)}
                nota="sufragantes / electores"
              />
              <KpiCard
                titulo="Actas pendientes"
                valor={numero(kpi?.actas_pendientes)}
                nota={`${numero(kpi?.territorios_completos)} de ${numero(kpi?.territorios)} al 100%`}
              />
            </div>

            {validable && !seleccion && (
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Validación de resultados
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-slate-400">
                    {numero(validaciones.length)} registradas
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1 text-center">
                  <div>
                    <div className="text-[15px] font-semibold tabular-nums leading-none text-emerald-700">
                      {numero(resumenValidacion.validadas)}
                    </div>
                    <div className="text-[9px] uppercase tracking-wide text-slate-400">
                      Validadas
                    </div>
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold tabular-nums leading-none text-rose-700">
                      {numero(resumenValidacion.impugnadas)}
                    </div>
                    <div className="text-[9px] uppercase tracking-wide text-slate-400">
                      Impugnadas
                    </div>
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold tabular-nums leading-none text-slate-700">
                      {numero(resumenValidacion.sinRevisar)}
                    </div>
                    <div className="text-[9px] uppercase tracking-wide text-slate-400">
                      Sin revisar
                    </div>
                  </div>
                </div>
                <p className="mt-1 text-[10px] text-slate-400">
                  Abre un territorio para registrar o corregir su validación.
                </p>
              </div>
            )}

            {error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {error}
                <button
                  onClick={() => setVersion((v) => v + 1)}
                  className="mt-2 block text-xs font-semibold underline"
                >
                  Reintentar
                </button>
              </div>
            ) : seleccion ? (
              <DetalleTerritorio
                key={seleccion}
                detalle={detalle}
                cargando={cargandoDetalle}
                onVolver={volver}
                codDignidad={cod}
                validacion={validacionPorTerritorio.get(seleccion) ?? null}
                onValidacionGuardada={alGuardarValidacion}
                responsablePorDefecto={usuario.nombre}
              />
            ) : (
              <>
                <div
                  className={`grid ${
                    tieneMasVotados ? "grid-cols-4" : "grid-cols-3"
                  } gap-1 rounded-lg bg-slate-100 p-1 text-[11px] font-medium`}
                >
                  {pestanas.map(({ valor, etiqueta }) => (
                    <button
                      key={valor}
                      onClick={() => setTab(valor)}
                      className={`truncate rounded-md px-1 py-1.5 transition ${
                        tab === valor
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {etiqueta}
                    </button>
                  ))}
                </div>

                {tab === "leyenda" && (
                  <Leyenda
                    modo={modo}
                    organizaciones={organizacionesPresentes}
                    filtro={filtro}
                    onFiltro={setFiltro}
                    rango={rangoPorc}
                  />
                )}

                {tab === "ranking" &&
                  (cod >= 23 ? (
                    <RankingCandidatos
                      candidatos={candidatos}
                      total={votosValidosNacional}
                    />
                  ) : (
                    <Ranking organizaciones={orgs} />
                  ))}

                {tab === "mas" && tieneMasVotados && (
                  <MasVotados
                    territorios={ganadores}
                    nivel={dignidad?.nivel_mapa ?? "CANTON"}
                    onElegir={alElegirDeLista}
                    validaciones={validacionPorTerritorio}
                  />
                )}

                {tab === "territorios" && (
                  <div className="flex flex-col gap-2">
                    <input
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                      placeholder="Buscar cantón, provincia o parroquia…"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none placeholder:text-slate-400 focus:border-slate-900"
                    />
                    <ul className="divide-y divide-slate-100">
                      {territoriosOrdenados.slice(0, 60).map((p) => {
                        const v = validacionPorTerritorio.get(p.id);
                        return (
                          <li key={p.id}>
                            <button
                              onClick={() => alElegirDeLista(p.id)}
                              className="flex w-full items-center gap-3 py-2 text-left hover:bg-slate-50"
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ background: p.color ?? "#cbd5e1" }}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-medium text-slate-800">
                                  {p.nombre}
                                </span>
                                <span className="block truncate text-[11px] text-slate-500">
                                  {p.canton ? `${p.canton} · ` : ""}
                                  {p.organizacion_1 ?? "sin datos"}
                                </span>
                                {v && (
                                  <span className="mt-0.5 block">
                                    <InsigniaValidacion estado={v.estado} />
                                  </span>
                                )}
                              </span>
                              <span className="shrink-0 text-right">
                                <span className="block text-[13px] font-semibold tabular-nums text-slate-900">
                                  {porcentaje(p.porc_1)}
                                </span>
                                <span className="block text-[10px] tabular-nums text-slate-400">
                                  {numero(p.votos_1)} votos
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {territoriosOrdenados.length === 0 && (
                      <p className="py-6 text-center text-xs text-slate-500">
                        Sin resultados para esa búsqueda.
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        <main className="relative order-1 min-h-[46dvh] flex-1 md:order-2 md:min-h-0">
          <Mapa
            datos={datos}
            modo={modo}
            filtro={filtro}
            seleccionado={seleccion}
            enfocar={enfocar}
            cargando={cargando}
            rangoPorc={rangoPorc}
            onSeleccion={alElegir}
          />
          <div className="pointer-events-none absolute left-3 top-3 z-[1000] max-w-[260px] rounded-lg bg-white/90 px-3 py-2 text-[11px] leading-snug text-slate-600 shadow-sm ring-1 ring-slate-200 backdrop-blur">
            Haz clic en un territorio para ver el detalle
            {validable ? " y registrar su validación" : ""}. El color indica la{" "}
            {modo === "partido" ? "organización ganadora" : "votación del primer candidato"}.
          </div>
        </main>
      </div>

      {validable && validacionAbierta && territorioModal && (
        <ModalValidacion
          territorio={territorioModal}
          codDignidad={cod}
          validacion={validacionModal}
          onCerrar={() => setValidacionAbierta(null)}
          onGuardada={alGuardarValidacion}
          responsablePorDefecto={usuario.nombre}
        />
      )}

      {telegramAbierto && (
        <ModalTelegram
          info={telegram}
          cargando={telegramCargando}
          onCerrar={() => setTelegramAbierto(false)}
          onRecargar={abrirTelegram}
        />
      )}
    </div>
  );
}

function KpiCard({
  titulo,
  valor,
  nota,
}: {
  titulo: string;
  valor: string;
  nota: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {titulo}
      </div>
      <div className="mt-0.5 text-[17px] font-semibold tabular-nums leading-tight text-slate-900">
        {valor}
      </div>
      <div className="truncate text-[10px] text-slate-400">{nota}</div>
    </div>
  );
}

function Leyenda({
  modo,
  organizaciones,
  filtro,
  onFiltro,
  rango,
}: {
  modo: "partido" | "intensidad";
  organizaciones: Organizacion[];
  filtro: string | null;
  onFiltro: (valor: string | null) => void;
  rango: { min: number; max: number };
}) {
  if (modo === "intensidad") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[11px] text-slate-500">
          El CNE elige estos cargos por votación individual: se pinta el
          porcentaje del candidato más votado en cada territorio.
        </p>
        <div className="mt-1 h-2.5 w-full rounded-full bg-gradient-to-r from-slate-200 to-blue-900" />
        <div className="flex justify-between text-[10px] tabular-nums text-slate-500">
          <span>{rango.min.toFixed(1)}%</span>
          <span>{rango.max.toFixed(1)}%</span>
        </div>
        <p className="text-[10px] text-slate-400">
          Escala ajustada al mínimo y máximo entre los territorios del mapa.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
          Organización ganadora
        </span>
        {filtro && (
          <button
            onClick={() => onFiltro(null)}
            className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-white"
          >
            Quitar filtro
          </button>
        )}
      </div>
      <ul className="flex flex-col">
        {organizaciones.slice(0, 30).map((o) => {
          const activo = filtro === o.organizacion;
          return (
            <li key={o.organizacion}>
              <button
                onClick={() => onFiltro(activo ? null : o.organizacion)}
                className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition hover:bg-slate-50 ${
                  activo ? "bg-slate-100" : ""
                }`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-sm"
                  style={{ background: o.color ?? "#cbd5e1" }}
                />
                <span className="min-w-0 flex-1 truncate text-[12px] text-slate-700">
                  {o.organizacion}
                </span>
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-slate-600">
                  {o.territorios_primero}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-[10px] text-slate-400">
        El número indica cuántos territorios ganó.
      </p>
    </div>
  );
}

function Ranking({ organizaciones }: { organizaciones: Organizacion[] }) {
  const top = organizaciones.slice(0, 12);
  const maximo = Math.max(1, ...top.map((o) => o.votos));

  if (top.length === 0) {
    return <p className="py-6 text-center text-xs text-slate-500">Sin datos.</p>;
  }

  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[11px] text-slate-500">
        Votos por organización en el nivel que se pinta.
      </p>
      {top.map((o) => (
        <div key={o.organizacion}>
          <div className="mb-1 flex items-baseline gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-sm"
              style={{ background: o.color ?? "#cbd5e1" }}
            />
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-700">
              {o.organizacion}
            </span>
            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-900">
              {porcentaje(o.pct)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(1, (o.votos / maximo) * 100)}%`,
                background: o.color ?? "#94a3b8",
              }}
            />
          </div>
          <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
            {numero(o.votos)} votos · {o.territorios_primero} ganados ·{" "}
            {o.territorios_top3} en el top 3
          </div>
        </div>
      ))}
    </div>
  );
}

function MasVotados({
  territorios,
  nivel,
  onElegir,
  validaciones,
}: {
  territorios: PropiedadTerritorio[];
  nivel: NivelMapa;
  onElegir: (id: string) => void;
  validaciones: Map<string, Validacion>;
}) {
  const [criterio, setCriterio] = useState<"votos" | "porcentaje">("votos");

  const lista = useMemo(
    () =>
      territorios
        .filter((t) => t.candidato_1 && t.organizacion_1 && t.votos_1 != null)
        .sort((a, b) =>
          criterio === "votos"
            ? (b.votos_1 ?? 0) - (a.votos_1 ?? 0)
            : (b.porc_1 ?? 0) - (a.porc_1 ?? 0) ||
              (b.votos_1 ?? 0) - (a.votos_1 ?? 0),
        ),
    [territorios, criterio],
  );

  if (lista.length === 0) {
    return <p className="py-6 text-center text-xs text-slate-500">Sin datos.</p>;
  }

  const [primero, ...resto] = lista.slice(0, 16);
  const porVotos = criterio === "votos";

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] text-slate-500">
        {nivel === "PROVINCIA"
          ? "Prefectos electos ordenados por votos en su provincia."
          : "Alcaldes electos ordenados por votos en su cantón."}
      </p>

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-[11px] font-medium">
        <button
          onClick={() => setCriterio("votos")}
          className={`rounded-md px-2 py-1.5 transition ${
            porVotos
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Más votos
        </button>
        <button
          onClick={() => setCriterio("porcentaje")}
          className={`rounded-md px-2 py-1.5 transition ${
            !porVotos
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Mayor %
        </button>
      </div>

      <button
        onClick={() => onElegir(primero.id)}
        className="w-full rounded-xl border border-slate-300 bg-white p-3 text-left transition hover:bg-slate-50"
      >
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            {porVotos ? "El más votado" : "Mayor porcentaje"}
          </span>
          <span className="rounded-full bg-slate-900 px-1.5 py-0.5 text-[9px] font-semibold text-white">
            1.º
          </span>
        </div>
        <div className="mt-1 text-[15px] font-semibold leading-tight text-slate-900">
          {primero.candidato_1}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600">
          <span
            className="h-2 w-2 shrink-0 rounded-sm"
            style={{ background: primero.color ?? "#cbd5e1" }}
          />
          <span className="truncate">{primero.organizacion_1}</span>
        </div>
        <div className="mt-1 text-[10px] text-slate-500">
          {primero.nombre}
          {primero.provincia && primero.provincia !== primero.nombre
            ? ` · ${primero.provincia}`
            : ""}
        </div>
        {validaciones.get(primero.id) && (
          <div className="mt-1">
            <InsigniaValidacion estado={validaciones.get(primero.id)!.estado} />
          </div>
        )}
        <div className="mt-2 flex items-end justify-between">
          <span className="text-2xl font-semibold leading-none tabular-nums text-slate-900">
            {porVotos ? numero(primero.votos_1) : porcentaje(primero.porc_1)}
          </span>
          <span className="text-[11px] tabular-nums text-slate-500">
            {porVotos
              ? `${porcentaje(primero.porc_1)} del territorio`
              : `${numero(primero.votos_1)} votos`}
          </span>
        </div>
      </button>

      <ul className="divide-y divide-slate-100">
        {resto.map((t, i) => {
          const v = validaciones.get(t.id);
          return (
            <li key={t.id}>
              <button
                onClick={() => onElegir(t.id)}
                className="flex w-full items-center gap-2 py-2 text-left hover:bg-slate-50"
              >
                <span className="w-4 shrink-0 text-[10px] tabular-nums text-slate-400">
                  {i + 2}
                </span>
                <span
                  className="h-2 w-2 shrink-0 rounded-sm"
                  style={{ background: t.color ?? "#cbd5e1" }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium text-slate-800">
                    {t.candidato_1}
                  </span>
                  <span className="block truncate text-[10px] text-slate-500">
                    {t.nombre} · {t.organizacion_1}
                  </span>
                  {v && (
                    <span className="mt-0.5 block">
                      <InsigniaValidacion estado={v.estado} />
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[12px] font-semibold tabular-nums text-slate-900">
                    {porVotos ? numero(t.votos_1) : porcentaje(t.porc_1)}
                  </span>
                  <span className="block text-[10px] tabular-nums text-slate-400">
                    {porVotos
                      ? porcentaje(t.porc_1)
                      : `${numero(t.votos_1)} votos`}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <p className="text-[10px] text-slate-400">
        Los votos absolutos dependen del tamaño del padrón; el % mide la fuerza
        dentro de su territorio.
      </p>
    </div>
  );
}

function RankingCandidatos({
  candidatos,
  total,
}: {
  candidatos: CandidatoNacional[];
  total: number;
}) {
  const top = candidatos.slice(0, 15);
  const maximo = Math.max(1, ...top.map((c) => c.votos));

  if (top.length === 0) {
    return <p className="py-6 text-center text-xs text-slate-500">Sin datos.</p>;
  }

  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-[11px] text-slate-500">
        Votos sumados en todos los cantones. En CPCCS se elige por votación
        individual, no por lista.
      </p>
      {top.map((c, i) => (
        <div key={`${c.candidato}-${c.organizacion}`}>
          <div className="mb-1 flex items-baseline gap-2">
            <span className="w-4 shrink-0 text-[10px] tabular-nums text-slate-400">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-700">
              {c.candidato}
            </span>
            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-900">
              {total > 0 ? `${((c.votos / total) * 100).toFixed(1)}%` : "—"}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-slate-700"
              style={{ width: `${Math.max(1, (c.votos / maximo) * 100)}%` }}
            />
          </div>
          <div className="mt-0.5 text-[10px] tabular-nums text-slate-400">
            {numero(c.votos)} votos · en {c.territorios} cantones
          </div>
        </div>
      ))}
    </div>
  );
}

function DetalleTerritorio({
  detalle,
  cargando,
  onVolver,
  codDignidad,
  validacion,
  onValidacionGuardada,
  responsablePorDefecto,
}: {
  detalle: Detalle | null;
  cargando: boolean;
  onVolver: () => void;
  codDignidad: number;
  validacion: Validacion | null;
  onValidacionGuardada: (v: Validacion) => void;
  responsablePorDefecto: string;
}) {
  const t: PropiedadTerritorio | null = detalle?.territorio ?? null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <button
          onClick={onVolver}
          className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50"
          aria-label="Volver"
        >
          ←
        </button>
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-semibold leading-tight text-slate-900">
            {t?.nombre ?? "Territorio"}
          </h2>
          <p className="truncate text-[11px] text-slate-500">
            {[t?.canton, t?.provincia].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
      </div>

      {cargando && <p className="text-xs text-slate-500">Cargando detalle…</p>}

      {t && (
        <>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Primer lugar
            </div>
            <div className="mt-0.5 text-[14px] font-semibold leading-tight text-slate-900">
              {t.candidato_1 ?? "—"}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600">
              <span
                className="h-2 w-2 shrink-0 rounded-sm"
                style={{ background: t.color ?? "#cbd5e1" }}
              />
              <span className="truncate">{t.organizacion_1 ?? "—"}</span>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <span className="text-2xl font-semibold tabular-nums leading-none text-slate-900">
                {porcentaje(t.porc_1)}
              </span>
              <span className="text-[11px] tabular-nums text-slate-500">
                {numero(t.votos_1)} votos
              </span>
            </div>
            {t.porc_2 != null && (
              <p className="mt-1 text-[11px] text-slate-500">
                Ventaja: {numero(t.diferencia)} votos ({porcentaje(t.porc_1, 1)} vs{" "}
                {porcentaje(t.porc_2, 1)})
              </p>
            )}
          </div>

          {codDignidad === 17 || codDignidad === 18 ? (
            <ValidacionTerritorio
              codDignidad={codDignidad}
              territorioId={t.id}
              validacion={validacion}
              onGuardada={onValidacionGuardada}
              responsablePorDefecto={responsablePorDefecto}
            />
          ) : null}

          {detalle && detalle.candidatos.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Votación
              </div>
              {detalle.candidatos.slice(0, 8).map((c: Candidato) => (
                <div key={c.puesto}>
                  <div className="flex items-baseline gap-2">
                    <span className="w-4 shrink-0 text-[10px] tabular-nums text-slate-400">
                      {c.puesto}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-slate-700">
                      {c.candidato}
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-900">
                      {porcentaje(c.porcentaje)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-slate-700"
                        style={{
                          width: `${Math.max(1, (c.porcentaje / Math.max(t.porc_1 ?? 1, 0.01)) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className="w-16 shrink-0 text-right text-[10px] tabular-nums text-slate-400">
                      {numero(c.votos)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <dl className="grid grid-cols-2 gap-2">
            <Dato etiqueta="Participación" valor={porcentaje(t.participacion)} />
            <Dato etiqueta="Votos válidos" valor={numero(t.votos_validos)} />
            <Dato etiqueta="Sufragantes" valor={numero(t.sufragantes)} />
            <Dato etiqueta="Electores" valor={numero(t.electores)} />
            <Dato
              etiqueta="Actas pendientes"
              valor={`${numero(t.actas_pendientes)} / ${numero(t.actas_total)}`}
            />
            <Dato etiqueta="Opciones" valor={numero(t.n_opciones)} />
          </dl>

          <p className="text-[10px] text-slate-400">
            Corte CNE: {fechaCorte(t.corte_cne)}
          </p>
        </>
      )}

      {!cargando && !t && (
        <p className="text-xs text-slate-500">No hay detalle para este territorio.</p>
      )}
    </div>
  );
}

function ModalTelegram({
  info,
  cargando,
  onCerrar,
  onRecargar,
}: {
  info: TelegramInfo | null;
  cargando: boolean;
  onCerrar: () => void;
  onRecargar: () => void;
}) {
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => {
      document.body.style.overflow = overflowPrevio;
      window.removeEventListener("keydown", alTeclear);
    };
  }, [onCerrar]);

  const copiar = async () => {
    if (!info?.enlace) return;
    try {
      await navigator.clipboard.writeText(info.enlace);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-telegram"
      onClick={onCerrar}
    >
      <div
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl"
        onClick={(evento) => evento.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-50 text-sky-600">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                <path d="M21.9 4.3 18.6 20c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-4.9 9-8.2c.4-.3-.1-.5-.6-.2L6.1 12.1l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.6.2 1.9 2.3Z" />
              </svg>
            </span>
            <div className="min-w-0">
              <h2
                id="titulo-telegram"
                className="truncate text-[16px] font-semibold leading-tight text-slate-900"
              >
                Avisos por Telegram
              </h2>
              <p className="truncate text-[11px] text-slate-500">
                Validaciones e impugnaciones en el celular
              </p>
            </div>
          </div>
          <button
            onClick={onCerrar}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-slate-300 text-[16px] leading-none text-slate-600 hover:bg-slate-50"
            aria-label="Cerrar"
          >
            ×
          </button>
        </div>

        <div className="mt-4">
          {cargando && (
            <p className="rounded-lg bg-slate-50 p-3 text-[12px] text-slate-500">
              Consultando el bot…
            </p>
          )}

          {!cargando && !info?.configurado && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12px] leading-relaxed text-amber-800">
              El bot de Telegram todavía no está configurado en el servidor.
              {info?.usuario ? "" : " Falta el token o el nombre del bot."}
            </div>
          )}

          {!cargando && info?.configurado && info.enlace && (
            <>
              <p className="text-[12px] leading-relaxed text-slate-600">
                Abre el bot y pulsa <b>Iniciar</b>. A partir de ahí recibirás un
                mensaje cada vez que alguien registre una validación o una
                impugnación de <b>prefecto</b> o <b>alcalde</b>.
              </p>

              <a
                href={info.enlace}
                target="_blank"
                rel="noreferrer"
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-3 py-2.5 text-[13px] font-semibold text-white transition hover:bg-sky-700"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                  <path d="M21.9 4.3 18.6 20c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-4.9 9-8.2c.4-.3-.1-.5-.6-.2L6.1 12.1l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.6.2 1.9 2.3Z" />
                </svg>
                Abrir @{info.usuario}
              </a>

              <div className="mt-3">
                <div className="mb-1 flex items-baseline justify-between">
                  <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                    Enlace para compartir
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {info.suscriptores} suscrito{info.suscriptores === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    readOnly
                    value={info.enlace}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-700 outline-none"
                  />
                  <button
                    onClick={copiar}
                    className="shrink-0 rounded-md border border-slate-300 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copiado ? "¡Copiado!" : "Copiar"}
                  </button>
                </div>
              </div>

              <ol className="mt-3 space-y-1.5 rounded-lg bg-slate-50 p-3 text-[11px] leading-snug text-slate-600">
                <li>
                  <b>1.</b> Comparte el enlace con quienes deban enterarse.
                </li>
                <li>
                  <b>2.</b> Al abrirlo, Telegram muestra el botón <b>Iniciar</b>.
                </li>
                <li>
                  <b>3.</b> Con eso queda guardado su chat y empieza a recibir los
                  avisos.
                </li>
              </ol>

              <p className="mt-2 text-[10px] text-slate-400">
                En el bot: /estado muestra cuántos están suscritos y /stop deja de
                recibir avisos.
              </p>
            </>
          )}

          {!cargando && !info && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-600">
              No se pudo consultar el bot.
              <button
                onClick={onRecargar}
                className="ml-1 font-medium text-sky-700 underline"
              >
                Reintentar
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ModalValidacion({
  territorio,
  codDignidad,
  validacion,
  onCerrar,
  onGuardada,
  responsablePorDefecto,
}: {
  territorio: PropiedadTerritorio;
  codDignidad: number;
  validacion: Validacion | null;
  onCerrar: () => void;
  onGuardada: (v: Validacion) => void;
  responsablePorDefecto: string;
}) {
  useEffect(() => {
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => {
      document.body.style.overflow = overflowPrevio;
      window.removeEventListener("keydown", alTeclear);
    };
  }, [onCerrar]);

  return (
    <div
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-validacion"
      onClick={onCerrar}
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl"
        onClick={(evento) => evento.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Validación e impugnación
            </div>
            <h2
              id="titulo-validacion"
              className="truncate text-[16px] font-semibold leading-tight text-slate-900"
            >
              {territorio.nombre}
            </h2>
            <p className="truncate text-[11px] text-slate-500">
              {[territorio.canton, territorio.provincia].filter(Boolean).join(" · ") ||
                "—"}
            </p>
          </div>
          <button
            onClick={onCerrar}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-slate-300 text-[16px] leading-none text-slate-600 hover:bg-slate-50"
            aria-label="Cerrar"
          >
            ×
          </button>
        </div>

        <div className="mt-3 rounded-lg bg-slate-50 p-2.5">
          <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Primer lugar
          </div>
          <div className="mt-0.5 text-[13px] font-semibold leading-tight text-slate-900">
            {territorio.candidato_1 ?? "—"}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600">
            <span
              className="h-2 w-2 shrink-0 rounded-sm"
              style={{ background: territorio.color ?? "#cbd5e1" }}
            />
            <span className="truncate">{territorio.organizacion_1 ?? "—"}</span>
            <span className="ml-auto shrink-0 tabular-nums text-slate-500">
              {porcentaje(territorio.porc_1)}
            </span>
          </div>
        </div>

        <div className="mt-3">
          <ValidacionTerritorio
            codDignidad={codDignidad}
            territorioId={territorio.id}
            validacion={validacion}
            onGuardada={onGuardada}
            responsablePorDefecto={responsablePorDefecto}
          />
        </div>

        <p className="mt-2 text-[10px] text-slate-400">
          La validación es pública y queda registrada con el nombre del
          responsable.
        </p>
      </div>
    </div>
  );
}

function ValidacionTerritorio({
  codDignidad,
  territorioId,
  validacion,
  onGuardada,
  responsablePorDefecto,
}: {
  codDignidad: number;
  territorioId: string;
  validacion: Validacion | null;
  onGuardada: (v: Validacion) => void;
  responsablePorDefecto: string;
}) {
  const [abierto, setAbierto] = useState(!validacion);
  const [estado, setEstado] = useState<EstadoValidacion>(
    validacion?.estado ?? "VALIDADO",
  );
  const [observacion, setObservacion] = useState(validacion?.observacion ?? "");
  const [responsable, setResponsable] = useState(
    validacion?.responsable ?? responsablePorDefecto,
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    setGuardado(false);

    try {
      const respuesta = await fetch("/api/validaciones", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dignidad: codDignidad,
          territorioId,
          estado,
          observacion,
          responsable,
        }),
      });
      const datos = (await respuesta.json().catch(() => ({}))) as {
        validacion?: Validacion;
        error?: string;
      };
      if (!respuesta.ok || !datos.validacion) {
        throw new Error(datos.error ?? "No se pudo guardar la validación.");
      }
      onGuardada(datos.validacion);
      setGuardado(true);
      setAbierto(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
          Validación del resultado
        </span>
        {validacion && <InsigniaValidacion estado={validacion.estado} />}
      </div>

      {validacion ? (
        <div className="mt-1.5">
          <p className="whitespace-pre-wrap text-[11px] leading-snug text-slate-600">
            {validacion.observacion || "Sin observaciones."}
          </p>
          <p className="mt-1 text-[10px] text-slate-400">
            {validacion.responsable} · {fechaCorte(validacion.actualizado_en)}
          </p>
        </div>
      ) : (
        <p className="mt-1 text-[11px] text-slate-500">
          Sin revisión registrada.
        </p>
      )}

      {guardado && (
        <p className="mt-1.5 text-[10px] font-medium text-emerald-700">
          Validación guardada.
        </p>
      )}

      {!abierto ? (
        <button
          onClick={() => {
            setAbierto(true);
            setGuardado(false);
          }}
          className="mt-2 w-full rounded-md border border-slate-300 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
        >
          {validacion ? "Editar validación" : "Registrar validación"}
        </button>
      ) : (
        <form onSubmit={enviar} autoComplete="off" className="mt-2 flex flex-col gap-2">
          <label className="block">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Estado
            </span>
            <select
              value={estado}
              onChange={(e) => setEstado(e.target.value as EstadoValidacion)}
              className="mt-0.5 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[12px] text-slate-800 outline-none focus:border-slate-900"
            >
              <option value="VALIDADO">Validado</option>
              <option value="IMPUGNADO">Impugnado</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Observación
            </span>
            <textarea
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              rows={3}
              maxLength={1000}
              required={estado === "IMPUGNADO"}
              minLength={estado === "IMPUGNADO" ? 5 : undefined}
              placeholder={
                estado === "IMPUGNADO"
                  ? "Motivo de la impugnación…"
                  : "Detalle de la revisión (opcional)…"
              }
              className="mt-0.5 w-full resize-y rounded-md border border-slate-300 px-2 py-1.5 text-[12px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-900"
            />
          </label>

          <label className="block">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Responsable
            </span>
            <input
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              required
              maxLength={120}
              placeholder="Nombre de quien registra"
              className="mt-0.5 w-full rounded-md border border-slate-300 px-2 py-1.5 text-[12px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-slate-900"
            />
          </label>

          {error && (
            <p className="rounded-md bg-red-50 px-2 py-1.5 text-[10px] text-red-700">
              {error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={guardando}
              className="flex-1 rounded-md bg-slate-900 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
            >
              {guardando ? "Guardando…" : "Guardar validación"}
            </button>
            <button
              type="button"
              onClick={() => {
                setAbierto(false);
                setError(null);
              }}
              className="rounded-md border border-slate-300 px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function InsigniaValidacion({ estado }: { estado: EstadoValidacion }) {
  const validado = estado === "VALIDADO";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ring-1 ${
        validado
          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
          : "bg-rose-50 text-rose-700 ring-rose-200"
      }`}
    >
      <span
        className={`h-1 w-1 rounded-full ${validado ? "bg-emerald-500" : "bg-rose-500"}`}
      />
      {validado ? "Validado" : "Impugnado"}
    </span>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
      <dt className="text-[10px] uppercase tracking-wide text-slate-500">{etiqueta}</dt>
      <dd className="text-[12px] font-medium tabular-nums text-slate-800">{valor}</dd>
    </div>
  );
}
