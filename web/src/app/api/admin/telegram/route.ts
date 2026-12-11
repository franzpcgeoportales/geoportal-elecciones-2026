import type { NextRequest } from "next/server";
import { consultar, consultarUna } from "@/lib/servidor";
import { exigirAdmin, registrarBitacora } from "@/lib/sesion";
import {
  configurado,
  enlaceBot,
  enviarMensaje,
  escaparHtml,
  usuarioBot,
} from "@/lib/telegram";
import type { SuscriptorTelegram } from "@/lib/tipos";

const HEADERS = { "Cache-Control": "private, no-store" };

/** Lista todos los suscriptores del bot de Telegram y su configuración actual. */
export async function GET() {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  try {
    const [suscriptores, usuario] = await Promise.all([
      consultar<SuscriptorTelegram>(`
        SELECT chat_id::text AS chat_id,
               nombre,
               usuario,
               activo,
               creado_en,
               actualizado_en
          FROM public.telegram_suscriptores
         ORDER BY activo DESC, actualizado_en DESC
      `),
      configurado() ? usuarioBot() : Promise.resolve(null),
    ]);

    return Response.json(
      {
        bot: {
          configurado: Boolean(configurado() && usuario),
          usuario,
          enlace: usuario ? enlaceBot(usuario) : null,
        },
        suscriptores,
      },
      { headers: HEADERS },
    );
  } catch (error) {
    console.error("GET /api/admin/telegram", error);
    return Response.json(
      { error: "No se pudieron consultar los suscriptores de Telegram." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Activa o desactiva un suscriptor del bot. */
export async function PATCH(request: NextRequest) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400, headers: HEADERS });
  }

  const chatId = typeof cuerpo.chatId === "string" ? cuerpo.chatId.trim() : "";
  if (!/^-?\d{1,20}$/.test(chatId)) {
    return Response.json({ error: "chatId no válido." }, { status: 400, headers: HEADERS });
  }
  const activo = Boolean(cuerpo.activo);

  try {
    const fila = await consultarUna<SuscriptorTelegram>(
      `UPDATE public.telegram_suscriptores
          SET activo = $1
        WHERE chat_id = $2::bigint
      RETURNING chat_id::text AS chat_id, nombre, usuario, activo, creado_en, actualizado_en`,
      [activo, chatId],
    );

    if (!fila) {
      return Response.json({ error: "Suscriptor no encontrado." }, { status: 404, headers: HEADERS });
    }

    await registrarBitacora(
      acceso.usuario.usuario,
      "telegram.suscriptor",
      fila.usuario || fila.nombre || `chat ${chatId}`,
      activo ? "Reactivado" : "Desactivado",
    );

    return Response.json({ suscriptor: fila }, { headers: HEADERS });
  } catch (error) {
    console.error("PATCH /api/admin/telegram", error);
    return Response.json(
      { error: "No se pudo actualizar el suscriptor." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Elimina un suscriptor de la tabla. */
export async function DELETE(request: NextRequest) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  let chatId = (request.nextUrl.searchParams.get("chatId") ?? "").trim();
  if (!chatId) {
    const cuerpo = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    chatId = typeof cuerpo.chatId === "string" ? cuerpo.chatId.trim() : "";
  }

  if (!/^-?\d{1,20}$/.test(chatId)) {
    return Response.json({ error: "chatId no válido." }, { status: 400, headers: HEADERS });
  }

  try {
    const eliminado = await consultarUna<{ nombre: string; usuario: string | null }>(
      `DELETE FROM public.telegram_suscriptores
        WHERE chat_id = $1::bigint
      RETURNING nombre, usuario`,
      [chatId],
    );

    if (!eliminado) {
      return Response.json({ error: "Suscriptor no encontrado." }, { status: 404, headers: HEADERS });
    }

    await registrarBitacora(
      acceso.usuario.usuario,
      "telegram.eliminar",
      eliminado.usuario || eliminado.nombre || `chat ${chatId}`,
      "Suscriptor eliminado desde el panel",
    );

    return Response.json({ ok: true }, { headers: HEADERS });
  } catch (error) {
    console.error("DELETE /api/admin/telegram", error);
    return Response.json(
      { error: "No se pudo eliminar el suscriptor." },
      { status: 500, headers: HEADERS },
    );
  }
}

/** Envía un comunicado desde el panel a todos los suscriptores activos o a un chat puntual. */
export async function POST(request: NextRequest) {
  const acceso = await exigirAdmin();
  if ("respuesta" in acceso) return acceso.respuesta;

  if (!configurado()) {
    return Response.json(
      { error: "El bot de Telegram no está configurado en el servidor." },
      { status: 503, headers: HEADERS },
    );
  }

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400, headers: HEADERS });
  }

  const mensaje = typeof cuerpo.mensaje === "string" ? cuerpo.mensaje.trim() : "";
  const chatId = typeof cuerpo.chatId === "string" ? cuerpo.chatId.trim() : "";

  if (mensaje.length < 3 || mensaje.length > 1500) {
    return Response.json(
      { error: "El mensaje debe tener entre 3 y 1500 caracteres." },
      { status: 400, headers: HEADERS },
    );
  }
  if (chatId && !/^-?\d{1,20}$/.test(chatId)) {
    return Response.json({ error: "chatId no válido." }, { status: 400, headers: HEADERS });
  }

  try {
    const destinatarios = chatId
      ? [{ chat_id: chatId }]
      : await consultar<{ chat_id: string }>(
          `SELECT chat_id::text AS chat_id
             FROM public.telegram_suscriptores
            WHERE activo
            ORDER BY creado_en`,
        );

    if (destinatarios.length === 0) {
      return Response.json(
        { error: "No hay suscriptores activos para enviar el comunicado." },
        { status: 400, headers: HEADERS },
      );
    }

    const html = [
      "📢 <b>Comunicado — Geoportal Elecciones 2026</b>",
      "",
      escaparHtml(mensaje),
    ].join("\n");

    let enviados = 0;
    const bloqueados: string[] = [];
    const tamanoLote = 20;

    for (let i = 0; i < destinatarios.length; i += tamanoLote) {
      const lote = destinatarios.slice(i, i + tamanoLote);
      const resultados = await Promise.all(
        lote.map(async (d) => ({
          chatId: d.chat_id,
          estado: await enviarMensaje(d.chat_id, html),
        })),
      );
      for (const r of resultados) {
        if (r.estado === "ok") enviados += 1;
        if (r.estado === "bloqueado") bloqueados.push(r.chatId);
      }
    }

    if (bloqueados.length > 0) {
      await consultar(
        `UPDATE public.telegram_suscriptores
            SET activo = false, actualizado_en = now()
          WHERE chat_id = ANY($1::bigint[])`,
        [bloqueados],
      ).catch(() => undefined);
    }

    await registrarBitacora(
      acceso.usuario.usuario,
      "telegram.comunicado",
      chatId ? `chat ${chatId}` : `${destinatarios.length} suscriptores`,
      `Enviados ${enviados}/${destinatarios.length}: ${mensaje.slice(0, 120)}`,
    );

    return Response.json(
      { enviados, total: destinatarios.length },
      { headers: HEADERS },
    );
  } catch (error) {
    console.error("POST /api/admin/telegram", error);
    return Response.json(
      { error: "No se pudo enviar el comunicado." },
      { status: 500, headers: HEADERS },
    );
  }
}
