/**
 * Demo publicable en un solo contenedor y un solo puerto, con datos ficticios.
 * `--prepare` arma la base al construir la imagen. Sin opciones, arranca todo:
 *   /              página de inicio            /correo     buzón de prueba (sólo lectura)
 *   /simulador     Mercado Pago simulado       /storage    descargas con enlace firmado
 *   lo demás       la aplicación
 * No es una forma de publicar el producto: la base está adentro y se pierde al dormirse.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, createHmac, generateKeyPairSync, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { createServerClient } from "@supabase/ssr";
import postgres from "postgres";
import { accounts, DEMO_PASSWORD, homePage, waitingPage } from "./lib/demo-home";
import { startSimulator } from "./lib/mercadopago-simulator";
import { LOCAL_TOTP_SECRET, totp } from "./lib/totp";

const PORT = Number(process.env.PORT ?? 10_000);
const APP = 3000, SUPABASE = 54_321, SIMULATOR = 4010, AUTH = 9999, MAIL = 8025;
const appUrl = (process.env.RENDER_EXTERNAL_URL ?? process.env.APP_URL ?? `http://localhost:${PORT}`).replace(/\/$/, "");
const DATA = process.env.PGDATA!, FILES = "/tmp/demo-archivos";
const admin = "postgres://postgres@127.0.0.1:5432/postgres";
const local = (port: number) => `http://127.0.0.1:${port}`;

// Claves nuevas en cada arranque: ninguna queda en la imagen ni en el repositorio.
const secret = (bytes = 24) => randomBytes(bytes).toString("hex");
const jwtSecret = secret(), storageKey = secret();
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
function serviceToken() {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "service_role", iss: "demo", iat: now, exp: now + 86_400 * 365 })}`;
  return `${body}.${createHmac("sha256", jwtSecret).update(body).digest("base64url")}`;
}
const SERVICE = serviceToken(), PUBLISHABLE = `sb_publishable_${secret()}`;

function start(name: string, command: string, args: string[], env: Record<string, string> = {}, cwd?: string) {
  const child = spawn(command, args, { env: { PATH: process.env.PATH!, NODE_ENV: "production", ...env }, cwd, stdio: ["ignore", "inherit", "inherit"] });
  child.once("error", (error) => stop(`${name}: ${error.message}`));
  child.once("exit", (code) => stop(`${name} terminó con código ${code}`));
  return child;
}
const children: ReturnType<typeof start>[] = [];
let stopping = false;
/** Si algo se cae, se cierra todo y la plataforma vuelve a levantar el contenedor completo. */
function stop(reason?: string) {
  if (stopping) return;
  stopping = true;
  if (reason) console.error(`[demo] ${reason}`);
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(reason ? 1 : 0), 1500);
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop());

