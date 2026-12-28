import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { checkFile } from "@/modules/documents/files";
import { extensionOf, type FileMime } from "@/modules/documents/schema";
import { putFile, removeFile, signFile } from "@/modules/documents/storage";
import { assertCan } from "@/modules/identity/service";
import { allocate, type Allocation } from "./allocate";
import type { Method, NoticeInput, PaymentInput } from "./schema";

// ───────── Cuenta corriente

export type AccountCharge = {
  id: string; person_id: string; first_name: string; last_name: string; description: string; kind: "membership" | "enrollment" | "manual";
  period: string | null; due_on: string; gross_minor: bigint; discount_minor: bigint; net_minor: bigint; paid_minor: bigint; balance_minor: bigint;
  rule: { discount?: string }; voided: boolean; void_reason: string | null; overdue: boolean;
};
export type AccountPayment = {
  id: string; receipt_number: number; payer: string; amount_minor: bigint; credit_minor: bigint; method: Method; paid_on: string;
  reference: string | null; reversed: boolean; reverse_reason: string | null;
};
export type Notice = {
  id: string; person: string; person_id: string; amount_minor: bigint; paid_on: string; reference: string | null; has_file: boolean;
  status: "pending" | "accepted" | "rejected"; reject_reason: string | null; created_at: Date;
};
export type Account = {
  family: { id: string; name: string; payer_id: string | null } | null; people: { id: string; name: string }[];
  charges: AccountCharge[]; payments: AccountPayment[]; notices: Notice[]; balance: bigint; overdue: bigint; credit: bigint;
};

type Group = { family: Account["family"]; people: Account["people"]; ids: string[] };

/** La cuenta es la del grupo familiar. Cada cargo aparece una sola vez. */
async function groupOf(tx: Tx, personId: string): Promise<Group> {
  const [family] = await tx<NonNullable<Account["family"]>[]>`
    select f.id, f.name, f.payer_id from app.family_members m join app.families f on f.id = m.family_id
    where m.person_id = ${personId} and m.left_on is null`;
  const people = await tx<{ id: string; name: string }[]>`
    select id, last_name || ', ' || first_name as name from app.people
    where id = ${personId} or id in (select person_id from app.family_members where family_id = ${family?.id ?? null} and left_on is null)
    order by id = ${family?.payer_id ?? null} desc nulls last, last_name, first_name`;
  if (!people.some((p) => p.id === personId)) throw new DomainError("not_found");
  return { family: family ?? null, people: [...people], ids: people.map((p) => p.id) };
}

async function loadAccount(tx: Tx, group: Group): Promise<Account> {
  const { ids, family } = group;
  const charges = await tx<AccountCharge[]>`
    select b.id, b.person_id, p.first_name, p.last_name, b.description, b.kind, b.period, b.due_on, b.gross_minor, b.discount_minor, b.net_minor,
      b.paid_minor, b.balance_minor, b.rule, b.voided_at is not null as voided, b.void_reason, b.balance_minor > 0 and b.due_on < app.today() as overdue
    from app.charge_balances b join app.people p on p.id = b.person_id
    where b.person_id = any(${ids}::uuid[]) or b.source_id = ${family?.id ?? null}
    order by b.due_on desc, p.first_name, b.id limit 500`;
  const payments = await tx<AccountPayment[]>`
    select y.id, y.receipt_number, p.last_name || ', ' || p.first_name as payer, y.amount_minor, y.method, y.paid_on, y.reference,
      y.reversed_at is not null as reversed, y.reverse_reason,
      case when y.reversed_at is null then y.amount_minor - coalesce((select sum(a.amount_minor) from app.payment_allocations a
        where a.payment_id = y.id and a.released_at is null), 0)::bigint else 0::bigint end as credit_minor
    from app.payments y join app.people p on p.id = y.payer_id
    where y.payer_id = any(${ids}::uuid[]) order by y.receipt_number desc limit 200`;
  const notices = await tx<Notice[]>`
    select n.id, p.last_name || ', ' || p.first_name as person, n.person_id, n.amount_minor, n.paid_on, n.reference, n.file_path is not null as has_file,
      n.status, n.reject_reason, n.created_at
    from app.payment_notices n join app.people p on p.id = n.person_id
    where n.person_id = any(${ids}::uuid[]) order by n.created_at desc limit 50`;
  const total = (list: { balance_minor: bigint }[]) => list.reduce((sum, c) => sum + c.balance_minor, 0n);
  return { family, people: group.people, charges: [...charges], payments: [...payments], notices: [...notices],
    balance: total(charges), overdue: total(charges.filter((c) => c.overdue)), credit: payments.reduce((sum, p) => sum + p.credit_minor, 0n) };
}

