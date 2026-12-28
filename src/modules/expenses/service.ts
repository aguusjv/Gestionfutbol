import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { checkFile } from "@/modules/documents/files";
import { extensionOf, type FileMime } from "@/modules/documents/schema";
import { putFile, removeFile, signFile } from "@/modules/documents/storage";
import { assertCan } from "@/modules/identity/service";
import { createEntry, type Overdraft } from "@/modules/treasury/service";
import type { actions, AdjustmentInput, BudgetInput, ContributionInput, DocumentInput, EventInput, ExpenseAction, ExpenseInput, ExpenseStatus, PayInput } from "./schema";

/** El permiso puede valer para todo el club o para la disciplina del presupuesto. */
async function assertBudget(tx: Tx, permission: string, budgetId: string) {
  const rows = await tx`select 1 from app.budgets_with(${permission}) b where b = ${budgetId}`;
  if (rows.length === 0) throw new DomainError("forbidden");
}
async function assertSomewhere(tx: Tx, permission: string) {
  const rows = await tx`select 1 from app.my_scoped_permissions() p where p = ${permission}`;
  if (rows.length === 0) throw new DomainError("forbidden");
}

// ───────── Presupuestos

export type Budget = {
  id: string; name: string; sport_id: string | null; sport: string | null; starts_on: string; ends_on: string; is_active: boolean;
  authorized_minor: bigint; adjustments_minor: bigint; executed_minor: bigint; committed_minor: bigint; available_minor: bigint; can_request: boolean;
};
const budgetSelect = (tx: Tx) => tx`
  select b.id, b.name, b.sport_id, s.name as sport, b.starts_on, b.ends_on, b.is_active, b.authorized_minor, b.adjustments_minor, b.executed_minor,
    b.committed_minor, b.available_minor, b.id in (select app.budgets_with('expenses.request')) as can_request
  from app.budget_balances b left join app.sports s on s.id = b.sport_id`;

export const listBudgets = (context: Context) =>
  withContext(context, async (tx) => {
    await assertSomewhere(tx, "budgets.read");
    return tx<Budget[]>`${budgetSelect(tx)} order by b.is_active desc, s.name nulls first, b.starts_on desc, b.name`;
  });

export type Adjustment = { id: string; amount_minor: bigint; reason: string; created_at: Date };
export const getBudget = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [budget] = await tx<Budget[]>`${budgetSelect(tx)} where b.id = ${id}`;
    if (!budget) throw new DomainError("not_found");
    const adjustments = await tx<Adjustment[]>`select id, amount_minor, reason, created_at from app.budget_adjustments where budget_id = ${id} order by created_at desc`;
    return { ...budget, adjustments: [...adjustments] };
  });

export const createBudget = (context: Context, input: BudgetInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "budgets.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.budgets (id, tenant_id, name, sport_id, starts_on, ends_on, authorized_minor, created_by)
      values (${input.id}, ${context.tenantId}, ${input.name}, ${input.sportId}, ${input.startsOn}, ${input.endsOn}, ${input.authorized}, ${context.userId})
      on conflict (id) do nothing returning id`;
    if (row) await tx`select app.log_event('budget.created', 'budget', ${row.id}::uuid, null, ${tx.json({ authorized_minor: String(input.authorized) })})`;
  });

/** Amplía o recorta. Nunca deja lo aprobado sin respaldo. */
export const adjustBudget = (context: Context, input: AdjustmentInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "budgets.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.budget_adjustments (id, tenant_id, budget_id, amount_minor, reason, created_by)
      values (${input.id}, ${context.tenantId}, ${input.budgetId}, ${input.amount}, ${input.reason}, ${context.userId}) on conflict (id) do nothing returning id`;
    if (row) await tx`select app.log_event('budget.adjusted', 'budget', ${input.budgetId}::uuid, ${input.reason}, ${tx.json({ amount_minor: String(input.amount) })})`;
  });

export const setBudgetActive = (context: Context, id: string, active: boolean) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "budgets.manage");
    const result = await tx`update app.budgets set is_active = ${active} where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event(${`budget.${active ? "activated" : "deactivated"}`}, 'budget', ${id}::uuid)`;
  });

/** Lo que hay en las cajas menos lo aprobado que falta pagar. */
export const getLiquidity = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "cash.read");
    await assertCan(tx, "budgets.read");
    const [row] = await tx<{ cash: bigint; committed: bigint }[]>`select
      (select coalesce(sum(amount_minor), 0) from app.cash_movements)::bigint as cash,
      (select coalesce(sum(committed_minor), 0) from app.budget_balances)::bigint as committed`;
    return row!;
  });