async function until(name: string, check: () => Promise<boolean>, seconds = 240) {
  const began = Date.now();
  while (Date.now() - began < seconds * 1000) {
    if (await check().catch(() => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${name} no respondió`);
}
const answers = (url: string) => () => fetch(url, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok);

async function startDatabase() {
  // Los datos son descartables: sin escritura segura a disco arranca y responde más rápido.
  const options = { listen_addresses: "127.0.0.1", unix_socket_directories: "/tmp", shared_buffers: "32MB", max_connections: "40", fsync: "off", synchronous_commit: "off", full_page_writes: "off", jit: "off", max_wal_size: "128MB", timezone: "UTC" };
  children.push(start("base", "postgres", ["-D", DATA, ...Object.entries(options).flatMap(([k, v]) => ["-c", `${k}=${v}`])]));
  await until("La base", async () => {
    const sql = postgres(admin, { max: 1, connect_timeout: 2, onnotice: () => {} });
    try { await sql`select 1`; return true; } finally { await sql.end(); }
  });
}

function authEnvironment() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const key = { ...privateKey.export({ format: "jwk" }), kid: "demo", use: "sig", alg: "ES256", ext: true, key_ops: ["sign", "verify"] };
  return {
    GOTRUE_API_HOST: "127.0.0.1", GOTRUE_API_PORT: String(AUTH), API_EXTERNAL_URL: `${local(SUPABASE)}/auth/v1`, GOTRUE_SITE_URL: appUrl,
    GOTRUE_DB_DRIVER: "postgres", GOTRUE_DB_DATABASE_URL: "postgres://supabase_auth_admin@127.0.0.1:5432/postgres", GOTRUE_DB_MIGRATIONS_PATH: "/usr/local/etc/auth/migrations", GOTRUE_DB_MAX_POOL_SIZE: "5",
    GOTRUE_JWT_SECRET: jwtSecret, GOTRUE_JWT_KEYS: JSON.stringify([key]), GOTRUE_JWT_VALID_METHODS: "HS256,ES256", GOTRUE_JWT_EXP: "3600", GOTRUE_JWT_AUD: "authenticated",
    GOTRUE_JWT_ADMIN_ROLES: "service_role", GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated", GOTRUE_JWT_ISSUER: `${local(SUPABASE)}/auth/v1`,
    GOTRUE_DISABLE_SIGNUP: "true", GOTRUE_EXTERNAL_EMAIL_ENABLED: "true", GOTRUE_EXTERNAL_PHONE_ENABLED: "false", GOTRUE_PASSWORD_MIN_LENGTH: "10", GOTRUE_MAILER_AUTOCONFIRM: "true",
    GOTRUE_MFA_TOTP_ENROLL_ENABLED: "true", GOTRUE_MFA_TOTP_VERIFY_ENABLED: "true", GOTRUE_RATE_LIMIT_VERIFY: "500", GOTRUE_RATE_LIMIT_TOKEN_REFRESH: "1000", GOTRUE_LOG_LEVEL: "warn",
    GOTRUE_SMTP_HOST: "127.0.0.1", GOTRUE_SMTP_PORT: "1025", GOTRUE_SMTP_ADMIN_EMAIL: "demo@plataforma.test", GOTRUE_SMTP_MAX_FREQUENCY: "1s",
    GOTRUE_MAILER_SUBJECTS_RECOVERY: "Restablecé tu contraseña", GOTRUE_MAILER_TEMPLATES_RECOVERY: `${local(SUPABASE)}/recovery.html`,
  };
}
async function startAuth() {
  children.push(start("cuentas", "auth", [], authEnvironment()));
  await until("El servicio de cuentas", answers(`${local(AUTH)}/health`));
}

// ───────── Lo que la aplicación usa de Supabase, en una dirección interna

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const fileFor = (path: string) => `${FILES}/${createHash("sha256").update(path).digest("hex")}`;
const sign = (path: string, expires: string) => createHmac("sha256", storageKey).update(`${path}\n${expires}`).digest("hex");
const send = (response: ServerResponse, status: number, body: unknown) => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

function forward(request: IncomingMessage, response: ServerResponse, port: number, path = request.url!) {
  const upstream = httpRequest({ host: "127.0.0.1", port, path, method: request.method, headers: request.headers }, (answer) => {
    response.writeHead(answer.statusCode!, answer.headers);
    answer.pipe(response);
  });
  upstream.once("error", () => { if (response.headersSent) response.destroy(); else response.writeHead(502).end(); });
  response.once("close", () => upstream.destroy());
  request.pipe(upstream);
}

/** Descarga con enlace firmado y con vencimiento; siempre como adjunto. */
async function download(url: URL, response: ServerResponse) {
  const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/sign/".length));
  const [expires = "", mark = ""] = (url.searchParams.get("token") ?? "").split(".");
  if (!same(mark, sign(path, expires)) || Number(expires) < Date.now()) return send(response, 400, { error: "InvalidJWT", message: "El enlace venció" });
  const file = await readFile(fileFor(path)).catch(() => null);
  if (!file) return send(response, 404, { error: "not_found", message: "No está" });
  const { type } = JSON.parse(await readFile(`${fileFor(path)}.json`, "utf8")) as { type: string };
  response.writeHead(200, { "content-type": type, "x-content-type-options": "nosniff", "cache-control": "no-store", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(url.searchParams.get("download") || "archivo")}` }).end(file);
}

async function internal(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url!, local(SUPABASE));
  if (url.pathname === "/recovery.html") return void response.writeHead(200, { "content-type": "text/html" }).end(readFileSync("supabase/templates/recovery.html"));
  if (url.pathname.startsWith("/auth/v1/")) {
    // Una clave publicable no es un JWT: Supabase la separa del pedido antes de pasarlo.
    if (request.headers.authorization === `Bearer ${PUBLISHABLE}`) delete request.headers.authorization;
    return forward(request, response, AUTH, request.url!.slice("/auth/v1".length));
  }
  if (!same(request.headers.authorization ?? "", `Bearer ${SERVICE}`)) return send(response, 401, { error: "unauthorized", message: "unauthorized" });
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const body = Buffer.concat(chunks);
  const path = decodeURIComponent(url.pathname.replace("/storage/v1/object/", ""));
  if (request.method === "POST" && path.startsWith("sign/")) {
    const expires = String(Date.now() + (JSON.parse(body.toString()) as { expiresIn: number }).expiresIn * 1000), target = path.slice(5);
    return send(response, 200, { signedURL: `/object/sign/${target.split("/").map(encodeURIComponent).join("/")}?token=${expires}.${sign(target, expires)}` });
  }
  if (request.method === "POST") {
    if (existsSync(fileFor(path))) return send(response, 409, { error: "Duplicate", message: "Ya existe", statusCode: "409" });
    await writeFile(fileFor(path), body);
    await writeFile(`${fileFor(path)}.json`, JSON.stringify({ type: request.headers["content-type"] ?? "application/octet-stream" }));
    return send(response, 200, { Id: path, Key: path });
  }
  if (request.method === "DELETE") {
    for (const name of (JSON.parse(body.toString()) as { prefixes: string[] }).prefixes) for (const end of ["", ".json"]) await rm(fileFor(`${path}/${name}`) + end, { force: true });
    return send(response, 200, []);
  }
  return send(response, 404, { error: "not_found", message: "not_found" });
}