export const getAccount = (context: Context, personId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    return loadAccount(tx, await groupOf(tx, personId));
  });

/** Portal: la propia persona y quienes tiene a cargo, según la tutoría y no el grupo de pago. */
export const getPortalAccount = (context: Context) =>
  withContext(context, async (tx) => {
    const people = await tx<{ id: string; name: string }[]>`
      select id, last_name || ', ' || first_name as name from app.people where id in (select app.accessible_person_ids()) order by last_name, first_name`;
    return loadAccount(tx, { family: null, people: [...people], ids: people.map((p) => p.id) });
  });

// ───────── Pagos

export type PaymentPlan = {
  lines: { label: string; amount: bigint; remaining: bigint }[]; credit: bigint; signature: string;
  /** Hay plata sin identificar que podría ser este mismo pago. */
  warning?: string;
};
export type PaymentResult = { plan: PaymentPlan } | { paymentId: string; receipt: number };

/** Los pagos de un club se asientan de a uno: así dos imputaciones no se cruzan. */
const lockPayments = (tx: Tx, context: Context) =>
  tx`select pg_advisory_xact_lock(hashtextextended(${`payments:${context.tenantId}`}, 0))`;

const insertAllocations = (tx: Tx, context: Context, rows: (Allocation & { paymentId: string })[]) => tx`
  insert into app.payment_allocations (tenant_id, payment_id, charge_id, amount_minor, created_by)
  select ${context.tenantId}, (v->>'paymentId')::uuid, (v->>'chargeId')::uuid, (v->>'amount')::bigint, ${context.userId}
  from jsonb_array_elements(${tx.json(rows.map((r) => ({ ...r, amount: String(r.amount) })))}::jsonb) v order by 2, 3`;

