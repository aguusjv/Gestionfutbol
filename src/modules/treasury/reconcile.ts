import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import { MAX_ROWS, readRows } from "@/modules/imports/parse";
import type { EntryInput } from "./schema";
import { insertEntry } from "./service";
import { readStatement } from "./statement";

/** Dos extractos que se superponen no duplican renglones: cada uno se reconoce por fecha, importe, texto y orden entre iguales. */
export async function importStatement(context: Context, accountId: string, fileName: string, bytes: Uint8Array) {
  const { lines, problems } = readStatement(await readRows(bytes));
  if (lines.length > MAX_ROWS) throw new DomainError("file_invalid", { message: `Subí hasta ${MAX_ROWS.toLocaleString("es-AR")} movimientos por vez.` });
  const seen = new Map<string, number>();
  const rows = lines.map((l) => {
    const text = JSON.stringify([l.occurredOn, String(l.amount), l.description, l.reference]);
    const turn = (seen.get(text) ?? 0) + 1;
    seen.set(text, turn);
    return { occurredOn: l.occurredOn, description: l.description, reference: l.reference, amount: String(l.amount), fingerprint: createHash("sha256").update(`${text}#${turn}`).digest("hex") };
  });
  return withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const [statement] = await tx<{ id: string }[]>`insert into app.bank_statements (tenant_id, cash_account_id, file_name, created_by)
      values (${context.tenantId}, ${accountId}, ${fileName.slice(0, 200) || "extracto"}, ${context.userId}) returning id`;
    const added = await tx`insert into app.bank_lines (tenant_id, statement_id, cash_account_id, occurred_on, description, reference, amount_minor, fingerprint)
      select ${context.tenantId}, ${statement!.id}, ${accountId}, (v->>'occurredOn')::date, v->>'description', v->>'reference', (v->>'amount')::bigint, v->>'fingerprint'
      from jsonb_array_elements(${tx.json(rows)}::jsonb) v on conflict on constraint bank_lines_fingerprint_key do nothing`;
    // Un extracto repetido entero no deja rastro.
    if (added.count === 0) await tx`delete from app.bank_statements where id = ${statement!.id}`;
    else await tx`select app.log_event('bank_statement.imported', 'bank_statement', ${statement!.id}::uuid, null, ${tx.json({ lines: added.count })})`;
    return { added: added.count, repeated: rows.length - added.count, problems };
  });
}

export type Statement = { id: string; file_name: string; created_at: Date; lines: number; resolved: number };
export type Candidate = { id: string; occurred_on: string; concept: string; detail: string | null };
export type BankLine = {
  id: string; occurred_on: string; description: string; reference: string | null; amount_minor: bigint; candidates: Candidate[];
};
export type ResolvedLine = Omit<BankLine, "candidates"> & { ignore_reason: string | null; concept: string | null; detail: string | null };
export type LooseMovement = { id: string; occurred_on: string; concept: string; detail: string | null; amount_minor: bigint };

export const getReconciliation = (context: Context, accountId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    const pending = await tx<(BankLine & { total: number })[]>`
      select b.id, b.occurred_on, b.description, b.reference, b.amount_minor, count(*) over ()::int as total,
        coalesce((select jsonb_agg(c order by c.distance, c.occurred_on) from (
          select l.id, l.occurred_on, l.concept, coalesce(l.counterpart, l.detail) as detail, abs(l.occurred_on - b.occurred_on) as distance
          from app.ledger l where l.cash_account_id = b.cash_account_id and l.amount_minor = b.amount_minor and abs(l.occurred_on - b.occurred_on) <= 10
            and not exists (select 1 from app.bank_lines o where o.movement_id = l.id) order by 5, 2 limit 5) c), '[]'::jsonb) as candidates
      from app.bank_lines b where b.cash_account_id = ${accountId} and b.movement_id is null and b.ignore_reason is null
      order by b.occurred_on, b.id limit 50`;
    const resolved = await tx<ResolvedLine[]>`
      select b.id, b.occurred_on, b.description, b.reference, b.amount_minor, b.ignore_reason, l.concept, coalesce(l.counterpart, l.detail) as detail
      from app.bank_lines b left join app.ledger l on l.id = b.movement_id
      where b.cash_account_id = ${accountId} and (b.movement_id is not null or b.ignore_reason is not null) order by b.resolved_at desc, b.id limit 30`;
    // Sólo en las fechas que cubren los extractos. Lo revertido se compensa solo y no se espera en el banco.
    const loose = await tx<LooseMovement[]>`
      select l.id, l.occurred_on, l.concept, coalesce(l.counterpart, l.detail) as detail, l.amount_minor from app.ledger l
      where l.cash_account_id = ${accountId} and l.flow in ('income', 'expense', 'transfer') and not l.reversed
        and l.occurred_on between (select min(occurred_on) from app.bank_lines where cash_account_id = ${accountId})
          and (select max(occurred_on) from app.bank_lines where cash_account_id = ${accountId})
        and not exists (select 1 from app.bank_lines b where b.movement_id = l.id) order by l.occurred_on, l.id limit 100`;
    const statements = await tx<Statement[]>`
      select s.id, s.file_name, s.created_at, count(b.id)::int as lines, count(b.id) filter (where b.movement_id is not null or b.ignore_reason is not null)::int as resolved
      from app.bank_statements s left join app.bank_lines b on b.statement_id = s.id where s.cash_account_id = ${accountId}
      group by s.id order by s.created_at desc limit 20`;
    return { pending: [...pending], total: pending[0]?.total ?? 0, resolved: [...resolved], loose: [...loose], statements: [...statements] };
  });

