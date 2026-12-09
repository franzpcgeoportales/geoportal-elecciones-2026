import "server-only";
import { Pool } from "pg";

const cadena = process.env.DATABASE_URL;

if (!cadena) {
  throw new Error(
    "Falta DATABASE_URL. Copiarla en web/.env.local (ver .env.example).",
  );
}

const global_con_pool = globalThis as unknown as { __poolElecciones?: Pool };

export const pool =
  global_con_pool.__poolElecciones ??
  new Pool({
    connectionString: cadena,
    // Supabase usa certificados propios en el pooler.
    ssl: { rejectUnauthorized: false },
    max: 4,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 15_000,
    statement_timeout: 15_000,
  });

if (process.env.NODE_ENV !== "production") {
  global_con_pool.__poolElecciones = pool;
}

/** Ejecuta una consulta y devuelve las filas ya tipadas. */
export async function consultar<T extends object>(
  sql: string,
  valores: unknown[] = [],
): Promise<T[]> {
  const resultado = await pool.query(sql, valores as never[]);
  return resultado.rows as T[];
}

/** Una sola fila (o null). */
export async function consultarUna<T extends object>(
  sql: string,
  valores: unknown[] = [],
): Promise<T | null> {
  const filas = await consultar<T>(sql, valores);
  return filas[0] ?? null;
}