export type ExpenseSettings = { second_approval_minor: bigint | null; allow_self_approval: boolean };
export const getExpenseSettings = (context: Context) =>
  withContext(context, async (tx): Promise<ExpenseSettings> => {
    const [row] = await tx<ExpenseSettings[]>`select second_approval_minor, allow_self_approval from app.expense_settings`;
    return row ?? { second_approval_minor: null, allow_self_approval: false };
  });

export const updateExpenseSettings = (context: Context, input: { secondFrom: bigint | null; allowSelf: boolean }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    await tx`insert into app.expense_settings (tenant_id, second_approval_minor, allow_self_approval)
      values (${context.tenantId}, ${input.secondFrom}, ${input.allowSelf})
      on conflict (tenant_id) do update set second_approval_minor = excluded.second_approval_minor, allow_self_approval = excluded.allow_self_approval`;
    await tx`select app.log_event('expense.settings_updated', 'tenant', ${context.tenantId}::uuid, null,
      ${tx.json({ second_approval_minor: input.secondFrom === null ? null : String(input.secondFrom), allow_self_approval: input.allowSelf })})`;
  });

/** Disciplinas para las que puede pedir gastos o armar eventos, y si puede hacerlo para todo el club. */
export const getRequestScope = (context: Context) =>
  withContext(context, async (tx) => {
    const sports = await tx<{ id: string; name: string }[]>`select id, name from app.sports
      where is_active and id in (select app.sports_with('expenses.request')) order by name`;
    const [row] = await tx<{ all: boolean }[]>`select app.can('expenses.request') as all`;
    return { sports: [...sports], all: row!.all };
  });

export type ExpenseCategory = { id: string; name: string };
export const listExpenseCategories = (context: Context) =>
  withContext(context, (tx) => tx<ExpenseCategory[]>`select id, name from app.financial_categories where kind = 'expense' and is_active order by name`);

// ───────── Solicitudes

export type Expense = {
  id: string; number: number; title: string; reason: string; supplier: string | null; status: ExpenseStatus; amount_minor: bigint; released_minor: bigint;
  paid_minor: bigint; pending_minor: bigint; receipts_minor: bigint; needed_on: string | null; created_at: Date; requester: string;
  budget_id: string; budget: string; sport: string | null; category_id: string; category: string; event_id: string | null; event: string | null;
};
const expenseSelect = (tx: Tx) => tx`
  select r.id, r.number, r.title, r.reason, r.supplier, r.status, r.amount_minor, r.released_minor, r.paid_minor, r.pending_minor, r.receipts_minor,
    r.needed_on, r.created_at, r.requester, r.budget_id, r.budget, s.name as sport, r.category_id, c.name as category, r.event_id, e.name as event`;
const expenseJoins = (tx: Tx) => tx`
  from app.expense_balances r left join app.sports s on s.id = r.sport_id left join app.financial_categories c on c.id = r.category_id
  left join app.club_events e on e.id = r.event_id`;

export type ExpenseFilter = { status?: ExpenseStatus | null; budgetId?: string | null; eventId?: string | null };
export const listExpenses = (context: Context, filter: ExpenseFilter = {}) =>
  withContext(context, async (tx) => {
    await assertSomewhere(tx, "budgets.read");
    return tx<Expense[]>`${expenseSelect(tx)} ${expenseJoins(tx)}
      where (${filter.status ?? null}::text is null or r.status = ${filter.status ?? null}::text)
        and (${filter.budgetId ?? null}::uuid is null or r.budget_id = ${filter.budgetId ?? null}::uuid)
        and (${filter.eventId ?? null}::uuid is null or r.event_id = ${filter.eventId ?? null}::uuid)
      order by case r.status when 'submitted' then 0 when 'settling' then 1 when 'observed' then 2 when 'approved' then 3 when 'draft' then 4 else 5 end, r.number desc
      limit 200`;
  });

export type ExpenseDocument = {
  id: string; kind: "quote" | "receipt"; description: string; number: string | null; issued_on: string | null; amount_minor: bigint | null; has_file: boolean;
};
export type ExpensePayment = { id: string; amount_minor: bigint; occurred_on: string; reference: string | null; reversed: boolean; has_file: boolean };
export type ExpenseStep = { id: string; action: keyof typeof actions; note: string | null; amount_minor: bigint | null; actor: string; created_at: Date };
export type ExpenseDetail = Expense & {
  available_minor: bigint; documents: ExpenseDocument[]; payments: ExpensePayment[]; history: ExpenseStep[];
  /** Qué puede hacer quien mira, según permisos y separación de funciones. */
  can: { request: boolean; approve: boolean; release: boolean; pay: boolean; review: boolean; returnBack: boolean }; needs_second: boolean; own: boolean;
};

