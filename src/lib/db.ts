import "server-only";
import postgres from "postgres";
import { env } from "./env";
import { logger } from "./logger";

/** Una transacción más larga queda en el registro. */
const SLOW_MS = 1500;

type Types = { bigint: bigint; date: string };
export type Tx = postgres.TransactionSql<Types>;

/** Quién hace la operación y en qué club. Sale de la sesión verificada, nunca del cliente. */
export type Context = {
  userId: string | null;
  tenantId: string | null;
  correlationId?: string;
};

const globalForDb = globalThis as unknown as { sql?: postgres.Sql<Types> };

function client() {
  globalForDb.sql ??= postgres(env().DATABASE_URL, {
    max: 10,
    idle_timeout: 30,
    // Compatible con un pooler en modo transacción.
    prepare: false,
    onnotice: () => {},
    // Las fechas de calendario (date) quedan como "AAAA-MM-DD", sin zona horaria.
    types: {
      // Importes en centavos: bigint de punta a punta.
      bigint: { to: 20, from: [20], serialize: (v: bigint) => v.toString(), parse: (v: string) => BigInt(v) },
      date: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v },
    },
    connection: { application_name: "gestion-clubes", statement_timeout: 15_000 },
  });
  return globalForDb.sql;
}

/**
 * Único acceso a la base. Abre una transacción y declara el contexto que leen
 * las políticas RLS. Al ser local a la transacción no se filtra entre pedidos.
 */
export async function withContext<T>(context: Context, run: (tx: Tx) => Promise<T>): Promise<T> {
  const started = performance.now();
  const result = (await client().begin(async (tx) => {
    await tx`select
      set_config('app.user_id', ${context.userId ?? ""}, true),
      set_config('app.tenant_id', ${context.tenantId ?? ""}, true),
      set_config('app.correlation_id', ${context.correlationId ?? ""}, true)`;
    return run(tx);
  })) as T;
  const ms = Math.round(performance.now() - started);
  if (ms > SLOW_MS) logger.warn("slow_transaction", { ms, correlationId: context.correlationId });
  return result;
}

export async function closeDb() {
  await globalForDb.sql?.end();
  globalForDb.sql = undefined;
}
