import "server-only";
import { randomUUID } from "node:crypto";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { checkFile } from "@/modules/documents/files";
import { extensionOf, type FileMime } from "@/modules/documents/schema";
import { putFile, removeFile, signFile } from "@/modules/documents/storage";
import { assertCan } from "@/modules/identity/service";
import type { AccountKind, ClosingInput, EntryInput, Flow, LedgerFilter, TransferInput } from "./schema";

// ───────── Cajas

export type Balance = {
  id: string; name: string; kind: AccountKind; is_active: boolean; balance: bigint; closed_through: string | null; has_opening: boolean;
  pending_lines: number; unidentified: number;
};

const balances = (tx: Tx, id: string | null = null) => tx<Balance[]>`
  select a.id, a.name, a.kind, a.is_active, coalesce(m.total, 0)::bigint as balance,
    (select max(through_on) from app.cash_closings k where k.cash_account_id = a.id and k.reopened_at is null) as closed_through,
    exists (select 1 from app.cash_entries e where e.cash_account_id = a.id and e.kind = 'opening' and e.reversed_at is null) as has_opening,
    (select count(*)::int from app.bank_lines l where l.cash_account_id = a.id and l.movement_id is null and l.ignore_reason is null) as pending_lines,
    (select count(*)::int from app.cash_entries e where e.cash_account_id = a.id and e.kind = 'unidentified' and e.reversed_at is null
      and not exists (select 1 from app.payments y where y.entry_id = e.id and y.reversed_at is null)) as unidentified
  from app.cash_accounts a
  left join (select cash_account_id, sum(amount_minor) as total from app.cash_movements group by 1) m on m.cash_account_id = a.id
  where ${id}::uuid is null or a.id = ${id}::uuid order by a.is_active desc, a.created_at, a.name`;

export const listCashBalances = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    return balances(tx);
  });

export const getCashAccount = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    const [account] = await balances(tx, id);
    if (!account) throw new DomainError("not_found");
    return account;
  });

const insertOpening = async (tx: Tx, context: Context, input: { accountId: string; amount: bigint; occurredOn: string; key: string }) => {
  const [row] = await tx<{ id: string }[]>`insert into app.cash_entries (tenant_id, kind, cash_account_id, amount_minor, occurred_on, description, idempotency_key, created_by)
    values (${context.tenantId}, 'opening', ${input.accountId}, ${input.amount}, ${input.occurredOn}, 'Saldo inicial', ${input.key}, ${context.userId}) returning id`;
  await tx`select app.log_event('cash_entry.opening', 'cash_entry', ${row!.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount) })})`;
};

export const addCashAccount = (context: Context, input: { name: string; kind: AccountKind; opening: bigint; openedOn: string; key: string }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.cash_accounts (tenant_id, name, kind)
      values (${context.tenantId}, ${input.name}, ${input.kind}) returning id`;
    await tx`select app.log_event('cash_account.created', 'cash_account', ${row!.id}::uuid)`;
    if (input.opening > 0n) await insertOpening(tx, context, { accountId: row!.id, amount: input.opening, occurredOn: input.openedOn, key: input.key });
    return row!.id;
  });

export const setOpening = (context: Context, input: { accountId: string; amount: bigint; occurredOn: string; key: string }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    await insertOpening(tx, context, input);
  });

export const setCashAccountActive = (context: Context, id: string, active: boolean) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const [account] = await tx`select id from app.cash_accounts where id = ${id} for update`;
    if (!account) throw new DomainError("not_found");
    if (!active) {
      const [row] = await tx<{ total: bigint }[]>`select coalesce(sum(amount_minor), 0)::bigint as total from app.cash_movements where cash_account_id = ${id}`;
      if (row!.total !== 0n) throw new DomainError("account_has_balance");
    }
    await tx`update app.cash_accounts set is_active = ${active} where id = ${id}`;
    await tx`select app.log_event(${`cash_account.${active ? "activated" : "deactivated"}`}, 'cash_account', ${id}::uuid)`;
  });

// ───────── Conceptos

export type FinancialCategory = { id: string; name: string; kind: "income" | "expense"; is_active: boolean };
export const listFinancialCategories = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    return tx<FinancialCategory[]>`select id, name, kind, is_active from app.financial_categories order by is_active desc, name`;
  });

export const addFinancialCategory = (context: Context, input: { name: string; kind: "income" | "expense" }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.financial_categories (tenant_id, name, kind)
      values (${context.tenantId}, ${input.name}, ${input.kind}) returning id`;
    await tx`select app.log_event('financial_category.created', 'financial_category', ${row!.id}::uuid)`;
    return row!.id;
  });

