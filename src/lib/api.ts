import "server-only";
import { type Context, withContext } from "./db";
import { toDomainError } from "./errors";
import { logger } from "./logger";
import { rateLimit } from "@/modules/identity/service";
import { type Club, getAccount, requestInfo } from "./session";

const fail = (status: number, code: string, correlationId?: string) =>
  Response.json({ error: { code, correlation_id: correlationId } }, { status });

/** Resuelve cuenta y club de una ruta HTTP y convierte los errores en respuestas sin detalles internos. */
export async function clubRoute(slug: string, run: (context: Context, clubName: string) => Promise<Response>) {
  const { correlationId } = await requestInfo();
  const account = await getAccount();
  if (!account) return fail(401, "not_authenticated", correlationId);
  if (account.pending) return fail(403, "second_factor_required", correlationId);
  try {
    // Descargas y archivos: alcanza para trabajar y frena una extracción masiva.
    await rateLimit("download", account.userId, 120, 10);
    const [club] = await withContext({ userId: account.userId, tenantId: null }, (tx) =>
      tx<Club[]>`select * from app.my_clubs() where slug = ${slug}`);
    if (!club) return fail(404, "not_found", correlationId);
    return await run({ userId: account.userId, tenantId: club.id, correlationId }, club.name);
  } catch (error) {
    const domain = toDomainError(error);
    if (domain) return fail({ forbidden: 403, not_found: 404, rate_limited: 429 }[domain.code as string] ?? 400, domain.code, correlationId);
    logger.error("api_failed", error, { correlationId });
    return fail(500, "unexpected", correlationId);
  }
}
