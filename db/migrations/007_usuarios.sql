-- 007_usuarios.sql
-- Usuarios con permisos de lectura por dignidad, sesiones con cookie httpOnly
-- y control de intentos de inicio de sesión / registro.
-- Solo el servidor (rol postgres) accede a estas tablas; anon/authenticated no
-- tienen ningún permiso sobre ellas.

CREATE TABLE IF NOT EXISTS public.usuarios (
  id             bigserial PRIMARY KEY,
  usuario        text NOT NULL UNIQUE,
  nombre         text NOT NULL,
  clave_hash     text NOT NULL,
  dignidades     smallint[] NOT NULL DEFAULT ARRAY[18]::smallint[],
  origen         text NOT NULL DEFAULT 'registro',
  activo         boolean NOT NULL DEFAULT true,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT usuarios_usuario_check
    CHECK (usuario ~ '^[a-z0-9_.-]{3,32}$'),
  CONSTRAINT usuarios_nombre_check
    CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 120),
  CONSTRAINT usuarios_clave_hash_check
    CHECK (clave_hash LIKE 'scrypt$%'),
  CONSTRAINT usuarios_dignidades_check
    CHECK (cardinality(dignidades) >= 1),
  CONSTRAINT usuarios_origen_check
    CHECK (origen IN ('sistema', 'registro'))
);

DROP TRIGGER IF EXISTS trg_usuarios_actualizado_en ON public.usuarios;
CREATE TRIGGER trg_usuarios_actualizado_en
  BEFORE UPDATE ON public.usuarios
  FOR EACH ROW EXECUTE FUNCTION public.tocar_actualizado_en();

CREATE TABLE IF NOT EXISTS public.sesiones (
  token_hash text PRIMARY KEY,
  usuario_id bigint NOT NULL REFERENCES public.usuarios (id) ON DELETE CASCADE,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  expira_en  timestamptz NOT NULL,
  CONSTRAINT sesiones_token_hash_check
    CHECK (char_length(token_hash) = 64)
);

CREATE INDEX IF NOT EXISTS sesiones_usuario_idx ON public.sesiones (usuario_id);
CREATE INDEX IF NOT EXISTS sesiones_expira_idx  ON public.sesiones (expira_en);

CREATE TABLE IF NOT EXISTS public.login_intentos (
  clave           text PRIMARY KEY,
  fallos          integer NOT NULL DEFAULT 0,
  ventana_desde   timestamptz NOT NULL DEFAULT now(),
  bloqueado_hasta timestamptz
);

ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sesiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_intentos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.usuarios, public.sesiones, public.login_intentos FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.usuarios_id_seq FROM anon, authenticated;