export const setFinancialCategoryActive = (context: Context, id: string, active: boolean) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const result = await tx`update app.financial_categories set is_active = ${active} where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event(${`financial_category.${active ? "activated" : "deactivated"}`}, 'financial_category', ${id}::uuid)`;
  });

// ───────── Ingresos, gastos y transferencias

/** Falta confirmar porque la caja quedaría en negativo. */
export type Overdraft = { overdraft: bigint };

async function spendable(tx: Tx, accountId: string, amount: bigint, field: string, confirmed: boolean): Promise<Overdraft | null> {
  const [account] = await tx<{ is_active: boolean; total: bigint }[]>`
    select a.is_active, (select coalesce(sum(m.amount_minor), 0) from app.cash_movements m where m.cash_account_id = a.id)::bigint as total
    from app.cash_accounts a where a.id = ${accountId}`;
  if (!account) throw new DomainError("not_found");
  if (!account.is_active) throw new DomainError("cash_account_closed", { fields: { [field]: "Esa caja está desactivada." } });
  const after = account.total - amount;
  return amount > 0n && after < 0n && !confirmed ? { overdraft: after } : null;
}

/** Registra un ingreso, un gasto o un cobro sin identificar. Repetir el envío no lo duplica. */
export async function createEntry(context: Context, input: EntryInput & { expenseId?: string }, file: Uint8Array | null, confirmed = false): Promise<{ id: string } | Overdraft> {
  const mime = file ? checkFile(file) : null;
  const id = randomUUID();
  const path = file ? `${context.tenantId}/${id}` : null;
  let stored = false;
  try {
    return await withContext(context, async (tx) => {
      await assertCan(tx, "cash.manage");
      const result = await insertEntry(tx, context, input, { id, path, mime }, confirmed);
      if ("id" in result && result.id === id && file && path && mime) {
        await putFile("comprobantes", path, file, mime);
        stored = true;
      }
      return result;
    });
  } catch (error) {
    if (stored && path) await removeFile("comprobantes", path);
    throw error;
  }
}

export async function insertEntry(tx: Tx, context: Context, input: EntryInput & { expenseId?: string }, file: { id: string; path: string | null; mime: FileMime | null }, confirmed: boolean) {
  const overdraft = await spendable(tx, input.cashAccountId, input.kind === "expense" ? input.amount : 0n, "cashAccountId", confirmed);
  if (overdraft) return overdraft;
  const [categoryId, sportId] = input.kind === "unidentified" ? [null, null] : [input.categoryId, input.sportId];
  const [row] = await tx<{ id: string }[]>`
    insert into app.cash_entries (id, tenant_id, kind, cash_account_id, category_id, sport_id, amount_minor, occurred_on, description, counterpart,
      reference, file_path, file_mime, idempotency_key, expense_request_id, created_by)
    values (${file.id}, ${context.tenantId}, ${input.kind}, ${input.cashAccountId}, ${categoryId}, ${sportId}, ${input.amount}, ${input.occurredOn},
      ${input.description}, ${input.counterpart}, ${input.reference}, ${file.path}, ${file.mime}, ${input.key}, ${input.expenseId ?? null}, ${context.userId})
    on conflict on constraint cash_entries_idempotency_key do nothing returning id`;
  if (!row) {
    const [previous] = await tx<{ id: string }[]>`select id from app.cash_entries where idempotency_key = ${input.key}
      and kind = ${input.kind} and amount_minor = ${input.amount} and cash_account_id = ${input.cashAccountId}`;
    if (!previous) throw new DomainError("payment_repeated");
    return { id: previous.id };
  }
  await tx`select app.log_event(${`cash_entry.${input.kind}`}, 'cash_entry', ${row.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount) })})`;
  return { id: row.id };
}

export const reverseEntry = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const result = await tx`update app.cash_entries set reversed_at = now(), reversed_by = ${context.userId}, reverse_reason = ${reason}
      where id = ${id} and reversed_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('cash_entry.reversed', 'cash_entry', ${id}::uuid, ${reason})`;
  });

