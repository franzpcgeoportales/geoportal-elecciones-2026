"""Carga el GeoPackage de elecciones en PostgreSQL/PostGIS.

Uso:
    python scripts/cargar_datos.py              # llena solo tablas vacías
    python scripts/cargar_datos.py --recargar   # borra y vuelve a cargar

El original (capas/elecciones_2026.gpkg) no se modifica. El script es
repetible: sin --recargar no duplica ni pisa nada editado con QGIS.
"""
from __future__ import annotations

import colorsys
import re
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

sys.stdout.reconfigure(encoding="utf-8")

from conexion import RAIZ, conectar

GPKG = RAIZ / "capas" / "elecciones_2026.gpkg"

# Paleta para las organizaciones más votadas del país; el resto recibe un
# color estable derivado de su posición, para que el mapa no sea un arcoíris.
PALETA = [
    "#2f6fd0", "#d93a3a", "#2e9e4f", "#e08a10", "#8e44ad", "#16a3a3",
    "#b03a6e", "#7f8c1f", "#a0522d", "#2980b9", "#6d28d9", "#b45309",
    "#0f766e", "#c2410c", "#4d7c0f", "#be123c", "#0369a1", "#7e22ce",
]

MESES = {
    "enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6,
    "julio": 7, "agosto": 8, "septiembre": 9, "setiembre": 9, "octubre": 10,
    "noviembre": 11, "diciembre": 12,
}

CAPAS = [
    ("provincias", "id, codpro, provincia", "SELECT ID, CODPRO, PROVINCIA"),
    ("cantones", "id, codpro, provincia, codcan, canton",
     "SELECT ID, CODPRO, PROVINCIA, CODCAN, CANTON"),
    ("parroquias", "id, codpro, provincia, codcan, canton, codpar, parroquia, tipo",
     "SELECT ID, CODPRO, PROVINCIA, CODCAN, CANTON, CODPAR, PARROQUIA, TIPO"),
]


def parsear_corte(texto):
    """'martes, 1 de diciembre de 2026 8:05:05' -> datetime."""
    if not isinstance(texto, str) or not texto:
        return None
    m = re.search(r"(\d{1,2}) de ([a-záéíóú]+) de (\d{4}) (\d{1,2}):(\d{2}):(\d{2})", texto, re.I)
    if not m:
        return None
    dia, mes, anio, hora, minuto, segundo = m.groups()
    return datetime(int(anio), MESES.get(mes.lower(), 1), int(dia),
                    int(hora), int(minuto), int(segundo),
                    tzinfo=ZoneInfo("America/Guayaquil"))


def entero(valor):
    """NaN/None -> None; 123.0 -> 123."""
    if valor is None:
        return None
    try:
        if valor != valor:  # NaN
            return None
    except TypeError:
        return None
    return int(round(float(valor)))


def color_para(indice: int) -> str:
    if indice < len(PALETA):
        return PALETA[indice]
    # tono estable y saturado pero no chillón
    h = (indice * 0.61803398875) % 1.0
    r, g, b = colorsys.hls_to_rgb(h, 0.48, 0.55)
    return "#%02x%02x%02x" % (int(r * 255), int(g * 255), int(b * 255))


def tabla_vacia(cur, tabla: str) -> bool:
    cur.execute(f"SELECT COUNT(*) FROM public.{tabla}")
    return cur.fetchone()[0] == 0