export const getExpense = (context: Context, id: string) =>
  withContext(context, async (tx): Promise<ExpenseDetail> => {
    const [row] = await tx<(Expense & { available_minor: bigint; needs_second: boolean; requests: boolean; approves: boolean; pays: boolean; own: boolean; own_settlement: boolean; voted: boolean })[]>`
      ${expenseSelect(tx)}, b.available_minor, coalesce(r.amount_minor >= x.second_approval_minor, false) as needs_second,
        r.budget_id in (select app.budgets_with('expenses.request')) as requests, r.budget_id in (select app.budgets_with('expenses.approve')) as approves,
        app.can('cash.manage') as pays,
        not coalesce(x.allow_self_approval, false) and ${context.userId}::uuid in (r.created_by, r.submitted_by) as own,
        not coalesce(x.allow_self_approval, false) and r.settled_by is not distinct from ${context.userId}::uuid as own_settlement,
        exists (select 1 from app.expense_approvals a where a.request_id = r.id and a.round = r.round and a.approver_id = ${context.userId}::uuid) as voted
      ${expenseJoins(tx)} join app.budget_balances b on b.id = r.budget_id left join app.expense_settings x on x.tenant_id = r.tenant_id
      where r.id = ${id}`;
    if (!row) throw new DomainError("not_found");
    const documents = await tx<ExpenseDocument[]>`select id, kind, description, number, issued_on, amount_minor, file_path is not null as has_file
      from app.expense_documents where request_id = ${id} and removed_at is null order by created_at`;
    const payments = await tx<ExpensePayment[]>`select id, amount_minor, occurred_on, reference, reversed_at is not null as reversed, file_path is not null as has_file
      from app.cash_entries where expense_request_id = ${id} order by created_at`;
    const history = await tx<ExpenseStep[]>`select * from app.expense_history(${id})`;
    const { requests, approves, pays, own_settlement, voted, ...expense } = row;
    const reviews = approves || pays;
    return { ...expense, documents: [...documents], payments: [...payments], history: [...history], can: {
      request: requests, approve: approves && row.status === "submitted" && !row.own && !voted, release: approves && row.status === "approved" && row.pending_minor > 0n,
      pay: pays && row.status === "approved" && row.pending_minor > 0n, review: reviews && row.status === "settling" && !own_settlement,
      returnBack: reviews && (row.status === "settling" || row.status === "settled"),
    } };
  });

