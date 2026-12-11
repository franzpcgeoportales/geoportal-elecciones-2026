-- 006_telegram.sql
-- Suscriptores de los avisos por Telegram.
-- Cada fila es un chat que abrió el bot y pulsó Iniciar (/start).
-- La escritura ocurre solo desde /api/telegram (webhook del bot) con el rol del
-- servidor; anon/authenticated no tienen acceso a esta tabla.

CREATE TABLE IF NOT EXISTS public.telegram_suscriptores (
  chat_id        bigint PRIMARY KEY,
  nombre         text NOT NULL DEFAULT '',
  usuario        text,
  activo         boolean NOT NULL DEFAULT true,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT telegram_nombre_check
    CHECK (char_length(nombre) <= 120),
  CONSTRAINT telegram_usuario_check
    CHECK (usuario IS NULL OR char_length(usuario) <= 64),
  CONSTRAINT telegram_chat_check
    CHECK (chat_id <> 0)
);

CREATE INDEX IF NOT EXISTS telegram_suscriptores_activo_idx
  ON public.telegram_suscriptores (activo);

DROP TRIGGER IF EXISTS trg_telegram_actualizado_en ON public.telegram_suscriptores;
CREATE TRIGGER trg_telegram_actualizado_en
  BEFORE UPDATE ON public.telegram_suscriptores
  FOR EACH ROW EXECUTE FUNCTION public.tocar_actualizado_en();

-- Solo el servidor (rol postgres) usa esta tabla; no se expone por la API REST.
REVOKE ALL ON TABLE public.telegram_suscriptores FROM anon, authenticated;
