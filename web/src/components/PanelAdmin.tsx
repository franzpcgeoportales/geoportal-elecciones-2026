"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  Dignidad,
  EstadoValidacion,
  ResumenAdmin,
  SuscriptorTelegram,
  UsuarioAdmin,
  UsuarioPublico,
  ValidacionAdmin,
} from "@/lib/tipos";

type Seccion = "resumen" | "usuarios" | "validaciones" | "telegram" | "auditoria";

type Props = {
  admin: UsuarioPublico;
  catalogoDignidades: Dignidad[];
};

const ETIQUETA_CORTA: Record<number, string> = {
  17: "Prefecto",
  18: "Alcalde",
  19: "Conc. Urbanos",
  20: "Conc. Rurales",
  21: "Conc. Circ.",
  22: "Parroquial",
  23: "CPCCS Mujeres",
  24: "CPCCS Hombres",
  25: "CPCCS Pueblos",
};

const PLANTILLAS: { nombre: string; codigos: number[] }[] = [
  { nombre: "Todas (17–25)", codigos: [17, 18, 19, 20, 21, 22, 23, 24, 25] },
  { nombre: "Prefecto y Alcalde", codigos: [17, 18] },
  { nombre: "Solo Alcalde", codigos: [18] },
  { nombre: "Concejales", codigos: [19, 20, 21] },
  { nombre: "Parroquial", codigos: [22] },
  { nombre: "CPCCS", codigos: [23, 24, 25] },
];

const nf = new Intl.NumberFormat("es-EC");

function numero(v: number | null | undefined): string {
  return v == null ? "—" : nf.format(v);
}

function pct(v: number | null | undefined): string {
  return v == null ? "—" : `${v.toFixed(1)}%`;
}

function fechaHora(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-EC", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Guayaquil",
  }).format(d);
}

function capitalizar(texto: string): string {
  return texto
    .toLowerCase()
    .replace(/^([a-záéíóúñ])/, (m) => m.toUpperCase())
    .replace(/\bcpccs\b/g, "CPCCS");
}

function generarClaveSegura(): string {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint32Array(8);
  crypto.getRandomValues(bytes);
  let sufijo = "";
  for (const b of bytes) {
    sufijo += alfabeto[b % alfabeto.length];
  }
  return `Geo26-${sufijo}`;
}

function celdaCsv(valor: string | number | null | undefined): string {
  const texto = String(valor ?? "");
  const seguro = /^[=+\-@]/.test(texto) ? `'${texto}` : texto;
  return `"${seguro.replaceAll('"', '""')}"`;
}

