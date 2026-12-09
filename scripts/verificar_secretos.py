"""Comprueba que el repositorio no tenga tokens ni contraseñas versionadas.

Uso:
    python scripts/verificar_secretos.py

Revisa los archivos que Git tiene en el índice y todo el historial de commits.
Devuelve código 1 si encuentra algo, para poder usarlo antes de un push o en
un hook local. No imprime los valores encontrados, solo archivo y línea.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]

# Patrones válidos tanto para Python como para `git grep -E`.
PATRONES: list[tuple[str, str]] = [
    ("token de GitHub", r"gh[pousr]_[A-Za-z0-9]{30,}"),
    ("token fine-grained de GitHub", r"github_pat_[A-Za-z0-9_]{30,}"),
    ("clave de Supabase", r"sb_(secret|publishable)_[A-Za-z0-9_-]{20,}"),
    ("JWT o clave anon", r"eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}"),
    ("clave de AWS", r"AKIA[0-9A-Z]{16}"),
    ("clave tipo OpenAI", r"sk-(proj-)?[A-Za-z0-9_-]{30,}"),
    ("cadena de conexión con contraseña", r"postgres(ql)?://[^/]+:[^@]+@"),
]

# Plantillas que sí pueden contener la forma de una cadena de conexión.
PLANTILLAS = {".env.example"}


def archivos_versionados() -> list[Path]:
    salida = subprocess.run(
        ["git", "-C", str(RAIZ), "ls-files", "-z"],
        capture_output=True,
        check=True,
    ).stdout
    return [Path(p) for p in salida.decode("utf-8").split("\0") if p]


def revisar_archivos() -> list[tuple[str, int, str]]:
    hallazgos: list[tuple[str, int, str]] = []
    for relativo in archivos_versionados():
        if relativo.name in PLANTILLAS:
            continue
        if relativo.name.startswith(".env"):
            hallazgos.append((str(relativo), 0, "archivo de entorno versionado"))
            continue
        try:
            texto = (RAIZ / relativo).read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for numero, linea in enumerate(texto.splitlines(), 1):
            for etiqueta, patron in PATRONES:
                if re.search(patron, linea):
                    hallazgos.append((str(relativo), numero, etiqueta))
    return hallazgos


def revisar_historial() -> list[tuple[str, int, str]]:
    commits = subprocess.run(
        ["git", "-C", str(RAIZ), "rev-list", "--all"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    hallazgos: list[tuple[str, int, str]] = []
    for etiqueta, patron in PATRONES:
        for commit in commits:
            r = subprocess.run(
                ["git", "-C", str(RAIZ), "grep", "-lIE", "-e", patron, commit],
                capture_output=True,
                text=True,
            )
            if r.returncode != 0:
                continue
            for linea in r.stdout.splitlines():
                _, _, ruta = linea.partition(":")
                if Path(ruta).name in PLANTILLAS or not ruta:
                    continue
                hallazgos.append((ruta, 0, f"{etiqueta} (historial)"))
    return hallazgos


def main() -> int:
    archivos = archivos_versionados()
    commits = subprocess.run(
        ["git", "-C", str(RAIZ), "rev-list", "--all"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split()
    print(f"Revisando {len(archivos)} archivos y {len(commits)} commits...")

    hallazgos = revisar_archivos() + revisar_historial()
    if not hallazgos:
        print("OK: sin tokens ni contraseñas versionadas.")
        return 0

    print("ATENCION: posibles secretos encontrados. No hagas push todavia:")
    for ruta, numero, etiqueta in sorted(set(hallazgos)):
        ubicacion = f"{ruta}:{numero}" if numero else ruta
        print(f"  - {ubicacion} -> {etiqueta}")
    print(
        "Quita el valor del archivo, reescribe el historial si ya esta en un "
        "commit y rota la clave en el servicio correspondiente."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
