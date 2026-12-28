/** Datos ficticios y deterministas para desarrollo. Nunca corre contra una base remota. */
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { LOCAL_TOTP_SECRET } from "./lib/totp";

process.loadEnvFile(".env.local");
const adminUrl = process.env.ADMIN_DATABASE_URL!;
for (const url of [adminUrl, process.env.SUPABASE_URL!]) {
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("El seed sólo corre en local.");
}

/** Contraseña pública de desarrollo; estas cuentas sólo existen en el Supabase local. */
const PASSWORD = "clubes-local-2026";
const id = (name: string) => {
  const h = createHash("md5").update(`gestion-clubes:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
};

/** Fechas relativas a hoy: el mes pasado siempre se puede generar y queda vencido. */
const now = new Date();
const monthStart = (offset: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
const START = monthStart(-2);

const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
const auth = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin;

const [existing] = await sql`select count(*)::int as n from app.users`;
if (existing!.n > 0) {
  console.log("La base ya tiene datos. Usá `pnpm db:reset` para empezar de cero.");
  await sql.end();
  process.exit(0);
}

const users = [
  { key: "operador", email: "operador@plataforma.test", name: "Operador Plataforma" },
  { key: "h.admin", email: "admin@horizonte.test", name: "Graciela Ponce" },
  { key: "h.secretaria", email: "secretaria@horizonte.test", name: "Néstor Villalba" },
  { key: "h.tesoreria", email: "tesoreria@horizonte.test", name: "Alicia Ferreyra" },
  { key: "h.directiva", email: "directiva@horizonte.test", name: "Rubén Sosa" },
  { key: "h.subcomision", email: "subcomision@horizonte.test", name: "Paula Quiroga" },
  { key: "h.entrenador", email: "entrenador@horizonte.test", name: "Darío Luna" },
  { key: "h.porteria", email: "porteria@horizonte.test", name: "Miriam Paz" },
  { key: "h.acosta", email: "acosta@familias.test", name: "Carolina Acosta" },
  { key: "p.admin", email: "admin@parque.test", name: "Hugo Benítez" },
  { key: "p.rios", email: "rios@familias.test", name: "Marta Ríos" },
];
for (const user of users) {
  const { error } = await auth.createUser({ id: id(user.key), email: user.email, password: PASSWORD, email_confirm: true });
  if (error && error.code !== "email_exists") throw error;
  await sql`insert into app.users (id, email, full_name) values (${id(user.key)}, ${user.email}, ${user.name})`;
}

await sql.begin(async (tx) => {
  await tx`insert into app.platform_admins (user_id) values (${id("operador")})`;
  // Sólo para probar módulos y límites: los planes comerciales todavía no están definidos.
  await tx`insert into app.plans (name, features, max_members, max_branches) values ('Esencial (ejemplo)', '{teams,announcements}', 200, 1)`;

  const clubs = [
    { key: "horizonte", name: "Club Horizonte", primary: "#1d4e6b", secondary: "#f0b323", crest: "stripes", sports: ["Fútbol", "Vóley"], branch: "Sede central", admin: "h.admin" },
    { key: "parque", name: "Club del Parque", primary: "#8c2f39", secondary: "#f4f1ea", crest: "sash", sports: ["Fútbol", "Hockey"], branch: "Predio norte", admin: "p.admin" },
  ];
  for (const c of clubs) {
    await tx`insert into app.tenants (id, name, slug, primary_color, secondary_color, crest_pattern, contact_email)
      values (${id(c.key)}, ${c.name}, ${c.key}, ${c.primary}, ${c.secondary}, ${c.crest}, ${`hola@${c.key}.test`})`;
    await tx`select app.create_default_roles(${id(c.key)}::uuid)`;
    await tx`select app.create_default_catalogs(${id(c.key)}::uuid)`;
    await tx`insert into app.seasons (id, tenant_id, name, starts_on, ends_on)
      values (${id(`${c.key}.2027`)}, ${id(c.key)}, ${`Temporada ${START.slice(0, 4)}/${monthStart(10).slice(0, 4)}`}, ${START}, ${monthStart(10)})`;
    await tx`insert into app.branches (id, tenant_id, name) values (${id(`${c.key}.sede`)}, ${id(c.key)}, ${c.branch})`;
    for (const s of c.sports) await tx`insert into app.sports (id, tenant_id, name) values (${id(`${c.key}.${s}`)}, ${id(c.key)}, ${s})`;
  }

  const staff: [string, string, string, string | null][] = [
    ["horizonte", "h.admin", "admin", null],
    ["horizonte", "h.secretaria", "secretary", null],
    ["horizonte", "h.tesoreria", "treasurer", null],
    ["horizonte", "h.directiva", "board", null],
    ["horizonte", "h.subcomision", "committee", "Vóley"],
    ["horizonte", "h.entrenador", "coach", "Fútbol"],
    ["horizonte", "h.porteria", "gatekeeper", null],
    ["parque", "p.admin", "admin", null],
  ];
  for (const [club, user, role, sport] of staff) {
    await tx`insert into app.tenant_users (tenant_id, user_id) values (${id(club)}, ${id(user)})`;
    await tx`insert into app.role_assignments (tenant_id, user_id, role_id, sport_id)
      select ${id(club)}, ${id(user)}, r.id, ${sport ? id(`${club}.${sport}`) : null}::uuid
      from app.roles r where r.tenant_id = ${id(club)} and r.template_key = ${role}`;
  }

  const person = async (club: string, key: string, first: string, last: string, dni: string | null, birth: string | null, status = "active") => {
    await tx`insert into app.people (id, tenant_id, first_name, last_name, document_type, document_number, birth_date, status)
      values (${id(key)}, ${id(club)}, ${first}, ${last}, ${dni ? "DNI" : null}, ${dni}, ${birth}, ${status})`;
  };
  await person("horizonte", "carolina", "Carolina", "Acosta", "30111222", "1984-05-14");
  await person("horizonte", "mateo", "Mateo", "Acosta", "53111222", "2014-03-09");
  await person("horizonte", "lucia", "Lucía", "Acosta", "51111222", "2012-08-21");
  await person("horizonte", "bruno", "Bruno", "Medina", "54222333", "2015-11-02");
  await person("parque", "marta", "Marta", "Ríos", "28111222", "1980-01-30");
  await person("parque", "tomas", "Tomás", "Ríos", "52333444", "2013-06-17");

  const firsts = ["Ana", "Julián", "Rocío", "Emilio", "Sofía", "Lautaro", "Elena", "Facundo", "Noelia", "Ignacio"];
  const lasts = ["Barrios", "Cabrera", "Domínguez", "Escobar", "Figueroa", "Giménez"];
  for (let i = 0; i < 60; i++) {
    await person("horizonte", `h.persona.${i}`, firsts[i % 10]!, lasts[Math.floor(i / 10)]!, String(33000000 + i * 1371),
      `${1975 + ((i * 7) % 40)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`, i % 9 === 0 ? "inactive" : "active");
  }

  const link = async (club: string, user: string, p: string) => {
    await tx`insert into app.tenant_users (tenant_id, user_id) values (${id(club)}, ${id(user)})`;
    await tx`insert into app.person_user_links (tenant_id, person_id, user_id) values (${id(club)}, ${id(p)}, ${id(user)})`;
  };
  await link("horizonte", "h.acosta", "carolina");
  await link("parque", "p.rios", "marta");

  const guardian = (club: string, g: string, d: string, by: string) => tx`
    insert into app.guardianships (tenant_id, guardian_id, dependent_id, relationship, starts_on, verified_at, verified_by, created_by)
    values (${id(club)}, ${id(g)}, ${id(d)}, 'madre', '2026-01-01', now(), ${id(by)}, ${id(by)})`;
  await guardian("horizonte", "carolina", "mateo", "h.secretaria");
  await guardian("horizonte", "carolina", "lucia", "h.secretaria");
  await guardian("parque", "marta", "tomas", "p.admin");

  // Socios, familia Acosta y categorías con cupo.
  const [active] = await tx<{ id: string }[]>`select id from app.membership_types where tenant_id = ${id("horizonte")} and name = 'Activo'`;
  const members = ["carolina", "mateo", "lucia", "bruno", ...Array.from({ length: 60 }, (_, i) => `h.persona.${i}`).filter((_, i) => i % 9 !== 0)];
  for (const [i, p] of members.entries()) {
    await tx`insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, starts_on, created_by)
      values (${id("horizonte")}, ${id(p)}, ${active!.id}, ${1001 + i}, ${START}, ${id("h.secretaria")})`;
  }
  await tx`insert into app.families (id, tenant_id, name, payer_id) values (${id("fam.acosta")}, ${id("horizonte")}, 'Familia Acosta', ${id("carolina")})`;
  for (const p of ["carolina", "mateo", "lucia"]) {
    await tx`insert into app.family_members (tenant_id, family_id, person_id, joined_on) values (${id("horizonte")}, ${id("fam.acosta")}, ${id(p)}, ${START})`;
  }
  const category = async (key: string, sport: string, name: string, from: string, to: string, capacity: number, schedule: string) => {
    await tx`insert into app.categories (id, tenant_id, season_id, sport_id, branch_id, name, born_from, born_to, capacity, schedule, responsible, accepts_requests)
      values (${id(key)}, ${id("horizonte")}, ${id("horizonte.2027")}, ${id(`horizonte.${sport}`)}, ${id("horizonte.sede")}, ${name}, ${from}, ${to}, ${capacity}, ${schedule}, 'Darío Luna', true)`;
  };
  await category("cat.sub13", "Fútbol", "Sub-13", "2014-01-01", "2015-12-31", 25, "Martes y jueves, 18 h");
  await category("cat.sub15", "Vóley", "Sub-15", "2012-01-01", "2013-12-31", 14, "Lunes y miércoles, 19 h");
  for (const [p, cat, sport] of [["mateo", "cat.sub13", "Fútbol"], ["lucia", "cat.sub15", "Vóley"]] as const) {
    await tx`insert into app.enrollments (tenant_id, person_id, category_id, sport_id, status, starts_on, created_by)
      values (${id("horizonte")}, ${id(p)}, ${id(cat)}, ${id(`horizonte.${sport}`)}, 'active', ${START}, ${id("h.secretaria")})`;
  }

  // Espacios: dos canchas y un quincho con seña en el portal, y un gimnasio sólo para el club.
  const space = async (key: string, name: string, kind: string, prices: [number, number] | null, extra: { slot?: number; slots?: number; deposit?: number; late?: number } = {}) => {
    await tx`insert into app.resources (id, tenant_id, branch_id, name, kind, is_rentable, in_portal, slot_minutes, max_slots, member_price_minor, guest_price_minor, deposit_percent, late_fee_percent, hold_hours)
      values (${id(key)}, ${id("horizonte")}, ${id("horizonte.sede")}, ${name}, ${kind}, ${prices !== null}, ${prices !== null}, ${extra.slot ?? 60}, ${extra.slots ?? 2}, ${(prices?.[0] ?? 0) * 100}, ${(prices?.[1] ?? 0) * 100}, ${extra.deposit ?? 0}, ${extra.late ?? 0}, 48)`;
    if (prices) await tx`insert into app.resource_hours (tenant_id, resource_id, weekday, opens, closes) select ${id("horizonte")}, ${id(key)}, d, '09:00', '24:00' from generate_series(0, 6) d`;
  };
  await space("cancha1", "Cancha 1", "court", [18000, 26000], { late: 50 });
  await space("cancha2", "Cancha 2", "court", [18000, 26000], { late: 50 });
  await space("quincho", "Quincho", "grill", [40000, 60000], { slot: 300, slots: 1, deposit: 50, late: 50 });
  await space("gimnasio", "Gimnasio", "gym", null);

  // Darío Luna tiene a cargo la Sub-13: un entrenamiento sin asistencia, uno por venir y un partido.
  await tx`insert into app.category_coaches (tenant_id, category_id, user_id, created_by) values (${id("horizonte")}, ${id("cat.sub13")}, ${id("h.entrenador")}, ${id("h.admin")})`;
  const activity = (kind: "training" | "match", offset: number, time: string, space: string, opponent: string | null = null) => tx`
    insert into app.activities (tenant_id, category_id, sport_id, kind, starts_at, ends_at, resource_id, opponent, competition, is_home, created_by)
    select ${id("horizonte")}, ${id("cat.sub13")}, ${id("horizonte.Fútbol")}, ${kind}, t, t + interval '90 minutes', ${id(space)}, ${opponent}, ${opponent ? "Amistoso" : null}, ${opponent ? true : null}, ${id("h.entrenador")}
    from (select (app.today() + ${offset}::int + ${time}::time) at time zone 'America/Argentina/Buenos_Aires' as t) x`;

  await activity("training", -1, "18:00", "cancha2");
  await activity("training", 2, "18:00", "cancha2");
  await activity("match", 5, "10:30", "cancha1", "Deportivo Ficticio");

  // Tarifas del ejemplo del brief: 12.000 por familia, 9.000 y 11.000 por deporte, 10 % por hermanos.
  const fee = async (name: string, target: { type?: string; sport?: string }, amount: number, perFamily = false) => {
    const [row] = await tx<{ id: string }[]>`insert into app.fees (tenant_id, name, membership_type_id, sport_id, per_family)
      values (${id("horizonte")}, ${name}, ${target.type ?? null}, ${target.sport ?? null}, ${perFamily}) returning id`;
    await tx`insert into app.fee_versions (tenant_id, fee_id, valid_from, amount_minor) values (${id("horizonte")}, ${row!.id}, ${START}, ${amount * 100})`;
  };
  await fee("Cuota social", { type: active!.id }, 12000, true);
  await fee("Fútbol", { sport: id("horizonte.Fútbol") }, 9000);
  await fee("Vóley", { sport: id("horizonte.Vóley") }, 11000);
  // Tesorería: saldo inicial de 350.000, como el caso B del brief, y algunos gastos del mes pasado.
  const [treasurer] = await tx<{ id: string }[]>`select id from app.users where email = 'tesoreria@horizonte.test'`;
  await tx`select set_config('app.user_id', ${treasurer!.id}, true), set_config('app.tenant_id', ${id("horizonte")}, true)`;
  const entry = async (kind: string, account: string, amount: number, on: string, description: string, category: string | null = null, sport: string | null = null) => tx`
    insert into app.cash_entries (tenant_id, kind, cash_account_id, category_id, sport_id, amount_minor, occurred_on, description, idempotency_key, created_by)
    select ${id("horizonte")}, ${kind}, a.id, (select id from app.financial_categories where tenant_id = a.tenant_id and name = ${category}), ${sport}, ${amount * 100},
      ${on}, ${description}, gen_random_uuid(), ${treasurer!.id} from app.cash_accounts a where a.tenant_id = ${id("horizonte")} and a.name = ${account}`;
  const lastMonth = (day: string) => `${monthStart(-1).slice(0, 8)}${day}`;
  await entry("opening", "Caja", 350000, START, "Saldo inicial");
  await entry("opening", "Banco", 820000, START, "Saldo inicial");
  await entry("expense", "Banco", 96500, lastMonth("05"), "Factura de luz", "Servicios");
  await entry("expense", "Caja", 42000, lastMonth("09"), "Doce pelotas", "Material deportivo", id("horizonte.Fútbol"));
  await entry("expense", "Banco", 60000, lastMonth("16"), "Arbitraje de tres fechas", "Ligas y árbitros", id("horizonte.Vóley"));
  await entry("income", "Caja", 85000, lastMonth("20"), "Cena del club", "Eventos");
  await entry("unidentified", "Banco", 28800, lastMonth("24"), "Transferencia recibida sin nombre");
  // Presupuestos: el de vóley es el del caso B del brief, sin gastos todavía.
  const year = [`${START.slice(0, 4)}-01-01`, `${Number(START.slice(0, 4)) + 1}-12-31`] as const;
  for (const [name, sport, amount] of [["Viajes y torneos de vóley", "horizonte.Vóley", 400000], ["Material de fútbol", "horizonte.Fútbol", 250000], ["Mantenimiento de la sede", null, 600000]] as const) {
    await tx`insert into app.budgets (tenant_id, name, sport_id, starts_on, ends_on, authorized_minor, created_by)
      values (${id("horizonte")}, ${name}, ${sport ? id(sport) : null}, ${year[0]}, ${year[1]}, ${amount * 100}, ${id("h.directiva")})`;
  }
  await tx`insert into app.expense_settings (tenant_id, second_approval_minor) values (${id("horizonte")}, ${500000 * 100})`;
  // Una reserva confirmada, un bloqueo y un comunicado, cargados como lo haría la secretaría.
  await tx`select set_config('app.user_id', ${id("h.secretaria")}, true)`;
  await tx`select app.book(gen_random_uuid(), ${id("cancha1")}, ${id("bruno")}, (app.today() + 3 + time '20:00') at time zone 'America/Argentina/Buenos_Aires', 1, ${18000 * 100}, null, null)`;
  await tx`insert into app.resource_blocks (id, tenant_id, resource_id, kind, title, starts_at, ends_at, created_by)
    select gen_random_uuid(), ${id("horizonte")}, ${id("quincho")}, 'maintenance', 'Pintura del quincho', d + interval '8 hours', d + interval '14 hours', ${id("h.secretaria")}
    from (select (app.today() + 4)::timestamp at time zone 'America/Argentina/Buenos_Aires' as d) x`;
  await tx`select app.publish_announcement(gen_random_uuid(), 'Ya se puede reservar desde el portal', 'Las canchas y el quincho se reservan desde acá. Los entrenamientos y partidos ya figuran como ocupados.', 'club', null, true)`;
  await tx`update app.billing_settings set sibling_bp = 1000 where tenant_id = ${id("horizonte")}`;
});
// Las cuentas que lo necesitan ya tienen segundo factor, con una clave pública de desarrollo: `pnpm code` muestra el código.
await sql`insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  select gen_random_uuid(), id, 'Teléfono', 'totp', 'verified', now(), now(), ${LOCAL_TOTP_SECRET} from app.users where app.needs_mfa(id)`;
await sql.end();

console.log(`Seed listo. Contraseña de todas las cuentas locales: ${PASSWORD}. Si pide un código: pnpm code`);
for (const user of users) console.log(`  ${user.email.padEnd(30)} ${user.name}`);
