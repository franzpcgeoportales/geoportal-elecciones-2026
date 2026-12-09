import { consultarUna } from "@/lib/servidor";

/** Ruta de salud: lee una tabla real y devuelve la huella de los datos. */
export async function GET() {
  try {
    const fila = await consultarUna<{ huella: string }>(
      "SELECT huella FROM public.v_huella",
    );
    return Response.json(
      { estado: "ok", huella: fila?.huella ?? null, ahora: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { estado: "error", mensaje: (error as Error).message },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
