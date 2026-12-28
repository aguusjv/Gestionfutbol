import { randomUUID } from "node:crypto";
import postgres from "postgres";
import type { Context } from "@/lib/db";

/** Conexión de dueño: sólo prepara datos y comprueba resultados, nunca es lo que se prueba. */
let owner: postgres.Sql | undefined;
export const admin = () => (owner ??= postgres(process.env.ADMIN_DATABASE_URL!, { max: 4, onnotice: () => {} }));

export type RoleKey = "admin" | "secretary" | "treasurer" | "board" | "coach" | "gatekeeper" | "auditor";

export async function createUser(name = "Usuario Prueba") {
  const id = randomUUID();
  const email = `${id}@pruebas.test`;
  await admin()`insert into auth.users (id, instance_id, aud, role, email)
    values (${id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${email})`;
  await admin()`insert into app.users (id, email, full_name) values (${id}, ${email}, ${name})`;
  return { id, email };
}

/** Club propio de cada prueba: corren en paralelo sin pisarse. */
export async function createClub() {
  const sql = admin();
  const id = randomUUID();
  const slug = `t-${id.slice(0, 18)}`;
  await sql`insert into app.tenants (id, name, slug) values (${id}, ${`Club ${slug}`}, ${slug})`;
  await sql`select app.create_default_roles(${id}::uuid)`;

  const member = async (role?: RoleKey, scope: { sportId?: string; branchId?: string } = {}) => {
    const user = await createUser();
    await sql`insert into app.tenant_users (tenant_id, user_id) values (${id}, ${user.id})`;
    if (role) {
      await sql`insert into app.role_assignments (tenant_id, user_id, role_id, sport_id, branch_id)
        select ${id}, ${user.id}, r.id, ${scope.sportId ?? null}::uuid, ${scope.branchId ?? null}::uuid
        from app.roles r where r.tenant_id = ${id} and r.template_key = ${role}`;
    }
    return { ...user, context: { userId: user.id, tenantId: id } satisfies Context };
  };
  const person = async (firstName = "Persona", lastName = "Prueba") => {
    const personId = randomUUID();
    await sql`insert into app.people (id, tenant_id, first_name, last_name) values (${personId}, ${id}, ${firstName}, ${lastName})`;
    return personId;
  };
  const roleId = async (key: RoleKey) =>
    (await sql<{ id: string }[]>`select id from app.roles where tenant_id = ${id} and template_key = ${key}`)[0]!.id;
  const sport = async (name = "Fútbol") =>
    (await sql<{ id: string }[]>`insert into app.sports (tenant_id, name) values (${id}, ${name}) returning id`)[0]!.id;

  /** Tutor con portal y un menor a cargo, con vínculo verificado. */
  const family = async (options: { startsOn?: string; endsOn?: string; verified?: boolean } = {}) => {
    const staff = await member("secretary");
    const tutor = await member();
    const guardianId = await person("Tutora");
    const dependentId = await person("Menor");
    await sql`insert into app.person_user_links (tenant_id, person_id, user_id) values (${id}, ${guardianId}, ${tutor.id})`;
    const verified = options.verified ?? true;
    const [row] = await sql<{ id: string }[]>`
      insert into app.guardianships (tenant_id, guardian_id, dependent_id, relationship, starts_on, ends_on, verified_at, verified_by)
      values (${id}, ${guardianId}, ${dependentId}, 'madre', ${options.startsOn ?? "2020-01-01"}, ${options.endsOn ?? null},
        ${verified ? sql`now()` : null}, ${verified ? staff.id : null}) returning id`;
    return { staff, tutor, guardianId, dependentId, guardianshipId: row!.id };
  };
  return { id, slug, member, person, roleId, sport, family };
}
