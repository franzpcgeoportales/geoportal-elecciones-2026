import "server-only";
import { consultar, consultarUna } from "@/lib/servidor";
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

export type Boton = { text: string; callback_data: string };
export type Teclado = { inline_keyboard: Boton[][] };

const CONECTORES = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "el",
  "y",
  "e",
  "o",
  "u",
  "al",
  "en",
  "con",
  "por",
  "para",
  "sin",
  "que",
  "se",
  "su",
  "sus",
  "un",
  "una",
  "da",
  "do",
  "dos",
  "das",
]);

/** Siglas que el CNE escribe en mayúsculas y deben conservarse así. */
const SIGLAS = new Set([
  "ABC",
  "ADN",
  "ARI",
  "CIA",
  "CNE",
  "CPCCS",
  "CREO",
  "MINGA",
  "MOA",
  "MPCG",
  "MUPP",
  "PHD",
  "PID",
  "PSC",
  "UNIR",
]);

/**
 * Pasa las MAYÚSCULAS del CNE a un texto legible. Con `siglas` conserva las
 * siglas conocidas y los códigos con números (por ejemplo "ALIANZA 12-4").
 */
export function titulo(texto: string, siglas = false): string {
  return texto
    .split(/\s+/)
    .map((original, indice) => {
      const minuscula = original.toLowerCase();
      const limpia = minuscula.replace(/[^a-záéíóúñü]/g, "");
      if (indice > 0 && CONECTORES.has(limpia)) return minuscula;
      if (siglas && /\d/.test(original) && original === original.toUpperCase()) {
        return original;
      }
      if (siglas && SIGLAS.has(limpia.toUpperCase())) return original;
      return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
    })
    .join(" ");
}

/** Nombres con tilde para el bot; el CNE los guarda sin acentos. */
const NOMBRE_PROVINCIA: Record<string, string> = {
  "PRO-1": "Azuay",
  "PRO-2": "Bolívar",
  "PRO-3": "Cañar",
  "PRO-4": "Carchi",
  "PRO-5": "Cotopaxi",
  "PRO-6": "Chimborazo",
  "PRO-7": "El Oro",
  "PRO-8": "Esmeraldas",
  "PRO-9": "Guayas",
  "PRO-10": "Imbabura",
  "PRO-11": "Loja",
  "PRO-12": "Los Ríos",
  "PRO-13": "Manabí",
  "PRO-14": "Morona Santiago",
  "PRO-15": "Napo",
  "PRO-16": "Pastaza",
  "PRO-17": "Pichincha",
  "PRO-18": "Tungurahua",
  "PRO-19": "Zamora Chinchipe",
  "PRO-21": "Sucumbíos",
  "PRO-22": "Orellana",
  "PRO-23": "Santo Domingo de los Tsáchilas",
  "PRO-24": "Santa Elena",
};

/** Nombre legible de una provincia; si no está en la lista, lo deduce. */
function provincia(id: string, respaldo: string): string {
  return NOMBRE_PROVINCIA[id] ?? titulo(respaldo);
}

const nf = new Intl.NumberFormat("es-EC");

function votos(valor: number | string | null): string {
  const numero = Number(valor);
  return Number.isFinite(numero) ? nf.format(numero) : "—";
}

