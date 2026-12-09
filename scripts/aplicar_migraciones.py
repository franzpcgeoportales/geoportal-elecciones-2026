"""Aplica en orden los archivos de db/migrations sobre la base configurada.

Uso:
    python scripts/aplicar_migraciones.py

Registra cada versión en public.schema_migraciones. Un archivo ya aplicado no
se vuelve a ejecutar: los cambios nuevos van en un archivo nuevo.
"""
from __future__ import annotations

import pathlib
import sys

sys.stdout.reconfigure(encoding="utf-8")

from conexion import RAIZ, conectar

MIGRACIONES = RAIZ / "db" / "migrations"


def main() -> int:
    archivos = sorted(MIGRACIONES.glob("*.sql"))
    if not archivos:
        print("No hay migraciones en", MIGRACIONES)
        return 1

    con = conectar()
    con.autocommit = True
    with con.cursor() as c:
        c.execute(
            """CREATE TABLE IF NOT EXISTS public.schema_migraciones (
                   version text PRIMARY KEY,
                   aplicada_en timestamptz NOT NULL DEFAULT now()
               )"""
        )
        aplicadas = {r[0] for r in c.execute("SELECT version FROM public.schema_migraciones")}

    for archivo in archivos:
        version = archivo.name
        if version in aplicadas:
            print(f"  = {version} (ya aplicada)")
            continue
        sql = archivo.read_text(encoding="utf-8")
        print(f"  > {version} ...", end=" ")
        try:
            with con.transaction():
                con.execute(sql)
                con.execute("INSERT INTO public.schema_migraciones (version) VALUES (%s)", (version,))
            print("OK")
        except Exception as e:  # noqa: BLE001
            print("ERROR")
            print(f"\nFalló {version}: {e}")
            return 1

    with con.cursor() as c:
        c.execute("SELECT version, aplicada_en FROM public.schema_migraciones ORDER BY version")
        print("\nMigraciones aplicadas:")
        for version, fecha in c.fetchall():
            print(f"  {version}  {fecha:%Y-%m-%d %H:%M}")
    con.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