export async function openEntryFile(context: Context, id: string) {
  const row = await withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    const [entry] = await tx<{ file_path: string; file_mime: FileMime }[]>`
      select file_path, file_mime from app.cash_entries where id = ${id} and file_path is not null`;
    if (!entry) throw new DomainError("not_found");
    await tx`select app.log_event('cash_entry.opened', 'cash_entry', ${id}::uuid)`;
    return entry;
  });
  return signFile("comprobantes", row.file_path, `comprobante-${id.slice(0, 8)}.${extensionOf(row.file_mime)}`);
}

export const createTransfer = (context: Context, input: TransferInput, confirmed = false) =>
  withContext(context, async (tx): Promise<{ id: string } | Overdraft> => {
    await assertCan(tx, "cash.manage");
    await spendable(tx, input.toId, 0n, "toId", true);
    const overdraft = await spendable(tx, input.fromId, input.amount, "fromId", confirmed);
    if (overdraft) return overdraft;
    const [row] = await tx<{ id: string }[]>`
      insert into app.cash_transfers (tenant_id, from_account_id, to_account_id, amount_minor, occurred_on, reference, idempotency_key, created_by)
      values (${context.tenantId}, ${input.fromId}, ${input.toId}, ${input.amount}, ${input.occurredOn}, ${input.reference}, ${input.key}, ${context.userId})
      on conflict on constraint cash_transfers_idempotency_key do nothing returning id`;
    if (!row) {
      const [previous] = await tx<{ id: string }[]>`select id from app.cash_transfers where idempotency_key = ${input.key}
        and amount_minor = ${input.amount} and from_account_id = ${input.fromId} and to_account_id = ${input.toId}`;
      if (!previous) throw new DomainError("payment_repeated");
      return { id: previous.id };
    }
    await tx`select app.log_event('cash_transfer.created', 'cash_transfer', ${row.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount) })})`;
    return { id: row.id };
  });

export const reverseTransfer = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.manage");
    const result = await tx`update app.cash_transfers set reversed_at = now(), reversed_by = ${context.userId}, reverse_reason = ${reason}
      where id = ${id} and reversed_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('cash_transfer.reversed', 'cash_transfer', ${id}::uuid, ${reason})`;
  });

export type Unidentified = {
  id: string; account: string; cash_account_id: string; amount_minor: bigint; occurred_on: string; description: string; counterpart: string | null; reference: string | null;
};
export const listUnidentified = (context: Context) =>
  withContext(context, (tx) => tx<Unidentified[]>`
    select e.id, a.name as account, e.cash_account_id, e.amount_minor, e.occurred_on, e.description, e.counterpart, e.reference
    from app.cash_entries e join app.cash_accounts a on a.id = e.cash_account_id
    where e.kind = 'unidentified' and e.reversed_at is null
      and not exists (select 1 from app.payments y where y.entry_id = e.id and y.reversed_at is null)
    order by e.occurred_on, e.created_at limit 200`);

// ───────── Cierres

export type Closing = {
  id: string; from_on: string | null; through_on: string; expected_minor: bigint; counted_minor: bigint; difference_minor: bigint; notes: string | null;
  author: string | null; created_at: Date; reopened_at: Date | null; reopen_reason: string | null; is_last: boolean;
};
export const listClosings = (context: Context, accountId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    return tx<Closing[]>`
      select k.id, k.from_on, k.through_on, k.expected_minor, k.counted_minor, k.difference_minor, k.notes, u.full_name as author, k.created_at,
        k.reopened_at, k.reopen_reason, k.reopened_at is null and k.through_on = max(k.through_on) filter (where k.reopened_at is null) over () as is_last
      from app.cash_closings k left join app.users u on u.id = k.created_by
      where k.cash_account_id = ${accountId} order by k.through_on desc, k.created_at desc limit 100`;
  });

export type ClosingPreview = { expected: bigint; difference: bigint; later: number; pendingLines: number; signature: string };

