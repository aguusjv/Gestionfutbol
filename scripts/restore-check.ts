/**
 * Ensayo de restauración. Uso: pnpm backup:check [archivo]
 * Abre la copia (por defecto la última), la restaura en un Postgres nuevo y aislado, compara y mide.
 * Nunca toca la base de trabajo, salvo para anotar el resultado. El servidor de prueba se borra al final.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import postgres from "postgres";
import { backupDate, backupKey, decryptFile, sha256 } from "./lib/archive";
import { databaseContainer, localAdminUrl } from "./lib/local";

type Manifest = { takenAt: string; rows: Record<string, number>; money: { cash: string; charges: string }; files: { bucket: string; name: string; sha256: string }[]; missing: string[] };

const url = localAdminUrl();
const key = backupKey(process.env.BACKUP_KEY);
const folder = resolve(process.env.BACKUP_DIR || "backups");
const latest = async () => (await readdir(folder).catch(() => [])).filter((n) => backupDate(n)).sort().at(-1);
const source = process.argv[2] ? resolve(process.argv[2]) : join(folder, (await latest()) ?? "");
if (!source.endsWith(".backup")) throw new Error("No hay copias. Corré `pnpm backup`.");

const { image } = databaseContainer();
const server = `clubes-restore-${randomBytes(4).toString("hex")}`;
const password = randomBytes(16).toString("hex");
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const work = await mkdtemp(join(tmpdir(), "clubes-restore-"));
const problems: string[] = [];
const check = (ok: boolean, message: string) => { if (!ok) problems.push(message); };
const times: Record<string, number> = {};
let mark = performance.now();
const lap = (name: string) => { times[name] = Math.round((performance.now() - mark) / 100) / 10; mark = performance.now(); };

try {
  await mkdir(join(work, "data"));
  await decryptFile(source, join(work, "backup.tar"), key);
  execFileSync("tar", ["-xf", join(work, "backup.tar"), "-C", join(work, "data")]);
  const manifest = JSON.parse(await readFile(join(work, "data", "manifest.json"), "utf8")) as Manifest;
  lap("abrir");

  docker("run", "-d", "--name", server, "-e", `POSTGRES_PASSWORD=${password}`, "-p", "127.0.0.1::5432", image);
  // El inicio reinicia el servidor una vez: se espera a que esté listo por red, no sólo por el canal interno.
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = spawnSync("docker", ["exec", "-e", `PGPASSWORD=${password}`, server, "psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", "postgres", "-c", "select 1"]).status === 0;
    if (!ready) await new Promise((done) => setTimeout(done, 1000));
  }
  if (!ready) throw new Error("El servidor de prueba no arrancó.");
  lap("servidor");

  const psql = (statement: string) => docker("exec", server, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atc", statement);
  // Un servidor nuevo ya trae algunos roles: para esos la creación falla y se sigue. Si faltara uno, falla la restauración.
  spawnSync("docker", ["exec", "-i", server, "psql", "-q", "-U", "supabase_admin", "-d", "postgres"], { input: await readFile(join(work, "data", "roles.sql")) });
  const appPassword = randomBytes(16).toString("hex");
  psql(`alter role app_server login password '${appPassword}'`);
  psql("create database restored");
  const restore = spawn("docker", ["exec", "-i", server, "pg_restore", "-U", "supabase_admin", "-d", "restored", "--exit-on-error"], { stdio: ["pipe", "inherit", "inherit"] });
  const finished = new Promise<number | null>((done, fail) => restore.on("error", fail).on("close", done));
  await pipeline(createReadStream(join(work, "data", "db.dump")), restore.stdin);
  if ((await finished) !== 0) throw new Error("pg_restore terminó con error.");
  lap("restaurar");

  const port = docker("port", server, "5432/tcp").split("\n")[0]!.split(":").at(-1);
  const connect = (user: string, pass: string) => postgres(`postgresql://${user}:${pass}@127.0.0.1:${port}/restored`, { max: 1, onnotice: () => {} });
  const sql = connect("supabase_admin", password);
  for (const [table, expected] of Object.entries(manifest.rows)) {
    const [row] = await sql<{ n: number }[]>`select count(*)::int as n from ${sql(table)}`;
    check(row!.n === expected, `${table}: ${row!.n} filas, se esperaban ${expected}`);
  }
  const [money] = await sql<{ cash: string; charges: string }[]>`select
    (select coalesce(sum(amount_minor), 0)::text from app.cash_movements) as cash, (select coalesce(sum(net_minor), 0)::text from app.charges where voided_at is null) as charges`;
  check(money!.cash === manifest.money.cash && money!.charges === manifest.money.charges, "Los totales de caja o de cuotas no coinciden");
  const [open] = await sql<{ n: number }[]>`select count(*)::int as n from pg_class where relnamespace = 'app'::regnamespace and relkind = 'r' and not relrowsecurity`;
  check(open!.n === 0, "Hay tablas sin la protección por club");
  await sql.end();

  // Con el rol de la aplicación: sin sesión no se ve nada y con sesión cada cual ve su club.
  const app = connect("app_server", appPassword);
  const owner = connect("supabase_admin", password);
  check((await app<{ n: number }[]>`select count(*)::int as n from app.people`)[0]!.n === 0, "Sin sesión se ven personas");
  const [member] = await owner<{ user_id: string; tenant_id: string; n: number }[]>`select ra.user_id, ra.tenant_id, (select count(*)::int from app.people p where p.tenant_id = ra.tenant_id) as n
    from app.role_assignments ra join app.roles r on r.id = ra.role_id join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id and tu.status = 'active'
    join app.tenants t on t.id = ra.tenant_id and t.status = 'active' where r.template_key = 'admin' order by 3 desc limit 1`;
  if (member) {
    const seen = await app.begin(async (tx) => {
      await tx`select set_config('app.user_id', ${member.user_id}, true), set_config('app.tenant_id', ${member.tenant_id}, true)`;
      return (await tx<{ n: number }[]>`select count(*)::int as n from app.people`)[0]!.n;
    });
    check(seen === member.n, `Quien administra ve ${seen} personas de ${member.n}`);
  }
  await Promise.all([app.end(), owner.end()]);

  for (const file of manifest.files) {
    const hash = await sha256(join(work, "data", "files", file.bucket, file.name)).catch(() => null);
    check(hash === file.sha256, `Archivo dañado o ausente: ${file.bucket}/${file.name}`);
  }
  check(manifest.missing.length === 0, `${manifest.missing.length} archivos ya faltaban al hacer la copia`);
  lap("comparar");

  const seconds = Math.round(Object.values(times).reduce((a, b) => a + b, 0) * 10) / 10;
  const total = Object.values(manifest.rows).reduce((a, b) => a + b, 0);
  console.log(`Copia del ${manifest.takenAt}: ${total} filas en ${Object.keys(manifest.rows).length} tablas y ${manifest.files.length} archivos.`);
  console.log(`Tiempos: ${Object.entries(times).map(([k, v]) => `${k} ${v} s`).join(", ")}. Total: ${seconds} s.`);
  for (const problem of problems) console.error(`  PROBLEMA: ${problem}`);
  console.log(problems.length === 0 ? "Restauración correcta." : `Restauración con ${problems.length} problemas.`);
  if (problems.length > 0) process.exitCode = 1;
  const main = postgres(url, { max: 1 });
  await main`select app.beat('restore_check', ${problems.length === 0}, ${main.json({ seconds, rows: total, files: manifest.files.length, problems: problems.length })})`;
  await main.end();
} finally {
  spawnSync("docker", ["rm", "-f", "-v", server]);
  await rm(work, { recursive: true, force: true });
}
