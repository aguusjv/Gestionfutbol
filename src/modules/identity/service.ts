import "server-only";
import { createHash } from "node:crypto";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { createRecoveryCodes } from "./codes";
import { createToken, hashToken } from "./tokens";

const anonymous: Context = { userId: null, tenantId: null };

export async function assertCan(tx: Tx, permission: string) {
  const [row] = await tx<{ ok: boolean }[]>`select app.can(${permission}) as ok`;
  if (!row?.ok) throw new DomainError("forbidden");
}

/** Cuenta un intento y corta si se pasó. La clave se guarda con hash: no deja correos ni IP. */
export async function rateLimit(scope: string, key: string, limit: number, minutes: number) {
  const bucket = `${scope}:${createHash("sha256").update(key.toLowerCase()).digest("hex")}`;
  const [row] = await withContext(anonymous, (tx) => tx<{ ok: boolean }[]>`
    select app.take_rate_limit(${bucket}, ${limit}, make_interval(mins => ${minutes})) as ok`);
  if (!row?.ok) throw new DomainError("rate_limited");
}

export const logLogin = (userId: string, correlationId?: string) =>
  withContext({ userId, tenantId: null, correlationId }, (tx) =>
    tx`select app.log_event('session.started', 'user', ${userId}::uuid)`);

// ───────── Segundo factor

const own = (userId: string): Context => ({ userId, tenantId: null });

/** Reemplaza los códigos de respaldo. En claro sólo se devuelven esta vez. */
export async function renewRecoveryCodes(userId: string) {
  const codes = createRecoveryCodes();
  await withContext(own(userId), (tx) => tx`select app.set_recovery_codes(${codes.map(hashToken)})`);
  return codes;
}

export const countRecoveryCodes = (userId: string) =>
  withContext(own(userId), async (tx) => (await tx<{ n: number }[]>`select app.recovery_codes_left() as n`)[0]!.n);

export async function redeemRecoveryCode(userId: string, sessionId: string, code: string) {
  const [row] = await withContext(own(userId), (tx) => tx<{ ok: boolean }[]>`select app.use_recovery_code(${hashToken(code)}, ${sessionId}::uuid) as ok`);
  return row!.ok;
}

export const removeOwnMfa = (userId: string, sessionId: string) =>
  withContext(own(userId), (tx) => tx`select app.remove_my_mfa(${sessionId}::uuid)`);

export const resetMfa = (context: Context, userId: string, reason: string) =>
  withContext(context, (tx) => tx`select app.reset_mfa(${userId}::uuid, ${reason})`);

// ───────── Invitaciones

export type InvitationPreview = {
  club_name: string; primary_color: string; secondary_color: string; crest_pattern: string;
  email: string; kind: "staff" | "portal"; role_name: string | null;
  state: "pending" | "accepted" | "expired" | "revoked"; has_account: boolean;
};

export async function peekInvitation(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return null;
  const [row] = await withContext(anonymous, (tx) =>
    tx<InvitationPreview[]>`select * from app.peek_invitation(${hashToken(token)})`);
  return row ?? null;
}

export async function acceptInvitation(userId: string, token: string, fullName?: string) {
  const [row] = await withContext({ userId, tenantId: null }, (tx) =>
    tx<{ slug: string; kind: "staff" | "portal" }[]>`
      select * from app.accept_invitation(${hashToken(token)}, ${fullName ?? null})`);
  return row!;
}

export async function inviteStaff(
  context: Context,
  input: { email: string; roleId: string; sportId: string | null; branchId: string | null },
) {
  const { token, hash } = createToken();
  await withContext(context, async (tx) => {
    await assertCan(tx, "users.manage");
    const [invitation] = await tx<{ id: string }[]>`
      insert into app.invitations (tenant_id, kind, email, token_hash, role_id, sport_id, branch_id, invited_by, expires_at)
      values (${context.tenantId}, 'staff', ${input.email}, ${hash}, ${input.roleId}, ${input.sportId},
              ${input.branchId}, ${context.userId}, now() + interval '7 days')
      returning id`;
    await tx`select app.log_event('invitation.created', 'invitation', ${invitation!.id}::uuid, null, ${tx.json({ kind: "staff" })})`;
  });
  return token;
}