function pct(valor: number | string | null): string {
  const numero = Number(valor);
  return Number.isFinite(numero) ? `${numero.toFixed(1).replace(".", ",")} %` : "—";
}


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

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** Fecha corta y sin ambigüedad: "1 dic 2026, 08:05". */
function fecha(texto: string): string {
  const valor = new Date(texto);
  if (Number.isNaN(valor.getTime())) return "sin fecha";
  const partes = new Intl.DateTimeFormat("es-EC", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Guayaquil",
  }).formatToParts(valor);
  const dato = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  const mes = MESES[Number(dato("month")) - 1] ?? "";
  const hora = dato("hour").padStart(2, "0");
  const minuto = dato("minute").padStart(2, "0");
  return `${dato("day")} ${mes} ${dato("year")}, ${hora}:${minuto}`;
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
  teclado?: Teclado,
): Promise<ResultadoEnvio> {
  try {
    const respuesta = await llamar("sendMessage", {
      chat_id: String(chatId),
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(teclado ? { reply_markup: teclado } : {}),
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

/** Responde al toque de un botón (quita el relojito en el celular). */
export async function responderCallback(
  callbackId: string,
  texto?: string,
): Promise<void> {
  try {
    await llamar("answerCallbackQuery", {
      callback_query_id: callbackId,
      ...(texto ? { text: texto } : {}),
    });
  } catch (error) {
    console.error("Telegram answerCallbackQuery:", error);
  }
}

/** Edita el mensaje de un botón. Devuelve false si conviene enviar uno nuevo. */
export async function editarMensaje(
  chatId: string | number,
  messageId: number,
  html: string,
  teclado?: Teclado,
): Promise<boolean> {
  try {
    const respuesta = await llamar("editMessageText", {
      chat_id: String(chatId),
      message_id: messageId,
      text: html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(teclado ? { reply_markup: teclado } : {}),
    });
    if (respuesta.ok) return true;
    const detalle = (respuesta.description ?? "").toLowerCase();
    if (detalle.includes("message is not modified")) return true;
    if (detalle.includes("message to edit not found")) return false;
    console.error("Telegram editMessageText:", respuesta.description);
    return false;
  } catch (error) {
    console.error("Telegram editMessageText:", error);
    return false;
  }
}

const ID_PROVINCIA = /^PRO-\d{1,3}$/;

/** Menú con las provincias para consultar prefecto. */
export async function menuPrefecto(): Promise<{
  texto: string;
  teclado: Teclado;
}> {
  const provincias = await consultar<{
    territorio_id: string;
    territorio: string;
    corte_cne: string | null;
  }>(
    `SELECT territorio_id, territorio, corte_cne
       FROM public.territorios
      WHERE cod_dignidad = 17 AND nivel = 'PROVINCIA'
      ORDER BY territorio`,
  );

  provincias.sort((a, b) =>
    provincia(a.territorio_id, a.territorio).localeCompare(
      provincia(b.territorio_id, b.territorio),
      "es",
    ),
  );

  const botones: Boton[] = provincias.map((p) => ({
    text: provincia(p.territorio_id, p.territorio),
    callback_data: `p:${p.territorio_id}`,
  }));
  const filas: Boton[][] = [];
  for (let i = 0; i < botones.length; i += 2) {
    filas.push(botones.slice(i, i + 2));
  }

  const corte = provincias.find((p) => p.corte_cne)?.corte_cne;
  return {
    texto: [
      "🗳️ <b>Resultados de prefecto</b>",
      corte ? `Corte CNE: ${fecha(corte)}` : "",
      "",
      "Elige una provincia:",
    ]
      .filter((linea) => linea !== "")
      .join("\n"),
    teclado: { inline_keyboard: filas },
  };
}

/** Detalle de una provincia: top 3, participación y actas. */
export async function resultadosProvincia(id: string): Promise<{
  texto: string;
  teclado: Teclado;
} | null> {
  if (!ID_PROVINCIA.test(id)) return null;

  const [provinciaFila, candidatos] = await Promise.all([
    consultarUna<{
      territorio: string;
      n_opciones: number | null;
      participacion: number | string | null;
      actas_pendientes: number | null;
      actas_total: number | null;
      corte_cne: string | null;
    }>(
      `SELECT territorio,
              n_opciones,
              participacion::float8 AS participacion,
              actas_pendientes,
              (actas_validas + actas_novedad + actas_pendientes) AS actas_total,
              corte_cne
         FROM public.territorios
        WHERE cod_dignidad = 17
          AND nivel = 'PROVINCIA'
          AND territorio_id = $1`,
      [id],
    ),
    consultar<{
      puesto: number;
      candidato: string;
      organizacion: string;
      votos: number | string;
      porcentaje: number | string;
    }>(
      `SELECT puesto, candidato, organizacion, votos, porcentaje::float8 AS porcentaje
         FROM public.resultados
        WHERE cod_dignidad = 17 AND territorio_id = $1
        ORDER BY puesto
        LIMIT 3`,
      [id],
    ),
  ]);

  if (!provinciaFila) return null;

  const medallas = ["🥇", "🥈", "🥉"];
  const lineas = [
    `🗳️ <b>Prefecto — ${escaparHtml(provincia(id, provinciaFila.territorio))}</b>`,
    provinciaFila.corte_cne ? `Corte CNE: ${fecha(provinciaFila.corte_cne)}` : "",
    "",
  ];

  if (candidatos.length === 0) {
    lineas.push("Aún no hay resultados cargados para esta provincia.");
  } else {
    candidatos.forEach((c, i) => {
      lineas.push(
        `${medallas[i]} <b>${escaparHtml(titulo(c.candidato))}</b>`,
        `${escaparHtml(titulo(c.organizacion, true))}`,
        `${votos(c.votos)} votos · ${pct(c.porcentaje)}`,
      );
      if (i < candidatos.length - 1) lineas.push("");
    });
    const restantes = Math.max(Number(provinciaFila.n_opciones ?? 0) - candidatos.length, 0);
    if (restantes > 0) {
      lineas.push("", `…y ${restantes} candidato(s) más en el geoportal.`);
    }
  }

  const pendientes = Number(provinciaFila.actas_pendientes ?? 0);
  const total = Number(provinciaFila.actas_total ?? 0);
  lineas.push(
    "",
    `📊 Participación: ${pct(provinciaFila.participacion)}`,
    pendientes > 0
      ? `📋 Actas: ${votos(total - pendientes)}/${votos(total)} · ${votos(pendientes)} pendiente(s)`
      : `📋 Actas: ${votos(total)} contabilizadas`,
  );

  return {
    texto: lineas.filter((linea, i) => !(linea === "" && i === lineas.length - 1)).join("\n"),
    teclado: {
      inline_keyboard: [
        [
          { text: "⬅️ Otras provincias", callback_data: "pref" },
          { text: "🔄 Actualizar", callback_data: `p:${id}` },
        ],
      ],
    },
  };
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
