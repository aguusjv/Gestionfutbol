import "server-only";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { pdfSheet } from "@/lib/pdf";
import { actions, statuses } from "./schema";
import type { ExpenseDetail } from "./service";

/** Todo el recorrido del gasto en un archivo: pedido, aprobaciones, pagos y comprobantes. */
export async function expensePdf(club: string, e: ExpenseDetail) {
  const sheet = await pdfSheet([595.3, 841.9], `Gasto ${e.number}`); // A4
  const { write, rule, down, need, lines, margin } = sheet;
  const block = (title: string, rows: { left: string; right?: string; note?: string | null }[], empty: string) => {
    need(60); down(12); write(title, { size: 12, strong: true }); down(6); rule(); down(15);
    if (rows.length === 0) { write(empty); down(16); }
    for (const row of rows) {
      const text = lines(row.left, 10, 400);
      need(14 * text.length + 14);
      if (row.right) write(row.right, { right: true });
      for (const line of text) { write(line, { max: 400 }); down(14); }
      for (const line of row.note ? lines(row.note, 9) : []) { need(12); write(line, { size: 9 }); down(12); }
      down(3);
    }
  };
  write(club, { size: 16, strong: true, max: 360 });
  write(`Gasto N.º ${e.number}`, { size: 12, strong: true, right: true });
  down(14); rule(); down(20);
  for (const line of lines(e.title, 14, 520)) { write(line, { size: 14, strong: true }); down(18); }
  const facts: [string, string][] = [["Estado", statuses[e.status]], ["Presupuesto", e.sport ? `${e.budget} (${e.sport})` : e.budget], ["Concepto", e.category],
    ...(e.event ? [["Evento", e.event] as [string, string]] : []), ["Pedido por", e.requester], ...(e.supplier ? [["Proveedor", e.supplier] as [string, string]] : [])];
  for (const [label, value] of facts) { write(label, { max: 80 }); write(value, { x: margin + 85, strong: true }); down(16); }
  for (const line of lines(e.reason)) { need(14); write(line); down(14); }
  block("Importes", [
    { left: "Pedido", right: formatMoney(e.amount_minor) },
    ...(e.released_minor > 0n ? [{ left: "Liberado sin gastar", right: formatMoney(e.released_minor) }] : []),
    { left: "Pagado", right: formatMoney(e.paid_minor) }, { left: "Falta pagar", right: formatMoney(e.pending_minor) },
    { left: "Respaldado con comprobantes", right: formatMoney(e.receipts_minor) },
  ], "");
  block("Pagos", e.payments.map((p) => ({ left: `${formatDate(p.occurred_on)}${p.reference ? `, ref. ${p.reference}` : ""}${p.reversed ? " (revertido)" : ""}`, right: formatMoney(p.amount_minor) })), "Sin pagos.");
  block("Comprobantes", e.documents.filter((d) => d.kind === "receipt").map((d) => ({
    left: `${formatDate(d.issued_on)}: ${d.description}${d.number ? `, N.º ${d.number}` : ""}${d.has_file ? "" : " (sin archivo)"}`, right: formatMoney(d.amount_minor ?? 0n) })), "Sin comprobantes.");
  block("Recorrido", e.history.map((h) => ({ left: `${formatDateTime(h.created_at)}: ${actions[h.action]}, ${h.actor}`, right: h.amount_minor === null ? undefined : formatMoney(h.amount_minor), note: h.note })), "Todavía no se envió.");
  return sheet.save();
}