const resolve = async (tx: Tx, context: Context, id: string, change: { movementId?: string; reason?: string }) => {
  const result = await tx`update app.bank_lines set movement_id = ${change.movementId ?? null}, ignore_reason = ${change.reason ?? null},
    resolved_by = ${context.userId}, resolved_at = now() where id = ${id} and movement_id is null and ignore_reason is null`;
  if (result.count === 0) throw new DomainError("invalid_transition");
};

export const matchLine = (context: Context, id: string, movementId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    await resolve(tx, context, id, { movementId });
    await tx`select app.log_event('bank_line.matched', 'bank_line', ${id}::uuid)`;
  });

export const ignoreLine = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    await resolve(tx, context, id, { reason });
    await tx`select app.log_event('bank_line.ignored', 'bank_line', ${id}::uuid, ${reason})`;
  });

export const releaseLine = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const result = await tx`update app.bank_lines set movement_id = null, ignore_reason = null, resolved_by = null, resolved_at = null
      where id = ${id} and (movement_id is not null or ignore_reason is not null)`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('bank_line.released', 'bank_line', ${id}::uuid)`;
  });

/** Concilia sólo lo inequívoco: mismo importe, hasta 3 días de diferencia y una única posibilidad de cada lado. */
export const matchExact = (context: Context, accountId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const result = await tx`
      with pairs as (
        select b.id as line_id, m.id as movement_id, count(*) over (partition by b.id) as for_line, count(*) over (partition by m.id) as for_movement
        from app.bank_lines b join app.cash_movements m on m.cash_account_id = b.cash_account_id and m.amount_minor = b.amount_minor
          and abs(m.occurred_on - b.occurred_on) <= 3 and not exists (select 1 from app.bank_lines o where o.movement_id = m.id)
        where b.cash_account_id = ${accountId} and b.movement_id is null and b.ignore_reason is null)
      update app.bank_lines b set movement_id = p.movement_id, resolved_by = ${context.userId}, resolved_at = now()
      from pairs p where p.line_id = b.id and p.for_line = 1 and p.for_movement = 1`;
    if (result.count > 0) await tx`select app.log_event('bank_line.auto_matched', 'cash_account', ${accountId}::uuid, null, ${tx.json({ lines: result.count })})`;
    return result.count;
  });

/** Lo que el banco muestra y no estaba cargado: crea el movimiento con los datos del renglón y lo deja conciliado. */
export const recordLine = (context: Context, input: { lineId: string; categoryId: string | null; sportId: string | null; description: string }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const [line] = await tx<{ cash_account_id: string; amount_minor: bigint; occurred_on: string; reference: string | null }[]>`
      select cash_account_id, amount_minor, occurred_on, reference from app.bank_lines
      where id = ${input.lineId} and movement_id is null and ignore_reason is null for update`;
    if (!line) throw new DomainError("invalid_transition");
    const incoming = line.amount_minor > 0n;
    const id = randomUUID();
    if (!incoming && !input.categoryId) throw new DomainError("invalid_input", { fields: { categoryId: "Elegí el concepto." } });
    const common = { cashAccountId: line.cash_account_id, amount: incoming ? line.amount_minor : -line.amount_minor, occurredOn: line.occurred_on,
      description: input.description, counterpart: null, reference: line.reference, key: id };
    const entry: EntryInput = input.categoryId ? { kind: incoming ? "income" : "expense", categoryId: input.categoryId, sportId: input.sportId, ...common }
      : { kind: "unidentified", ...common };
    // Si el banco ya lo debitó, no corresponde avisar por saldo.
    await insertEntry(tx, context, entry, { id, path: null, mime: null }, true);
    const [movement] = await tx<{ id: string }[]>`select id from app.cash_movements where entry_id = ${id} and kind = 'entry'`;
    await resolve(tx, context, input.lineId, { movementId: movement!.id });
  });

export const removeStatement = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const [open] = await tx<{ resolved: number }[]>`select count(*)::int as resolved from app.bank_lines
      where statement_id = ${id} and (movement_id is not null or ignore_reason is not null)`;
    if (open!.resolved > 0) throw new DomainError("invalid_transition", { message: "Ya tiene renglones conciliados o descartados. Deshacelos primero." });
    await tx`delete from app.bank_lines where statement_id = ${id}`;
    const result = await tx`delete from app.bank_statements where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('bank_statement.removed', 'bank_statement', ${id}::uuid)`;
  });