export default function PanelAdmin({ admin, catalogoDignidades }: Props) {
  const router = useRouter();
  const [seccion, setSeccion] = useState<Seccion>("resumen");
  const [cargando, setCargando] = useState(true);
  const [resumen, setResumen] = useState<ResumenAdmin | null>(null);
  const [usuarios, setUsuarios] = useState<UsuarioAdmin[]>([]);
  const [validaciones, setValidaciones] = useState<ValidacionAdmin[]>([]);
  const [suscriptores, setSuscriptores] = useState<SuscriptorTelegram[]>([]);
  const [botInfo, setBotInfo] = useState<{
    configurado: boolean;
    usuario: string | null;
    enlace: string | null;
  } | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [saliendo, setSaliendo] = useState(false);

  // Filtros Usuarios
  const [busqUsuario, setBusqUsuario] = useState("");
  const [filtroOrigen, setFiltroOrigen] = useState<"todos" | "sistema" | "registro">("todos");
  const [filtroEstadoUsr, setFiltroEstadoUsr] = useState<"todos" | "activos" | "inactivos">("todos");
  const [modalUsuario, setModalUsuario] = useState<
    { modo: "crear" } | { modo: "editar"; usuario: UsuarioAdmin } | null
  >(null);
  const [confirmarEliminarUsr, setConfirmarEliminarUsr] = useState<UsuarioAdmin | null>(null);

  // Filtros Validaciones
  const [busqVal, setBusqVal] = useState("");
  const [filtroDigVal, setFiltroDigVal] = useState<"todas" | "17" | "18">("todas");
  const [filtroEstVal, setFiltroEstVal] = useState<"todos" | EstadoValidacion>("todos");
  const [editandoVal, setEditandoVal] = useState<ValidacionAdmin | null>(null);
  const [confirmarEliminarVal, setConfirmarEliminarVal] = useState<ValidacionAdmin | null>(null);

  // Telegram
  const [destinoTg, setDestinoTg] = useState<string>("todos");
  const [mensajeTg, setMensajeTg] = useState("");
  const [enviandoTg, setEnviandoTg] = useState(false);
  const [enlaceCopiado, setEnlaceCopiado] = useState(false);

  // Auditoría
  const [busqBitacora, setBusqBitacora] = useState("");

  const notificar = useCallback((tipo: "ok" | "error", texto: string) => {
    setAviso({ tipo, texto });
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 5000);
    return () => clearTimeout(t);
  }, [aviso]);

  const cargarTodo = useCallback(async () => {
    setCargando(true);
    try {
      const [rRes, rUsr, rVal, rTg] = await Promise.all([
        fetch("/api/admin/resumen", { cache: "no-store" }),
        fetch("/api/admin/usuarios", { cache: "no-store" }),
        fetch("/api/admin/validaciones", { cache: "no-store" }),
        fetch("/api/admin/telegram", { cache: "no-store" }),
      ]);

      if ([rRes, rUsr, rVal, rTg].some((r) => r.status === 401 || r.status === 403)) {
        router.replace("/");
        router.refresh();
        return;
      }

      if (!rRes.ok || !rUsr.ok || !rVal.ok || !rTg.ok) {
        throw new Error("No se pudieron cargar todos los módulos del panel.");
      }

      const [dRes, dUsr, dVal, dTg] = await Promise.all([
        rRes.json() as Promise<ResumenAdmin>,
        rUsr.json() as Promise<{ usuarios: UsuarioAdmin[] }>,
        rVal.json() as Promise<{ validaciones: ValidacionAdmin[] }>,
        rTg.json() as Promise<{
          bot: { configurado: boolean; usuario: string | null; enlace: string | null };
          suscriptores: SuscriptorTelegram[];
        }>,
      ]);

      setResumen(dRes);
      setUsuarios(dUsr.usuarios ?? []);
      setValidaciones(dVal.validaciones ?? []);
      setBotInfo(dTg.bot ?? null);
      setSuscriptores(dTg.suscriptores ?? []);
    } catch (e) {
      notificar("error", (e as Error).message);
    } finally {
      setCargando(false);
    }
  }, [notificar, router]);

  useEffect(() => {
    void cargarTodo();
  }, [cargarTodo]);

  const cerrarSesion = async () => {
    setSaliendo(true);
    try {
      await fetch("/api/sesion", { method: "DELETE" });
    } finally {
      router.replace("/");
      router.refresh();
    }
  };

  // --- Listas filtradas ---
  const usuariosFiltrados = useMemo(() => {
    const q = busqUsuario.trim().toLowerCase();
    return usuarios.filter((u) => {
      if (filtroOrigen !== "todos" && u.origen !== filtroOrigen) return false;
      if (filtroEstadoUsr === "activos" && !u.activo) return false;
      if (filtroEstadoUsr === "inactivos" && u.activo) return false;
      if (!q) return true;
      return (
        u.usuario.toLowerCase().includes(q) ||
        u.nombre.toLowerCase().includes(q)
      );
    });
  }, [usuarios, busqUsuario, filtroOrigen, filtroEstadoUsr]);

  const validacionesFiltradas = useMemo(() => {
    const q = busqVal.trim().toLowerCase();
    return validaciones.filter((v) => {
      if (filtroDigVal !== "todas" && String(v.cod_dignidad) !== filtroDigVal) return false;
      if (filtroEstVal !== "todos" && v.estado !== filtroEstVal) return false;
      if (!q) return true;
      return `${v.territorio} ${v.provincia ?? ""} ${v.canton ?? ""} ${v.responsable} ${v.observacion}`
        .toLowerCase()
        .includes(q);
    });
  }, [validaciones, busqVal, filtroDigVal, filtroEstVal]);

  const bitacoraFiltrada = useMemo(() => {
    const q = busqBitacora.trim().toLowerCase();
    const lista = resumen?.bitacora ?? [];
    if (!q) return lista;
    return lista.filter((b) =>
      `${b.actor_usuario} ${b.accion} ${b.objetivo} ${b.detalle}`
        .toLowerCase()
        .includes(q),
    );
  }, [resumen?.bitacora, busqBitacora]);

  // --- Acciones rápidas ---
  const desbloquearUsuario = async (u: UsuarioAdmin) => {
    try {
      const r = await fetch(`/api/admin/usuarios/${u.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ desbloquear: true }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No se pudo desbloquear.");
      notificar("ok", `Bloqueo limpiado para @${u.usuario}.`);
      await cargarTodo();
    } catch (e) {
      notificar("error", (e as Error).message);
    }
  };

  const eliminarUsuario = async (u: UsuarioAdmin) => {
    try {
      const r = await fetch(`/api/admin/usuarios/${u.id}`, { method: "DELETE" });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No se pudo eliminar el usuario.");
      setConfirmarEliminarUsr(null);
      notificar("ok", `Usuario @${u.usuario} eliminado.`);
      await cargarTodo();
    } catch (e) {
      notificar("error", (e as Error).message);
    }
  };

  const eliminarValidacion = async (v: ValidacionAdmin) => {
    try {
      const r = await fetch("/api/admin/validaciones", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dignidad: v.cod_dignidad,
          territorioId: v.territorio_id,
        }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No se pudo eliminar la validación.");
      setConfirmarEliminarVal(null);
      notificar("ok", `Validación de ${v.territorio} eliminada.`);
      await cargarTodo();
    } catch (e) {
      notificar("error", (e as Error).message);
    }
  };

  const exportarValidacionesCsv = () => {
    const encabezados = [
      "Dignidad",
      "CodDignidad",
      "TerritorioID",
      "Territorio",
      "Provincia",
      "Canton",
      "Estado",
      "Responsable",
      "Observacion",
      "ActualizadoEn",
    ];
    const lineas = [
      encabezados.map(celdaCsv).join(","),
      ...validacionesFiltradas.map((v) =>
        [
          v.dignidad,
          v.cod_dignidad,
          v.territorio_id,
          v.territorio,
          v.provincia ?? "",
          v.canton ?? "",
          v.estado,
          v.responsable,
          v.observacion,
          v.actualizado_en,
        ]
          .map(celdaCsv)
          .join(","),
      ),
    ];
    const blob = new Blob(["\uFEFF" + lineas.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `validaciones_elecciones_2026.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const alternarSuscriptor = async (s: SuscriptorTelegram) => {
    try {
      const r = await fetch("/api/admin/telegram", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: s.chat_id, activo: !s.activo }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No se pudo actualizar el suscriptor.");
      notificar(
        "ok",
        `Suscriptor ${s.usuario || s.nombre || s.chat_id} ${!s.activo ? "reactivado" : "desactivado"}.`,
      );
      await cargarTodo();
    } catch (e) {
      notificar("error", (e as Error).message);
    }
  };

  const eliminarSuscriptor = async (s: SuscriptorTelegram) => {
    try {
      const r = await fetch("/api/admin/telegram", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: s.chat_id }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No se pudo eliminar el suscriptor.");
      notificar("ok", `Suscriptor eliminado.`);
      await cargarTodo();
    } catch (e) {
      notificar("error", (e as Error).message);
    }
  };

  const enviarComunicadoTelegram = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setEnviandoTg(true);
    try {
      const r = await fetch("/api/admin/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mensaje: mensajeTg,
          ...(destinoTg !== "todos" ? { chatId: destinoTg } : {}),
        }),
      });
      const d = (await r.json().catch(() => ({}))) as {
        enviados?: number;
        total?: number;
        error?: string;
      };
      if (!r.ok) throw new Error(d.error ?? "No se pudo enviar el comunicado.");
      setMensajeTg("");
      notificar(
        "ok",
        `Comunicado enviado por Telegram (${d.enviados ?? 0} de ${d.total ?? 0}).`,
      );
      await cargarTodo();
    } catch (err) {
      notificar("error", (err as Error).message);
    } finally {
      setEnviandoTg(false);
    }
  };

  const copiarEnlaceBot = async () => {
    if (!botInfo?.enlace) return;
    try {
      await navigator.clipboard.writeText(botInfo.enlace);
      setEnlaceCopiado(true);
      setTimeout(() => setEnlaceCopiado(false), 2200);
    } catch {
      setEnlaceCopiado(false);
    }
  };

  const tabs: { id: Seccion; etiqueta: string; conteo?: number }[] = [
    { id: "resumen", etiqueta: "Resumen" },
    { id: "usuarios", etiqueta: "Usuarios y permisos", conteo: usuarios.length },
    { id: "validaciones", etiqueta: "Validaciones", conteo: validaciones.length },
    {
      id: "telegram",
      etiqueta: "Telegram",
      conteo: suscriptores.filter((s) => s.activo).length,
    },
    {
      id: "auditoria",
      etiqueta: "Capas y auditoría",
      conteo: resumen?.bitacora.length ?? 0,
    },
  ];

  return (
    <div className="min-h-dvh bg-[#f4f6f8] text-slate-900">
      {/* Cabecera superior */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-900 text-[13px] font-bold text-white">
              26
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[15px] font-semibold leading-tight text-slate-900">
                  Panel de Administración
                </h1>
                <span className="hidden rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white sm:inline">
                  Admin
                </span>
              </div>
              <p className="truncate text-[11px] text-slate-500">
                Geoportal Elecciones 2026 · Control de cuentas, permisos y monitoreo
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/"
              prefetch={false}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-900 hover:text-slate-900"
            >
              ← Volver al mapa
            </Link>
            <button
              onClick={() => void cargarTodo()}
              disabled={cargando}
              className="hidden rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:inline-flex"
            >
              {cargando ? "Actualizando…" : "Actualizar"}
            </button>
            <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 md:inline">
              @{admin.usuario}
            </span>
            <button
              onClick={cerrarSesion}
              disabled={saliendo}
              className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-slate-700 disabled:opacity-50"
            >
              {saliendo ? "…" : "Salir"}
            </button>
          </div>
        </div>

        {/* Barra de pestañas */}
        <div className="border-t border-slate-100 bg-white">
          <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 md:px-6">
            {tabs.map((t) => {
              const activa = seccion === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSeccion(t.id)}
                  className={`flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium transition ${
                    activa
                      ? "border-slate-900 text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <span>{t.etiqueta}</span>
                  {t.conteo !== undefined && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                        activa
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {t.conteo}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
        {/* Notificación flotante */}
        {aviso && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-sm ${
              aviso.tipo === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            <span>{aviso.texto}</span>
            <button
              onClick={() => setAviso(null)}
              className="text-sm leading-none opacity-70 hover:opacity-100"
              aria-label="Cerrar aviso"
            >
              ×
            </button>
          </div>
        )}

        {/* ==================== SECCIÓN 1: RESUMEN ==================== */}
        {seccion === "resumen" && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <TarjetaKpi
                etiqueta="Cuentas registradas"
                valor={numero(resumen?.usuarios.total)}
                detalle={`${numero(resumen?.usuarios.activos)} activas · ${numero(resumen?.usuarios.sistema)} sistema / ${numero(resumen?.usuarios.registro)} registro`}
                pie={`${numero(resumen?.usuarios.sesiones_activas)} sesión(es) activa(s)${
                  (resumen?.usuarios.bloqueos_activos ?? 0) > 0
                    ? ` · ${resumen?.usuarios.bloqueos_activos} bloqueo(s)`
                    : ""
                }`}
              />
              <TarjetaKpi
                etiqueta="Base electoral CNE"
                valor={numero(resumen?.datos.resultados)}
                detalle={`${numero(resumen?.datos.territorios)} territorios · ${numero(resumen?.datos.organizaciones)} organizaciones`}
                pie="PostGIS EPSG:4326 · 3 capas publicadas"
              />
              <TarjetaKpi
                etiqueta="Validaciones e impugnaciones"
                valor={numero(resumen?.validaciones.total)}
                detalle={`${numero(resumen?.validaciones.validadas)} validadas · ${numero(resumen?.validaciones.impugnadas)} impugnadas`}
                pie={
                  resumen?.validaciones.validables
                    ? `${((resumen.validaciones.total / resumen.validaciones.validables) * 100).toFixed(1)}% de ${numero(resumen.validaciones.validables)} territorios`
                    : "Prefecto (17) y Alcalde (18)"
                }
              />
              <TarjetaKpi
                etiqueta="Suscriptores Telegram"
                valor={numero(resumen?.telegram.activos)}
                detalle={`${numero(resumen?.telegram.inactivos)} inactivos · ${
                  resumen?.telegram.usuario ? `@${resumen.telegram.usuario}` : "sin bot"
                }`}
                pie={
                  resumen?.telegram.configurado
                    ? "Bot activo y webhook configurado"
                    : "Bot sin configurar"
                }
              />
            </div>

            {/* Tabla de cobertura por dignidad */}
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Matriz de dignidades y cobertura de permisos
                  </h2>
                  <p className="text-xs text-slate-500">
                    Estado del escrutinio CNE y cuántas cuentas activas tienen lectura habilitada por dignidad.
                  </p>
                </div>
                <button
                  onClick={() => setSeccion("usuarios")}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                >
                  Gestionar permisos
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Cód.</th>
                      <th className="px-4 py-2.5">Dignidad</th>
                      <th className="px-4 py-2.5">Nivel</th>
                      <th className="px-4 py-2.5 text-right">Territorios</th>
                      <th className="px-4 py-2.5 text-right">Votos válidos</th>
                      <th className="px-4 py-2.5 text-right">Participación</th>
                      <th className="px-4 py-2.5 text-right">Actas pendientes</th>
                      <th className="px-4 py-2.5 text-right">Usuarios con acceso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(resumen?.dignidades ?? []).map((d) => (
                      <tr key={d.cod_dignidad} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-semibold text-slate-600">
                          {d.cod_dignidad}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {capitalizar(d.dignidad)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {d.nivel_mapa}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                          {numero(d.territorios)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                          {numero(d.votos_validos)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                          {pct(d.participacion)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                          {numero(d.actas_pendientes)} / {numero(d.actas_total)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <span className="inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-sky-700 ring-1 ring-sky-200">
                            {d.usuarios_habilitados}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Últimos movimientos */}
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Últimos movimientos administrativos
                </h2>
                <button
                  onClick={() => setSeccion("auditoria")}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Ver bitácora completa →
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {(resumen?.bitacora ?? []).slice(0, 6).map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-slate-900">@{b.actor_usuario}</span>{" "}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                        {b.accion}
                      </span>{" "}
                      <span className="font-medium text-slate-800">{b.objetivo}</span>
                      {b.detalle && (
                        <span className="ml-1.5 text-slate-500">— {b.detalle}</span>
                      )}
                    </div>
                    <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                      {fechaHora(b.creado_en)}
                    </span>
                  </div>
                ))}
                {(resumen?.bitacora ?? []).length === 0 && (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">
                    Aún no hay movimientos registrados en la bitácora administrativa.
                  </p>
                )}
              </div>
            </section>
          </>
        )}

        {/* ==================== SECCIÓN 2: USUARIOS Y PERMISOS ==================== */}
        {seccion === "usuarios" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Cuentas y permisos de lectura por dignidad
                </h2>
                <p className="text-xs text-slate-500">
                  Los cambios de permisos, contraseñas o suspensión aplican de inmediato en la siguiente petición.
                </p>
              </div>
              <button
                onClick={() => setModalUsuario({ modo: "crear" })}
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
              >
                + Nuevo usuario
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <input
                value={busqUsuario}
                onChange={(e) => setBusqUsuario(e.target.value)}
                placeholder="Buscar por usuario o nombre…"
                className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
              />
              <select
                value={filtroOrigen}
                onChange={(e) =>
                  setFiltroOrigen(e.target.value as "todos" | "sistema" | "registro")
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
              >
                <option value="todos">Todos los orígenes</option>
                <option value="sistema">Sistema</option>
                <option value="registro">Registro público</option>
              </select>
              <select
                value={filtroEstadoUsr}
                onChange={(e) =>
                  setFiltroEstadoUsr(e.target.value as "todos" | "activos" | "inactivos")
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
              >
                <option value="todos">Todos los estados</option>
                <option value="activos">Solo activos</option>
                <option value="inactivos">Solo suspendidos</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Usuario</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5">Dignidades habilitadas</th>
                    <th className="px-4 py-2.5 text-center">Sesiones</th>
                    <th className="px-4 py-2.5">Actualizado</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usuariosFiltrados.map((u) => {
                    const esPropio = u.usuario === admin.usuario;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-slate-900">
                              @{u.usuario}
                            </span>
                            {u.es_admin && (
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-white">
                                Admin
                              </span>
                            )}
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                                u.origen === "sistema"
                                  ? "bg-slate-100 text-slate-600"
                                  : "bg-sky-50 text-sky-700"
                              }`}
                            >
                              {u.origen === "sistema" ? "Sistema" : "Registro"}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">{u.nombre}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                                u.activo
                                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                  : "bg-slate-100 text-slate-600 ring-slate-200"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  u.activo ? "bg-emerald-500" : "bg-slate-400"
                                }`}
                              />
                              {u.activo ? "Activo" : "Suspendido"}
                            </span>
                            {u.bloqueado && (
                              <button
                                onClick={() => void desbloquearUsuario(u)}
                                className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                              >
                                Bloqueado · Desbloquear
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {u.dignidades.length === 9 ? (
                            <span className="rounded-md bg-slate-900/5 px-2 py-0.5 text-[11px] font-medium text-slate-800">
                              Todas las dignidades (9/9)
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {u.dignidades.map((c) => (
                                <span
                                  key={c}
                                  className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                                >
                                  {c} · {ETIQUETA_CORTA[c] ?? c}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-700">
                          {u.sesiones_activas}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-[11px] text-slate-500">
                          {fechaHora(u.actualizado_en)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => setModalUsuario({ modo: "editar", usuario: u })}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-900 hover:text-slate-900"
                            >
                              Editar
                            </button>
                            {!esPropio && (
                              <button
                                onClick={() => setConfirmarEliminarUsr(u)}
                                className="rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                              >
                                Eliminar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {usuariosFiltrados.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No hay usuarios que coincidan con el filtro actual.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ==================== SECCIÓN 3: VALIDACIONES ==================== */}
        {seccion === "validaciones" && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Moderación de validaciones e impugnaciones
                </h2>
                <p className="text-xs text-slate-500">
                  Revisa, corrige, exporta o depura registros de Prefecto (17) y Alcalde (18).
                </p>
              </div>
              <button
                onClick={exportarValidacionesCsv}
                disabled={validacionesFiltradas.length === 0}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-slate-900 disabled:opacity-50"
              >
                Exportar CSV ({validacionesFiltradas.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
              <input
                value={busqVal}
                onChange={(e) => setBusqVal(e.target.value)}
                placeholder="Buscar territorio, provincia o responsable…"
                className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
              />
              <select
                value={filtroDigVal}
                onChange={(e) => setFiltroDigVal(e.target.value as "todas" | "17" | "18")}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
              >
                <option value="todas">Prefecto y Alcalde</option>
                <option value="17">Solo Prefecto (17)</option>
                <option value="18">Solo Alcalde (18)</option>
              </select>
              <select
                value={filtroEstVal}
                onChange={(e) =>
                  setFiltroEstVal(e.target.value as "todos" | EstadoValidacion)
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-slate-900"
              >
                <option value="todos">Todos los estados</option>
                <option value="VALIDADO">Solo validados</option>
                <option value="IMPUGNADO">Solo impugnados</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Territorio</th>
                    <th className="px-4 py-2.5">Dignidad</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5">Observación y responsable</th>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-4 py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {validacionesFiltradas.map((v) => (
                    <tr
                      key={`${v.cod_dignidad}-${v.territorio_id}`}
                      className="hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{v.territorio}</div>
                        <div className="text-[11px] text-slate-500">
                          {[v.provincia, v.territorio_id].filter(Boolean).join(" · ")}
                        </div>
                        {v.candidato_1 && (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            1.º {v.candidato_1}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-slate-700">
                        {v.cod_dignidad === 17 ? "Prefecto (17)" : "Alcalde (18)"}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                            v.estado === "VALIDADO"
                              ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                              : "bg-rose-50 text-rose-700 ring-rose-200"
                          }`}
                        >
                          {v.estado === "VALIDADO" ? "Validado" : "Impugnado"}
                        </span>
                      </td>
                      <td className="max-w-sm px-4 py-3">
                        <p className="line-clamp-2 text-[11px] text-slate-700">
                          {v.observacion || "Sin observaciones."}
                        </p>
                        <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                          Resp.: {v.responsable}
                        </p>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-[11px] text-slate-500">
                        {fechaHora(v.actualizado_en)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setEditandoVal(v)}
                            className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-900"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => setConfirmarEliminarVal(v)}
                            className="rounded-md border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {validacionesFiltradas.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No hay validaciones registradas para este filtro.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ==================== SECCIÓN 4: TELEGRAM ==================== */}
        {seccion === "telegram" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Panel izquierdo: estado + envío de comunicado */}
            <div className="space-y-4">
              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Bot de avisos
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                      botInfo?.configurado
                        ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                        : "bg-amber-50 text-amber-700 ring-amber-200"
                    }`}
                  >
                    {botInfo?.configurado ? "Activo" : "Sin configurar"}
                  </span>
                </div>
                {botInfo?.usuario && botInfo.enlace && (
                  <div className="mt-3 space-y-2">
                    <div className="text-xs text-slate-600">
                      Bot: <span className="font-semibold">@{botInfo.usuario}</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        readOnly
                        value={botInfo.enlace}
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700"
                      />
                      <button
                        onClick={copiarEnlaceBot}
                        className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {enlaceCopiado ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                <h2 className="text-sm font-semibold text-slate-900">
                  Enviar comunicado
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Envía un aviso institucional a todos los suscritos activos o a un chat puntual.
                </p>
                <form onSubmit={enviarComunicadoTelegram} className="mt-3 space-y-3">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Destinatario
                    </span>
                    <select
                      value={destinoTg}
                      onChange={(e) => setDestinoTg(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs outline-none focus:border-slate-900"
                    >
                      <option value="todos">
                        Todos los suscriptores activos (
                        {suscriptores.filter((s) => s.activo).length})
                      </option>
                      {suscriptores.map((s) => (
                        <option key={s.chat_id} value={s.chat_id}>
                          {s.nombre || "Sin nombre"} {s.usuario ? `(${s.usuario})` : ""} ·{" "}
                          {s.activo ? "activo" : "inactivo"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Mensaje
                    </span>
                    <textarea
                      value={mensajeTg}
                      onChange={(e) => setMensajeTg(e.target.value)}
                      required
                      minLength={3}
                      maxLength={1500}
                      rows={4}
                      placeholder="Escribe el comunicado para el equipo…"
                      className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none placeholder:text-slate-400 focus:border-slate-900"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={enviandoTg || !botInfo?.configurado}
                    className="w-full rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-700 disabled:opacity-50"
                  >
                    {enviandoTg ? "Enviando…" : "Enviar por Telegram"}
                  </button>
                </form>
              </section>
            </div>

            {/* Panel derecho: tabla de suscriptores */}
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-2">
              <div className="border-b border-slate-200 px-4 py-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Suscriptores registrados ({suscriptores.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Nombre / Usuario</th>
                      <th className="px-4 py-2.5">Chat ID</th>
                      <th className="px-4 py-2.5">Estado</th>
                      <th className="px-4 py-2.5">Actualizado</th>
                      <th className="px-4 py-2.5 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suscriptores.map((s) => (
                      <tr key={s.chat_id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">
                            {s.nombre || "Sin nombre"}
                          </div>
                          {s.usuario && (
                            <div className="text-[11px] text-slate-500">{s.usuario}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                          {s.chat_id}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${
                              s.activo
                                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                                : "bg-slate-100 text-slate-600 ring-slate-200"
                            }`}
                          >
                            {s.activo ? "Activo" : "Inactivo"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 tabular-nums text-[11px] text-slate-500">
                          {fechaHora(s.actualizado_en)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              onClick={() => void alternarSuscriptor(s)}
                              className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-900"
                            >
                              {s.activo ? "Pausar" : "Activar"}
                            </button>
                            <button
                              onClick={() => void eliminarSuscriptor(s)}
                              className="rounded-md border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                            >
                              Quitar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {suscriptores.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          Aún no hay suscriptores en el bot.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* ==================== SECCIÓN 5: CAPAS Y AUDITORÍA ==================== */}
        {seccion === "auditoria" && (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Estado de capas vectoriales (PostGIS)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Monitoreo de polígonos publicados y última modificación desde QGIS.
                  </p>
                </div>
                {resumen?.datos.huella && (
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[10px] text-slate-600">
                    Huella: {resumen.datos.huella}
                  </span>
                )}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {(resumen?.datos.capas ?? []).map((c) => (
                  <div
                    key={c.capa}
                    className="rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="text-xs font-semibold capitalize text-slate-900">
                      public.{c.capa}
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-xl font-bold tabular-nums text-slate-900">
                        {numero(c.publicados)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        publicados de {numero(c.total)} ({numero(c.ocultos)} ocultos)
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400">
                      Última edición: {fechaHora(c.actualizado_en)}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Bitácora de auditoría administrativa
                  </h2>
                  <p className="text-xs text-slate-500">
                    Registro persistente en PostgreSQL de altas, cambios de permisos, moderación y comunicados.
                  </p>
                </div>
                <input
                  value={busqBitacora}
                  onChange={(e) => setBusqBitacora(e.target.value)}
                  placeholder="Filtrar acción, actor u objetivo…"
                  className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-slate-900"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Fecha</th>
                      <th className="px-4 py-2.5">Actor</th>
                      <th className="px-4 py-2.5">Acción</th>
                      <th className="px-4 py-2.5">Objetivo</th>
                      <th className="px-4 py-2.5">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bitacoraFiltrada.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-[11px] text-slate-500">
                          {fechaHora(b.creado_en)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-800">
                          @{b.actor_usuario}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                            {b.accion}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {b.objetivo}
                        </td>
                        <td className="px-4 py-2.5 text-[11px] text-slate-600">
                          {b.detalle || "—"}
                        </td>
                      </tr>
                    ))}
                    {bitacoraFiltrada.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          Sin registros de auditoría para mostrar.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* ==================== MODAL CREAR / EDITAR USUARIO ==================== */}
      {modalUsuario && (
        <ModalUsuario
          modo={modalUsuario.modo}
          inicial={modalUsuario.modo === "editar" ? modalUsuario.usuario : null}
          esPropio={
            modalUsuario.modo === "editar" &&
            modalUsuario.usuario.usuario === admin.usuario
          }
          catalogoDignidades={catalogoDignidades}
          onCerrar={() => setModalUsuario(null)}
          onGuardado={async (mensaje) => {
            setModalUsuario(null);
            notificar("ok", mensaje);
            await cargarTodo();
          }}
        />
      )}

      {/* ==================== MODAL EDITAR VALIDACIÓN ==================== */}
      {editandoVal && (
        <ModalEditarValidacion
          validacion={editandoVal}
          onCerrar={() => setEditandoVal(null)}
          onGuardado={async () => {
            setEditandoVal(null);
            notificar("ok", "Validación actualizada.");
            await cargarTodo();
          }}
        />
      )}

      {/* ==================== CONFIRMACIÓN ELIMINAR USUARIO ==================== */}
      {confirmarEliminarUsr && (
        <ModalConfirmacion
          titulo={`Eliminar usuario @${confirmarEliminarUsr.usuario}`}
          mensaje={`Esta acción eliminará la cuenta "${confirmarEliminarUsr.nombre}" y cerrará sus sesiones activas de forma permanente.`}
          textoConfirmar="Sí, eliminar cuenta"
          onCancelar={() => setConfirmarEliminarUsr(null)}
          onConfirmar={() => void eliminarUsuario(confirmarEliminarUsr)}
        />
      )}

      {/* ==================== CONFIRMACIÓN ELIMINAR VALIDACIÓN ==================== */}
      {confirmarEliminarVal && (
        <ModalConfirmacion
          titulo={`Eliminar validación de ${confirmarEliminarVal.territorio}`}
          mensaje={`Se eliminará el registro (${confirmarEliminarVal.estado}) ingresado por ${confirmarEliminarVal.responsable}.`}
          textoConfirmar="Sí, eliminar registro"
          onCancelar={() => setConfirmarEliminarVal(null)}
          onConfirmar={() => void eliminarValidacion(confirmarEliminarVal)}
        />
      )}
    </div>
  );
}

function TarjetaKpi({
  etiqueta,
  valor,
  detalle,
  pie,
}: {
  etiqueta: string;
  valor: string;
  detalle: string;
  pie: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {etiqueta}
      </div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums leading-none text-slate-900">
        {valor}
      </div>
      <div className="mt-2 text-xs text-slate-600">{detalle}</div>
      <div className="mt-1 text-[11px] text-slate-400">{pie}</div>
    </div>
  );
}

function ModalUsuario({
  modo,
  inicial,
  esPropio,
  catalogoDignidades,
  onCerrar,
  onGuardado,
}: {
  modo: "crear" | "editar";
  inicial: UsuarioAdmin | null;
  esPropio: boolean;
  catalogoDignidades: Dignidad[];
  onCerrar: () => void;
  onGuardado: (mensaje: string) => Promise<void>;
}) {
  const [usuario, setUsuario] = useState(inicial?.usuario ?? "");
  const [nombre, setNombre] = useState(inicial?.nombre ?? "");
  const [clave, setClave] = useState(modo === "crear" ? generarClaveSegura() : "");
  const [claveCopiada, setClaveCopiada] = useState(false);
  const [dignidades, setDignidades] = useState<number[]>(
    inicial?.dignidades ?? [18],
  );
  const [activo, setActivo] = useState(inicial?.activo ?? true);
  const [esAdmin, setEsAdmin] = useState(inicial?.es_admin ?? false);
  const [cerrarSesiones, setCerrarSesiones] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onCerrar]);

  const alternarDignidad = (cod: number) => {
    setDignidades((prev) =>
      prev.includes(cod)
        ? prev.filter((x) => x !== cod)
        : [...prev, cod].sort((a, b) => a - b),
    );
  };

  const copiarClave = async () => {
    if (!clave) return;
    try {
      await navigator.clipboard.writeText(clave);
      setClaveCopiada(true);
      setTimeout(() => setClaveCopiada(false), 2000);
    } catch {
      setClaveCopiada(false);
    }
  };

  const guardar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (dignidades.length === 0) {
      setError("Debes seleccionar al menos una dignidad.");
      return;
    }
    setGuardando(true);
    setError(null);

    try {
      const ruta =
        modo === "crear"
          ? "/api/admin/usuarios"
          : `/api/admin/usuarios/${inicial!.id}`;
      const metodo = modo === "crear" ? "POST" : "PATCH";
      const cuerpo =
        modo === "crear"
          ? { usuario, nombre, clave, dignidades, es_admin: esAdmin }
          : {
              nombre,
              dignidades,
              activo,
              es_admin: esAdmin,
              ...(clave.trim() ? { nuevaClave: clave } : {}),
              cerrarSesiones,
            };

      const r = await fetch(ruta, {
        method: metodo,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        throw new Error(d.error ?? "No se pudieron guardar los cambios.");
      }

      await onGuardado(
        modo === "crear"
          ? `Usuario @${usuario.trim().toLowerCase()} creado correctamente.`
          : `Permisos y datos de @${inicial!.usuario} actualizados.`,
      );
    } catch (err) {
      setError((err as Error).message);
      setGuardando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCerrar}
    >
      <div
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {modo === "crear" ? "Crear nuevo usuario" : `Editar @${inicial?.usuario}`}
            </h2>
            <p className="text-xs text-slate-500">
              Define las dignidades que esta cuenta puede leer en el geoportal.
            </p>
          </div>
          <button
            onClick={onCerrar}
            className="grid h-8 w-8 place-items-center rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50"
            aria-label="Cerrar"
          >
            ×
          </button>
        </div>

        <form onSubmit={guardar} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {modo === "crear" && (
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Usuario
                </span>
                <input
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  required
                  minLength={3}
                  maxLength={32}
                  placeholder="ej. analista.guayas"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
                />
              </label>
            )}
            <label className={`block ${modo === "editar" ? "sm:col-span-2" : ""}`}>
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Nombre completo
              </span>
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
                minLength={2}
                maxLength={120}
                placeholder="Ej. Analista Electoral"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
              />
            </label>
          </div>

          {/* Contraseña */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                {modo === "crear"
                  ? "Contraseña inicial"
                  : "Restablecer contraseña (opcional)"}
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setClave(generarClaveSegura())}
                  className="text-[11px] font-medium text-sky-700 hover:underline"
                >
                  Generar segura
                </button>
                {clave && (
                  <button
                    type="button"
                    onClick={() => void copiarClave()}
                    className="text-[11px] font-medium text-slate-600 hover:underline"
                  >
                    {claveCopiada ? "¡Copiada!" : "Copiar"}
                  </button>
                )}
              </div>
            </div>
            <input
              type="text"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              required={modo === "crear"}
              minLength={clave ? 8 : undefined}
              maxLength={128}
              placeholder={
                modo === "crear"
                  ? "Mínimo 8 caracteres"
                  : "Dejar vacío para conservar la contraseña actual"
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-slate-900"
            />
          </div>

          {/* Plantillas rápidas y checkboxes de dignidades */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Permisos de lectura por dignidad ({dignidades.length}/9)
              </span>
            </div>
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {PLANTILLAS.map((p) => (
                <button
                  key={p.nombre}
                  type="button"
                  onClick={() => setDignidades([...p.codigos])}
                  className="rounded-full border border-slate-300 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-700 hover:border-slate-900 hover:bg-white"
                >
                  {p.nombre}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {catalogoDignidades.map((d) => {
                const marcada = dignidades.includes(d.cod_dignidad);
                return (
                  <label
                    key={d.cod_dignidad}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                      marcada
                        ? "border-slate-900 bg-slate-900/5 text-slate-900"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={marcada}
                      onChange={() => alternarDignidad(d.cod_dignidad)}
                      className="h-3.5 w-3.5 accent-slate-900"
                    />
                    <span className="font-mono text-[10px] font-semibold text-slate-500">
                      {d.cod_dignidad}
                    </span>
                    <span className="truncate font-medium">
                      {capitalizar(d.dignidad)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Opciones de rol y sesión */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={esAdmin}
                disabled={esPropio}
                onChange={(e) => setEsAdmin(e.target.checked)}
                className="h-3.5 w-3.5 accent-slate-900"
              />
              <span className="font-medium text-slate-800">
                Conceder acceso al Panel de Administración (`es_admin`)
              </span>
            </label>
            {modo === "editar" && (
              <>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={activo}
                    disabled={esPropio}
                    onChange={(e) => setActivo(e.target.checked)}
                    className="h-3.5 w-3.5 accent-slate-900"
                  />
                  <span className="font-medium text-slate-800">
                    Cuenta activa (desmarcar suspende y cierra sus sesiones)
                  </span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={cerrarSesiones}
                    onChange={(e) => setCerrarSesiones(e.target.checked)}
                    className="h-3.5 w-3.5 accent-slate-900"
                  />
                  <span className="text-slate-700">
                    Forzar cierre de todas sus sesiones activas ({inicial?.sesiones_activas ?? 0})
                  </span>
                </label>
              </>
            )}
            {esPropio && (
              <p className="text-[10px] text-slate-500">
                Por seguridad, no puedes suspender ni quitar el rol de administrador a tu propia cuenta.
              </p>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              {guardando
                ? "Guardando…"
                : modo === "crear"
                  ? "Crear usuario"
                  : "Guardar cambios"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ModalEditarValidacion({
  validacion,
  onCerrar,
  onGuardado,
}: {
  validacion: ValidacionAdmin;
  onCerrar: () => void;
  onGuardado: () => Promise<void>;
}) {
  const [estado, setEstado] = useState<EstadoValidacion>(validacion.estado);
  const [observacion, setObservacion] = useState(validacion.observacion);
  const [responsable, setResponsable] = useState(validacion.responsable);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const guardar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setGuardando(true);
    setError(null);
    try {
      const r = await fetch("/api/validaciones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dignidad: validacion.cod_dignidad,
          territorioId: validacion.territorio_id,
          estado,
          observacion,
          responsable,
        }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No se pudo actualizar la validación.");
      await onGuardado();
    } catch (err) {
      setError((err as Error).message);
      setGuardando(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onCerrar}
    >
      <div
        className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-slate-900">
          Editar validación · {validacion.territorio}
        </h2>
        <p className="text-xs text-slate-500">
          {validacion.cod_dignidad === 17 ? "Prefecto (17)" : "Alcalde (18)"} ·{" "}
          {validacion.territorio_id}
        </p>

        <form onSubmit={guardar} className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Estado
            </span>
            <select
              value={estado}
              onChange={(e) => setEstado(e.target.value as EstadoValidacion)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-slate-900"
            >
              <option value="VALIDADO">Validado</option>
              <option value="IMPUGNADO">Impugnado</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Observación
            </span>
            <textarea
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              rows={3}
              required={estado === "IMPUGNADO"}
              minLength={estado === "IMPUGNADO" ? 5 : undefined}
              maxLength={1000}
              className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Responsable
            </span>
            <input
              value={responsable}
              onChange={(e) => setResponsable(e.target.value)}
              required
              maxLength={120}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-slate-900"
            />
          </label>
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCerrar}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
            >
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ModalConfirmacion({
  titulo,
  mensaje,
  textoConfirmar,
  onCancelar,
  onConfirmar,
}: {
  titulo: string;
  mensaje: string;
  textoConfirmar: string;
  onCancelar: () => void;
  onConfirmar: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      onClick={onCancelar}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-sm font-semibold text-slate-900">{titulo}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{mensaje}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onCancelar}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            onClick={onConfirmar}
            className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
          >
            {textoConfirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