def main() -> int:
    recargar = "--recargar" in sys.argv
    if not GPKG.exists():
        print(f"No encuentro el GeoPackage en {GPKG}")
        return 1

    import geopandas as gpd

    con = conectar()
    con.autocommit = False
    cur = con.cursor()

    if recargar:
        print("Borrando tablas (--recargar) ...")
        cur.execute("TRUNCATE public.resultados, public.territorios, public.provincias, "
                    "public.cantones, public.parroquias, public.organizaciones")
        con.commit()

    # ------------------------------------------------------------------ capas
    for tabla, columnas, _ in CAPAS:
        if not recargar and not tabla_vacia(cur, tabla):
            cur.execute(f"SELECT COUNT(*) FROM public.{tabla}")
            print(f"  = {tabla}: ya tiene {cur.fetchone()[0]} filas, se omite")
            continue
        gdf = gpd.read_file(GPKG, layer=tabla)
        if gdf.crs is None:
            gdf = gdf.set_crs(4326)
        if gdf.crs.to_epsg() != 4326:
            gdf = gdf.to_crs(4326)
        gdf["geometry"] = gdf.geometry.make_valid()
        filas = []
        for _, fila in gdf.iterrows():
            valores = []
            for col in [c.strip() for c in columnas.split(",")]:
                nombre = {"provincia": "PROVINCIA", "canton": "CANTON",
                          "parroquia": "PARROQUIA", "tipo": "TIPO"}.get(col, col.upper())
                v = fila[nombre]
                valores.append(v.item() if hasattr(v, "item") else v)
            filas.append((*valores, fila.geometry.wkb))
        sql = (f"INSERT INTO public.{tabla} ({columnas}, geom) VALUES "
               f"({', '.join(['%s'] * len(filas[0][:-1]))}, ST_GeomFromWKB(%s, 4326))")
        cur.executemany(sql, filas)
        con.commit()
        print(f"  + {tabla}: {len(filas)} filas")

    # ------------------------------------------------------------- resultados
    if recargar or tabla_vacia(cur, "resultados"):
        gdf = gpd.read_file(GPKG, layer="resultados")
        with cur.copy(
            "COPY public.resultados (cod_dignidad, dignidad, nivel, territorio_id, territorio, "
            "puesto, candidato, organizacion, listas, votos, porcentaje) FROM STDIN"
        ) as copia:
            for f in gdf.itertuples(index=False):
                copia.write_row((
                    int(f.COD_DIGNIDAD), f.DIGNIDAD, f.NIVEL, f.ID, f.TERRITORIO,
                    int(f.PUESTO), f.CANDIDATO, f.ORGANIZACION,
                    None if f.LISTAS is None else str(int(f.LISTAS)),
                    int(f.VOTOS), float(f.PORCENTAJE),
                ))
        con.commit()
        print(f"  + resultados: {len(gdf)} filas")
    else:
        print("  = resultados: ya cargada, se omite")

    # ------------------------------------------------------------ territorios
    if recargar or tabla_vacia(cur, "territorios"):
        gdf = gpd.read_file(GPKG, layer="territorios")
        with cur.copy(
            "COPY public.territorios (cod_dignidad, dignidad, nivel, territorio_id, territorio, "
            "provincia, canton, candidato_1, organizacion_1, votos_1, porc_1, candidato_2, "
            "organizacion_2, votos_2, porc_2, n_opciones, votos_validos, nulos, blancos, "
            "sufragantes, electores, participacion, actas_validas, actas_novedad, "
            "actas_pendientes, corte_cne) FROM STDIN"
        ) as copia:
            for f in gdf.itertuples(index=False):
                copia.write_row((
                    int(f.COD_DIGNIDAD), f.DIGNIDAD, f.NIVEL, f.ID, f.TERRITORIO,
                    f.PROVINCIA if isinstance(f.PROVINCIA, str) else None,
                    f.CANTON if isinstance(f.CANTON, str) else None,
                    f.CANDIDATO_1, f.ORGANIZACION_1, entero(f.VOTOS_1),
                    None if f.PORC_1 != f.PORC_1 else float(f.PORC_1),
                    f.CANDIDATO_2, f.ORGANIZACION_2, entero(f.VOTOS_2),
                    None if f.PORC_2 != f.PORC_2 else float(f.PORC_2),
                    int(f.N_OPCIONES), entero(f.VOTOS_VALIDOS), entero(f.NULOS),
                    entero(f.BLANCOS), entero(f.SUFRAGANTES), entero(f.ELECTORES),
                    None if f.PARTICIPACION != f.PARTICIPACION else float(f.PARTICIPACION),
                    entero(f.ACTAS_VALIDAS), entero(f.ACTAS_NOVEDAD),
                    entero(f.ACTAS_PENDIENTES), parsear_corte(f.CORTE_CNE),
                ))
        con.commit()
        print(f"  + territorios: {len(gdf)} filas")
    else:
        print("  = territorios: ya cargada, se omite")

    # --------------------------------------------------- colores por partido
    cur.execute("""
        SELECT organizacion,
               COALESCE(SUM(votos) FILTER (WHERE cod_dignidad BETWEEN 17 AND 22), 0) AS votos_partido,
               SUM(votos)::bigint AS votos_total
        FROM public.v_organizaciones
        GROUP BY 1
        ORDER BY 2 DESC, 3 DESC
    """)
    ranking = cur.fetchall()
    organizaciones = [
        (nombre, color_para(i), int(total), i + 1)
        for i, (nombre, _partido, total) in enumerate(ranking)
    ]
    cur.executemany(
        """INSERT INTO public.organizaciones (nombre, color, votos_total, orden)
           VALUES (%s, %s, %s, %s)
           ON CONFLICT (nombre) DO UPDATE
             SET color = EXCLUDED.color,
                 votos_total = EXCLUDED.votos_total,
                 orden = EXCLUDED.orden""",
        organizaciones,
    )
    con.commit()
    print(f"  + organizaciones: {len(organizaciones)} con color asignado")

    # ------------------------------------------------------------ verificación
    print("\nVerificación:")
    for tabla in ("provincias", "cantones", "parroquias", "resultados", "territorios", "organizaciones"):
        cur.execute(f"SELECT COUNT(*) FROM public.{tabla}")
        print(f"  {tabla:<14} {cur.fetchone()[0]:>7} filas")
    cur.execute("SELECT COUNT(*) FROM public.v_mapa")
    print(f"  v_mapa         {cur.fetchone()[0]:>7} territorios pintables")
    cur.execute("SELECT huella FROM public.v_huella")
    print(f"  huella: {cur.fetchone()[0]}")
    cur.execute("SELECT territorios, votos_validos, participacion, actas_pendientes "
                "FROM public.v_kpis WHERE cod_dignidad = 18")
    fila = cur.fetchone()
    if fila:
        print(f"  alcaldes: {fila[0]} cantones, {fila[1]:,} votos válidos, "
              f"{fila[2]}% participación, {fila[3]} actas pendientes".replace(",", "."))
    cur.execute("SELECT nombre, color, votos_total FROM public.organizaciones ORDER BY orden LIMIT 5")
    print("  top organizaciones por votos totales:")
    for nombre, color, total in cur.fetchall():
        print(f"    {total:>10,}  {color}  {nombre}".replace(",", "."))
    con.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