/** Primero muestra lo esperado contra lo contado; cierra recién cuando se confirma eso mismo. */
export const closeAccount = (context: Context, input: ClosingInput, confirmed: string | null) =>
  withContext(context, async (tx): Promise<{ id: string } | { preview: ClosingPreview }> => {
    await assertCan(tx, "cash.manage");
    const [account] = await balances(tx, input.accountId);
    if (!account) throw new DomainError("not_found");
    if (account.closed_through && input.throughOn <= account.closed_through) {
      throw new DomainError("closing_order", { fields: { throughOn: "Tiene que ser posterior al último cierre." } });
    }
    const [now] = await tx<{ expected: bigint; later: number; pending: number }[]>`
      select coalesce(sum(amount_minor) filter (where occurred_on <= ${input.throughOn}), 0)::bigint as expected,
        count(*) filter (where occurred_on > ${input.throughOn})::int as later,
        (select count(*)::int from app.bank_lines where cash_account_id = ${input.accountId} and occurred_on <= ${input.throughOn}
          and movement_id is null and ignore_reason is null) as pending
      from app.cash_movements where cash_account_id = ${input.accountId}`;
    const { expected, later, pending } = now!;
    const difference = input.counted - expected;
    if (difference !== 0n && !input.notes) {
      throw new DomainError("difference_needs_note", { fields: { notes: "Hay diferencia con lo esperado: explicala acá." } });
    }
    const signature = `${input.throughOn}:${expected}:${input.counted}`;
    if (confirmed !== signature) return { preview: { expected, difference, later, pendingLines: pending, signature } };
    const [row] = await tx<{ id: string; expected_minor: bigint }[]>`
      insert into app.cash_closings (tenant_id, cash_account_id, through_on, counted_minor, notes, created_by)
      values (${context.tenantId}, ${input.accountId}, ${input.throughOn}, ${input.counted}, ${input.notes}, ${context.userId}) returning id, expected_minor`;
    if (row!.expected_minor !== expected) throw new DomainError("plan_changed", { message: "Entró un movimiento mientras cerrabas. Revisá de nuevo." });
    await tx`select app.log_event('cash_closing.created', 'cash_closing', ${row!.id}::uuid, ${input.notes},
      ${tx.json({ through_on: input.throughOn, expected_minor: String(expected), counted_minor: String(input.counted) })})`;
    return { id: row!.id };
  });

export const reopenClosing = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.reopen");
    const result = await tx`update app.cash_closings set reopened_at = now(), reopened_by = ${context.userId}, reopen_reason = ${reason}
      where id = ${id} and reopened_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('cash_closing.reopened', 'cash_closing', ${id}::uuid, ${reason})`;
  });

// ───────── Libro e informes

export type LedgerRow = {
  id: string; cash_account_id: string; account: string; occurred_on: string; amount_minor: bigint; flow: Flow; concept: string; detail: string | null;
  counterpart: string | null; reference: string | null; receipt_number: number | null; payer_id: string | null; sport: string | null;
  payment_id: string | null; entry_id: string | null; transfer_id: string | null; has_file: boolean; is_reversal: boolean; reversed: boolean; identified: boolean;
};

const matching = (tx: Tx, f: LedgerFilter) => tx`
  (${f.account}::uuid is null or l.cash_account_id = ${f.account}::uuid) and (${f.sport}::uuid is null or l.sport_id = ${f.sport}::uuid)
  and (${f.from}::date is null or l.occurred_on >= ${f.from}::date) and (${f.to}::date is null or l.occurred_on <= ${f.to}::date)
  and (${f.concept}::text is null or l.concept_key = ${f.concept}::text)`;
const ledgerColumns = (tx: Tx) => tx`l.id, l.cash_account_id, l.account, l.occurred_on, l.amount_minor, l.flow, l.concept, l.detail, l.counterpart, l.reference,
  l.receipt_number, l.payer_id, l.sport, l.payment_id, l.entry_id, l.transfer_id, l.has_file, l.is_reversal, l.reversed, l.identified`;

export const listLedger = (context: Context, filter: LedgerFilter, page = 1, size = 50) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    const rows = await tx<LedgerRow[]>`select ${ledgerColumns(tx)} from app.ledger l where ${matching(tx, filter)}
      order by l.occurred_on desc, l.created_at desc, l.id limit ${size} offset ${(page - 1) * size}`;
    const [sum] = await tx<{ total: number; incoming: bigint; outgoing: bigint }[]>`
      select count(*)::int as total, coalesce(sum(amount_minor) filter (where amount_minor > 0), 0)::bigint as incoming,
        coalesce(-sum(amount_minor) filter (where amount_minor < 0), 0)::bigint as outgoing from app.ledger l where ${matching(tx, filter)}`;
    return { rows: [...rows], ...sum!, pages: Math.max(1, Math.ceil(sum!.total / size)) };
  });

export const MAX_EXPORT = 50_000;
export const exportLedger = (context: Context, filter: LedgerFilter) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    const rows = await tx<LedgerRow[]>`select ${ledgerColumns(tx)} from app.ledger l where ${matching(tx, filter)}
      order by l.occurred_on, l.created_at, l.id limit ${MAX_EXPORT + 1}`;
    if (rows.length > MAX_EXPORT) throw new DomainError("invalid_input", { message: "Son demasiados movimientos. Elegí un período más corto." });
    await tx`select app.log_event('treasury.exported', 'ledger', null, null, ${tx.json({ rows: rows.length, ...filter })})`;
    return [...rows];
  });