const listen = (port: number, host: string, handle: (request: IncomingMessage, response: ServerResponse) => Promise<unknown>) => new Promise<void>((resolve, reject) => {
  const server = createServer((request, response) => {
    handle(request, response).catch((error) => { console.error("[demo]", error); if (response.headersSent) response.destroy(); else response.writeHead(500).end(); });
  });
  server.once("error", reject);
  server.listen(port, host, resolve);
});

// ───────── Preparación, al construir la imagen

async function prepare() {
  execFileSync("initdb", ["-D", DATA, "-U", "postgres", "--auth=trust", "--encoding=UTF8", "--locale=en_US.utf8"], { stdio: "inherit" });
  await startDatabase();
  const sql = postgres(admin, { max: 1, onnotice: () => {} });
  // Lo que un proyecto de Supabase ya trae y las migraciones dan por hecho.
  await sql.unsafe(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role supabase_auth_admin login superuser; alter role supabase_auth_admin set search_path = auth;
    create schema auth authorization supabase_auth_admin; create schema extensions; grant usage on schema extensions to public;
    create extension pgcrypto schema extensions; alter database postgres set search_path = "$user", public, extensions;
    create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  await sql.end();
  await listen(SUPABASE, "127.0.0.1", internal);
  execFileSync("auth", ["migrate"], { env: { PATH: process.env.PATH!, NODE_ENV: "production", ...authEnvironment() }, stdio: "inherit" });
  await startAuth();
  const migrate = postgres(admin, { max: 1, onnotice: () => {} });
  for (const file of readdirSync("supabase/migrations").sort()) await migrate.begin((tx) => tx.unsafe(readFileSync(`supabase/migrations/${file}`, "utf8")));
  await migrate`alter role app_server login`;
  writeFileSync(".env.local", `ADMIN_DATABASE_URL=${admin}\nSUPABASE_URL=${local(SUPABASE)}\nSUPABASE_SECRET_KEY=${SERVICE}\n`);
  const seed = spawn("node", ["seed.mjs"], { stdio: "inherit" });
  const code = await new Promise((resolve) => seed.once("exit", resolve));
  await rm(".env.local");
  if (code !== 0) throw new Error("No se pudieron cargar los datos ficticios");
  await migrate`vacuum analyze`;
  await migrate.end();
  stopping = true;
  for (const child of children.slice(1)) child.kill("SIGTERM");
  execFileSync("pg_ctl", ["-D", DATA, "-m", "fast", "-w", "stop"], { stdio: "inherit" });
  process.exit(0);
}

// ───────── Demo en marcha

let ready = false, failed = false;

/** Entra con una cuenta ficticia, segundo factor incluido, y deja la misma sesión que el formulario. */
async function enter(index: number, response: ServerResponse) {
  const account = accounts[index];
  if (!account) return void response.writeHead(404).end();
  const cookies = new Map<string, string>();
  const secure = appUrl.startsWith("https:");
  const { auth } = createServerClient(local(SUPABASE), PUBLISHABLE, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure, path: "/" },
    cookies: { getAll: () => [...cookies].map(([name, value]) => ({ name, value })), setAll: (items) => { for (const { name, value } of items) if (value) cookies.set(name, value); else cookies.delete(name); } },
  });
  const { data, error } = await auth.signInWithPassword({ email: account.email, password: DEMO_PASSWORD });
  // Alguien pudo cambiar la contraseña de la cuenta: queda el ingreso a mano.
  if (error) return void response.writeHead(303, { location: "/login" }).end();
  const factor = data.user.factors?.find((f) => f.status === "verified");
  if (factor) await auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(LOCAL_TOTP_SECRET) });
  await new Promise((resolve) => setTimeout(resolve, 0));
  response.writeHead(303, { location: account.path, "set-cookie": [...cookies].map(([name, value]) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=34560000${secure ? "; Secure" : ""}`) }).end();
}

async function open(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url!, "http://demo");
  const page = (html: string, status = 200) => void response.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "x-robots-tag": "noindex" }).end(html);
  if (!ready) return url.pathname === "/api/health" ? send(response, 503, { status: "starting" }) : page(waitingPage(failed), 503);
  if (url.pathname === "/") return page(homePage());
  const entry = /^\/demo\/entrar\/(\d)$/.exec(url.pathname);
  if (entry) return request.method === "POST" ? enter(Number(entry[1]), response) : void response.writeHead(303, { location: "/" }).end();
  if (request.method === "GET" && url.pathname.startsWith("/storage/v1/object/sign/")) return download(url, response);
  // Los procesos de fondo se disparan desde acá adentro.
  if (url.pathname === "/api/jobs") return void response.writeHead(404).end();
  if (url.pathname === "/simulador" || url.pathname.startsWith("/simulador/")) return forward(request, response, SIMULATOR, request.url!.slice("/simulador".length) || "/");
  if (url.pathname === "/correo" || url.pathname.startsWith("/correo/")) return request.method === "GET" ? forward(request, response, MAIL) : void response.writeHead(405).end();
  return forward(request, response, APP);
}

async function serve() {
  mkdirSync(FILES, { recursive: true });
  await listen(PORT, "0.0.0.0", open);
  const began = Date.now();
  await listen(SUPABASE, "127.0.0.1", internal);
  const jobs = secret(), payments = { client: secret(), webhook: secret() };
  const { url } = await startSimulator({ port: SIMULATOR, publicUrl: `${appUrl}/simulador`, webhookUrl: `${local(APP)}/api/webhooks/mercadopago`, clientId: "simulador", clientSecret: payments.client, webhookSecret: payments.webhook });
  await startDatabase();
  children.push(start("correo", "mailpit", ["--listen", `127.0.0.1:${MAIL}`, "--smtp", "127.0.0.1:1025", "--webroot", "/correo", "--max", "200", "--disable-version-check", "--quiet"]));
  await startAuth();
  children.push(start("aplicación", "node", ["--max-old-space-size=192", "server.js"], {
    HOSTNAME: "127.0.0.1", PORT: String(APP), APP_URL: appUrl, DATABASE_URL: "postgres://app_server@127.0.0.1:5432/postgres",
    SUPABASE_URL: local(SUPABASE), SUPABASE_PUBLIC_URL: appUrl, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE, SUPABASE_SECRET_KEY: SERVICE,
    MAIL_ADAPTER: "mailpit", MAIL_URL: `${local(MAIL)}/correo`, JOBS_SECRET: jobs,
    PAYMENTS_ADAPTER: "simulated", PAYMENTS_URL: local(SIMULATOR), PAYMENTS_PUBLIC_URL: url, PAYMENTS_CLIENT_ID: "simulador", PAYMENTS_CLIENT_SECRET: payments.client, PAYMENTS_WEBHOOK_SECRET: payments.webhook, PAYMENTS_TOKEN_KEY: secret(32),
  }, "app"));
  await until("La aplicación", answers(`${local(APP)}/api/health`));
  ready = true;
  console.log(`[demo] Lista en ${Math.round((Date.now() - began) / 1000)} s: ${appUrl}`);
  setInterval(() => {
    fetch(`${local(APP)}/api/jobs`, { method: "POST", headers: { authorization: `Bearer ${jobs}` } }).catch(() => console.error("[demo] Falló un proceso de fondo"));
  }, 60_000);
}

if (process.argv.includes("--prepare")) prepare().catch((error) => { console.error(error); process.exit(1); });
else serve().catch((error) => { failed = true; stop(error instanceof Error ? error.message : String(error)); });
