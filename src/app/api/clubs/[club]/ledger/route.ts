import { clubRoute } from "@/lib/api";
import { toCsv } from "@/lib/csv";
import { formatDate, today } from "@/lib/format";
import { moneyInput } from "@/lib/money";
import { flows, strictFilter } from "@/modules/treasury/schema";
import { exportLedger } from "@/modules/treasury/service";

/** Movimientos de caja con los mismos filtros que la pantalla. */
export async function GET(request: Request, { params }: RouteContext<"/api/clubs/[club]/ledger">) {
  const { club: slug } = await params;
  return clubRoute(slug, async (context) => {
    const rows = await exportLedger(context, strictFilter(Object.fromEntries(new URL(request.url).searchParams)));
    const csv = toCsv(
      ["Fecha", "Caja", "Tipo", "Concepto", "Detalle", "Persona o proveedor", "Referencia", "Recibo", "Disciplina", "Entra", "Sale", "Estado"],
      rows.map((r) => [formatDate(r.occurred_on), r.account, flows[r.flow], r.concept, r.detail, r.counterpart, r.reference, r.receipt_number?.toString() ?? null, r.sport,
        r.amount_minor > 0n ? moneyInput(r.amount_minor) : null, r.amount_minor < 0n ? moneyInput(-r.amount_minor) : null,
        r.is_reversal ? "Reversión" : r.reversed ? "Revertido" : null]),
    );
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="movimientos-${slug}-${today()}.csv"`,
      },
    });
  });
}
