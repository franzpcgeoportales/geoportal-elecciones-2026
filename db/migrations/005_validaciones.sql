-- 005_validaciones.sql
-- Validación e impugnación de resultados para prefecto (17) y alcalde (18).
-- Una fila por territorio y dignidad: si se vuelve a registrar, se actualiza.
-- La escritura pasa siempre por /api/validaciones (responsable obligatorio); la
-- lectura es pública a través de la misma API. No requiere clave ni cuenta.

CREATE TABLE IF NOT EXISTS public.validaciones (
  cod_dignidad   smallint NOT NULL,
  territorio_id  text     NOT NULL,
  estado         text     NOT NULL,
  observacion    text     NOT NULL DEFAULT '',
  responsable    text     NOT NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cod_dignidad, territorio_id),
  CONSTRAINT validaciones_dignidad_check
    CHECK (cod_dignidad IN (17, 18)),
  CONSTRAINT validaciones_estado_check
    CHECK (estado IN ('VALIDADO', 'IMPUGNADO')),
  CONSTRAINT validaciones_responsable_check
    CHECK (char_length(btrim(responsable)) BETWEEN 1 AND 120),
  CONSTRAINT validaciones_observacion_check
    CHECK (char_length(observacion) <= 1000),
  CONSTRAINT validaciones_territorio_fk
    FOREIGN KEY (cod_dignidad, territorio_id)
    REFERENCES public.territorios (cod_dignidad, territorio_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS validaciones_estado_idx
  ON public.validaciones (cod_dignidad, estado);

DROP TRIGGER IF EXISTS trg_validaciones_actualizado_en ON public.validaciones;
CREATE TRIGGER trg_validaciones_actualizado_en
  BEFORE UPDATE ON public.validaciones
  FOR EACH ROW EXECUTE FUNCTION public.tocar_actualizado_en();

-- El sitio escribe con la conexión del servidor (rol postgres). Se evita que
-- anon/authenticated puedan escribir directo por la API REST de Supabase.
REVOKE ALL ON TABLE public.validaciones FROM anon, authenticated;
GRANT SELECT ON TABLE public.validaciones TO anon, authenticated;
