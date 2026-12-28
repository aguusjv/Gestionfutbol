/** Página de inicio de la demo publicada: entrar con un toque a cada cuenta ficticia. */
import { LOCAL_TOTP_SECRET, totp } from "./totp";

export const DEMO_PASSWORD = "clubes-local-2026";
type Account = { email: string; title: string; what: string; path: string };
export const accounts: Account[] = [
  { email: "acosta@familias.test", title: "Una familia", what: "Ver la deuda, pagarla y mostrar el carnet", path: "/portal/horizonte" },
  { email: "admin@horizonte.test", title: "Administración", what: "Todo el club: personas, cuotas, reservas y permisos", path: "/app/horizonte/dashboard" },
  { email: "tesoreria@horizonte.test", title: "Tesorería", what: "Cobros, cajas y gastos", path: "/app/horizonte/dashboard" },
  { email: "secretaria@horizonte.test", title: "Secretaría", what: "Padrón, reservas y comunicados", path: "/app/horizonte/dashboard" },
  { email: "directiva@horizonte.test", title: "Comisión directiva", what: "Presupuestos y aprobaciones", path: "/app/horizonte/dashboard" },
  { email: "entrenador@horizonte.test", title: "Entrenador", what: "Agenda y asistencia de la Sub-13", path: "/app/horizonte/dashboard" },
  { email: "porteria@horizonte.test", title: "Portería", what: "Control de ingreso", path: "/app/horizonte/gate" },
  { email: "admin@parque.test", title: "Otro club", what: "Administración del Club del Parque", path: "/app/parque/dashboard" },
  { email: "operador@plataforma.test", title: "Dueño de la plataforma", what: "Clubes, planes y estado del sistema", path: "/platform" },
];

const layout = (body: string, script: string) => `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Demo de Gestión Clubes</title><style>
  *{box-sizing:border-box}body{font:16px/1.5 system-ui,sans-serif;margin:0;color:#16201c;background:#f3f5f4}header{background:#1f5c46;color:#fff;padding:2rem 1rem}header>*,main{max-width:60rem;margin:0 auto}
  h1{font-size:clamp(1.8rem,6vw,2.6rem);line-height:1.1;margin:0 auto .5rem}main{padding:1.25rem 1rem 3rem}h2{margin:2.5rem 0 .5rem;font-size:1.3rem}
  .cards{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))}form{margin:0}
  form button{display:block;width:100%;height:100%;text-align:left;font:inherit;padding:1rem;border:1px solid #7d8a84;border-radius:6px;background:#fff;color:inherit;cursor:pointer}form button:hover{border-color:#1f5c46}
  form strong{display:block;font-size:1.1rem;color:#1f5c46}:focus-visible{outline:3px solid #b07a00;outline-offset:2px}a{color:#1f5c46}li{margin:.4rem 0;overflow-wrap:anywhere}
</style></head><body>${body}<script>${script}</script></body></html>`;

export const waitingPage = (failed: boolean) => layout(
  failed ? `<header><h1>La demo no pudo arrancar</h1><p>Volvé a abrir el enlace en unos minutos. Si sigue igual, avisale a Claude.</p></header>`
    : `<header><h1>Estamos abriendo la demo</h1><p>Estaba dormida porque nadie la usaba. Tarda un par de minutos y esta página avanza sola.</p></header>`,
  "setTimeout(()=>location.reload(),4000)");

export const homePage = () => layout(`<header><h1>Probá la plataforma de clubes</h1><p>Tocá con quién querés entrar. Podés cargar, pagar y cambiar lo que quieras: todo es ficticio.</p></header><main>
  <div class="cards">${accounts.map((a, i) => `<form method="post" action="/demo/entrar/${i}"><button><strong>${a.title}</strong>${a.what}</button></form>`).join("")}</div>
  <h2>Un recorrido de tres pasos</h2><ol>
  <li>Entrá como <strong>Administración</strong>. En Cuotas y pagos, elegí Generar cuotas y generalas.</li>
  <li>En Cuotas y pagos, abrí Pago en línea y conectá Mercado Pago. Es un simulador: no se mueve dinero.</li>
  <li>Volvé a esta página, entrá como <strong>Una familia</strong> y pagá la deuda.</li></ol>
  <h2>Para tener en cuenta</h2><ul>
  <li>No cargues datos reales: cualquiera que tenga este enlace puede entrar.</li>
  <li>Cuando nadie la usa por un rato, la demo se duerme y vuelve a empezar con los datos originales.</li>
  <li>Los correos no salen: quedan en el <a href="/correo/">buzón de prueba</a>.</li>
  <li>En el <a href="/simulador/">simulador de pagos</a> se puede devolver o repetir un pago.</li>
  <li>Para entrar a mano: contraseña <strong>${DEMO_PASSWORD}</strong> y, si pide un código, <strong>${totp(LOCAL_TOTP_SECRET)}</strong>. Cambia cada 30 segundos: recargá esta página para ver el actual.</li></ul></main>`, "");
