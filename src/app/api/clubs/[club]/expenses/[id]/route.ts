import { z } from "zod";
import { clubRoute } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { expensePdf } from "@/modules/expenses/expense-pdf";
import { getExpense } from "@/modules/expenses/service";

export async function GET(_: Request, { params }: RouteContext<"/api/clubs/[club]/expenses/[id]">) {
  const { club, id } = await params;
  return clubRoute(club, async (context, name) => {
    if (!z.uuid().safeParse(id).success) throw new DomainError("not_found");
    const expense = await getExpense(context, id);
    return new Response(Buffer.from(await expensePdf(name, expense)), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="gasto-${expense.number}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
}
