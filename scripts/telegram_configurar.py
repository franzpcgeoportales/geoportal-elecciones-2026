"""Configura el bot de Telegram del geoportal y prueba el envío de avisos.

Uso:
    python scripts/telegram_configurar.py                 # webhook de producción
    python scripts/telegram_configurar.py --url https://mi-dominio/api/telegram
    python scripts/telegram_configurar.py --probar 123456789
    python scripts/telegram_configurar.py --info
    python scripts/telegram_configurar.py --borrar

Lee TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET y TELEGRAM_BOT_USUARIO de
web/.env.local (o de las variables de entorno). No imprime el token.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")

RAIZ = pathlib.Path(__file__).resolve().parents[1]
ENV_LOCAL = RAIZ / "web" / ".env.local"
SITIO = "https://geoportal-elecciones-2026.vercel.app"
API = "https://api.telegram.org"


def leer_env() -> None:
    """Carga web/.env.local sin pisar lo que ya venga del entorno."""
    if not ENV_LOCAL.exists():
        return
    for linea in ENV_LOCAL.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        clave = clave.strip()
        if clave and clave not in os.environ:
            os.environ[clave] = valor.strip()


def llamar(metodo: str, datos: dict | None = None) -> dict:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if not token:
        raise SystemExit(
            "Falta TELEGRAM_BOT_TOKEN. Agrégalo a web/.env.local o al entorno."
        )
    cuerpo = json.dumps(datos or {}).encode("utf-8")
    peticion = urllib.request.Request(
        f"{API}/bot{token}/{metodo}",
        data=cuerpo,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(peticion, timeout=20) as respuesta:
            return json.loads(respuesta.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        detalle = error.read().decode("utf-8", "replace")
        raise SystemExit(f"Telegram respondió HTTP {error.code}: {detalle}") from error


def main() -> int:
    leer_env()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--url",
        default=f"{SITIO}/api/telegram",
        help="URL pública del webhook (por defecto, producción).",
    )
    parser.add_argument(
        "--probar",
        metavar="CHAT_ID",
        help="Envía un mensaje de prueba a ese chat.",
    )
    parser.add_argument(
        "--info", action="store_true", help="Solo muestra getMe y getWebhookInfo."
    )
    parser.add_argument(
        "--borrar", action="store_true", help="Elimina el webhook configurado."
    )
    args = parser.parse_args()

    yo = llamar("getMe").get("result", {})
    print(f"Bot: @{yo.get('username')} ({yo.get('first_name')})")

    if args.probar:
        respuesta = llamar(
            "sendMessage",
            {
                "chat_id": str(args.probar),
                "text": "✅ Prueba del geoportal Elecciones 2026: los avisos llegarán aquí.",
                "parse_mode": "HTML",
            },
        )
        print("Mensaje de prueba:", "enviado" if respuesta.get("ok") else respuesta)
        return 0

    if args.borrar:
        print("Webhook eliminado:", llamar("deleteWebhook").get("ok"))
        return 0

    if not args.info:
        secreto = os.environ.get("TELEGRAM_WEBHOOK_SECRET", "").strip()
        datos: dict = {
            "url": args.url,
            "allowed_updates": ["message", "callback_query"],
            "drop_pending_updates": True,
        }
        if secreto:
            datos["secret_token"] = secreto
        resultado = llamar("setWebhook", datos)
        if not resultado.get("ok"):
            print("No se pudo configurar el webhook:", resultado)
            return 1
        print("Webhook configurado en", args.url)
        comandos = llamar(
            "setMyCommands",
            {
                "commands": [
                    {
                        "command": "resultados",
                        "description": "Resultados de prefecto por provincia",
                    },
                    {
                        "command": "start",
                        "description": "Suscribirse a los avisos",
                    },
                    {
                        "command": "estado",
                        "description": "Ver cuántos están suscritos",
                    },
                    {
                        "command": "stop",
                        "description": "Dejar de recibir avisos",
                    },
                ]
            },
        )
        print("Comandos del menú:", "OK" if comandos.get("ok") else comandos)
        if not secreto:
            print(
                "Aviso: TELEGRAM_WEBHOOK_SECRET está vacío; el webhook acepta "
                "cualquier origen."
            )

    info = llamar("getWebhookInfo").get("result", {})
    print("Webhook actual:", info.get("url") or "(sin configurar)")
    if info.get("last_error_message"):
        print("Último error:", info["last_error_message"])
    print("Mensajes pendientes:", info.get("pending_update_count", 0))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
