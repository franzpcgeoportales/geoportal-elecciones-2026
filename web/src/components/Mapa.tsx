"use client";

import { useEffect, useRef } from "react";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type * as Leaflet from "leaflet";

type Propiedades = Record<string, unknown>;

type Props = {
  datos: FeatureCollection<Geometry, Propiedades> | null;
  modo: "partido" | "intensidad";
  filtro: string | null;
  seleccionado: string | null;
  enfocar: string | null;
  cargando: boolean;
  rangoPorc: { min: number; max: number };
  onSeleccion: (props: Propiedades) => void;
};

const TESELAS =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const ATRIBUCION =
  'Teselas &copy; <a href="https://www.esri.com">Esri</a> &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors';

function colorIntensidad(porcentaje: number, minimo: number, maximo: number) {
  const rango = Math.max(maximo - minimo, 0.01);
  const t = Math.min(1, Math.max(0, (porcentaje - minimo) / rango));
  const desde = [226, 232, 240];
  const hasta = [30, 58, 138];
  const c = desde.map((v, i) => Math.round(v + (hasta[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function nodoTooltip(p: Propiedades) {
  const caja = document.createElement("div");
  caja.className = "tt-caja";

  const titulo = document.createElement("div");
  titulo.className = "tt-titulo";
  titulo.textContent = String(p.nombre ?? "");
  caja.appendChild(titulo);

  if (p.organizacion_1) {
    const fila = document.createElement("div");
    fila.className = "tt-fila";

    const punto = document.createElement("span");
    punto.className = "tt-punto";
    punto.style.background = String(p.color ?? "#94a3b8");

    const texto = document.createElement("span");
    texto.textContent = `${String(p.organizacion_1)} · ${Number(p.porc_1 ?? 0).toFixed(1)}%`;
    fila.append(punto, texto);
    caja.appendChild(fila);

    if (p.candidato_1) {
      const cand = document.createElement("div");
      cand.className = "tt-candidato";
      cand.textContent = String(p.candidato_1);
      caja.appendChild(cand);
    }
  } else {
    const vacio = document.createElement("div");
    vacio.className = "tt-candidato";
    vacio.textContent = "Sin resultados en este nivel";
    caja.appendChild(vacio);
  }
  return caja;
}

export default function Mapa({
  datos,
  modo,
  filtro,
  seleccionado,
  enfocar,
  cargando,
  rangoPorc,
  onSeleccion,
}: Props) {
  const contenedor = useRef<HTMLDivElement | null>(null);
  const mapa = useRef<Leaflet.Map | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const capa = useRef<Leaflet.GeoJSON | null>(null);
  const capasPorId = useRef(new Map<string, Leaflet.Path>());
  const vistaPorNivel = useRef<string | null>(null);
  const manejador = useRef(onSeleccion);
  manejador.current = onSeleccion;

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const cargado = await import("leaflet");
      const mod = (
        (cargado as unknown as { default?: typeof cargado }).default ?? cargado
      ) as typeof Leaflet;
      if (cancelado || !contenedor.current || mapa.current) return;
      L.current = mod;

      const m = mod.map(contenedor.current, {
        preferCanvas: true,
        zoomControl: false,
        minZoom: 5,
        zoomSnap: 0.25,
        maxZoom: 16,
        worldCopyJump: false,
      }).setView([-1.4, -78.5], 6.75);

      mod.control.zoom({ position: "bottomright" }).addTo(m);
      mod.control.scale({ position: "bottomright", imperial: false }).addTo(m);
      mod
        .tileLayer(TESELAS, {
          attribution: ATRIBUCION,
          maxZoom: 16,
          maxNativeZoom: 16,
        })
        .addTo(m);

      mapa.current = m;
      setTimeout(() => m.invalidateSize(), 120);
    })();

    return () => {
      cancelado = true;
      mapa.current?.remove();
      mapa.current = null;
      capa.current = null;
      capasPorId.current.clear();
      vistaPorNivel.current = null;
    };
  }, []);

  // Dibujo del coropleto
  useEffect(() => {
    const mod = L.current;
    const m = mapa.current;
    if (!mod || !m || !datos) return;

    capa.current?.remove();
    capasPorId.current.clear();

    const minimo = rangoPorc.min;
    const maximo = Math.max(rangoPorc.max, minimo + 0.01);

    const estilo = (feature?: Feature<Geometry, Propiedades>) => {
      const p = feature?.properties ?? {};
      const sinDatos = !p.organizacion_1;
      const atenuada = modo === "partido" && filtro && p.organizacion_1 !== filtro;
      const relleno = sinDatos
        ? "#dfe3e9"
        : modo === "partido"
          ? String(p.color ?? "#94a3b8")
          : colorIntensidad(Number(p.porc_1 ?? 0), minimo, maximo);
      return {
        fillColor: relleno,
        fillOpacity: atenuada ? 0.1 : sinDatos ? 0.55 : 0.87,
        color: p.id === seleccionado ? "#0f172a" : "#ffffff",
        weight: p.id === seleccionado ? 2.4 : 0.7,
        opacity: atenuada ? 0.35 : 1,
      } as Leaflet.PathOptions;
    };

    const nueva = mod
      .geoJSON(datos as never, {
        style: estilo,
        onEachFeature: (feature, layer) => {
          const p = feature.properties ?? {};
          layer.bindTooltip(nodoTooltip(p), {
            sticky: true,
            direction: "top",
            opacity: 1,
            className: "tt",
          });
          layer.on("click", () => manejador.current(p));
          if (p.id) capasPorId.current.set(String(p.id), layer as Leaflet.Path);
        },
      })
      .addTo(m);

    capa.current = nueva;

    // Encuadre nacional. No se usa fitBounds porque Galápagos estira la caja
    // y el Ecuador continental quedaría diminuto. Al cambiar de nivel se
    // vuelve a la vista nacional; al refrescar datos se respeta el zoom.
    const nivel = String((datos as unknown as { nivel?: string }).nivel ?? "");
    if (vistaPorNivel.current !== nivel) {
      vistaPorNivel.current = nivel;
      m.setView([-1.4, -78.5], 6.75, { animate: false });
    }
  }, [datos, modo, filtro, seleccionado, rangoPorc]);

  // Enfocar un territorio elegido en la lista
  useEffect(() => {
    const m = mapa.current;
    if (!m || !enfocar) return;
    const capaTerritorio = capasPorId.current.get(enfocar) as
      | (Leaflet.Path & { getBounds?: () => Leaflet.LatLngBounds })
      | undefined;
    const bounds = capaTerritorio?.getBounds?.();
    if (bounds?.isValid()) {
      m.fitBounds(bounds, { padding: [40, 40], maxZoom: 11 });
    }
  }, [enfocar, datos]);

  return (
    <div className="absolute inset-0">
      <div ref={contenedor} className="h-full w-full bg-slate-100" />
      {cargando && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-1000 flex justify-center p-3">
          <div className="rounded-full bg-slate-900/85 px-3 py-1.5 text-[11px] font-medium text-white shadow-lg">
            Cargando territorios…
          </div>
        </div>
      )}
    </div>
  );
}
