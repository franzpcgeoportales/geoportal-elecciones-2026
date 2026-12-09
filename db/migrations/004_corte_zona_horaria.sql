-- 004_corte_zona_horaria.sql
-- El CNE publica las horas en hora de Ecuador (UTC-5). La primera carga las
-- guardó como si fueran UTC, así que quedaron 5 horas adelantadas. Se
-- corrigen una sola vez; el cargador ya escribe con la zona correcta.
UPDATE public.territorios
   SET corte_cne = corte_cne + interval '5 hours'
 WHERE corte_cne IS NOT NULL;
