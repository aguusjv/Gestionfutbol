import { existsSync } from "node:fs";
import postgres from "postgres";

/** Prepara datos propios de una prueba en Club Horizonte. Sólo contra la base local. */
export async function seedFamily(id: string) {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const url = process.env.ADMIN_DATABASE_URL!;
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("E2E sólo en local.");
  const sql = postgres(url, { max: 1 });
  try {
    return await sql.begin(async (tx) => {
      const [club] = await tx`select id from app.tenants where slug = 'horizonte'`;
      const [type] = await tx`select id from app.membership_types where tenant_id = ${club!.id} and name = 'Activo'`;
      const [season] = await tx`select id, starts_on from app.seasons where tenant_id = ${club!.id} order by created_at limit 1`;
      const person = async (first: string) =>
        (await tx<{ id: string }[]>`insert into app.people (tenant_id, first_name, last_name, birth_date) values (${club!.id}, ${first}, ${`Cuotas${id}`}, '2014-01-01') returning id`)[0]!.id;
      const [madre, uno, dos] = [await person("Madre"), await person("Uno"), await person("Dos")];
      const [family] = await tx`insert into app.families (tenant_id, name, payer_id) values (${club!.id}, ${`Familia ${id}`}, ${madre}) returning id`;
      for (const p of [madre, uno, dos]) {
        await tx`insert into app.family_members (tenant_id, family_id, person_id, joined_on) values (${club!.id}, ${family!.id}, ${p}, ${season!.starts_on})`;
      }
      await tx`select pg_advisory_xact_lock(424242)`;
      await tx`insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, starts_on)
        select ${club!.id}, ${madre}, ${type!.id}, max(member_number) + 5000, ${season!.starts_on} from app.memberships where tenant_id = ${club!.id}`;
      for (const [p, sport] of [[uno, "Fútbol"], [dos, "Vóley"]] as const) {
        await tx`with c as (insert into app.categories (tenant_id, season_id, sport_id, name)
            select ${club!.id}, ${season!.id}, id, ${`${id} ${sport}`} from app.sports where tenant_id = ${club!.id} and name = ${sport} returning id, sport_id)
          insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on)
          select ${club!.id}, ${p}, id, sport_id, 'active', ${season!.starts_on} from c`;
      }
      const [card] = await tx<{ token: string }[]>`insert into app.credentials (tenant_id, person_id) values (${club!.id}, ${uno}) returning token`;
      return { madre, uno, dos, token: card!.token, last: `Cuotas${id}` };
    });
  } finally {
    await sql.end();
  }
}
