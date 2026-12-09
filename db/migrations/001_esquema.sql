-- 001_esquema.sql
-- Esquema base del geoportal de elecciones 2026 (Ecuador).
-- Se puede ejecutar más de una vez: todo es IF NOT EXISTS / CREATE OR REPLACE.

CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

-- Registro de migraciones aplicadas (lo llena scripts/aplicar_migraciones.py).
CREATE TABLE IF NOT EXISTS public.schema_migraciones (
  version      text PRIMARY KEY,
  aplicada_en  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Catálogo de dignidades: qué nivel tiene polígono en el mapa y en qué orden.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dignidades (
  cod_dignidad smallint PRIMARY KEY,
  dignidad     text NOT NULL,
  nivel_mapa   text NOT NULL CHECK (nivel_mapa IN ('PROVINCIA','CANTON','PARROQUIA','CIRCUNSCRIPCION','NACIONAL')),
  orden        smallint NOT NULL,
  descripcion  text
);

INSERT INTO public.dignidades (cod_dignidad, dignidad, nivel_mapa, orden, descripcion) VALUES
  (17, 'PREFECTO Y VICEPREFECTO',                    'PROVINCIA', 1, 'Ganador por provincia'),
  (18, 'ALCALDE',                                    'CANTON',    2, 'Ganador por cantón'),
  (19, 'CONCEJALES URBANOS',                         'CANTON',    3, 'Lista más votada por cantón'),
  (20, 'CONCEJALES RURALES',                         'CANTON',    4, 'Lista más votada por cantón'),
  (21, 'CONCEJALES URBANOS POR CIRCUNSCRIPCION',     'CANTON',    5, 'Lista más votada por cantón'),
  (22, 'VOCALES DE JUNTA PARROQUIAL RURAL',          'PARROQUIA', 6, 'Lista más votada por parroquia'),
  (23, 'CPCCS - MUJERES',                            'CANTON',    7, 'Votación por cantón'),
  (24, 'CPCCS - HOMBRES',                            'CANTON',    8, 'Votación por cantón'),
  (25, 'CPCCS - PUEBLOS, NACIONALIDADES Y EXTERIOR', 'CANTON',    9, 'Votación por cantón')
ON CONFLICT (cod_dignidad) DO UPDATE
  SET dignidad = EXCLUDED.dignidad,
      nivel_mapa = EXCLUDED.nivel_mapa,
      orden = EXCLUDED.orden,
      descripcion = EXCLUDED.descripcion;

-- ---------------------------------------------------------------------------
-- Capas vectoriales (mismos ID que las tablas de resultados)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provincias (
  id             text PRIMARY KEY,
  codpro         integer NOT NULL,
  provincia      text NOT NULL,
  geom           geometry(MultiPolygon, 4326) NOT NULL,
  publicado      boolean NOT NULL DEFAULT true,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cantones (
  id             text PRIMARY KEY,
  codpro         integer NOT NULL,
  provincia      text NOT NULL,
  codcan         integer NOT NULL,
  canton         text NOT NULL,
  geom           geometry(MultiPolygon, 4326) NOT NULL,
  publicado      boolean NOT NULL DEFAULT true,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.parroquias (
  id             text PRIMARY KEY,
  codpro         integer NOT NULL,
  provincia      text NOT NULL,
  codcan         integer NOT NULL,
  canton         text NOT NULL,
  codpar         integer NOT NULL,
  parroquia      text NOT NULL,
  tipo           text NOT NULL CHECK (tipo IN ('URBANA','RURAL')),
  geom           geometry(MultiPolygon, 4326) NOT NULL,
  publicado      boolean NOT NULL DEFAULT true,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS provincias_geom_gix ON public.provincias USING gist (geom);
CREATE INDEX IF NOT EXISTS cantones_geom_gix   ON public.cantones   USING gist (geom);
CREATE INDEX IF NOT EXISTS parroquias_geom_gix ON public.parroquias USING gist (geom);
CREATE INDEX IF NOT EXISTS cantones_codpro_idx ON public.cantones (codpro);
CREATE INDEX IF NOT EXISTS parroquias_codcan_idx ON public.parroquias (codcan);

-- ---------------------------------------------------------------------------
-- Tablas de hechos
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resultados (
  cod_dignidad smallint NOT NULL,
  dignidad     text NOT NULL,
  nivel        text NOT NULL,
  territorio_id text NOT NULL,
  territorio   text NOT NULL,
  puesto       smallint NOT NULL CHECK (puesto >= 1),
  candidato    text NOT NULL,
  organizacion text NOT NULL,
  listas       text,
  votos        integer NOT NULL CHECK (votos >= 0),
  porcentaje   numeric(6,2) NOT NULL CHECK (porcentaje >= 0 AND porcentaje <= 100),
  PRIMARY KEY (cod_dignidad, territorio_id, puesto)
);

CREATE TABLE IF NOT EXISTS public.territorios (
  cod_dignidad     smallint NOT NULL,
  dignidad         text NOT NULL,
  nivel            text NOT NULL,
  territorio_id    text NOT NULL,
  territorio       text NOT NULL,
  provincia        text,
  canton           text,
  candidato_1      text,
  organizacion_1   text,
  votos_1          integer,
  porc_1           numeric(6,2),
  candidato_2      text,
  organizacion_2   text,
  votos_2          integer,
  porc_2           numeric(6,2),
  n_opciones       smallint NOT NULL,
  votos_validos    integer,
  nulos            integer,
  blancos          integer,
  sufragantes      integer,
  electores        integer,
  participacion    numeric(6,2),
  actas_validas    integer,
  actas_novedad    integer,
  actas_pendientes integer,
  corte_cne        timestamptz,
  PRIMARY KEY (cod_dignidad, territorio_id)
);

CREATE INDEX IF NOT EXISTS resultados_nivel_idx      ON public.resultados (cod_dignidad, nivel);
CREATE INDEX IF NOT EXISTS resultados_org_idx        ON public.resultados (organizacion);
CREATE INDEX IF NOT EXISTS resultados_territorio_idx ON public.resultados (territorio_id);
CREATE INDEX IF NOT EXISTS territorios_nivel_idx     ON public.territorios (cod_dignidad, nivel);

-- ---------------------------------------------------------------------------
-- Organizaciones políticas y su color (lo llena el cargador).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.organizaciones (
  nombre      text PRIMARY KEY,
  color       text NOT NULL,
  votos_total bigint NOT NULL DEFAULT 0,
  orden       smallint NOT NULL DEFAULT 999
);

-- ---------------------------------------------------------------------------
-- Disparador de actualizado_en
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tocar_actualizado_en() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['provincias','cantones','parroquias'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_actualizado_en ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_actualizado_en BEFORE UPDATE ON public.%I
                    FOR EACH ROW EXECUTE FUNCTION public.tocar_actualizado_en()', t);
  END LOOP;
END;
$$;
