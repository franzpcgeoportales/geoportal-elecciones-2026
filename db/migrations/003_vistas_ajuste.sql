-- 003_vistas_ajuste.sql
-- La vista v_mapa no incluía los votos del segundo lugar, que usa el mapa
-- para mostrar la ventaja. CREATE OR REPLACE solo permite añadir columnas al
-- final, por eso votos_2 va después de corte_cne.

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
       t.corte_cne,
       t.votos_2
FROM public.territorios t
JOIN public.dignidades d
  ON d.cod_dignidad = t.cod_dignidad
 AND t.nivel = d.nivel_mapa
LEFT JOIN public.organizaciones o
  ON o.nombre = t.organizacion_1;

GRANT SELECT ON public.v_mapa TO anon, authenticated;
