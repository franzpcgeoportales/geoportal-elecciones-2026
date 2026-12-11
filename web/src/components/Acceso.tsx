"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Modo = "login" | "registro";

export default function Acceso() {
  const router = useRouter();
  const [modo, setModo] = useState<Modo>("login");
  const [usuario, setUsuario] = useState("");
  const [nombre, setNombre] = useState("");
  const [clave, setClave] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cambiarModo = (nuevo: Modo) => {
    setModo(nuevo);
    setError(null);
  };

  const enviar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setEnviando(true);
    setError(null);

    try {
      const ruta = modo === "login" ? "/api/sesion" : "/api/registro";
      const cuerpo =
        modo === "login"
          ? { usuario, clave }
          : { usuario, nombre, clave };

      const respuesta = await fetch(ruta, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      });

      const datos = (await respuesta.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!respuesta.ok) {
        throw new Error(
          datos.error ??
            (modo === "login"
              ? "No se pudo iniciar sesión."
              : "No se pudo completar el registro."),
        );
      }

      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setEnviando(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[#f4f6f8]">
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
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200">
          PRELIMINAR
        </span>
      </header>

      <main className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-slate-900">
              Acceso al geoportal
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Cada cuenta habilita la lectura únicamente de las dignidades asignadas.
            </p>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => cambiarModo("login")}
              className={`rounded-md py-2 transition ${
                modo === "login"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => cambiarModo("registro")}
              className={`rounded-md py-2 transition ${
                modo === "registro"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Registrarse
            </button>
          </div>

          {modo === "registro" && (
            <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs leading-relaxed text-sky-900">
              Las cuentas creadas por registro público tienen permiso de lectura{" "}
              <b>únicamente para la dignidad de Alcalde</b>.
            </div>
          )}

          <form onSubmit={enviar} className="flex flex-col gap-3.5">
            {modo === "registro" && (
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Nombre completo
                </span>
                <input
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  placeholder="Ej. María Pérez"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-900"
                />
              </label>
            )}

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
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={modo === "login" ? "Tu nombre de usuario" : "Ej. maria.perez"}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-900"
              />
              {modo === "registro" && (
                <span className="mt-1 block text-[11px] text-slate-400">
                  3 a 32 caracteres: minúsculas, números, punto, guion o guion bajo.
                </span>
              )}
            </label>

            <label className="block">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Contraseña
              </span>
              <input
                type="password"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                required
                minLength={modo === "registro" ? 8 : 1}
                maxLength={128}
                autoComplete={modo === "login" ? "current-password" : "new-password"}
                placeholder={
                  modo === "registro" ? "Mínimo 8 caracteres" : "Ingresa tu contraseña"
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-900"
              />
            </label>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={enviando}
              className="mt-1 w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-60"
            >
              {enviando
                ? modo === "login"
                  ? "Verificando…"
                  : "Creando cuenta…"
                : modo === "login"
                  ? "Ingresar"
                  : "Crear cuenta e ingresar"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
