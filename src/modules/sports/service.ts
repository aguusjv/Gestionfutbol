import "server-only";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError, toDomainError } from "@/lib/errors";
import type { CategoryEdit, CategoryInput, EnrollInput, EnrollmentStatus } from "./schema";

export async function assertSport(tx: Tx, permission: string, sportId: string) {
  const rows = await tx`select 1 from app.sports_with(${permission}) s where s = ${sportId}`;
  if (rows.length === 0) throw new DomainError("forbidden");
}

export type Category = {
  id: string; name: string; season_id: string; season: string; season_open: boolean; sport_id: string; sport: string;
  branch_id: string | null; branch: string | null; born_from: string | null; born_to: string | null;
  capacity: number | null; schedule: string | null; responsible: string | null; match_document_id: string | null; accepts_requests: boolean; is_active: boolean;
  taken: number; waiting: number; requested: number; can_edit: boolean; can_enroll: boolean;
};

const select = (tx: Tx) => tx`
  select c.id, c.name, c.season_id, s.name as season, s.is_active as season_open, c.sport_id, sp.name as sport,
    c.branch_id, b.name as branch, c.born_from, c.born_to, c.capacity, c.schedule, c.responsible, c.match_document_id, c.accepts_requests, c.is_active,
    coalesce(u.taken, 0) as taken, coalesce(u.waiting, 0) as waiting, coalesce(u.requested, 0) as requested,
    c.sport_id in (select app.sports_with('sports.manage')) as can_edit,
    c.sport_id in (select app.sports_with('enrollments.manage')) as can_enroll
  from app.categories c join app.seasons s on s.id = c.season_id join app.sports sp on sp.id = c.sport_id
  left join app.branches b on b.id = c.branch_id left join app.category_usage() u on u.category_id = c.id`;

/** Categorías de las disciplinas donde la cuenta puede ver inscriptos. */
export const listCategories = (context: Context) =>
  withContext(context, (tx) => tx<Category[]>`${select(tx)}
    where c.sport_id in (select app.sports_with('enrollments.read'))
    order by s.is_active desc, s.starts_on desc, sp.name, c.is_active desc, c.born_from desc nulls last, c.name`);

export const getCategory = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<Category[]>`${select(tx)}
      where c.id = ${id} and c.sport_id in (select app.sports_with('enrollments.read'))`;
    if (!row) throw new DomainError("not_found");
    return row;
  });

export type RosterRow = {
  enrollment_id: string; person_id: string; first_name: string; last_name: string; birth_date: string | null;
  status: EnrollmentStatus; starts_on: string; exception_reason: string | null; created_at: Date;
};

export const getRoster = (context: Context, categoryId: string) =>
  withContext(context, (tx) => tx<RosterRow[]>`select * from app.category_roster(${categoryId})`);

/** Disciplinas en las que puede crear categorías. */
export const listManagedSports = (context: Context) =>
  withContext(context, (tx) => tx<{ id: string; name: string }[]>`
    select id, name from app.sports where is_active and id in (select app.sports_with('sports.manage')) order by name`);

export const createCategory = (context: Context, input: CategoryInput) =>
  withContext(context, async (tx) => {
    await assertSport(tx, "sports.manage", input.sportId);
    const [row] = await tx<{ id: string }[]>`
      insert into app.categories (tenant_id, season_id, sport_id, branch_id, name, born_from, born_to, capacity, schedule, responsible, match_document_id, accepts_requests)
      values (${context.tenantId}, ${input.seasonId}, ${input.sportId}, ${input.branchId}, ${input.name}, ${input.bornFrom},
        ${input.bornTo}, ${input.capacity}, ${input.schedule}, ${input.responsible}, ${input.matchDocumentId}, ${input.acceptsRequests}) returning id`;
    await tx`select app.log_event('category.created', 'category', ${row!.id}::uuid)`;
    return row!.id;
  });

export const updateCategory = (context: Context, id: string, input: CategoryEdit) =>
  withContext(context, async (tx) => {
    const result = await tx`update app.categories set name = ${input.name}, branch_id = ${input.branchId},
      born_from = ${input.bornFrom}, born_to = ${input.bornTo}, capacity = ${input.capacity}, schedule = ${input.schedule},
      responsible = ${input.responsible}, match_document_id = ${input.matchDocumentId}, accepts_requests = ${input.acceptsRequests}, is_active = ${input.isActive}
      where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('category.updated', 'category', ${id}::uuid)`;
  });

export type Enrollment = {
  id: string; category_id: string; category: string; sport: string; season: string; schedule: string | null;
  status: EnrollmentStatus; starts_on: string; ends_on: string | null; can_manage: boolean;
};