/** Con `entryId`, el dinero ya había entrado como cobro sin identificar: imputa y emite recibo sin mover la caja. */
async function record(tx: Tx, context: Context, input: PaymentInput, confirmed: string | null, entryId: string | null = null): Promise<PaymentResult> {
  await assertCan(tx, "payments.manage");
  await lockPayments(tx, context);
  const [previous] = await tx<{ id: string; receipt_number: number; payer_id: string; amount_minor: bigint }[]>`
    select id, receipt_number, payer_id, amount_minor from app.payments where idempotency_key = ${input.key}`;
  if (previous) {
    if (previous.payer_id !== input.payerId || previous.amount_minor !== input.amount) throw new DomainError("payment_repeated");
    return { paymentId: previous.id, receipt: previous.receipt_number };
  }
  const [cash] = await tx<{ is_active: boolean }[]>`select is_active from app.cash_accounts where id = ${input.cashAccountId}`;
  if (!cash) throw new DomainError("not_found");
  if (!cash.is_active && !entryId) throw new DomainError("cash_account_closed", { fields: { cashAccountId: "Esa caja está desactivada." } });

  const group = await groupOf(tx, input.payerId);
  const open = await tx<{ id: string; balance: bigint; due_on: string; label: string; first_name: string; period: string | null }[]>`
    select b.id, b.balance_minor as balance, b.due_on, b.description as label, p.first_name, b.period
    from app.charge_balances b join app.people p on p.id = b.person_id
    where b.voided_at is null and b.balance_minor > 0
      and (b.person_id = any(${group.ids}::uuid[]) or b.source_id = ${group.family?.id ?? null})`;
  const chosen = input.chargeIds.length ? open.filter((c) => input.chargeIds.includes(c.id)) : open;
  if (input.chargeIds.length && chosen.length !== new Set(input.chargeIds).size) throw new DomainError("over_allocated");
  const { allocations, credit } = allocate(input.amount, chosen);
  const signature = createHash("sha256").update(JSON.stringify([
    String(input.amount), input.payerId, input.cashAccountId, input.method, input.paidOn, entryId, allocations.map((a) => [a.chargeId, String(a.amount)]),
  ])).digest("hex").slice(0, 32);
  if (confirmed !== signature) {
    const byId = new Map(open.map((c) => [c.id, c]));
    const [similar] = entryId ? [] : await tx<{ occurred_on: string }[]>`
      select e.occurred_on from app.cash_entries e where e.kind = 'unidentified' and e.reversed_at is null and e.amount_minor = ${input.amount}
        and e.cash_account_id = ${input.cashAccountId} and not exists (select 1 from app.payments y where y.entry_id = e.id and y.reversed_at is null)
      order by e.occurred_on desc limit 1`;
    const warning = similar && `Ojo: en esa caja hay un cobro sin identificar por el mismo importe, del ${formatDate(similar.occurred_on)}. Si es este pago, asignalo desde Tesorería para no contarlo dos veces.`;
    return { plan: { credit, signature, warning, lines: allocations.map((a) => {
      const c = byId.get(a.chargeId)!;
      return { label: `${c.first_name}: ${c.label}${c.period ? ` (${c.period.slice(5, 7)}/${c.period.slice(0, 4)})` : ""}`, amount: a.amount, remaining: c.balance - a.amount };
    }) } };
  }
  const [payment] = await tx<{ id: string; receipt_number: number }[]>`
    insert into app.payments (tenant_id, receipt_number, payer_id, amount_minor, method, cash_account_id, paid_on, reference, idempotency_key, entry_id, created_by)
    values (${context.tenantId}, 0, ${input.payerId}, ${input.amount}, ${input.method}, ${input.cashAccountId}, ${input.paidOn}, ${input.reference},
      ${input.key}, ${entryId}, ${context.userId}) returning id, receipt_number`;
  await insertAllocations(tx, context, allocations.map((a) => ({ ...a, paymentId: payment!.id })));
  await tx`select app.log_event('payment.created', 'payment', ${payment!.id}::uuid, null,
    ${tx.json({ amount_minor: String(input.amount), receipt: payment!.receipt_number })})`;
  return { paymentId: payment!.id, receipt: payment!.receipt_number };
}

/** Sin la firma de lo que se mostró devuelve el reparto propuesto; con ella, asienta el pago. */
export const registerPayment = (context: Context, input: PaymentInput, confirmed: string | null) =>
  withContext(context, (tx) => record(tx, context, input, confirmed));

/** Asigna un cobro sin identificar a quien pagó. Importe, caja y fecha son los del cobro: no se vuelve a sumar en la caja. */
export const identifyEntry = (context: Context, input: { entryId: string; personId: string; key: string }, confirmed: string | null) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.manage");
    return record(tx, context, { ...(await entryPayment(tx, input.entryId)), payerId: input.personId, key: input.key, chargeIds: [] }, confirmed, input.entryId);
  });

async function entryPayment(tx: Tx, id: string) {
  const [entry] = await tx<{ amount: bigint; cashAccountId: string; paidOn: string; reference: string | null }[]>`
    select amount_minor as amount, cash_account_id as "cashAccountId", occurred_on as "paidOn", reference
    from app.cash_entries where id = ${id} and kind = 'unidentified'`;
  if (!entry) throw new DomainError("not_found");
  return { ...entry, method: "transfer" as const };
}