export type ReportLine = { flow: Flow; concept: string; concept_key: string; net: bigint };
export type Report = {
  opening: bigint; closing: bigint; lines: ReportLine[]; months: { month: string; income: bigint; expense: bigint }[];
  sports: { name: string; collected: bigint; income: bigint; expense: bigint }[] | null;
  debt: { sports: { name: string; owed: bigint; overdue: bigint }[]; upTo30: bigint; upTo90: bigint; over90: bigint } | null;
};

/** Todo sale del mismo libro: saldo inicial más movimientos netos es igual al saldo final. */
export const getReport = (context: Context, range: { from: string; to: string }, accountId: string | null) =>
  withContext(context, async (tx): Promise<Report> => {
    await assertCan(tx, "cash.read");
    const [saldo] = await tx<{ opening: bigint; closing: bigint }[]>`
      select coalesce(sum(amount_minor) filter (where occurred_on < ${range.from}), 0)::bigint as opening, coalesce(sum(amount_minor), 0)::bigint as closing
      from app.cash_movements where occurred_on <= ${range.to} and (${accountId}::uuid is null or cash_account_id = ${accountId}::uuid)`;
    const inRange = tx`l.occurred_on between ${range.from} and ${range.to} and (${accountId}::uuid is null or l.cash_account_id = ${accountId}::uuid)`;
    const lines = await tx<ReportLine[]>`select flow, concept, concept_key, sum(amount_minor)::bigint as net from app.ledger l where ${inRange}
      group by 1, 2, 3 order by abs(sum(amount_minor)) desc, concept`;
    const months = await tx<Report["months"]>`select date_trunc('month', occurred_on)::date as month,
        coalesce(sum(amount_minor) filter (where flow = 'income'), 0)::bigint as income, coalesce(-sum(amount_minor) filter (where flow = 'expense'), 0)::bigint as expense
      from app.ledger l where ${inRange} group by 1 order by 1`;
    const [allowed] = await tx<{ ok: boolean }[]>`select app.can('charges.read') as ok`;
    if (!allowed!.ok || accountId) return { ...saldo!, lines: [...lines], months: [...months], sports: null, debt: null };
    const sports = await tx<NonNullable<Report["sports"]>>`
      select coalesce(s.name, 'Sin disciplina') as name, sum(x.collected)::bigint as collected, sum(x.income)::bigint as income, sum(x.expense)::bigint as expense
      from (select c.sport_id, a.amount_minor as collected, 0 as income, 0 as expense from app.payment_allocations a
              join app.payments y on y.id = a.payment_id join app.charges c on c.id = a.charge_id
              where a.released_at is null and y.paid_on between ${range.from} and ${range.to}
            union all select l.sport_id, 0, case when flow = 'income' then amount_minor else 0 end, case when flow = 'expense' then -amount_minor else 0 end
              from app.ledger l where ${inRange} and entry_id is not null and flow in ('income', 'expense') and concept_key not in ('payments', 'unidentified')) x
      left join app.sports s on s.id = x.sport_id group by s.id, s.name order by s.id is null, 1`;
    const debtSports = await tx<NonNullable<Report["debt"]>["sports"]>`
      select coalesce(s.name, 'Cuota social y otros') as name, sum(b.balance_minor)::bigint as owed,
        coalesce(sum(b.balance_minor) filter (where b.due_on < app.today()), 0)::bigint as overdue
      from app.charge_balances b left join app.sports s on s.id = b.sport_id where b.balance_minor > 0 group by s.id, s.name order by s.id is null, 1`;
    const [age] = await tx<{ upTo30: bigint; upTo90: bigint; over90: bigint }[]>`
      select coalesce(sum(balance_minor) filter (where late between 1 and 30), 0)::bigint as "upTo30",
        coalesce(sum(balance_minor) filter (where late between 31 and 90), 0)::bigint as "upTo90",
        coalesce(sum(balance_minor) filter (where late > 90), 0)::bigint as "over90"
      from (select balance_minor, app.today() - due_on as late from app.charge_balances where balance_minor > 0) x`;
    return { ...saldo!, lines: [...lines], months: [...months], sports: [...sports], debt: { sports: [...debtSports], ...age! } };
  });
