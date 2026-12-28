/**
 * Copia cifrada de la base y de los archivos subidos. Uso: pnpm backup
 * Guarda un solo archivo en BACKUP_DIR (por defecto backups/, fuera de Git) y borra las copias vencidas.
 */
import { execFileSync, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { backupKey, backupName, encryptFile, expiredBackups, sha256 } from "./lib/archive";
import { databaseContainer, localAdminUrl } from "./lib/local";

const url = localAdminUrl();
const key = backupKey(process.env.BACKUP_KEY);
const folder = resolve(process.env.BACKUP_DIR || "backups");
const { name: container } = databaseContainer();
const started = performance.now();
const sql = postgres(url, { max: 1, onnotice: () => {} });
const beat = (ok: boolean, detail: Record<string, number>) => sql`select app.beat('backup', ${ok}, ${sql.json(detail)})`;
const work = await mkdtemp(join(tmpdir(), "clubes-backup-"));

try {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await mkdir(join(work, "data"));
  // La foto exportada hace que la copia y los totales de control sean del mismo instante.
  const manifest = await sql.begin("isolation level repeatable read read only", async (tx) => {
    const [snapshot] = await tx<{ id: string }[]>`select pg_export_snapshot() as id`;
    const dump = spawn("docker", ["exec", container, "pg_dump", "-U", "supabase_admin", "-d", "postgres", "-Fc", `--snapshot=${snapshot!.id}`], { stdio: ["ignore", "pipe", "inherit"] });
    const finished = new Promise<number | null>((done, fail) => dump.on("error", fail).on("close", done));
    await pipeline(dump.stdout, createWriteStream(join(work, "data", "db.dump"), { mode: 0o600 }));
    if ((await finished) !== 0) throw new Error("pg_dump terminó con error.");

    // Los roles son del servidor, no de la base: sin ellos no se puede restaurar en otro. Van sin contraseñas.
    await writeFile(join(work, "data", "roles.sql"), execFileSync("docker", ["exec", container, "pg_dumpall", "-U", "supabase_admin", "--roles-only", "--no-role-passwords"]), { mode: 0o600 });

    const tables = await tx<{ name: string }[]>`select schemaname || '.' || tablename as name from pg_tables
      where schemaname = 'app' or (schemaname, tablename) in (('auth', 'users'), ('auth', 'identities'), ('auth', 'mfa_factors'), ('storage', 'objects')) order by 1`;
    const rows: Record<string, number> = {};
    for (const { name } of tables) rows[name] = (await tx<{ n: number }[]>`select count(*)::int as n from ${tx(name)}`)[0]!.n;
    const [money] = await tx<{ cash: string; charges: string }[]>`select
      (select coalesce(sum(amount_minor), 0)::text from app.cash_movements) as cash, (select coalesce(sum(net_minor), 0)::text from app.charges where voided_at is null) as charges`;
    const objects = await tx<{ bucket_id: string; name: string }[]>`select bucket_id, name from storage.objects order by 1, 2`;
    return { version: 1, takenAt: new Date().toISOString(), rows, money: money!, objects };
  });

  const storage = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }).storage;
  const files: { bucket: string; name: string; sha256: string }[] = [];
  const missing: string[] = [];
  const queue = [...manifest.objects];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let object = queue.shift(); object; object = queue.shift()) {
      const { data } = await storage.from(object.bucket_id).download(object.name);
      if (!data) { missing.push(`${object.bucket_id}/${object.name}`); continue; }
      const path = join(work, "data", "files", object.bucket_id, object.name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, Buffer.from(await data.arrayBuffer()), { mode: 0o600 });
      files.push({ bucket: object.bucket_id, name: object.name, sha256: await sha256(path) });
    }
  }));
  const { version, takenAt, rows, money } = manifest;
  await writeFile(join(work, "data", "manifest.json"), JSON.stringify({ version, takenAt, rows, money, files, missing }), { mode: 0o600 });
  execFileSync("tar", ["-cf", join(work, "backup.tar"), "-C", join(work, "data"), "."]);

  // Se cifra con otro nombre: un corte a mitad de camino nunca deja algo que parezca una copia válida.
  const target = join(folder, backupName(new Date(takenAt)));
  await encryptFile(join(work, "backup.tar"), `${target}.partial`, key);
  await rename(`${target}.partial`, target);

  const expired = expiredBackups(await readdir(folder), new Date());
  for (const name of expired) await rm(join(folder, name));
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  const { size } = await stat(target);
  await beat(missing.length === 0, { bytes: size, files: files.length, missing: missing.length, seconds });
  console.log(`Copia lista en ${seconds} s: ${target} (${(size / 1024 / 1024).toFixed(1)} MB, ${files.length} archivos). Copias vencidas borradas: ${expired.length}.`);
  if (missing.length > 0) {
    console.error(`ATENCIÓN: ${missing.length} archivos figuran en la base y no se pudieron leer.`);
    process.exitCode = 1;
  }
} catch (error) {
  await beat(false, {}).catch(() => {});
  throw error;
} finally {
  await rm(work, { recursive: true, force: true });
  await sql.end();
}
