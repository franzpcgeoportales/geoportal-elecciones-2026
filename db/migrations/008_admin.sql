-- 008_admin.sql
-- Rol de administrador en usuarios y bitácora de auditoría para el panel /admin.
-- Solo el servidor (rol postgres) accede a estas tablas; anon/authenticated no
-- tienen ningún permiso sobre ellas.

ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS es_admin boolean NOT NULL DEFAULT false;

UPDATE public.usuarios
   SET es_admin = true,
       dignidades = ARRAY[17, 18, 19, 20, 21, 22, 23, 24, 25]::smallint[]
 WHERE usuario = 'admin';

CREATE TABLE IF NOT EXISTS public.bitacora_admin (
  id            bigserial PRIMARY KEY,
  actor_usuario text NOT NULL,
  accion        text NOT NULL,
  objetivo      text NOT NULL,
  detalle       text NOT NULL DEFAULT '',
  creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bitacora_admin_creado_idx
  ON public.bitacora_admin (creado_en DESC);

ALTER TABLE public.bitacora_admin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bitacora_admin FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.bitacora_admin_id_seq FROM anon, authenticated;