export async function invitePortal(context: Context, input: { email: string; personId: string }) {
  const { token, hash } = createToken();
  await withContext(context, async (tx) => {
    await assertCan(tx, "portal.manage");
    const linked = await tx`
      select 1 from app.person_user_links where person_id = ${input.personId} and revoked_at is null`;
    if (linked.length) throw new DomainError("already_linked");
    // Un solo enlace vigente por persona.
    await tx`update app.invitations set revoked_at = now(), revoked_by = ${context.userId}
      where person_id = ${input.personId} and accepted_at is null and revoked_at is null`;
    const [invitation] = await tx<{ id: string }[]>`
      insert into app.invitations (tenant_id, kind, email, token_hash, person_id, invited_by, expires_at)
      values (${context.tenantId}, 'portal', ${input.email}, ${hash}, ${input.personId}, ${context.userId},
              now() + interval '7 days')
      returning id`;
    await tx`select app.log_event('invitation.created', 'invitation', ${invitation!.id}::uuid, null, ${tx.json({ kind: "portal" })})`;
  });
  return token;
}

export async function revokeInvitation(context: Context, id: string) {
  await withContext(context, async (tx) => {
    const result = await tx`update app.invitations set revoked_at = now(), revoked_by = ${context.userId}
      where id = ${id} and accepted_at is null and revoked_at is null`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('invitation.revoked', 'invitation', ${id}::uuid)`;
  });
}

// ───────── Usuarios y roles del club

export type Assignment = { id: string; role: string; scope: string | null };
export type ClubUser = { user_id: string; full_name: string; email: string; status: string; needs_mfa: boolean; has_mfa: boolean; assignments: Assignment[] };

export const listUsers = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "users.read");
    return tx<ClubUser[]>`
      select tu.user_id, u.full_name, u.email, tu.status, tu.user_id in (select app.users_with_mfa()) as has_mfa,
        exists (select 1 from app.role_assignments ra join app.role_permissions rp on rp.role_id = ra.role_id join app.permissions p on p.key = rp.permission_key
          where ra.tenant_id = tu.tenant_id and ra.user_id = tu.user_id and p.needs_mfa) as needs_mfa,
        coalesce((
          select jsonb_agg(jsonb_build_object('id', ra.id, 'role', r.name, 'scope', coalesce(s.name, b.name)) order by r.sort)
          from app.role_assignments ra join app.roles r on r.id = ra.role_id
          left join app.sports s on s.id = ra.sport_id
          left join app.branches b on b.id = ra.branch_id
          where ra.tenant_id = tu.tenant_id and ra.user_id = tu.user_id), '[]'::jsonb) as assignments
      from app.tenant_users tu join app.users u on u.id = tu.user_id
      where exists (select 1 from app.role_assignments ra where ra.tenant_id = tu.tenant_id and ra.user_id = tu.user_id)
      order by tu.status, u.full_name limit 500`;
  });

export type PendingInvitation = { id: string; email: string; role: string; scope: string | null; expires_at: Date; expired: boolean };

export const listStaffInvitations = (context: Context) =>
  withContext(context, (tx) => tx<PendingInvitation[]>`
    select i.id, i.email, r.name as role, coalesce(s.name, b.name) as scope, i.expires_at, i.expires_at <= now() as expired
    from app.invitations i join app.roles r on r.id = i.role_id
    left join app.sports s on s.id = i.sport_id left join app.branches b on b.id = i.branch_id
    where i.kind = 'staff' and i.accepted_at is null and i.revoked_at is null
    order by i.created_at desc limit 100`);

export type Role = { id: string; name: string; description: string; is_locked: boolean; is_mine: boolean; permissions: string[] };

export const listRoles = (context: Context) =>
  withContext(context, (tx) => tx<Role[]>`
    select r.id, r.name, r.description, r.is_locked,
      exists (select 1 from app.role_assignments ra where ra.role_id = r.id and ra.user_id = ${context.userId}) as is_mine,
      array(select permission_key from app.role_permissions rp where rp.role_id = r.id) as permissions
    from app.roles r order by r.sort, r.name`);

export type Permission = { key: string; module: string; description: string };

export const listPermissions = (context: Context) =>
  withContext(context, (tx) => tx<Permission[]>`select key, module, description from app.permissions order by sort`);

function assertNotSelf(context: Context, userId: string) {
  if (context.userId === userId) throw new DomainError("own_access");
}

export async function assignRole(
  context: Context,
  input: { userId: string; roleId: string; sportId: string | null; branchId: string | null },
) {
  assertNotSelf(context, input.userId);
  await withContext(context, async (tx) => {
    await assertCan(tx, "users.manage");
    await tx`insert into app.role_assignments (tenant_id, user_id, role_id, sport_id, branch_id, created_by)
      values (${context.tenantId}, ${input.userId}, ${input.roleId}, ${input.sportId}, ${input.branchId}, ${context.userId})`;
    await tx`select app.log_event('role.assigned', 'user', ${input.userId}::uuid, null, ${tx.json({ role_id: input.roleId })})`;
  });
}

export async function removeAssignment(context: Context, assignmentId: string) {
  await withContext(context, async (tx) => {
    const [row] = await tx<{ user_id: string; role_id: string }[]>`
      select user_id, role_id from app.role_assignments where id = ${assignmentId}`;
    if (!row) throw new DomainError("not_found");
    assertNotSelf(context, row.user_id);
    const result = await tx`delete from app.role_assignments where id = ${assignmentId}`;
    if (result.count === 0) throw new DomainError("forbidden");
    await tx`select app.log_event('role.removed', 'user', ${row.user_id}::uuid, null, ${tx.json({ role_id: row.role_id })})`;
  });
}

export async function revokeUser(context: Context, userId: string) {
  assertNotSelf(context, userId);
  await withContext(context, async (tx) => {
    await assertCan(tx, "users.manage");
    const result = await tx`update app.tenant_users set status = 'revoked' where user_id = ${userId} and status = 'active'`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('user.revoked', 'user', ${userId}::uuid)`;
  });
}

