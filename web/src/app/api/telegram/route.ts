import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import {
  configurado,
  enlaceBot,
  enviarMensaje,
  escaparHtml,
  usuarioBot,
} from "@/lib/telegram";

type Chat = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  type?: string;
};

type Mensaje = {
  message_id?: number;
  text?: string;
  chat?: Chat;
};

type Actualizacion = {
  update_id?: number;
  message?: Mensaje;
  edited_message?: Mensaje;
};

/** Compara el secreto del webhook sin filtrar su longitud por el tiempo. */
function secretoValido(recibido: string): boolean {
  const esperado = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!esperado) return true;
  const a = createHash("sha256").update(recibido).digest();
  const b = createHash("sha256").update(esperado).digest();
  return timingSafeEqual(a, b);
}

function nombreDe(chat: Chat): string {
  return [chat.first_name, chat.last_name]
    .filter((parte): parte is string => Boolean(parte))
    .join(" ")
    .trim()
    .slice(0, 120);
}

async function contarSuscriptores(): Promise<number> {
  const fila = await consultarUna<{ total: string }>(
    `SELECT count(*)::text AS total
       FROM public.telegram_suscriptores
      WHERE activo`,
  );
  return Number(fila?.total ?? 0);
}

/** Información pública para el botón de avisos del sitio. */
export async function GET() {
  if (!configurado()) {
    return Response.json(
      {
        configurado: false,
        usuario: null,
        enlace: null,
        suscriptores: 0,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const usuario = await usuarioBot();
    const suscriptores = usuario ? await contarSuscriptores() : 0;
    return Response.json(
      {
        configurado: Boolean(usuario),
        usuario,
        enlace: usuario ? enlaceBot(usuario) : null,
        suscriptores,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/telegram", error);
    return Response.json(
      {
        configurado: false,
        usuario: null,
        enlace: null,
        suscriptores: 0,
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

/**
 * Webhook del bot: Telegram envía aquí cada mensaje.
 * /start  → guarda o reactiva el chat y responde la bienvenida.
 * /stop   → desactiva los avisos.
 * /estado → cuántas personas están suscritas.
 * Siempre responde 200 para que Telegram no reintente.
 */
export async function POST(request: NextRequest) {
  if (!configurado()) {
    return Response.json({ ok: true });
  }

  if (!secretoValido(request.headers.get("x-telegram-bot-api-secret-token") ?? "")) {
    console.warn("POST /api/telegram: secreto del webhook inválido");
    return Response.json({ ok: true });
  }

  let actualizacion: Actualizacion;
  try {
    actualizacion = (await request.json()) as Actualizacion;
  } catch {
    return Response.json({ ok: true });
  }

  const mensaje = actualizacion.message ?? actualizacion.edited_message;
  const chat = mensaje?.chat;
  if (!chat?.id) return Response.json({ ok: true });

  const chatId = String(chat.id);
  const nombre = nombreDe(chat);
  const usuario = chat.username ? `@${chat.username}`.slice(0, 64) : null;
  const texto = (mensaje?.text ?? "").trim();
  const comando = (texto.split(/\s+/)[0] ?? "").toLowerCase().split("@")[0];

  try {
    if (comando === "/start") {
      await consultar<{ chat_id: string }>(
        `INSERT INTO public.telegram_suscriptores (chat_id, nombre, usuario, activo)
         VALUES ($1::bigint, $2, $3, true)
         ON CONFLICT (chat_id) DO UPDATE
           SET nombre = EXCLUDED.nombre,
               usuario = EXCLUDED.usuario,
               activo = true,
               actualizado_en = now()`,
        [chatId, nombre, usuario],
      );
      await enviarMensaje(
        chatId,
        [
          `¡Listo${nombre ? `, ${escaparHtml(nombre)}` : ""}! 🎉`,
          "",
          "Te avisaré por aquí cada vez que se registre una <b>validación</b> o una <b>impugnación</b> en el geoportal de Elecciones 2026 (prefecto y alcalde).",
          "",
          "/estado — cuántas personas reciben los avisos",
          "/stop — dejar de recibirlos",
        ].join("\n"),
      );
    } else if (comando === "/stop") {
      await consultar<{ chat_id: string }>(
        `UPDATE public.telegram_suscriptores
            SET activo = false, actualizado_en = now()
          WHERE chat_id = $1::bigint`,
        [chatId],
      );
      await enviarMensaje(
        chatId,
        "Listo, ya no recibirás avisos. Puedes volver a activarlos con /start.",
      );
    } else if (comando === "/estado") {
      const total = await contarSuscriptores();
      await enviarMensaje(
        chatId,
        `Hay <b>${total}</b> persona(s) recibiendo avisos.`,
      );
    } else {
      await enviarMensaje(
        chatId,
        "Usa /start para recibir avisos, /estado para ver cuántos están suscritos y /stop para dejarlos.",
      );
    }
  } catch (error) {
    console.error("POST /api/telegram", error);
  }

  return Response.json({ ok: true });
}
