import "server-only";
import postgres from "postgres";
import { env } from "./env";

export type Tx = postgres.TransactionSql;

/** Quién hace la operación y en qué club. Sale de la sesión verificada, nunca del cliente. */
export type Context = {
  userId: string | null;
  tenantId: string | null;
  correlationId?: string;
};

const globalForDb = globalThis as unknown as { sql?: postgres.Sql };

function client() {
  globalForDb.sql ??= postgres(env().DATABASE_URL, {
    max: 10,
    idle_timeout: 30,
    // Compatible con un pooler en modo transacción.
    prepare: false,
    onnotice: () => {},
    // Las fechas de calendario (date) quedan como "AAAA-MM-DD", sin zona horaria.
    types: { date: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v } },
    connection: { application_name: "gestion-clubes", statement_timeout: 15_000 },
  });
  return globalForDb.sql;
}

/**
 * Único acceso a la base. Abre una transacción y declara el contexto que leen
 * las políticas RLS. Al ser local a la transacción no se filtra entre pedidos.
 */
export async function withContext<T>(context: Context, run: (tx: Tx) => Promise<T>): Promise<T> {
  return (await client().begin(async (tx) => {
    await tx`select
      set_config('app.user_id', ${context.userId ?? ""}, true),
      set_config('app.tenant_id', ${context.tenantId ?? ""}, true),
      set_config('app.correlation_id', ${context.correlationId ?? ""}, true)`;
    return run(tx);
  })) as T;
}

export async function closeDb() {
  await globalForDb.sql?.end();
  globalForDb.sql = undefined;
}
