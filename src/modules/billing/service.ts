import "server-only";
import { createHash } from "node:crypto";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { today } from "@/lib/format";
import { addMonths, formatPeriod, periodOf } from "@/lib/period";
import { assertCan } from "@/modules/identity/service";
import { bestDiscount, type Discount } from "./price";
import type { BenefitInput, BillingSettingsInput, ChargeInput, FeeInput } from "./schema";

// ───────── Configuración y tarifas

export type BillingSettings = { due_day: number; sibling_min: number; sibling_bp: number; sibling_scope: "all" | "sports" };
const settingsOf = async (tx: Tx) =>
  (await tx<BillingSettings[]>`select due_day, sibling_min, sibling_bp, sibling_scope from app.billing_settings`)[0]!;

export const getBillingSettings = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    return settingsOf(tx);
  });

export const updateBillingSettings = (context: Context, input: BillingSettingsInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "fees.manage");
    await tx`update app.billing_settings set due_day = ${input.dueDay}, sibling_min = ${input.siblingMin},
      sibling_bp = ${input.siblingPercent}, sibling_scope = ${input.siblingScope}`;
    await tx`select app.log_event('billing.settings_updated', 'tenant', ${context.tenantId}::uuid, null,
      ${tx.json({ due_day: input.dueDay, sibling_bp: input.siblingPercent, sibling_min: input.siblingMin, scope: input.siblingScope })})`;
  });

export type Fee = {
  id: string; name: string; target: string; kind: "membership" | "sport" | "category"; per_family: boolean; is_active: boolean;
  versions: { valid_from: string; amount: string }[];
};

export const listFees = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    return tx<Fee[]>`
      select f.id, f.name, f.per_family, f.is_active,
        case when f.membership_type_id is not null then 'membership' when f.sport_id is not null then 'sport' else 'category' end as kind,
        coalesce('Socios ' || mt.name, sp.name || ', todas las categorías', csp.name || ' ' || c.name) as target,
        (select jsonb_agg(jsonb_build_object('valid_from', v.valid_from, 'amount', v.amount_minor::text) order by v.valid_from desc)
         from app.fee_versions v where v.fee_id = f.id) as versions
      from app.fees f left join app.membership_types mt on mt.id = f.membership_type_id
      left join app.sports sp on sp.id = f.sport_id left join app.categories c on c.id = f.category_id
      left join app.sports csp on csp.id = c.sport_id
      order by f.is_active desc, f.membership_type_id is null, f.name`;
  });

export const createFee = (context: Context, input: FeeInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "fees.manage");
    const { kind, id } = input.target;
    const [fee] = await tx<{ id: string }[]>`
      insert into app.fees (tenant_id, name, membership_type_id, sport_id, category_id, per_family)
      values (${context.tenantId}, ${input.name}, ${kind === "membership" ? id : null}, ${kind === "sport" ? id : null},
        ${kind === "category" ? id : null}, ${input.perFamily}) returning id`;
    await tx`insert into app.fee_versions (tenant_id, fee_id, valid_from, amount_minor, created_by)
      values (${context.tenantId}, ${fee!.id}, ${input.validFrom}, ${input.amount}, ${context.userId})`;
    await tx`select app.log_event('fee.created', 'fee', ${fee!.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount), from: input.validFrom })})`;
    return fee!.id;
  });

/** Agrega una versión. Los cargos ya generados conservan el importe con el que salieron. */
export const setFeeAmount = (context: Context, id: string, amount: bigint, validFrom: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "fees.manage");
    await tx`insert into app.fee_versions (tenant_id, fee_id, valid_from, amount_minor, created_by)
      values (${context.tenantId}, ${id}, ${validFrom}, ${amount}, ${context.userId})
      on conflict on constraint fee_versions_from_key do update
        set amount_minor = excluded.amount_minor, created_by = excluded.created_by, created_at = now()`;
    await tx`select app.log_event('fee.amount_changed', 'fee', ${id}::uuid, null, ${tx.json({ amount_minor: String(amount), from: validFrom })})`;
  });