/** Crea el borrador o lo corrige mientras no se haya enviado, o si volvió con observaciones. */
export const saveExpense = (context: Context, input: ExpenseInput) =>
  withContext(context, async (tx) => {
    await assertBudget(tx, "expenses.request", input.budgetId);
    if (input.eventId) {
      const [event] = await tx`select 1 from app.club_events e join app.budgets b on b.id = ${input.budgetId}
        where e.id = ${input.eventId} and e.sport_id is not distinct from b.sport_id`;
      if (!event) throw new DomainError("invalid_input", { fields: { eventId: "El evento es de otra disciplina que el presupuesto." } });
    }
    const [existing] = await tx<{ status: string }[]>`select status from app.expense_requests where id = ${input.id}`;
    if (!existing) {
      await tx`insert into app.expense_requests (id, tenant_id, number, budget_id, event_id, category_id, title, reason, supplier, amount_minor, needed_on, created_by)
        values (${input.id}, ${context.tenantId}, 0, ${input.budgetId}, ${input.eventId}, ${input.categoryId}, ${input.title}, ${input.reason}, ${input.supplier},
          ${input.amount}, ${input.neededOn}, ${context.userId})`;
      await tx`select app.log_event('expense.created', 'expense', ${input.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount) })})`;
      return;
    }
    const result = await tx`update app.expense_requests set budget_id = ${input.budgetId}, event_id = ${input.eventId}, category_id = ${input.categoryId},
      title = ${input.title}, reason = ${input.reason}, supplier = ${input.supplier}, amount_minor = ${input.amount}, needed_on = ${input.neededOn} where id = ${input.id}`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('expense.updated', 'expense', ${input.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount) })})`;
  });

/** Todas las transiciones pasan por la base, que controla permiso, estado, presupuesto y separación de funciones. */
export const moveExpense = (context: Context, id: string, action: ExpenseAction, note: string | null = null) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ status: ExpenseStatus }[]>`select app.move_expense(${id}, ${action}, ${note}) as status`;
    await tx`select app.log_event(${`expense.${action}`}, 'expense', ${id}::uuid, ${note})`;
    return row!.status;
  });

/** El egreso lleva el concepto y la disciplina de la solicitud: los pone la base. */
export async function payExpense(context: Context, input: PayInput, file: Uint8Array | null, confirmed = false): Promise<{ id: string } | Overdraft> {
  const request = await getExpense(context, input.requestId);
  return createEntry(context, {
    kind: "expense", expenseId: input.requestId, categoryId: request.category_id, sportId: null, cashAccountId: input.cashAccountId, amount: input.amount,
    occurredOn: input.occurredOn, description: `Gasto N.º ${request.number}: ${request.title}`, counterpart: request.supplier, reference: input.reference, key: input.key,
  }, file, confirmed);
}

export async function addDocument(context: Context, input: DocumentInput, file: Uint8Array | null) {
  if (input.kind === "quote" && !file) throw new DomainError("invalid_input", { fields: { file: "Subí el archivo." } });
  if (input.kind === "receipt" && !file && !input.number) throw new DomainError("invalid_input", { fields: { number: "Indicá el número o subí el archivo." } });
  const mime = file ? checkFile(file) : null;
  const id = randomUUID();
  const path = file ? `${context.tenantId}/${id}` : null;
  let stored = false;
  try {
    await withContext(context, async (tx) => {
      const receipt = input.kind === "receipt" ? input : null;
      await tx`insert into app.expense_documents (id, tenant_id, request_id, kind, description, number, issued_on, amount_minor, file_path, file_mime, created_by)
        values (${id}, ${context.tenantId}, ${input.requestId}, ${input.kind}, ${input.description}, ${receipt?.number ?? null}, ${receipt?.issuedOn ?? null},
          ${receipt?.amount ?? null}, ${path}, ${mime}, ${context.userId})`;
      await tx`select app.log_event('expense.document_added', 'expense', ${input.requestId}::uuid)`;
      if (file && path && mime) {
        await putFile("comprobantes", path, file, mime);
        stored = true;
      }
    });
  } catch (error) {
    if (stored && path) await removeFile("comprobantes", path);
    throw error;
  }
}

/** Se oculta, no se borra. */
export const removeDocument = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ request_id: string }[]>`update app.expense_documents set removed_at = now() where id = ${id} and removed_at is null returning request_id`;
    if (!row) throw new DomainError("invalid_transition");
    await tx`select app.log_event('expense.document_removed', 'expense', ${row.request_id}::uuid)`;
  });

/** Presupuesto o comprobante de la solicitud, o el que se adjuntó al pagarla. */
export async function openExpenseFile(context: Context, id: string) {
  const row = await withContext(context, async (tx) => {
    const [file] = await tx<{ file_path: string; file_mime: FileMime; request_id: string }[]>`
      select file_path, file_mime, request_id from app.expense_documents where id = ${id} and file_path is not null and removed_at is null
      union all select file_path, file_mime, expense_request_id from app.cash_entries where id = ${id} and file_path is not null
        and expense_request_id in (select id from app.expense_requests)`;
    if (!file) throw new DomainError("not_found");
    await tx`select app.log_event('expense.document_opened', 'expense', ${file.request_id}::uuid)`;
    return file;
  });
  return signFile("comprobantes", row.file_path, `comprobante-${id.slice(0, 8)}.${extensionOf(row.file_mime)}`);
}

// ───────── Viajes, eventos y aportes

export type ClubEvent = {
  id: string; name: string; sport_id: string | null; sport: string | null; occurs_on: string; is_active: boolean; can_edit: boolean;
  /** Aprobado menos lo liberado, y lo pedido que espera aprobación. */
  cost: bigint; requested: bigint; paid: bigint; people: number; expected: bigint; collected: bigint;
};
const eventSelect = (tx: Tx) => tx`
  select e.id, e.name, e.sport_id, s.name as sport, e.occurs_on, e.is_active,
    app.can('expenses.request') or coalesce(e.sport_id in (select app.sports_with('expenses.request')), false) as can_edit,
    coalesce(x.cost, 0)::bigint as cost, coalesce(x.requested, 0)::bigint as requested, coalesce(x.paid, 0)::bigint as paid, c.people, c.expected, c.collected
  from app.club_events e left join app.sports s on s.id = e.sport_id
  left join lateral (select sum(r.amount_minor - r.released_minor) filter (where r.status in ('approved', 'settling', 'settled')) as cost,
      sum(r.amount_minor) filter (where r.status = 'submitted') as requested, sum(r.paid_minor) as paid
    from app.expense_balances r where r.event_id = e.id) x on true
  cross join lateral app.event_contributions(e.id) c`;

export const listEvents = (context: Context) =>
  withContext(context, async (tx) => {
    await assertSomewhere(tx, "budgets.read");
    return tx<ClubEvent[]>`${eventSelect(tx)} order by e.is_active desc, e.occurs_on desc, e.name limit 200`;
  });

export const getEvent = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [event] = await tx<ClubEvent[]>`${eventSelect(tx)} where e.id = ${id}`;
    if (!event) throw new DomainError("not_found");
    return event;
  });

export const createEvent = (context: Context, input: EventInput) =>
  withContext(context, async (tx) => {
    await assertSomewhere(tx, "expenses.request");
    const [row] = await tx<{ id: string }[]>`insert into app.club_events (id, tenant_id, name, sport_id, occurs_on, created_by)
      values (${input.id}, ${context.tenantId}, ${input.name}, ${input.sportId}, ${input.occursOn}, ${context.userId}) on conflict (id) do nothing returning id`;
    if (row) await tx`select app.log_event('event.created', 'event', ${row.id}::uuid)`;
  });

export const setEventActive = (context: Context, id: string, active: boolean) =>
  withContext(context, async (tx) => {
    const result = await tx`update app.club_events set is_active = ${active} where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event(${`event.${active ? "activated" : "deactivated"}`}, 'event', ${id}::uuid)`;
  });

export type ContributionRow = { person_id: string; person: string; net_minor: bigint; paid_minor: bigint; due_on: string };
/** Quién aporta y cuánto le falta: sólo para quien puede ver deudas. */
export const listContributions = (context: Context, eventId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    return tx<ContributionRow[]>`select b.person_id, p.last_name || ', ' || p.first_name as person, b.net_minor, b.paid_minor, b.due_on
      from app.charge_balances b join app.charges c on c.id = b.id join app.people p on p.id = b.person_id where c.event_id = ${eventId} and b.voided_at is null order by 2`;
  });

export type ContributionPlan = { people: string[]; already: number; total: bigint; signature: string };

/** Un cargo por cada inscripto activo de la categoría. Muestra a quiénes antes de generar y no repite a quien ya lo tiene. No toca el presupuesto. */
export const requestContributions = (context: Context, input: ContributionInput, confirmed: string | null) =>
  withContext(context, async (tx): Promise<{ created: number } | { plan: ContributionPlan }> => {
    await assertCan(tx, "charges.manage");
    const [event] = await tx<{ name: string; sport_id: string | null; is_active: boolean }[]>`select name, sport_id, is_active from app.club_events where id = ${input.eventId} for share`;
    if (!event) throw new DomainError("not_found");
    if (!event.is_active) throw new DomainError("invalid_transition");
    const enrolled = await tx<{ id: string; name: string; charged: boolean }[]>`
      select p.id, p.last_name || ', ' || p.first_name as name,
        exists (select 1 from app.charges c where c.event_id = ${input.eventId} and c.person_id = p.id and c.voided_at is null) as charged
      from app.enrollments e join app.people p on p.id = e.person_id
      where e.category_id = ${input.categoryId} and e.status = 'active' order by 2`;
    const people = enrolled.filter((p) => !p.charged);
    if (people.length === 0) throw new DomainError("invalid_input", { fields: { categoryId: enrolled.length ? "Todos ya tienen su aporte cargado." : "No tiene inscriptos activos." } });
    const signature = createHash("sha256").update(JSON.stringify([input.eventId, String(input.amount), input.dueOn, people.map((p) => p.id)])).digest("hex").slice(0, 32);
    if (confirmed !== signature) {
      return { plan: { people: people.map((p) => p.name), already: enrolled.length - people.length, total: input.amount * BigInt(people.length), signature } };
    }
    await tx`insert into app.charges (tenant_id, person_id, kind, description, source_id, event_id, sport_id, gross_minor, due_on, created_by)
      select ${context.tenantId}, unnest(${people.map((p) => p.id)}::uuid[]), 'manual', ${`Aporte: ${event.name}`}, gen_random_uuid(), ${input.eventId}, ${event.sport_id},
        ${input.amount}, ${input.dueOn}, ${context.userId}`;
    await tx`select app.log_event('event.contributions_created', 'event', ${input.eventId}::uuid, null, ${tx.json({ people: people.length, amount_minor: String(input.amount) })})`;
    return { created: people.length };
  });
