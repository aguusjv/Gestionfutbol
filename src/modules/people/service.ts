import "server-only";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import type { GuardianshipInput, PersonInput } from "./schema";

export type PersonRow = {
  id: string; first_name: string; last_name: string; document_type: string | null; document_number: string | null;
  birth_date: string | null; status: "active" | "inactive"; email: string | null; phone: string | null;
};
export type Person = PersonRow & { address: string | null };

export const PAGE_SIZE = 25;
export type PeopleFilter = { q?: string; status?: "active" | "inactive"; page?: number };

/** Cada palabra tiene que aparecer en nombre, apellido o documento, en cualquier orden. */
function where(tx: Tx, filter: PeopleFilter) {
  const words = (filter.q ?? "").trim().slice(0, 80).split(/\s+/).filter(Boolean).slice(0, 5)
    .map((word) => `%${word.replace(/[\\%_]/g, "\\$&")}%`);
  return tx`where p.tenant_id = app.tid()
    and (${filter.status ?? null}::text is null or p.status = ${filter.status ?? null})
    and (select coalesce(bool_and(p.search_text like app.normalize(w)), true) from unnest(${words}::text[]) w)`;
}

export const listPeople = (context: Context, filter: PeopleFilter) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.read");
    const page = Math.max(1, filter.page ?? 1);
    const rows = await tx<PersonRow[]>`
      select p.id, p.first_name, p.last_name, p.document_type, p.document_number, p.birth_date, p.status, p.email, p.phone
      from app.people p ${where(tx, filter)}
      order by p.last_name, p.first_name, p.id limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
    const [count] = await tx<{ n: number }[]>`select count(*)::int as n from app.people p ${where(tx, filter)}`;
    return { rows, total: count!.n, page, pages: Math.max(1, Math.ceil(count!.n / PAGE_SIZE)) };
  });

export const exportPeople = (context: Context, filter: PeopleFilter) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.export");
    await assertCan(tx, "people.read");
    const rows = await tx<PersonRow[]>`
      select p.id, p.first_name, p.last_name, p.document_type, p.document_number, p.birth_date, p.status, p.email, p.phone
      from app.people p ${where(tx, filter)} order by p.last_name, p.first_name, p.id limit 20000`;
    await tx`select app.log_event('people.exported', 'people', null, null, ${tx.json({ rows: rows.length })})`;
    return rows;
  });

/** Ficha, con el alcance que RLS le dé a la cuenta (equipo, uno mismo o tutor vigente). */
export const getPerson = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<Person[]>`
      select id, first_name, last_name, document_type, document_number, birth_date, status, email, phone, address
      from app.people where id = ${id}`;
    if (!row) throw new DomainError("not_found");
    return row;
  });

export type Duplicate = { id: string; first_name: string; last_name: string; birth_date: string | null };

/** Mismo nombre, y misma fecha de nacimiento o alguna sin cargar. */
export const findSimilar = (context: Context, input: PersonInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.read");
    return tx<Duplicate[]>`
      select id, first_name, last_name, birth_date from app.people
      where app.normalize(first_name) = app.normalize(${input.firstName})
        and app.normalize(last_name) = app.normalize(${input.lastName})
        and (birth_date is null or ${input.birthDate}::date is null or birth_date = ${input.birthDate}::date)
      order by created_at limit 5`;
  });

export const createPerson = (context: Context, input: PersonInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.write");
    const id = crypto.randomUUID();
    await tx`insert into app.people (id, tenant_id, first_name, last_name, document_type, document_number,
        birth_date, email, phone, address, created_by)
      values (${id}, ${context.tenantId}, ${input.firstName}, ${input.lastName}, ${input.documentType},
        ${input.documentNumber}, ${input.birthDate}, ${input.email}, ${input.phone}, ${input.address}, ${context.userId})`;
    await tx`select app.log_event('person.created', 'person', ${id}::uuid)`;
    return id;
  });

export const updatePerson = (context: Context, id: string, input: PersonInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.write");
    const [before] = await tx<Person[]>`
      select first_name, last_name, document_type, document_number, birth_date, email, phone, address
      from app.people where id = ${id} for update`;
    if (!before) throw new DomainError("not_found");
    const after = {
      first_name: input.firstName, last_name: input.lastName, document_type: input.documentType,
      document_number: input.documentNumber, birth_date: input.birthDate, email: input.email,
      phone: input.phone, address: input.address,
    };
    const changed = (Object.keys(after) as (keyof typeof after)[]).filter((key) => before[key] !== after[key]);
    if (changed.length === 0) return;
    await tx`update app.people set ${tx(after)} where id = ${id}`;
    // Sólo qué campos cambiaron: la auditoría no guarda datos personales.
    await tx`select app.log_event('person.updated', 'person', ${id}::uuid, null, ${tx.json({ fields: changed })})`;
  });

export const setPersonStatus = (context: Context, id: string, status: "active" | "inactive") =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.write");
    const result = await tx`update app.people set status = ${status} where id = ${id} and status <> ${status}`;
    if (result.count === 0) throw new DomainError("not_found");
    if (status === "inactive") {
      const [open] = await tx<{ ok: boolean }[]>`select app.person_has_open(${id}::uuid) as ok`;
      if (open?.ok) throw new DomainError("person_has_open");
    }
    await tx`select app.log_event(${status === "active" ? "person.reactivated" : "person.deactivated"}, 'person', ${id}::uuid)`;
  });

// ───────── Tutores

export type Guardianship = {
  id: string; relationship: string; starts_on: string; ends_on: string | null; verified: boolean;
  revoked: boolean; revoke_reason: string | null; in_force: boolean;
  role: "guardian" | "dependent"; other_id: string; other_name: string;
};

export const listGuardianships = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<Guardianship[]>`
    select g.id, g.relationship, g.starts_on, g.ends_on, g.verified_at is not null as verified,
      g.revoked_at is not null as revoked, g.revoke_reason,
      (g.verified_at is not null and g.revoked_at is null and g.starts_on <= app.today()
        and (g.ends_on is null or g.ends_on >= app.today())) as in_force,
      case when g.guardian_id = p.id then 'guardian' else 'dependent' end as role,
      p.id as other_id, p.last_name || ', ' || p.first_name as other_name
    from app.guardianships g
    join app.people p on p.id = case when g.guardian_id = ${personId} then g.dependent_id else g.guardian_id end
    where ${personId} in (g.guardian_id, g.dependent_id)
    order by g.revoked_at is not null, p.last_name, p.first_name`);

export const addGuardianship = (context: Context, input: GuardianshipInput) =>
  withContext(context, async (tx) => {
    if (input.guardianId === input.dependentId) {
      throw new DomainError("invalid_input", { fields: { guardianId: "Una persona no puede ser su propio tutor." } });
    }
    await assertCan(tx, "guardians.manage");
    const [row] = await tx<{ id: string }[]>`
      insert into app.guardianships (tenant_id, guardian_id, dependent_id, relationship, starts_on, ends_on,
        verified_at, verified_by, created_by)
      values (${context.tenantId}, ${input.guardianId}, ${input.dependentId}, ${input.relationship}, ${input.startsOn},
        ${input.endsOn}, case when ${input.verified}::boolean then now() end,
        ${input.verified ? context.userId : null}, ${context.userId})
      returning id`;
    await tx`select app.log_event('guardianship.created', 'guardianship', ${row!.id}::uuid, null, ${tx.json({ verified: input.verified })})`;
  });

export const verifyGuardianship = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "guardians.manage");
    const result = await tx`update app.guardianships set verified_at = now(), verified_by = ${context.userId}
      where id = ${id} and verified_at is null and revoked_at is null`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('guardianship.verified', 'guardianship', ${id}::uuid)`;
  });

