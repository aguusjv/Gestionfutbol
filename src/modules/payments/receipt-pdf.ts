import "server-only";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { methods } from "./schema";
import type { Receipt } from "./service";

/** Las fuentes estándar sólo cubren Latin-1: lo que no entra se reemplaza en vez de romper el recibo. */
const latin = (text: string) => text.normalize("NFC").replace(/[\u202f\u2009]/g, " ").replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, "?");

export async function receiptPdf(receipt: Receipt) {
  const doc = await PDFDocument.create();
  const [regular, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  const [width, height, margin] = [419.5, 595.3, 36]; // A5
  let page = doc.addPage([width, height]);
  let y = height - margin;
  const write = (text: string, options: { x?: number; size?: number; strong?: boolean; right?: boolean; max?: number } = {}) => {
    const { x = margin, size = 10, strong, right, max = width - margin - x } = options;
    const font = strong ? bold : regular;
    let shown = latin(text);
    while (shown.length > 1 && font.widthOfTextAtSize(shown, size) > max) shown = shown.slice(0, -1);
    page.drawText(shown, { x: right ? width - margin - font.widthOfTextAtSize(shown, size) : x, y, size, font, color: rgb(0.09, 0.13, 0.11) });
  };
  const rule = () => page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 1, color: rgb(0.09, 0.13, 0.11) });

  y -= 12;
  write(receipt.club, { size: 16, strong: true, max: 230 });
  write(`Recibo N.º ${receipt.receipt_number}`, { size: 12, strong: true, right: true });
  y -= 14; rule(); y -= 20;
  if (receipt.reversed) { write("ANULADO: este pago fue revertido.", { size: 12, strong: true }); y -= 20; }
  for (const [label, value] of [["Fecha", formatDate(receipt.paid_on)], ["Recibimos de", receipt.payer],
    ["Medio", methods[receipt.method] + (receipt.reference ? `, ref. ${receipt.reference}` : "")]] as const) {
    write(label, { max: 80 }); write(value, { x: margin + 85, strong: true }); y -= 16;
  }
  y -= 8; write("Conceptos", { strong: true }); write("Importe", { strong: true, right: true }); y -= 6; rule(); y -= 15;
  for (const line of [...receipt.lines, ...(receipt.credit > 0n ? [{ label: "Saldo a favor", amount: receipt.credit }] : [])]) {
    if (y < 80) { page = doc.addPage([width, height]); y = height - margin - 12; }
    write(line.label, { max: 250 }); write(formatMoney(line.amount), { right: true }); y -= 16;
  }
  y += 6; rule(); y -= 18;
  write("Total", { size: 13, strong: true }); write(formatMoney(receipt.amount_minor), { size: 13, strong: true, right: true });
  y = margin;
  write("Comprobante interno del club. No es una factura ni un comprobante fiscal.", { size: 8 });
  doc.setTitle(latin(`Recibo ${receipt.receipt_number}`));
  return doc.save();
}
