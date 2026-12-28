import "server-only";
import { type Context, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { pendingIds } from "@/modules/teams/service";
import { assertCan } from "@/modules/identity/service";
import type { Feature } from "@/modules/platform/schema";
import type { ClubSettingsInput } from "./schema";

export type ClubSettings = {
  name: string; slug: string; contact_email: string | null; contact_phone: string | null;
  primary_color: string; secondary_color: string; crest_pattern: string;
};

export const getSettings = (context: Context) =>
  withContext(context, async (tx) => {
    const [row] = await tx<ClubSettings[]>`
      select name, slug, contact_email, contact_phone, primary_color, secondary_color, crest_pattern from app.tenants`;
    if (!row) throw new DomainError("not_found");
    return row;
  });

export async function updateSettings(context: Context, input: ClubSettingsInput) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    await tx`update app.tenants set name = ${input.name}, contact_email = ${input.contactEmail},
      contact_phone = ${input.contactPhone}, primary_color = ${input.primaryColor},
      secondary_color = ${input.secondaryColor}, crest_pattern = ${input.crestPattern}
      where id = ${context.tenantId}`;
    await tx`select app.log_event('settings.updated', 'tenant', ${context.tenantId}::uuid)`;
  });
}

export type ClubPlan = { name: string; features: Feature[]; max_members: number | null; max_branches: number | null; members: number; branches: number };
export const getPlan = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    return (await tx<ClubPlan[]>`select * from app.my_plan()`)[0]!;
  });

export type CatalogItem = { id: string; name: string; address?: string | null; is_active: boolean };

export const listBranches = (context: Context) =>
  withContext(context, (tx) => tx<CatalogItem[]>`
    select id, name, address, is_active from app.branches order by is_active desc, name`);

export const listSports = (context: Context) =>
  withContext(context, (tx) => tx<CatalogItem[]>`
    select id, name, is_active from app.sports order by is_active desc, name`);

export async function addBranch(context: Context, input: { name: string; address: string | null }) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.branches (tenant_id, name, address)
      values (${context.tenantId}, ${input.name}, ${input.address}) returning id`;
    await tx`select app.log_event('branch.created', 'branch', ${row!.id}::uuid)`;
  });
}

export async function addSport(context: Context, input: { name: string }) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.sports (tenant_id, name)
      values (${context.tenantId}, ${input.name}) returning id`;
    await tx`select app.log_event('sport.created', 'sport', ${row!.id}::uuid)`;
  });
}

/** Suma varias de una vez. Las que ya existen se saltean. */
export const addSports = (context: Context, names: string[]) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const rows = await tx<{ id: string }[]>`insert into app.sports (tenant_id, name) select ${context.tenantId}, n from unnest(${names}::text[]) n on conflict do nothing returning id`;
    for (const row of rows) await tx`select app.log_event('sport.created', 'sport', ${row.id}::uuid)`;
    return rows.length;
  });

/** Sólo saca la guía de Inicio: todo se sigue pudiendo cambiar. */
export const finishSetup = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const result = await tx`update app.tenants set setup_finished_at = now() where id = ${context.tenantId} and setup_finished_at is null`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('setup.finished', 'tenant', ${context.tenantId}::uuid)`;
  });

export type Season = { id: string; name: string; starts_on: string; ends_on: string; is_active: boolean };

export const listSeasons = (context: Context) =>
  withContext(context, (tx) => tx<Season[]>`
    select id, name, starts_on, ends_on, is_active from app.seasons order by is_active desc, starts_on desc`);

export const listMembershipTypes = (context: Context) =>
  withContext(context, (tx) => tx<CatalogItem[]>`
    select id, name, is_active from app.membership_types order by is_active desc, name`);

export type DocumentType = CatalogItem & { requires_expiry: boolean };

export const listDocumentTypes = (context: Context) =>
  withContext(context, (tx) => tx<DocumentType[]>`
    select id, name, requires_expiry, is_active from app.document_types order by is_active desc, name`);

export async function addSeason(context: Context, input: { name: string; startsOn: string; endsOn: string }) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.seasons (tenant_id, name, starts_on, ends_on)
      values (${context.tenantId}, ${input.name}, ${input.startsOn}, ${input.endsOn}) returning id`;
    await tx`select app.log_event('season.created', 'season', ${row!.id}::uuid)`;
  });
}

export async function addMembershipType(context: Context, input: { name: string }) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.membership_types (tenant_id, name)
      values (${context.tenantId}, ${input.name}) returning id`;
    await tx`select app.log_event('membership_type.created', 'membership_type', ${row!.id}::uuid)`;
  });
}

export async function addDocumentType(context: Context, input: { name: string; requiresExpiry: boolean }) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.document_types (tenant_id, name, requires_expiry)
      values (${context.tenantId}, ${input.name}, ${input.requiresExpiry}) returning id`;
    await tx`select app.log_event('document_type.created', 'document_type', ${row!.id}::uuid)`;
  });
}