export const revokeGuardianship = (context: Context, id: string, reason: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "guardians.manage");
    const result = await tx`update app.guardianships
      set revoked_at = now(), revoked_by = ${context.userId}, revoke_reason = ${reason}
      where id = ${id} and revoked_at is null`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('guardianship.revoked', 'guardianship', ${id}::uuid, ${reason})`;
  });

// ───────── Portal

export type PortalAccess = { link_id: string | null; invitation_id: string | null; expires_at: Date | null };

export const getPortalAccess = (context: Context, personId: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<PortalAccess[]>`
      select
        (select id from app.person_user_links where person_id = ${personId} and revoked_at is null) as link_id,
        i.id as invitation_id, i.expires_at
      from (select 1) one left join lateral (
        select id, expires_at from app.invitations
        where person_id = ${personId} and accepted_at is null and revoked_at is null and expires_at > now()
        order by created_at desc limit 1) i on true`;
    return row!;
  });

export const revokePortalAccess = (context: Context, linkId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "portal.manage");
    const result = await tx`update app.person_user_links set revoked_at = now(), revoked_by = ${context.userId}
      where id = ${linkId} and revoked_at is null`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('portal.access_revoked', 'person_user_link', ${linkId}::uuid)`;
  });

export type PortalPerson = PersonRow & { is_me: boolean };

/** Uno mismo y las personas a cargo. El filtro explícito vale aunque la cuenta también sea del equipo. */
export const listPortalPeople = (context: Context) =>
  withContext(context, (tx) => tx<PortalPerson[]>`
    select p.id, p.first_name, p.last_name, p.document_type, p.document_number, p.birth_date, p.status, p.email, p.phone,
      exists (select 1 from app.person_user_links l where l.person_id = p.id and l.user_id = ${context.userId}
              and l.revoked_at is null) as is_me
    from app.people p where p.id in (select app.accessible_person_ids())
    order by is_me desc, p.birth_date nulls last, p.first_name`);