export const deactivateFee = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "fees.manage");
    const result = await tx`update app.fees set is_active = false where id = ${id} and is_active`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('fee.deactivated', 'fee', ${id}::uuid)`;
  });

// ───────── Becas y bonificaciones

export type Benefit = {
  id: string; person_id: string | null; family_id: string | null; for_name: string; scope: "all" | "membership" | "sports";
  percent_bp: number | null; amount_minor: bigint | null; valid_from: string; valid_to: string | null; reason: string;
};

export const listBenefits = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<Benefit[]>`
    select b.id, b.person_id, b.family_id, coalesce(f.name, p.first_name) as for_name, b.scope, b.percent_bp, b.amount_minor, b.valid_from, b.valid_to, b.reason
    from app.benefits b left join app.people p on p.id = b.person_id left join app.families f on f.id = b.family_id
    where b.revoked_at is null and (b.person_id = ${personId} or b.family_id = (
      select family_id from app.family_members where person_id = ${personId} and left_on is null))
    order by b.valid_from desc`);

export const createBenefit = (context: Context, input: BenefitInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "fees.manage");
    const [row] = await tx<{ id: string }[]>`
      insert into app.benefits (tenant_id, person_id, family_id, scope, percent_bp, amount_minor, valid_from, valid_to, reason, created_by)
      values (${context.tenantId}, ${input.familyId ? null : input.personId}, ${input.familyId}, ${input.scope}, ${input.percentBp}, ${input.amount},
        ${input.validFrom}, ${input.validTo}, ${input.reason}, ${context.userId}) returning id`;
    await tx`select app.log_event('benefit.created', 'benefit', ${row!.id}::uuid, ${input.reason})`;
    return row!.id;
  });

export const revokeBenefit = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "fees.manage");
    const result = await tx`update app.benefits set revoked_at = now(), revoked_by = ${context.userId} where id = ${id} and revoked_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('benefit.revoked', 'benefit', ${id}::uuid)`;
  });

// ───────── Generación mensual

export type Line = {
  personId: string; person: string; kind: "membership" | "enrollment"; description: string; sourceId: string; covers: string[];
  sportId: string | null; feeId: string; gross: bigint; discount: bigint; discountLabel: string | null; rule: Record<string, string | number>;
};
export type Plan = {
  period: string; dueOn: string; lines: Line[]; gross: bigint; discount: bigint; net: bigint;
  existing: number; missing: { label: string; count: number }[]; signature: string;
};

type Source = {
  id: string; person_id: string; first_name: string; last_name: string; family_id: string | null; payer_id: string | null; payer: string | null;
  label: string; fee_id: string | null; fee_name: string | null; per_family: boolean; amount: bigint | null; valid_from: string | null; sport_id: string | null;
};

async function buildPlan(tx: Tx, period: string): Promise<Plan> {
  const current = periodOf(today());
  if (period < addMonths(current, -12) || period > addMonths(current, 1)) throw new DomainError("invalid_input", { fields: { period: "Elegí un mes entre hace un año y el próximo." } });
  const end = addMonths(period, 1);
  const settings = await settingsOf(tx);

  // Se cobra el mes entero a quien está activo y empezó antes de que termine el mes.
  const memberships = await tx<Source[]>`
    select m.id, p.id as person_id, p.first_name, p.last_name, fm.family_id, fam.payer_id, py.last_name || ', ' || py.first_name as payer,
      'Socios ' || t.name as label, f.id as fee_id, f.name as fee_name, coalesce(f.per_family, false) as per_family,
      v.amount_minor as amount, v.valid_from, null::uuid as sport_id
    from app.memberships m join app.people p on p.id = m.person_id
    join app.membership_types t on t.id = m.membership_type_id
    left join app.family_members fm on fm.person_id = p.id and fm.left_on is null
    left join app.families fam on fam.id = fm.family_id left join app.people py on py.id = fam.payer_id
    left join app.fees f on f.membership_type_id = m.membership_type_id and f.is_active
    left join lateral (select amount_minor, valid_from from app.fee_versions x
      where x.fee_id = f.id and x.valid_from <= ${period} order by x.valid_from desc limit 1) v on true
    where m.status = 'active' and m.starts_on < ${end}
    order by p.last_name, p.first_name, m.id`;
  const enrollments = await tx<Source[]>`
    select e.id, p.id as person_id, p.first_name, p.last_name, fm.family_id, null::uuid as payer_id, null as payer,
      sp.name || ' ' || c.name as label, v.fee_id, v.name as fee_name, false as per_family, v.amount_minor as amount, v.valid_from, e.sport_id
    from app.enrollments e join app.people p on p.id = e.person_id
    join app.categories c on c.id = e.category_id join app.sports sp on sp.id = e.sport_id
    left join app.family_members fm on fm.person_id = p.id and fm.left_on is null
    left join lateral (
      select f.id as fee_id, f.name, x.amount_minor, x.valid_from from app.fees f
      join lateral (select amount_minor, valid_from from app.fee_versions
        where fee_id = f.id and valid_from <= ${period} order by valid_from desc limit 1) x on true
      where f.is_active and (f.category_id = c.id or f.sport_id = e.sport_id)
      order by f.category_id is null limit 1) v on true
    where e.status = 'active' and e.starts_on < ${end}
    order by p.last_name, p.first_name, e.id`;
  type Row = { person_id: string | null; family_id: string | null; scope: "all" | "membership" | "sports"; percent_bp: number | null; amount_minor: bigint | null; reason: string };
  const benefits = await tx<Row[]>`
    select person_id, family_id, scope, percent_bp, amount_minor, reason from app.benefits
    where revoked_at is null and valid_from <= ${period} and (valid_to is null or valid_to >= ${period}) order by created_at, id`;
  const charged = new Set((await tx<{ id: string }[]>`
    select unnest(covers) as id from app.charges where period = ${period} and voided_at is null`).map((r) => r.id));

  const benefitsOf = new Map<string, Row[]>();
  for (const b of benefits) {
    const key = (b.person_id ?? b.family_id)!;
    benefitsOf.set(key, [...(benefitsOf.get(key) ?? []), b]);
  }
  const athletes = new Map<string, Set<string>>();
  for (const e of enrollments) if (e.family_id) athletes.set(e.family_id, (athletes.get(e.family_id) ?? new Set()).add(e.person_id));

  const missing = new Map<string, number>();
  const lines: Line[] = [];
  let existing = 0;
  const add = (kind: Line["kind"], source: Source, sourceId: string, covers: string[], personId: string, person: string) => {
    const gross = source.amount!;
    const options: Discount[] = [];
    for (const b of [...(benefitsOf.get(personId) ?? []), ...(source.family_id ? (benefitsOf.get(source.family_id) ?? []) : [])]) {
      if (b.scope === "all" || b.scope === (kind === "membership" ? "membership" : "sports")) {
        options.push({ label: `Beca: ${b.reason}`, percentBp: b.percent_bp ?? undefined, amountMinor: b.amount_minor ?? undefined });
      }
    }
    const siblings = source.family_id ? (athletes.get(source.family_id)?.size ?? 0) : 0;
    if (settings.sibling_bp > 0 && siblings >= settings.sibling_min && (settings.sibling_scope === "all" || kind === "enrollment")) {
      options.push({ label: "Descuento por hermanos", percentBp: settings.sibling_bp });
    }
    const best = bestDiscount(gross, options);
    lines.push({
      personId, person, kind, sourceId, covers, sportId: source.sport_id, feeId: source.fee_id!, gross, discount: best?.minor ?? 0n,
      discountLabel: best?.label ?? null, description: kind === "membership" ? source.fee_name! : source.label,
      rule: {
        fee: source.fee_name!, fee_from: source.valid_from!,
        ...(best && { discount: best.label, ...(best.percentBp !== undefined ? { percent_bp: best.percentBp } : { fixed_minor: String(best.amountMinor) }) }),
      },
    });
  };

  const shared = new Map<string, Source[]>();
  for (const m of memberships) {
    if (charged.has(m.id)) existing++;
    if (m.amount === null) {
      if (!charged.has(m.id)) missing.set(m.label, (missing.get(m.label) ?? 0) + 1);
    } else if (m.per_family && m.family_id) shared.set(m.family_id, [...(shared.get(m.family_id) ?? []), m]);
    else if (!charged.has(m.id)) add("membership", m, m.id, [m.id], m.person_id, `${m.last_name}, ${m.first_name}`);
  }
  for (const [familyId, group] of shared) {
    // Una sola cuota por grupo, aunque se sume alguien después. Con tarifas distintas, la más alta.
    if (group.some((m) => charged.has(m.id))) continue;
    const top = group.reduce((a, b) => (b.amount! > a.amount! ? b : a));
    add("membership", top, familyId, group.map((m) => m.id), top.payer_id ?? top.person_id, top.payer ?? `${top.last_name}, ${top.first_name}`);
  }
  for (const e of enrollments) {
    if (charged.has(e.id)) existing++;
    else if (e.amount === null) missing.set(e.label, (missing.get(e.label) ?? 0) + 1);
    else add("enrollment", e, e.id, [e.id], e.person_id, `${e.last_name}, ${e.first_name}`);
  }

  const sum = (pick: (line: Line) => bigint) => lines.reduce((total, line) => total + pick(line), 0n);
  const [gross, discount] = [sum((l) => l.gross), sum((l) => l.discount)];
  const dueOn = `${period.slice(0, 7)}-${String(settings.due_day).padStart(2, "0")}`;
  const signature = createHash("sha256").update(JSON.stringify([dueOn, lines.map((l) => [l.sourceId, String(l.gross), String(l.discount)]).sort()])).digest("hex").slice(0, 32);
  return { period, dueOn, lines, gross, discount, net: gross - discount, existing, signature,
    missing: [...missing].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count) };
}

export const previewRun = (context: Context, period: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.manage");
    return buildPlan(tx, period);
  });

/** Genera exactamente lo que mostró la vista previa. Repetirla sólo agrega lo que falte. */
export const generateRun = (context: Context, period: string, signature: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.manage");
    await tx`select pg_advisory_xact_lock(hashtextextended(${`billing:${context.tenantId}`}, 0))`;
    const plan = await buildPlan(tx, period);
    if (plan.lines.length === 0 || plan.signature !== signature) throw new DomainError("plan_changed");
    const [run] = await tx<{ id: string }[]>`
      insert into app.billing_runs (tenant_id, period, charges, total_minor, created_by)
      values (${context.tenantId}, ${period}, ${plan.lines.length}, ${plan.net}, ${context.userId}) returning id`;
    const rows = plan.lines.map((l) => ({ ...l, gross: String(l.gross), discount: String(l.discount) }));
    await tx`insert into app.charges (tenant_id, person_id, kind, description, source_id, covers, sport_id, fee_id, run_id, period,
        gross_minor, discount_minor, rule, due_on, created_by)
      select ${context.tenantId}, (v->>'personId')::uuid, v->>'kind', v->>'description', (v->>'sourceId')::uuid,
        array(select jsonb_array_elements_text(v->'covers'))::uuid[], (v->>'sportId')::uuid, (v->>'feeId')::uuid, ${run!.id}, ${period},
        (v->>'gross')::bigint, (v->>'discount')::bigint, v->'rule', ${plan.dueOn}, ${context.userId}
      from jsonb_array_elements(${tx.json(rows)}::jsonb) v`;
    await tx`select app.log_event('billing.generated', 'billing_run', ${run!.id}::uuid, null,
      ${tx.json({ period, charges: plan.lines.length, total_minor: String(plan.net) })})`;
    return { charges: plan.lines.length, net: plan.net };
  });

// ───────── Cargos sueltos

export const createCharge = (context: Context, input: ChargeInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.manage");
    const [row] = await tx<{ id: string }[]>`
      insert into app.charges (tenant_id, person_id, kind, description, source_id, gross_minor, due_on, created_by)
      values (${context.tenantId}, ${input.personId}, 'manual', ${input.description}, ${input.key}, ${input.amount}, ${input.dueOn}, ${context.userId})
      on conflict do nothing returning id`;
    if (row) await tx`select app.log_event('charge.created', 'charge', ${row.id}::uuid, null, ${tx.json({ amount_minor: String(input.amount) })})`;
  });

/** Lo que tenía pagado vuelve a ser saldo a favor. */
export const voidCharge = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.manage");
    const result = await tx`update app.charges set voided_at = now(), voided_by = ${context.userId}, void_reason = ${reason}
      where id = ${id} and voided_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('charge.voided', 'charge', ${id}::uuid, ${reason})`;
  });

// ───────── Resumen de cobranza

export type BillingOverview = {
  owed: bigint; overdue: bigint; notices: number;
  periods: { period: string; label: string; charges: number; net: bigint; paid: bigint }[];
};

export const getBillingOverview = (context: Context) =>
  withContext(context, async (tx): Promise<BillingOverview> => {
    await assertCan(tx, "charges.read");
    const [totals] = await tx<{ owed: bigint; overdue: bigint; notices: number }[]>`
      select coalesce(sum(balance_minor), 0)::bigint as owed,
        coalesce(sum(balance_minor) filter (where due_on < app.today()), 0)::bigint as overdue,
        (select count(*)::int from app.payment_notices where status = 'pending') as notices
      from app.charge_balances where voided_at is null`;
    const periods = await tx<{ period: string; charges: number; net: bigint; paid: bigint }[]>`
      select period, count(*)::int as charges, sum(net_minor)::bigint as net, sum(paid_minor)::bigint as paid
      from app.charge_balances where voided_at is null and period is not null group by period order by period desc limit 6`;
    return { ...totals!, periods: periods.map((p) => ({ ...p, label: formatPeriod(p.period) })) };
  });

export type Debtor = { person_id: string; name: string; owed: bigint; overdue: bigint; oldest: string };

/** Una fila por cuenta: el grupo familiar, o la persona si no integra ninguno. */
export const listDebtors = (context: Context, limit = 200) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "charges.read");
    return tx<Debtor[]>`
      select (array_agg(b.person_id order by b.due_on, b.id))[1] as person_id,
        coalesce(max(f.name), max(p.last_name || ', ' || p.first_name)) as name, sum(b.balance_minor)::bigint as owed,
        coalesce(sum(b.balance_minor) filter (where b.due_on < app.today()), 0)::bigint as overdue, min(b.due_on) as oldest
      from app.charge_balances b join app.people p on p.id = b.person_id
      left join app.family_members fm on fm.person_id = b.person_id and fm.left_on is null
      left join app.families f on f.id = fm.family_id
      where b.voided_at is null and b.balance_minor > 0
      group by coalesce(fm.family_id, b.person_id) order by overdue desc, owed desc limit ${limit}`;
  });