/** Deja contrapartida en caja y devuelve la deuda. */
export const reversePayment = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.manage");
    await lockPayments(tx, context);
    const [payment] = await tx<{ method: Method }[]>`select method from app.payments where id = ${id}`;
    if (payment?.method === "online") throw new DomainError("online_refund_only");
    const result = await tx`update app.payments set reversed_at = now(), reversed_by = ${context.userId}, reverse_reason = ${reason}
      where id = ${id} and reversed_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('payment.reversed', 'payment', ${id}::uuid, ${reason})`;
  });

/** Usa el saldo a favor del grupo para cancelar lo más antiguo. No mueve caja: esa plata ya entró. */
export const applyCredit = (context: Context, personId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.manage");
    await lockPayments(tx, context);
    const account = await loadAccount(tx, await groupOf(tx, personId));
    const open = account.charges.filter((c) => !c.voided && c.balance_minor > 0n).map((c) => ({ id: c.id, balance: c.balance_minor, due_on: c.due_on }));
    const rows: (Allocation & { paymentId: string })[] = [];
    for (const payment of account.payments.filter((p) => p.credit_minor > 0n).reverse()) {
      for (const a of allocate(payment.credit_minor, open).allocations) {
        rows.push({ ...a, paymentId: payment.id });
        open.find((c) => c.id === a.chargeId)!.balance -= a.amount;
      }
    }
    if (rows.length === 0) throw new DomainError("invalid_transition");
    await insertAllocations(tx, context, rows);
    const applied = rows.reduce((sum, r) => sum + r.amount, 0n);
    await tx`select app.log_event('payment.credit_applied', 'person', ${personId}::uuid, null, ${tx.json({ amount_minor: String(applied) })})`;
    return applied;
  });

// ───────── Transferencias informadas

export async function createNotice(context: Context, input: NoticeInput, file: Uint8Array | null) {
  const mime = file ? checkFile(file) : null;
  const id = randomUUID();
  const path = file ? `${context.tenantId}/${id}` : null;
  let stored = false;
  try {
    await withContext(context, async (tx) => {
      await tx`insert into app.payment_notices (id, tenant_id, person_id, amount_minor, paid_on, reference, file_path, file_mime, created_by)
        values (${id}, ${context.tenantId}, ${input.personId}, ${input.amount}, ${input.paidOn}, ${input.reference}, ${path}, ${mime}, ${context.userId})`;
      await tx`select app.log_event('payment.notice_created', 'payment_notice', ${id}::uuid)`;
      if (file && path && mime) {
        await putFile("comprobantes", path, file, mime);
        stored = true;
      }
    });
  } catch (error) {
    if (stored && path) await removeFile("comprobantes", path);
    throw error;
  }
  return id;
}

export const listPendingNotices = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    return tx<Notice[]>`
      select n.id, p.last_name || ', ' || p.first_name as person, n.person_id, n.amount_minor, n.paid_on, n.reference, n.file_path is not null as has_file,
        n.status, n.reject_reason, n.created_at
      from app.payment_notices n join app.people p on p.id = n.person_id where n.status = 'pending' order by n.created_at limit 100`;
  });

/** `into` es la caja donde entró o "entry:<id>" si ya estaba cargada como cobro sin identificar. */
export const acceptNotice = (context: Context, id: string, into: string, confirmed: string | null) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.manage");
    const [notice] = await tx<{ person_id: string; amount_minor: bigint; paid_on: string; reference: string | null }[]>`
      select person_id, amount_minor, paid_on, reference from app.payment_notices where id = ${id} and status = 'pending' for update`;
    if (!notice) throw new DomainError("invalid_transition");
    const entryId = into.startsWith("entry:") ? into.slice(6) : null;
    const origin = entryId ? await entryPayment(tx, entryId)
      : { amount: notice.amount_minor, method: "transfer" as const, cashAccountId: into, paidOn: notice.paid_on, reference: notice.reference };
    if (origin.amount !== notice.amount_minor) throw new DomainError("line_mismatch");
    const result = await record(tx, context, { ...origin, payerId: notice.person_id, key: id, chargeIds: [] }, confirmed, entryId);
    if ("paymentId" in result) {
      await tx`update app.payment_notices set status = 'accepted', payment_id = ${result.paymentId}, reviewed_by = ${context.userId}, reviewed_at = now()
        where id = ${id}`;
    }
    return result;
  });

