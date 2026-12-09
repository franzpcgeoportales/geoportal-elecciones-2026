-- 002_vistas.sql
-- Vistas de lectura que alimentan el dashboard. Se pueden recrear sin perder datos.

-- Ganadores en el nivel que se pinta en el mapa (uno por territorio y dignidad).
CREATE OR REPLACE VIEW public.v_mapa AS
SELECT t.cod_dignidad,
       t.dignidad,
       t.nivel,
       t.territorio_id,
       t.territorio,
       t.provincia,
       t.canton,
       t.candidato_1,
       t.organizacion_1,
       o.color,
       t.votos_1,
       t.porc_1,
       t.candidato_2,
       t.organizacion_2,
       t.porc_2,
       (t.votos_1 - t.votos_2) AS diferencia,
       t.n_opciones,
       t.votos_validos,
       t.sufragantes,
       t.electores,
       t.participacion,
       t.actas_validas,
       t.actas_novedad,
       t.actas_pendientes,
       (t.actas_validas + t.actas_novedad + t.actas_pendientes) AS actas_total,
       t.corte_cne
FROM public.territorios t
JOIN public.dignidades d
  ON d.cod_dignidad = t.cod_dignidad
 AND t.nivel = d.nivel_mapa
LEFT JOIN public.organizaciones o
  ON o.nombre = t.organizacion_1;

-- Indicadores por dignidad (para las tarjetas del panel).
CREATE OR REPLACE VIEW public.v_kpis AS
SELECT t.cod_dignidad,
       d.dignidad,
       d.nivel_mapa,
       COUNT(*)::int                                        AS territorios,
       SUM(t.votos_validos)::bigint                         AS votos_validos,
       SUM(t.sufragantes)::bigint                           AS sufragantes,
       SUM(t.electores)::bigint                             AS electores,
       ROUND(100.0 * SUM(t.sufragantes) / NULLIF(SUM(t.electores), 0), 2) AS participacion,
       SUM(t.actas_pendientes)::int                         AS actas_pendientes,
       SUM(t.actas_validas + t.actas_novedad + t.actas_pendientes)::int AS actas_total,
       COUNT(*) FILTER (WHERE t.actas_pendientes = 0)::int  AS territorios_completos,
       MAX(t.corte_cne)                                     AS corte_cne
FROM public.territorios t
JOIN public.dignidades d
  ON d.cod_dignidad = t.cod_dignidad
 AND t.nivel = d.nivel_mapa
GROUP BY 1, 2, 3;

-- Ranking de organizaciones por dignidad (solo nivel de mapa, sin doble conteo).
CREATE OR REPLACE VIEW public.v_organizaciones AS
WITH base AS (
  SELECT r.cod_dignidad,
         r.organizacion,
         SUM(r.votos)::bigint                                AS votos,
         COUNT(*) FILTER (WHERE r.puesto = 1)::int           AS territorios_primero,
         COUNT(*) FILTER (WHERE r.puesto <= 3)::int          AS territorios_top3,
         COUNT(DISTINCT r.territorio_id)::int                AS territorios_presente
  FROM public.resultados r
  JOIN public.dignidades d
    ON d.cod_dignidad = r.cod_dignidad
   AND r.nivel = d.nivel_mapa
  GROUP BY 1, 2
)
SELECT b.cod_dignidad,
       b.organizacion,
       o.color,
       o.orden,
       b.votos,
       b.territorios_primero,
       b.territorios_top3,
       b.territorios_presente,
       ROUND(100.0 * b.votos / NULLIF(SUM(b.votos) OVER (PARTITION BY b.cod_dignidad), 0), 2) AS pct
FROM base b
LEFT JOIN public.organizaciones o ON o.nombre = b.organizacion;

-- Huella para saber si los datos cambiaron (la consulta /api/estado).
CREATE OR REPLACE VIEW public.v_huella AS
SELECT (SELECT COUNT(*) FROM public.resultados)::text
       || '|' || (SELECT COUNT(*) FROM public.territorios)::text
       || '|' || COALESCE((SELECT MAX(corte_cne)::text FROM public.territorios), 'sin-datos')
       || '|' || COALESCE((SELECT MAX(actualizado_en)::text FROM public.cantones), 'sin-capas')
       AS huella;

-- ---------------------------------------------------------------------------
-- Lectura pública: el navegador nunca recibe credenciales, pero si algún día
-- se consulta por la API REST de Supabase, solo se lee lo publicado.
-- ---------------------------------------------------------------------------
ALTER TABLE public.provincias  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cantones    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parroquias  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.provincias, public.cantones, public.parroquias FROM anon, authenticated;
GRANT SELECT ON public.provincias, public.cantones, public.parroquias TO anon, authenticated;

DROP POLICY IF EXISTS lectura_publica ON public.provincias;
CREATE POLICY lectura_publica ON public.provincias FOR SELECT TO anon, authenticated USING (publicado);

DROP POLICY IF EXISTS lectura_publica ON public.cantones;
CREATE POLICY lectura_publica ON public.cantones FOR SELECT TO anon, authenticated USING (publicado);

DROP POLICY IF EXISTS lectura_publica ON public.parroquias;
CREATE POLICY lectura_publica ON public.parroquias FOR SELECT TO anon, authenticated USING (publicado);

GRANT SELECT ON public.resultados, public.territorios, public.organizaciones, public.dignidades,
                public.v_mapa, public.v_kpis, public.v_organizaciones, public.v_huella
  TO anon, authenticated;
