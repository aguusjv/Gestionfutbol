import "server-only";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { pdfSheet } from "@/lib/pdf";
import { methods } from "./schema";
import type { Receipt } from "./service";

export async function receiptPdf(receipt: Receipt) {
  const sheet = await pdfSheet([419.5, 595.3], `Recibo ${receipt.receipt_number}`); // A5
  const { write, rule, down, need, margin } = sheet;
  write(receipt.club, { size: 16, strong: true, max: 230 });
  write(`Recibo N.º ${receipt.receipt_number}`, { size: 12, strong: true, right: true });
  down(14); rule(); down(20);
  if (receipt.reversed) { write("ANULADO: este pago fue revertido.", { size: 12, strong: true }); down(20); }
  for (const [label, value] of [["Fecha", formatDate(receipt.paid_on)], ["Recibimos de", receipt.payer],
    ["Medio", methods[receipt.method] + (receipt.reference ? `, ref. ${receipt.reference}` : "")]] as const) {
    write(label, { max: 80 }); write(value, { x: margin + 85, strong: true }); down(16);
  }
  down(8); write("Conceptos", { strong: true }); write("Importe", { strong: true, right: true }); down(6); rule(); down(15);
  for (const line of [...receipt.lines, ...(receipt.credit > 0n ? [{ label: "Saldo a favor", amount: receipt.credit }] : [])]) {
    need(44);
    write(line.label, { max: 250 }); write(formatMoney(line.amount), { right: true }); down(16);
  }
  down(-6); rule(); down(18);
  write("Total", { size: 13, strong: true }); write(formatMoney(receipt.amount_minor), { size: 13, strong: true, right: true });
  sheet.toBottom();
  write("Comprobante interno del club. No es una factura ni un comprobante fiscal.", { size: 8 });
  return sheet.save();
}