export const rejectNotice = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "payments.manage");
    const result = await tx`update app.payment_notices set status = 'rejected', reject_reason = ${reason}, reviewed_by = ${context.userId}, reviewed_at = now()
      where id = ${id} and status = 'pending'`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('payment.notice_rejected', 'payment_notice', ${id}::uuid, ${reason})`;
  });

export async function openNoticeFile(context: Context, id: string) {
  const row = await withContext(context, async (tx) => {
    const [notice] = await tx<{ file_path: string; file_mime: FileMime }[]>`
      select file_path, file_mime from app.payment_notices where id = ${id} and file_path is not null
        and (app.can('payments.manage') or person_id in (select app.accessible_person_ids()))`;
    if (!notice) throw new DomainError("not_found");
    await tx`select app.log_event('payment.notice_opened', 'payment_notice', ${id}::uuid)`;
    return notice;
  });
  return signFile("comprobantes", row.file_path, `comprobante-${id.slice(0, 8)}.${extensionOf(row.file_mime)}`);
}

// ───────── Recibos y cajas

export type Receipt = {
  receipt_number: number; club: string; payer: string; amount_minor: bigint; method: Method; paid_on: string; reference: string | null;
  reversed: boolean; lines: { label: string; amount: bigint }[]; credit: bigint;
};

/** Para el equipo con permiso y para quien pagó. */
export const getReceipt = (context: Context, id: string) =>
  withContext(context, async (tx): Promise<Receipt> => {
    const [payment] = await tx<Omit<Receipt, "lines" | "credit">[]>`
      select y.receipt_number, t.name as club, p.last_name || ', ' || p.first_name as payer, y.amount_minor, y.method, y.paid_on, y.reference,
        y.reversed_at is not null as reversed
      from app.payments y join app.people p on p.id = y.payer_id join app.tenants t on t.id = y.tenant_id where y.id = ${id}`;
    if (!payment) throw new DomainError("not_found");
    // Si se revirtió, se muestra lo que cancelaba. Quien pagó por otra cuenta sólo ve los conceptos a su alcance.
    const lines = await tx<{ label: string; amount: bigint }[]>`
      select p.first_name || ': ' || c.description || coalesce(' (' || to_char(c.period, 'MM/YYYY') || ')', '') as label, a.amount_minor as amount
      from app.payment_allocations a join app.charges c on c.id = a.charge_id join app.people p on p.id = c.person_id
      where a.payment_id = ${id} and (a.released_at is null or ${payment.reversed} and c.voided_at is null) order by c.due_on, c.id`;
    return { ...payment, lines: [...lines], credit: payment.amount_minor - lines.reduce((sum, l) => sum + l.amount, 0n) };
  });

export type CashAccount = { id: string; name: string; kind: "cash" | "bank" | "wallet"; is_active: boolean };

export const listCashAccounts = (context: Context) =>
  withContext(context, (tx) => tx<CashAccount[]>`select id, name, kind, is_active from app.cash_accounts order by is_active desc, created_at, name`);

export type PaymentRow = AccountPayment & { person_id: string; account: string };

export const listPayments = (context: Context, page = 1, size = 50) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    const rows = await tx<(PaymentRow & { total: number })[]>`
      select y.id, y.receipt_number, y.payer_id as person_id, p.last_name || ', ' || p.first_name as payer, y.amount_minor, 0::bigint as credit_minor,
        y.method, y.paid_on, y.reference, y.reversed_at is not null as reversed, y.reverse_reason, c.name as account, count(*) over()::int as total
      from app.payments y join app.people p on p.id = y.payer_id join app.cash_accounts c on c.id = y.cash_account_id
      order by y.receipt_number desc limit ${size} offset ${(page - 1) * size}`;
    return { rows: [...rows], pages: Math.max(1, Math.ceil((rows[0]?.total ?? 0) / size)) };
  });