export const catalogKinds = ["branch", "sport", "season", "membership_type", "document_type"] as const;
export type CatalogKind = (typeof catalogKinds)[number];

/** Se desactivan, no se borran: el historial sigue apuntando a ellas. */
export async function setCatalogActive(context: Context, kind: CatalogKind, id: string, active: boolean) {
  await withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    const table = {
      branch: "app.branches", sport: "app.sports", season: "app.seasons",
      membership_type: "app.membership_types", document_type: "app.document_types",
    }[kind];
    const result = await tx`update ${tx(table)} set is_active = ${active} where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event(${`${kind}.${active ? "activated" : "deactivated"}`}, ${kind}, ${id}::uuid)`;
  });
}

export type Overview = {
  people: number | null; unverified: number | null; portal_users: number | null;
  has_contact: boolean; branches: number; sports: number; staff: number | null;
  members: number | null; seasons: number; requests: number; documents: number; notices: number; unidentified: number; to_approve: number; to_pay: number; to_review: number; observed: number; to_record: number; reservations: number; fees: number; invites: number; setup_finished: boolean;
};

export const getOverview = (context: Context) =>
  withContext(context, async (tx) => {
    const [row] = await tx<Overview[]>`
      select
        case when app.can('people.read') then (select count(*)::int from app.people where status = 'active') end as people,
        case when app.can('people.read') then
          (select count(*)::int from app.guardianships where verified_at is null and revoked_at is null) end as unverified,
        case when app.can('people.read') then
          (select count(*)::int from app.person_user_links where revoked_at is null) end as portal_users,
        case when app.can('people.read') then
          (select count(*)::int from app.memberships where status = 'active') end as members,
        (select count(*)::int from app.seasons where is_active) as seasons,
        (select count(*)::int from app.enrollments where status = 'requested'
          and sport_id in (select app.sports_with('enrollments.manage'))) as requests,
        case when app.can('documents.manage') then
          (select count(*)::int from app.person_documents where status = 'pending') else 0 end as documents,
        case when app.can('payments.manage') then
          (select count(*)::int from app.payment_notices where status = 'pending') else 0 end as notices,
        case when app.can('cash.read') then (select count(*)::int from app.cash_entries e where e.kind = 'unidentified' and e.reversed_at is null
          and not exists (select 1 from app.payments y where y.entry_id = e.id and y.reversed_at is null)) else 0 end as unidentified,
        (select count(*)::int from app.expense_requests r where r.status = 'submitted' and r.budget_id in (select app.budgets_with('expenses.approve'))
          and (coalesce((select allow_self_approval from app.expense_settings), false) or app.uid() not in (r.created_by, r.submitted_by))
          and not exists (select 1 from app.expense_approvals a where a.request_id = r.id and a.round = r.round and a.approver_id = app.uid())) as to_approve,
        case when app.can('cash.manage') then (select count(*)::int from app.expense_balances where status = 'approved' and pending_minor > 0) else 0 end as to_pay,
        (select count(*)::int from app.expense_requests r where r.status = 'settling'
          and (app.can('cash.manage') or r.budget_id in (select app.budgets_with('expenses.approve')))
          and (coalesce((select allow_self_approval from app.expense_settings), false) or r.settled_by <> app.uid())) as to_review,
        (select count(*)::int from app.expense_requests r where r.status = 'observed' and r.budget_id in (select app.budgets_with('expenses.request'))) as observed,
        (select count(*)::int from (${pendingIds(tx)}) x) as to_record,
        case when app.can('reservations.manage') then (select count(*)::int from app.reservations where status = 'pending' and expires_at > now()) else 0 end as reservations,
        (select count(*)::int from app.fees where is_active) as fees,
        case when app.can('users.read') then (select count(*)::int from app.invitations where kind = 'staff' and accepted_at is null and revoked_at is null and expires_at > now()) else 0 end as invites,
        (select setup_finished_at is not null from app.tenants) as setup_finished,
        (select contact_email is not null or contact_phone is not null from app.tenants) as has_contact,
        (select count(*)::int from app.branches where is_active) as branches,
        (select count(*)::int from app.sports where is_active) as sports,
        case when app.can('users.read') then
          (select count(distinct ra.user_id)::int from app.role_assignments ra
           join app.tenant_users tu on tu.user_id = ra.user_id and tu.tenant_id = ra.tenant_id and tu.status = 'active') end as staff`;
    return row!;
  });

export type AuditRow = { id: string; action: string; actor: string | null; reason: string | null; created_at: Date };

export const listAudit = (context: Context, page: number, size = 50) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "audit.read");
    return tx<AuditRow[]>`
      select e.id, e.action, u.full_name as actor, e.reason, e.created_at
      from app.audit_events e left join app.users u on u.id = e.actor_user_id
      order by e.created_at desc, e.id limit ${size + 1} offset ${(page - 1) * size}`;
  });
