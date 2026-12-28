import { DomainError } from "@/lib/errors";
import { parseDate, plain } from "@/modules/imports/rows";

export type StatementLine = { row: number; occurredOn: string; description: string; reference: string | null; amount: bigint };

const titles = {
  date: ["fecha", "fecha movimiento", "fecha de movimiento", "fecha operacion", "fecha valor"],
  description: ["descripcion", "concepto", "detalle", "movimiento", "leyenda"],
  reference: ["referencia", "comprobante", "nro comprobante", "numero de operacion", "nro operacion", "operacion", "nro referencia"],
  amount: ["importe", "monto", "valor"],
  credit: ["credito", "creditos", "haber", "ingreso", "ingresos", "deposito", "depositos"],
  debit: ["debito", "debitos", "debe", "egreso", "egresos", "extraccion", "extracciones"],
} as const;
type Column = keyof typeof titles;

/**
 * Importe de un extracto, con signo, a centavos. Acepta "-1.234,56", "1,234.56", "1234.5", "(500)" y "500-".
 * El último separador es decimal si le siguen una o dos cifras; con tres es de miles. Vacío o cero devuelve 0.
 */
export function parseBankAmount(value: string): bigint | undefined {
  let text = value.replace(/[\s\u00a0$]|ARS/gi, "").replace("−", "-");
  if (!text) return 0n;
  const negative = /^-|-$|^\(.*\)$/.test(text);
  text = text.replace(/^[-+]|[-+]$|^\(|\)$/g, "");
  const match = /^(\d{1,3}(?:([.,])\d{3})(?:\2\d{3})*|\d{1,13})(?:([.,])(\d{1,2}))?$/.exec(text);
  if (!match || (match[2] && match[2] === match[3])) return undefined;
  const minor = BigInt(match[1]!.replace(/[.,]/g, "")) * 100n + BigInt((match[4] ?? "").padEnd(2, "0"));
  return negative ? -minor : minor;
}

/** Busca la fila de títulos (los bancos anteponen datos de la cuenta) y lee los movimientos. */
export function readStatement(rows: string[][]) {
  const fail = (message: string) => new DomainError("file_invalid", { message, fields: { file: message } });
  let columns: Partial<Record<Column, number>> = {};
  const header = rows.slice(0, 30).findIndex((row) => {
    const cells = row.map((c) => plain(c).replace(/[.:°º]/g, "").replace(/\s*\(?(\$|ars)\)?$/, "").trim());
    columns = {};
    for (const [name, aliases] of Object.entries(titles)) {
      const index = cells.findIndex((c) => (aliases as readonly string[]).includes(c));
      if (index >= 0) columns[name as Column] = index;
    }
    return columns.date !== undefined && (columns.amount !== undefined || (columns.credit !== undefined && columns.debit !== undefined));
  });
  if (header < 0) throw fail("No encontramos los títulos. Hacen falta Fecha e Importe, o Fecha, Débito y Crédito.");

  const lines: StatementLine[] = [];
  const problems: number[] = [];
  rows.slice(header + 1).forEach((cells, i) => {
    const row = header + i + 2;
    const get = (name: Column) => (columns[name] === undefined ? "" : (cells[columns[name]] ?? "").trim());
    // "28/12/2026 10:32" también vale.
    const occurredOn = parseDate(get("date").split(" ")[0]!.replace(/^(\d{1,2}[/.-]\d{1,2}[/.-])(\d{2})$/, "$120$2"));
    // Saldos y totales no llevan fecha.
    if (occurredOn === null) return;
    const magnitude = (v: bigint | undefined) => (v === undefined ? undefined : v < 0n ? -v : v);
    const amount = columns.amount !== undefined ? parseBankAmount(get("amount")) : (() => {
      const [credit, debit] = [magnitude(parseBankAmount(get("credit"))), magnitude(parseBankAmount(get("debit")))];
      return credit === undefined || debit === undefined ? undefined : credit - debit;
    })();
    if (occurredOn === undefined || !amount) return void problems.push(row);
    lines.push({ row, occurredOn, amount, description: get("description") || "Sin descripción", reference: get("reference").slice(0, 120) || null });
  });
  if (lines.length === 0) throw fail("No encontramos movimientos con fecha e importe.");
  return { lines, problems };
}