/** Operar sobre algo exige poder verlo. */
const requires: Record<string, string> = {
  "users.manage": "users.read", "roles.manage": "users.read", "people.write": "people.read",
  "people.export": "people.read", "guardians.manage": "people.read", "portal.manage": "people.read",
  "people.import": "people.read", "members.manage": "people.read", "families.manage": "people.read",
  "enrollments.manage": "enrollments.read", "documents.manage": "documents.read", "documents.files": "documents.read",
  "charges.read": "people.read", "charges.manage": "charges.read", "payments.manage": "charges.read", "fees.manage": "charges.read",
  "cash.read": "charges.read", "cash.manage": "cash.read", "cash.reopen": "cash.read",
  "teams.manage": "enrollments.read", "teams.own": "enrollments.read",
  "reservations.read": "people.read", "reservations.manage": "reservations.read",
  "budgets.manage": "budgets.read", "expenses.request": "budgets.read", "expenses.approve": "budgets.read", "gate.override": "gate.use",
};

export async function setRolePermissions(context: Context, roleId: string, requested: string[]) {
  const all = new Set(requested);
  // Un Set recorre también lo que se agrega: alcanza para los requisitos encadenados.
  for (const key of all) if (requires[key]) all.add(requires[key]);
  const permissions = [...all];
  await withContext(context, async (tx) => {
    const [row] = await tx<{ ok: boolean }[]>`select app.can_edit_role(${roleId}) as ok`;
    if (!row?.ok) throw new DomainError("forbidden");
    // Serializa dos ediciones del mismo rol.
    await tx`select pg_advisory_xact_lock(hashtextextended(${roleId}, 0))`;
    const removed = await tx<{ key: string }[]>`
      delete from app.role_permissions where role_id = ${roleId} and permission_key <> all(${permissions})
      returning permission_key as key`;
    const added = await tx<{ key: string }[]>`
      insert into app.role_permissions (tenant_id, role_id, permission_key)
      select ${context.tenantId}, ${roleId}, unnest(${permissions}::text[])
      on conflict do nothing returning permission_key as key`;
    if (removed.length + added.length > 0) {
      await tx`select app.log_event('role.permissions_changed', 'role', ${roleId}::uuid, null,
        ${tx.json({ added: added.map((r) => r.key), removed: removed.map((r) => r.key) })})`;
    }
  });
}
