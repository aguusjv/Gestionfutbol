import { toCsv } from "@/lib/csv";
import { withContext } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import { logger } from "@/lib/logger";
import { type Club, getAccount, requestInfo } from "@/lib/session";
import { exportPeople } from "@/modules/people/service";

const fail = (status: number, code: string, correlationId?: string) =>
  Response.json({ error: { code, correlation_id: correlationId } }, { status });

export async function GET(request: Request, { params }: RouteContext<"/api/clubs/[club]/members/export">) {
  const { club: slug } = await params;
  const { correlationId } = await requestInfo();
  const account = await getAccount();
  if (!account) return fail(401, "not_authenticated", correlationId);
  try {
    const [club] = await withContext({ userId: account.userId, tenantId: null }, (tx) =>
      tx<Club[]>`select * from app.my_clubs() where slug = ${slug}`);
    if (!club) return fail(404, "not_found", correlationId);
    const query = new URL(request.url).searchParams;
    const status = query.get("status");
    const rows = await exportPeople({ userId: account.userId, tenantId: club.id, correlationId }, {
      q: query.get("q") ?? undefined,
      status: status === "active" || status === "inactive" ? status : undefined,
    });
    const csv = toCsv(
      ["Apellido", "Nombre", "Tipo de documento", "Documento", "Nacimiento", "Correo", "Teléfono", "Estado"],
      rows.map((p) => [p.last_name, p.first_name, p.document_type, p.document_number, p.birth_date, p.email, p.phone,
        p.status === "active" ? "Activa" : "Inactiva"]),
    );
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="padron-${slug}-${today()}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const domain = toDomainError(error);
    if (domain) return fail(domain.code === "forbidden" ? 403 : 400, domain.code, correlationId);
    logger.error("export_failed", error, { correlationId });
    return fail(500, "unexpected", correlationId);
  }
}
