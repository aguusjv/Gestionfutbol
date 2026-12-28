import "server-only";
import { type Context, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import type { MembershipInput, MembershipStatus } from "./schema";

export type Membership = {
  id: string; member_number: number; type: string; membership_type_id: string; status: MembershipStatus;
  starts_on: string; ends_on: string | null;
};

export const listMemberships = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<Membership[]>`
    select m.id, m.member_number, t.name as type, m.membership_type_id, m.status, m.starts_on, m.ends_on
    from app.memberships m join app.membership_types t on t.id = m.membership_type_id
    where m.person_id = ${personId} order by m.status = 'ended', m.starts_on desc, m.created_at desc`);

/** Alta o reingreso. Sin número indicado: el que ya tuvo la persona o el próximo libre. */
export const createMembership = (context: Context, input: MembershipInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "members.manage");
    const [person] = await tx<{ status: string }[]>`select status from app.people where id = ${input.personId}`;
    if (!person) throw new DomainError("not_found");
    if (person.status !== "active") throw new DomainError("person_inactive");
    let number = input.memberNumber;
    if (number === null) {
      const [previous] = await tx<{ n: number }[]>`select member_number as n from app.memberships
        where person_id = ${input.personId} order by created_at desc limit 1`;
      number = previous?.n ?? (await tx<{ n: number }[]>`select app.reserve_member_numbers(1) as n`)[0]!.n;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, status, starts_on, created_by)
      values (${context.tenantId}, ${input.personId}, ${input.typeId}, ${number}, 'active', ${input.startsOn}, ${context.userId})
      returning id`;
    await tx`select app.log_event('membership.created', 'membership', ${row!.id}::uuid)`;
    return number;
  });

export const changeMembershipType = (context: Context, id: string, typeId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "members.manage");
    const result = await tx`update app.memberships set membership_type_id = ${typeId}
      where id = ${id} and status <> 'ended' and membership_type_id <> ${typeId}`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('membership.updated', 'membership', ${id}::uuid)`;
  });

export const setMembershipStatus = (
  context: Context, id: string, status: "active" | "suspended" | "ended", reason: string,
) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "members.manage");
    const result = await tx`update app.memberships set status = ${status}, status_reason = ${reason},
      ends_on = case when ${status} = 'ended' then greatest(app.today(), starts_on) end
      where id = ${id} and status <> 'ended' and status <> ${status}`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('membership.status_changed', 'membership', ${id}::uuid, ${reason}, ${tx.json({ status })})`;
  });

export type HistoryRow = { id: string; entity_type: "membership" | "enrollment"; from_status: string | null; to_status: string; reason: string | null; actor: string | null; created_at: Date };

export const listHistory = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<HistoryRow[]>`
    select h.id, h.entity_type, h.from_status, h.to_status, h.reason, u.full_name as actor, h.created_at
    from app.status_history h left join app.users u on u.id = h.actor_user_id
    where h.person_id = ${personId} order by h.created_at desc limit 100`);

// ───────── Familias

export type FamilyRow = { id: string; name: string; payer: string | null; members: number };

export const listFamilies = (context: Context, q = "") =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.read");
    const like = `%${q.trim().slice(0, 80).replace(/[\\%_]/g, "\\$&")}%`;
    return tx<FamilyRow[]>`
      select f.id, f.name, p.last_name || ', ' || p.first_name as payer,
        (select count(*)::int from app.family_members m where m.family_id = f.id and m.left_on is null) as members
      from app.families f left join app.people p on p.id = f.payer_id
      where app.normalize(f.name) like app.normalize(${like})
        or exists (select 1 from app.family_members m join app.people x on x.id = m.person_id
                   where m.family_id = f.id and m.left_on is null and x.search_text like app.normalize(${like}))
      order by f.name, f.id limit 200`;
  });

export type FamilyMember = { id: string; person_id: string; first_name: string; last_name: string; birth_date: string | null };
export type Family = { id: string; name: string; payer_id: string | null; members: FamilyMember[] };

export const getFamily = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.read");
    const [family] = await tx<Omit<Family, "members">[]>`select id, name, payer_id from app.families where id = ${id}`;
    if (!family) throw new DomainError("not_found");
    const members = await tx<FamilyMember[]>`
      select m.id, p.id as person_id, p.first_name, p.last_name, p.birth_date
      from app.family_members m join app.people p on p.id = m.person_id
      where m.family_id = ${id} and m.left_on is null order by p.birth_date nulls last, p.first_name`;
    return { ...family, members: [...members] };
  });

export const getPersonFamily = (context: Context, personId: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ id: string; name: string }[]>`
      select f.id, f.name from app.family_members m join app.families f on f.id = m.family_id
      where m.person_id = ${personId} and m.left_on is null`;
    return row ?? null;
  });

/** Crea el grupo con su primera persona, que queda como quien paga. */
export const createFamily = (context: Context, input: { name: string; personId: string }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "families.manage");
    const [row] = await tx<{ id: string }[]>`insert into app.families (tenant_id, name, payer_id, created_by)
      values (${context.tenantId}, ${input.name}, ${input.personId}, ${context.userId}) returning id`;
    await tx`insert into app.family_members (tenant_id, family_id, person_id, joined_on)
      values (${context.tenantId}, ${row!.id}, ${input.personId}, app.today())`;
    await tx`select app.log_event('family.created', 'family', ${row!.id}::uuid)`;
    return row!.id;
  });

export const updateFamily = (context: Context, id: string, input: { name: string; payerId: string | null }) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "families.manage");
    const result = await tx`update app.families set name = ${input.name}, payer_id = ${input.payerId} where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('family.updated', 'family', ${id}::uuid)`;
  });

export const addFamilyMember = (context: Context, familyId: string, personId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "families.manage");
    await tx`insert into app.family_members (tenant_id, family_id, person_id, joined_on)
      values (${context.tenantId}, ${familyId}, ${personId}, app.today())`;
    await tx`select app.log_event('family.member_added', 'family', ${familyId}::uuid)`;
  });

export const removeFamilyMember = (context: Context, memberId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "families.manage");
    const [row] = await tx<{ family_id: string }[]>`update app.family_members set left_on = app.today()
      where id = ${memberId} and left_on is null returning family_id`;
    if (!row) throw new DomainError("not_found");
    await tx`select app.log_event('family.member_removed', 'family', ${row.family_id}::uuid)`;
  });
