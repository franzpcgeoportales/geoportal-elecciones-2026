import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import { exigirSesion } from "@/lib/sesion";
import {
  configurado,
  editarMensaje,
  enlaceBot,
  enviarMensaje,
  escaparHtml,
  menuPrefecto,
  responderCallback,
  resultadosProvincia,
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

type CallbackQuery = {
  id: string;
  data?: string;
  message?: Mensaje;
};

type Actualizacion = {
  update_id?: number;
  message?: Mensaje;
  edited_message?: Mensaje;
  callback_query?: CallbackQuery;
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

/** Información del bot para el botón de avisos del sitio (requiere sesión). */
export async function GET() {
  const sesion = await exigirSesion();
  if ("respuesta" in sesion) return sesion.respuesta;

  if (!configurado()) {
    return Response.json(
      {
        configurado: false,
        usuario: null,
        enlace: null,
        suscriptores: 0,
      },
      { headers: { "Cache-Control": "private, no-store" } },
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
      { headers: { "Cache-Control": "private, no-store" } },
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
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

/**
 * Webhook del bot: Telegram envía aquí mensajes y toques de botones.
 * /start        → suscribe el chat y muestra la bienvenida.
 * /resultados   → menú de provincias (prefecto).
 * /stop, /estado, botones p:<id> y pref.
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

  const callback = actualizacion.callback_query;
  if (callback?.id) {
    await atenderCallback(callback);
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
          "También puedes consultar los resultados de prefecto por provincia.",
          "",
          "/resultados — resultados de prefecto",
          "/estado — cuántas personas reciben los avisos",
          "/stop — dejar de recibirlos",
        ].join("\n"),
        {
          inline_keyboard: [
            [{ text: "🗳️ Resultados de prefecto", callback_data: "pref" }],
          ],
        },
      );
    } else if (comando === "/resultados" || comando === "/prefecto" || comando === "/provincias") {
      const menu = await menuPrefecto();
      await enviarMensaje(chatId, menu.texto, menu.teclado);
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
        "Usa /start para recibir avisos, /resultados para consultar prefecto, /estado para ver cuántos están suscritos y /stop para dejarlos.",
      );
    }
  } catch (error) {
    console.error("POST /api/telegram", error);
  }

  return Response.json({ ok: true });
}

/** Toques de botones: menú de provincias (pref) y detalle (p:<id>). */
async function atenderCallback(callback: CallbackQuery): Promise<void> {
  const chat = callback.message?.chat;
  const messageId = callback.message?.message_id;
  const datos = callback.data ?? "";

  if (!chat?.id || !messageId) {
    await responderCallback(callback.id);
    return;
  }

  const chatId = String(chat.id);

  try {
    if (datos === "pref") {
      const menu = await menuPrefecto();
      await responderCallback(callback.id);
      const editado = await editarMensaje(chatId, messageId, menu.texto, menu.teclado);
      if (!editado) await enviarMensaje(chatId, menu.texto, menu.teclado);
      return;
    }

    if (datos.startsWith("p:")) {
      const provinciaId = datos.slice(2);
      const ficha = await resultadosProvincia(provinciaId);
      if (!ficha) {
        await responderCallback(callback.id, "No encontré esa provincia.");
        return;
      }
      await responderCallback(callback.id);
      const editado = await editarMensaje(chatId, messageId, ficha.texto, ficha.teclado);
      if (!editado) await enviarMensaje(chatId, ficha.texto, ficha.teclado);
      return;
    }

    await responderCallback(callback.id, "Opción no válida.");
  } catch (error) {
    console.error("POST /api/telegram (callback)", error);
    await responderCallback(callback.id);
  }
}
