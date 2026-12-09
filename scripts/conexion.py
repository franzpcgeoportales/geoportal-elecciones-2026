"""Conexión a la base y lectura de credenciales locales.

Las credenciales viven en `.env.supabase` (raíz del proyecto, ignorado por Git).
Nunca se escriben en el código ni se suben al repositorio.
"""
from __future__ import annotations

import os
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent


def cargar_env(ruta: pathlib.Path | None = None) -> None:
    ruta = ruta or (RAIZ / ".env.supabase")
    if not ruta.exists():
        return
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#") or "=" not in linea:
            continue
        clave, valor = linea.split("=", 1)
        os.environ.setdefault(clave.strip(), valor.strip().strip('"').strip("'"))


def conectar(port: int | None = None):
    """Abre una conexión. 5432 = pooler de sesión (migraciones y cargas)."""
    import psycopg

    cargar_env()
    return psycopg.connect(
        host=os.environ["DB_HOST"],
        port=int(port or os.environ.get("DB_PORT", "5432")),
        dbname=os.environ.get("DB_NAME", "postgres"),
        user=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
        connect_timeout=20,
        prepare_threshold=None,
    )
