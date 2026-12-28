import { z } from "zod";
import { DomainError } from "@/lib/errors";
import { calendarDate, optionalText, optionalUuid, text, uuid } from "@/lib/fields";
import { today } from "@/lib/format";
import { money, moneyOrZero } from "@/lib/money";
import { pastDate } from "@/modules/payments/schema";

export const accountKinds = { cash: "Efectivo", bank: "Cuenta bancaria", wallet: "Billetera virtual" } as const;
export type AccountKind = keyof typeof accountKinds;
export const flows = { income: "Ingresos", expense: "Gastos", adjustment: "Ajustes de cierre", opening: "Saldos iniciales", transfer: "Transferencias" } as const;
export type Flow = keyof typeof flows;

export const cashAccountSchema = z.object({
  name: text(2, 60, "Ingresá el nombre."), kind: z.enum(["cash", "bank", "wallet"], { error: "Elegí un tipo." }),
  opening: z.preprocess((v) => (typeof v !== "string" || v.trim() === "" ? "0" : v), moneyOrZero), openedOn: pastDate, key: uuid,
});
export const openingSchema = z.object({ accountId: uuid, amount: money, occurredOn: pastDate, key: uuid });

const entry = {
  cashAccountId: uuid, amount: money, occurredOn: pastDate, description: text(2, 200, "Contá de qué se trata."),
  counterpart: optionalText(120), reference: optionalText(120), key: uuid,
};
export const entrySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("income"), categoryId: uuid, sportId: optionalUuid, ...entry }),
  z.object({ kind: z.literal("expense"), categoryId: uuid, sportId: optionalUuid, ...entry }),
  z.object({ kind: z.literal("unidentified"), ...entry }),
]);
export type EntryInput = z.output<typeof entrySchema>;

export const transferSchema = z.object({ fromId: uuid, toId: uuid, amount: money, occurredOn: pastDate, reference: optionalText(120), key: uuid })
  .refine((t) => t.fromId !== t.toId, { path: ["toId"], message: "Elegí otra caja." });
export type TransferInput = z.output<typeof transferSchema>;

export const closingSchema = z.object({ accountId: uuid, throughOn: pastDate, counted: moneyOrZero, notes: optionalText(500) })
  .refine((c) => !c.notes || c.notes.length >= 3, { path: ["notes"], message: "Escribí al menos 3 letras." });
export type ClosingInput = z.output<typeof closingSchema>;

export const categorySchema = z.object({ name: text(2, 60, "Ingresá el nombre."), kind: z.enum(["income", "expense"], { error: "Elegí el tipo." }) });

/** Filtros de la dirección: lo que no se entiende se ignora. */
const loose = <T>(schema: z.ZodType<T>) => z.unknown().optional().transform((v) => { const r = schema.safeParse(v); return r.success ? r.data : null; });
export const filterSchema = z.object({
  account: loose(uuid), sport: loose(uuid), from: loose(calendarDate), to: loose(calendarDate),
  concept: loose(z.union([uuid, z.enum(["payments", "unidentified", "transfer", "adjustment", "opening"])])),
});
export type LedgerFilter = z.output<typeof filterSchema>;

/** Para exportar no se ignora nada: un filtro mal escrito bajaría más datos que los pedidos. */
export function strictFilter(params: Record<string, string>) {
  const filter = filterSchema.parse(params);
  for (const [key, value] of Object.entries(filter)) {
    if (value === null && params[key]) throw new DomainError("invalid_input", { message: "Alguno de los filtros no es válido." });
  }
  return filter;
}

export const rangeOf = (from: string | null, to: string | null) => {
  const now = today();
  const range = { from: from ?? `${now.slice(0, 7)}-01`, to: to ?? now };
  return range.from <= range.to ? range : { from: range.to, to: range.from };
};
