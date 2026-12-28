import { z } from "zod";
import { clubRoute } from "@/lib/api";
import { DomainError } from "@/lib/errors";
import { receiptPdf } from "@/modules/payments/receipt-pdf";
import { getReceipt } from "@/modules/payments/service";

export async function GET(_: Request, { params }: RouteContext<"/api/clubs/[club]/receipts/[id]">) {
  const { club, id } = await params;
  return clubRoute(club, async (context) => {
    if (!z.uuid().safeParse(id).success) throw new DomainError("not_found");
    const receipt = await getReceipt(context, id);
    return new Response(Buffer.from(await receiptPdf(receipt)), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="recibo-${receipt.receipt_number}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  });
}
