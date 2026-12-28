/**
 * Demo completa en un solo comando, con datos ficticios: base, aplicación, simulador de pagos y avisos.
 * Abre una página de inicio en el puerto 8080 con las cuentas y el código de ingreso.
 * No escribe en la terminal mientras corre: en Codespaces eso contaría como actividad y gastaría horas gratuitas.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { LOCAL_TOTP_SECRET, totp } from "./lib/totp";

const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: domain = "app.github.dev" } = process.env;
const template = process.env.DEMO_URL ?? (CODESPACE_NAME ? `https://${CODESPACE_NAME}-{port}.${domain}` : undefined);
const address = (port: number) => template?.replace("{port}", String(port)) ?? `http://localhost:${port}`;
const PORT = 8080, LOG = "/tmp/demo-servicios.log";

if (process.argv.includes("--link")) {
  console.log(`\nAbrí este enlace para entrar a la demo:\n\n  ${address(PORT)}\n\nLa primera vez tarda varios minutos en estar lista. La página muestra cómo va.\n`);
  process.exit(0);
}

const steps = ["Levantar la base de datos", "Cargar los datos ficticios", "Preparar la plataforma", "Abrir la plataforma"];
let current = 0, failed: string | null = null;
const children: ChildProcess[] = [];
const environment = { ...process.env, ...(template && { DEMO_URL: template }) };

const accounts: [string, [string, string, string][]][] = [
  ["Club Horizonte", [
    ["admin@horizonte.test", "Administración completa", "code"], ["tesoreria@horizonte.test", "Cuotas, cobros y cajas", "code"], ["secretaria@horizonte.test", "Padrón, reservas y comunicados", "code"],
    ["directiva@horizonte.test", "Presupuestos y aprobaciones", "code"], ["entrenador@horizonte.test", "Agenda y asistencia de la Sub-13", ""], ["porteria@horizonte.test", "Control de ingreso", ""],
    ["acosta@familias.test", "Portal de una familia", ""],
  ]],
  ["Club del Parque", [["admin@parque.test", "Administración completa", "code"], ["rios@familias.test", "Portal de una familia", ""]]],
  ["Plataforma", [["operador@plataforma.test", "Clubes, planes y estado del sistema", "code"]]],
];

function page() {
  const ready = current === steps.length;
  const progress = `<ol>${steps.map((s, i) => `<li>${s}: <strong>${i < current ? "listo" : i === current ? (failed ? "falló" : "en curso…") : "pendiente"}</strong></li>`).join("")}</ol>`;
  const body = ready ? `
    <p><a class="main" href="${address(3000)}" target="_blank" rel="noopener">Abrir la plataforma</a></p>
    <h2>Código de ingreso</h2><p class="code">${totp(LOCAL_TOTP_SECRET)}</p><p>Lo piden las cuentas marcadas. Cambia cada 30 segundos y esta página lo actualiza sola.</p>
    <h2>Cuentas</h2><p>Todas usan la contraseña <strong>clubes-local-2026</strong></p>
    ${accounts.map(([club, rows]) => `<h3>${club}</h3><ul>${rows.map(([email, what, code]) => `<li><strong>${email}</strong><br>${what}${code && " · pide código"}</li>`).join("")}</ul>`).join("")}
    <h2>Un recorrido para empezar</h2><ol>
    <li>Entrá con <strong>admin@horizonte.test</strong>. En Cuotas y pagos › Generar cuotas, elegí el mes y generalas.</li>
    <li>En Cuotas y pagos › Pago en línea, conectá Mercado Pago. Es un simulador: no se mueve dinero.</li>
    <li>Cerrá sesión, entrá con <strong>acosta@familias.test</strong> y pagá desde Cuotas y pagos.</li></ol>
    <h2>Además</h2><ul><li><a href="${address(54324)}" target="_blank" rel="noopener">Correos de prueba</a>: lo que enviaría la plataforma</li>
    <li><a href="${address(4010)}" target="_blank" rel="noopener">Simulador de Mercado Pago</a>: acreditar, devolver o repetir un pago</li></ul>`
    : `<p>${failed ? "Algo falló al preparar la demo." : "Preparando la demo. La primera vez tarda varios minutos. No cierres la pestaña de Codespaces."}</p>${progress}${failed ? `<p>Mandale este texto a Claude:</p><pre>${failed.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</pre>` : ""}`;
  const wait = ready ? 30_000 - (Date.now() % 30_000) + 500 : 5_000;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Demo de Gestión Clubes</title><style>
  body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:0 auto;padding:1rem;color:#1b1b1b;background:#fff}h1{font-size:1.7rem}h2{margin-top:2rem;font-size:1.25rem}
  .main{display:inline-block;padding:.8rem 1.2rem;border-radius:6px;background:#1d4e6b;color:#fff;font-weight:700;text-decoration:none}.code{font:700 2.6rem/1 ui-monospace,monospace;letter-spacing:.1em;margin:.5rem 0}
  ol{padding-left:1.3rem}ul{padding:0;list-style:none}ul li{border-top:1px solid #ccc;padding:.6rem 0;overflow-wrap:anywhere}pre{overflow:auto;background:#f3f3f3;padding:1rem;font-size:.8rem}
  </style></head><body><h1>Demo de Gestión Clubes</h1><p>Todos los clubes, personas y pagos son ficticios. No cargues datos reales.</p>${body}
  ${failed ? "" : `<script>setTimeout(()=>location.reload(),${wait})</script>`}</body></html>`;
}

const server = createServer((_, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" }).end(page());
});
server.once("error", () => { console.log(`La demo ya está en marcha: ${address(PORT)}`); process.exit(0); });
server.listen(PORT, "127.0.0.1", () => void prepare());

const run = (command: string, ...args: string[]) => new Promise<void>((resolve, reject) => {
  const child = spawn(command, args, { env: environment });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output = (output + chunk).slice(-3000); });
  child.once("error", reject);
  child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(`${args.join(" ")}\n${output}`))));
});
const service = (args: string[], log: number | "ignore" = openSync(LOG, "a")) => {
  children.push(spawn("pnpm", args, { env: environment, stdio: ["ignore", log, log], detached: true }));
};
async function until(url: string) {
  for (let i = 0; i < 60; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`No respondió ${url}\n${readFileSync(LOG, "utf8").slice(-3000)}`);
}

async function prepare() {
  console.log(`Demo: ${address(PORT)}`);
  try {
    // Docker puede tardar en arrancar después del entorno.
    for (let i = 0; i < 60 && spawnSync("docker", ["info"]).status !== 0; i++) await new Promise((resolve) => setTimeout(resolve, 1000));
    await run("pnpm", "supabase", "start");
    current = 1;
    await run("pnpm", "env:local");
    await run("pnpm", "db:seed");
    current = 2;
    // La dirección pública queda adentro de la compilación: si cambia, se vuelve a armar.
    const built = ".next/demo-url";
    if (!existsSync(built) || readFileSync(built, "utf8") !== address(3000)) {
      await run("pnpm", "build");
      writeFileSync(built, address(3000));
    }
    current = 3;
    service(["start"]);
    service(["sim:pagos"]);
    await Promise.all([until("http://localhost:3000/api/health"), until("http://localhost:4010/health")]);
    // Escribe una línea cada 30 segundos: no se guarda, por lo mismo.
    service(["jobs", "--watch"], "ignore");
    current = 4;
    console.log("Lista.");
  } catch (error) {
    failed = error instanceof Error ? error.message : String(error);
    console.error(failed);
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    for (const { pid } of children) if (pid) { try { process.kill(-pid); } catch { /* ya terminó */ } }
    process.exit(0);
  });
}