export const listEnrollments = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<Enrollment[]>`
    select e.id, c.id as category_id, c.name as category, sp.name as sport, s.name as season, c.schedule, e.status, e.starts_on, e.ends_on,
      e.sport_id in (select app.sports_with('enrollments.manage')) as can_manage
    from app.enrollments e join app.categories c on c.id = e.category_id
    join app.seasons s on s.id = c.season_id join app.sports sp on sp.id = e.sport_id
    where e.person_id = ${personId}
    order by e.status in ('finished', 'cancelled'), e.starts_on desc, e.created_at desc`);

/** Si no hay lugar, queda en lista de espera. La base decide el cupo con la categoría bloqueada. */
export const enroll = (context: Context, input: EnrollInput) =>
  withContext(context, async (tx): Promise<"active" | "waitlisted"> => {
    const [category] = await tx<{ sport_id: string }[]>`select sport_id from app.categories where id = ${input.categoryId}`;
    if (!category) throw new DomainError("not_found");
    await assertSport(tx, "enrollments.manage", category.sport_id);
    const insert = (t: Tx, status: "active" | "waitlisted") => t<{ id: string }[]>`
      insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on, exception_reason, created_by)
      values (${context.tenantId}, ${input.personId}, ${input.categoryId}, ${category.sport_id}, ${status}, ${input.startsOn},
        ${input.exceptionReason}, ${context.userId}) returning id`;
    let status: "active" | "waitlisted" = "active";
    let rows;
    try {
      rows = await tx.savepoint((sp) => insert(sp, "active"));
    } catch (error) {
      if (toDomainError(error)?.code !== "category_full") throw error;
      status = "waitlisted";
      rows = await insert(tx, status);
    }
    await tx`select app.log_event(${input.exceptionReason ? "enrollment.exception" : "enrollment.created"}, 'enrollment',
      ${rows[0]!.id}::uuid, ${input.exceptionReason}, ${tx.json({ status })})`;
    return status;
  });

export const setEnrollmentStatus = (
  context: Context, id: string, status: Exclude<EnrollmentStatus, "requested">, reason: string | null,
) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ sport_id: string }[]>`select sport_id from app.enrollments where id = ${id}`;
    if (!row) throw new DomainError("not_found");
    await assertSport(tx, "enrollments.manage", row.sport_id);
    const closed = status === "finished" || status === "cancelled";
    const result = await tx`update app.enrollments set status = ${status}, status_reason = ${reason},
      ends_on = case when ${closed} then greatest(app.today(), starts_on) end
      where id = ${id} and status <> ${status} and status not in ('finished', 'cancelled')`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('enrollment.status_changed', 'enrollment', ${id}::uuid, ${reason}, ${tx.json({ status })})`;
  });

// ───────── Portal

export type OpenCategory = { id: string; name: string; sport: string; season: string; schedule: string | null; is_full: boolean };

/** Categorías que aceptan pedidos y corresponden a la edad de la persona. */
export const listOpenCategories = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<OpenCategory[]>`
    select c.id, c.name, sp.name as sport, s.name as season, c.schedule,
      (c.capacity is not null and coalesce(u.taken, 0) >= c.capacity) as is_full
    from app.categories c join app.seasons s on s.id = c.season_id and s.is_active
    join app.sports sp on sp.id = c.sport_id join app.people p on p.id = ${personId}
    left join app.category_usage() u on u.category_id = c.id
    where c.accepts_requests and c.is_active and p.status = 'active'
      and (c.born_from is null and c.born_to is null or p.birth_date is not null
           and p.birth_date >= coalesce(c.born_from, p.birth_date) and p.birth_date <= coalesce(c.born_to, p.birth_date))
      and not exists (select 1 from app.enrollments e where e.category_id = c.id and e.person_id = p.id
                      and e.status not in ('finished', 'cancelled'))
    order by sp.name, c.name`);

export const requestEnrollment = (context: Context, personId: string, categoryId: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on, created_by)
      select ${context.tenantId}, ${personId}, c.id, c.sport_id, 'requested', app.today(), ${context.userId}
      from app.categories c where c.id = ${categoryId} returning id`;
    if (!row) throw new DomainError("not_found");
    await tx`select app.log_event('enrollment.requested', 'enrollment', ${row.id}::uuid)`;
  });

export const withdrawRequest = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const result = await tx`update app.enrollments set status = 'cancelled', status_reason = 'Retirada por la familia',
      ends_on = greatest(app.today(), starts_on)
      where id = ${id} and status = 'requested' and person_id in (select app.accessible_person_ids())`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('enrollment.status_changed', 'enrollment', ${id}::uuid, null, ${tx.json({ status: "cancelled" })})`;
  });
