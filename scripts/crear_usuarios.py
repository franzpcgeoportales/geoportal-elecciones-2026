"""Crea o actualiza los 5 usuarios del sistema con permisos por dignidad.

Uso:
    python scripts/crear_usuarios.py              # crea o conserva credenciales
    python scripts/crear_usuarios.py --regenerar  # rota las 5 contraseñas
    python scripts/crear_usuarios.py --mostrar    # imprime la tabla en consola

Las contraseñas generadas se guardan solo en `CREDENCIALES_USUARIOS.md`
(ignorado por Git gracias a `CREDENCIALES*.md`). El hash en PostgreSQL usa
`scrypt$16384$8$1$<salt_hex>$<hash_hex>`, compatible con `node:crypto`.
"""

from __future__ import annotations

import argparse
import hashlib
import secrets
import sys
from datetime import datetime, timezone

sys.stdout.reconfigure(encoding="utf-8")

from conexion import RAIZ, conectar

ARCHIVO_CREDENCIALES = RAIZ / "CREDENCIALES_USUARIOS.md"
ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"

DIGNIDAD_ETIQUETA: dict[int, str] = {
    17: "Prefecto y viceprefecto (17)",
    18: "Alcalde (18)",
    19: "Concejales urbanos (19)",
    20: "Concejales rurales (20)",
    21: "Concejales urbanos por circunscripción (21)",
    22: "Vocales de junta parroquial rural (22)",
    23: "CPCCS - Mujeres (23)",
    24: "CPCCS - Hombres (24)",
    25: "CPCCS - Pueblos, nacionalidades y exterior (25)",
}

USUARIOS_SISTEMA: list[dict] = [
    {
        "usuario": "admin",
        "nombre": "Administrador General",
        "dignidades": [17, 18, 19, 20, 21, 22, 23, 24, 25],
        "perfil": "Todas las dignidades (17–25)",
        "es_admin": True,
    },
    {
        "usuario": "autoridades",
        "nombre": "Analista Prefectos y Alcaldes",
        "dignidades": [17, 18],
        "perfil": "Prefecto (17) y Alcalde (18)",
        "es_admin": False,
    },
    {
        "usuario": "concejales",
        "nombre": "Analista Concejales",
        "dignidades": [19, 20, 21],
        "perfil": "Concejales urbanos, rurales y por circunscripción (19–21)",
        "es_admin": False,
    },
    {
        "usuario": "parroquial",
        "nombre": "Analista Juntas Parroquiales",
        "dignidades": [22],
        "perfil": "Vocales de junta parroquial rural (22)",
        "es_admin": False,
    },
    {
        "usuario": "cpccs",
        "nombre": "Analista CPCCS",
        "dignidades": [23, 24, 25],
        "perfil": "CPCCS Mujeres, Hombres y Pueblos/Exterior (23–25)",
        "es_admin": False,
    },
]


def generar_clave() -> str:
    sufijo = "".join(secrets.choice(ALFABETO) for _ in range(8))
    return f"Geo26-{sufijo}"


def hash_clave(clave: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(
        clave.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=64,
    )
    return f"scrypt$16384$8$1${salt.hex()}${dk.hex()}"


def leer_claves_existentes() -> dict[str, str]:
    """Lee contraseñas previas desde CREDENCIALES_USUARIOS.md si existe."""
    if not ARCHIVO_CREDENCIALES.exists():
        return {}
    claves: dict[str, str] = {}
    for linea in ARCHIVO_CREDENCIALES.read_text(encoding="utf-8").splitlines():
        partes = [p.strip() for p in linea.strip().strip("|").split("|")]
        if len(partes) >= 3 and partes[0].startswith("`") and partes[2].startswith("`"):
            usuario = partes[0].strip("`")
            clave = partes[2].strip("`")
            if usuario and clave:
                claves[usuario] = clave
    return claves


def escribir_archivo_credenciales(filas: list[dict]) -> None:
    fecha = datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M")
    lineas = [
        "# CREDENCIALES_USUARIOS.md (local — fuera de Git)",
        "",
        f"Generado: `{fecha}`. Este archivo está cubierto por `CREDENCIALES*.md` en `.gitignore`.",
        "",
        "| Usuario | Nombre | Contraseña | Dignidades permitidas |",
        "|---|---|---|---|",
    ]
    for f in filas:
        codigos = ", ".join(str(c) for c in f["dignidades"])
        lineas.append(
            f"| `{f['usuario']}` | {f['nombre']} | `{f['clave']}` | {f['perfil']} (`{codigos}`) |"
        )
    lineas.extend(
        [
            "",
            "## Registro público",
            "",
            "Cualquier persona puede crear una cuenta desde la pestaña **Registrarse** en la pantalla de acceso.",
            "Las cuentas creadas por registro público reciben automáticamente permiso de lectura únicamente para **Alcalde (`18`)**.",
            "",
        ]
    )
    ARCHIVO_CREDENCIALES.write_text("\n".join(lineas), encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--regenerar",
        action="store_true",
        help="Genera nuevas contraseñas para los 5 usuarios del sistema.",
    )
    parser.add_argument(
        "--mostrar",
        action="store_true",
        help="Imprime los usuarios y contraseñas en consola.",
    )
    args = parser.parse_args()

    claves_previas = {} if args.regenerar else leer_claves_existentes()

    con = conectar()
    resultados: list[dict] = []
    try:
        with con.transaction():
            with con.cursor() as cur:
                cur.execute("SELECT usuario FROM public.usuarios WHERE origen = 'sistema'")
                existentes = {r[0] for r in cur.fetchall()}

                for item in USUARIOS_SISTEMA:
                    usuario = item["usuario"]
                    clave = claves_previas.get(usuario)
                    debe_actualizar_clave = args.regenerar or usuario not in existentes or not clave
                    if not clave:
                        clave = generar_clave()
                        debe_actualizar_clave = True

                    if debe_actualizar_clave:
                        clave_hash = hash_clave(clave)
                        cur.execute(
                            """
                            INSERT INTO public.usuarios
                              (usuario, nombre, clave_hash, dignidades, origen, activo, es_admin)
                            VALUES (%s, %s, %s, %s::smallint[], 'sistema', true, %s)
                            ON CONFLICT (usuario) DO UPDATE
                              SET nombre = EXCLUDED.nombre,
                                  clave_hash = EXCLUDED.clave_hash,
                                  dignidades = EXCLUDED.dignidades,
                                  origen = 'sistema',
                                  activo = true,
                                  es_admin = EXCLUDED.es_admin
                            """,
                            (
                                usuario,
                                item["nombre"],
                                clave_hash,
                                item["dignidades"],
                                item["es_admin"],
                            ),
                        )
                    else:
                        cur.execute(
                            """
                            UPDATE public.usuarios
                               SET nombre = %s,
                                   dignidades = %s::smallint[],
                                   origen = 'sistema',
                                   activo = true,
                                   es_admin = %s
                             WHERE usuario = %s
                            """,
                            (
                                item["nombre"],
                                item["dignidades"],
                                item["es_admin"],
                                usuario,
                            ),
                        )

                    resultados.append({**item, "clave": clave})
    finally:
        con.close()

    escribir_archivo_credenciales(resultados)
    print(f"OK: {len(resultados)} usuarios del sistema listos en public.usuarios.")
    print(f"Credenciales guardadas en: {ARCHIVO_CREDENCIALES.name}")

    if args.mostrar:
        for r in resultados:
            print(f"  - {r['usuario']} | {r['clave']} | {r['dignidades']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
