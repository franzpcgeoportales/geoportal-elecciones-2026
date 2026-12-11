import "server-only";
import { consultar } from "@/lib/servidor";
import type { Validacion } from "@/lib/tipos";

/**
 * Envío de avisos por Telegram.
 *
 * El token del bot vive solo en el servidor (`TELEGRAM_BOT_TOKEN`). El webhook
 * (`/api/telegram`) guarda el `chat_id` de quien pulsa Iniciar y desde aquí se
 * manda un mensaje a todos los suscriptores activos cuando se guarda una
 * validación o impugnación.
 */

const API = "https://api.telegram.org";

type Respuesta<T> = {
  ok: boolean;
  result?: T;
  description?: string;
};

export type ResultadoEnvio = "ok" | "bloqueado" | "error";

function token(): string {
  const valor = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!valor) {
    throw new Error("Falta TELEGRAM_BOT_TOKEN en el servidor.");
  }
  return valor;
}

export function configurado(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
}

async function llamar<T>(
  metodo: string,
  cuerpo: Record<string, unknown>,
): Promise<Respuesta<T>> {
  const respuesta = await fetch(`${API}/bot${token()}/${metodo}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  return (await respuesta.json().catch(() => ({ ok: false }))) as Respuesta<T>;
}

/** Escapa el texto para el modo HTML de Telegram. */
export function escaparHtml(texto: string): string {
  return texto
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function fecha(texto: string): string {
  const valor = new Date(texto);
  if (Number.isNaN(valor.getTime())) return "sin fecha";
  return new Intl.DateTimeFormat("es-EC", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Guayaquil",
  }).format(valor);
}

const DIGNIDAD: Record<number, string> = {
  17: "Prefecto y viceprefecto",
  18: "Alcalde",
};

/** Texto del aviso que se manda al celular. */
export function mensajeValidacion(v: Validacion): string {
  const impugnado = v.estado === "IMPUGNADO";
  const ubicacion =
    [v.canton, v.provincia].filter(Boolean).join(" · ") || v.territorio;
  const lineas = [
    impugnado
      ? "🚩 <b>Resultado impugnado</b>"
      : "✅ <b>Resultado validado</b>",
    `<b>${escaparHtml(DIGNIDAD[v.cod_dignidad] ?? "Resultado")}</b> — ${escaparHtml(ubicacion)}`,
    "",
    `👤 Responsable: ${escaparHtml(v.responsable)}`,
  ];
  if (v.observacion) {
    lineas.push(`📝 ${escaparHtml(v.observacion)}`);
  }
  lineas.push(`🕒 ${fecha(v.actualizado_en)}`);
  return lineas.join("\n");
}

/** Envía un mensaje a un chat. Un chat bloqueado se desactiva más arriba. */
export async function enviarMensaje(
  chatId: string | number,
  html: string,
): Promise<ResultadoEnvio> {
  try {
    const respuesta = await llamar("sendMessage", {
      chat_id: String(chatId),
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    if (respuesta.ok) return "ok";

    const detalle = (respuesta.description ?? "").toLowerCase();
    if (
      detalle.includes("blocked") ||
      detalle.includes("chat not found") ||
      detalle.includes("deactivated")
    ) {
      return "bloqueado";
    }
    console.error("Telegram sendMessage:", respuesta.description);
    return "error";
  } catch (error) {
    console.error("Telegram sendMessage:", error);
    return "error";
  }
}

/** Manda el aviso a todos los suscriptores activos, en lotes pequeños. */
export async function notificarValidacion(
  v: Validacion,
): Promise<{ enviados: number; total: number }> {
  if (!configurado()) return { enviados: 0, total: 0 };

  const filas = await consultar<{ chat_id: string }>(
    `SELECT chat_id::text AS chat_id
       FROM public.telegram_suscriptores
      WHERE activo
      ORDER BY creado_en`,
  );
  if (filas.length === 0) return { enviados: 0, total: 0 };

  const texto = mensajeValidacion(v);
  const bloqueados: string[] = [];
  let enviados = 0;
  const tamanoLote = 20;

  for (let i = 0; i < filas.length; i += tamanoLote) {
    const lote = filas.slice(i, i + tamanoLote);
    const resultados = await Promise.all(
      lote.map(async (fila) => ({
        chatId: fila.chat_id,
        estado: await enviarMensaje(fila.chat_id, texto),
      })),
    );
    for (const resultado of resultados) {
      if (resultado.estado === "ok") enviados += 1;
      if (resultado.estado === "bloqueado") bloqueados.push(resultado.chatId);
    }
  }

  if (bloqueados.length > 0) {
    await consultar<{ chat_id: string }>(
      `UPDATE public.telegram_suscriptores
          SET activo = false, actualizado_en = now()
        WHERE chat_id = ANY($1::bigint[])`,
      [bloqueados],
    ).catch((error) => console.error("Telegram desactivar chats:", error));
  }

  return { enviados, total: filas.length };
}

let cacheUsuario: string | null = null;

/** Nombre de usuario del bot (sin @), para armar el enlace de invitación. */
export async function usuarioBot(): Promise<string | null> {
  const fijo = process.env.TELEGRAM_BOT_USUARIO?.trim().replace(/^@/, "");
  if (fijo) return fijo;
  if (cacheUsuario) return cacheUsuario;
  if (!configurado()) return null;

  try {
    const respuesta = await llamar<{ username?: string }>("getMe", {});
    const usuario = respuesta.ok ? (respuesta.result?.username ?? "").trim() : "";
    if (!usuario) {
      console.error("Telegram getMe:", respuesta.description);
      return null;
    }
    cacheUsuario = usuario;
    return usuario;
  } catch (error) {
    console.error("Telegram getMe:", error);
    return null;
  }
}

/** Enlace para compartir. Abrirlo lleva al bot con el botón Iniciar listo. */
export function enlaceBot(usuario: string): string {
  return `https://t.me/${usuario}?start=elecciones2026`;
}
