# Gestión Clubes

SaaS multiclub para clubes deportivos argentinos. Alcance y prioridades: `docs/BRIEF.md`. Estado real: `docs/STATUS.md`. Entregas: `docs/ROADMAP.md`.

## Comandos
- `pnpm local:setup`: levanta Supabase local (Docker), crea `.env.local` y carga el seed.
- `pnpm dev`: aplicación en http://localhost:3000. Correos locales en http://127.0.0.1:54324.
- `pnpm db:reset`: recrea la base desde las migraciones y vuelve a cargar el seed. Borra los datos locales.
- `pnpm jobs`: envía correos pendientes, vence reservas y prepara recordatorios (`--watch` lo repite). Necesita la aplicación en marcha.
- `pnpm code`: código de segundo factor de las cuentas locales. `pnpm backup` y `pnpm backup:check`: copia cifrada y ensayo de restauración.
- `pnpm sim:pagos`: simulador local de Mercado Pago. Su panel (http://localhost:4010) acredita, devuelve, repite o corta avisos.
- `pnpm demo`: imagen única de la demo publicable, con datos ficticios, en http://localhost:8080 (`demo/Dockerfile`, `scripts/cloud.ts`). No es la forma de publicar el producto.
- `pnpm lint && pnpm typecheck && pnpm test`: controles rápidos.
- `pnpm test:integration`: servicios contra Postgres real. `pnpm build && pnpm test:e2e`: navegador (`PW_CHANNEL=chrome` usa el Chrome instalado).

## Límites de seguridad
- Toda consulta pasa por `withContext` (`src/lib/db.ts`). El usuario sale de la sesión verificada y el club de `requireClub`; nunca de un dato del cliente.
- Tabla nueva: `tenant_id`, `unique (tenant_id, id)`, FKs compuestas, RLS con políticas propias y permisos mínimos por columna para `app_server`.
- Función nueva: `set search_path = ''` y revocar EXECUTE a PUBLIC. `tests/integration/database.test.ts` lo controla.
- El permiso se comprueba en el servicio (`assertCan`) y también en RLS. Ocultar un botón no cuenta.
- La clave secreta de Supabase sólo se usa en `src/modules/identity/admin.ts` y `src/modules/documents/storage.ts`.
- Dinero: `bigint` en centavos, dentro de una transacción, corregido por reversión. Nunca `float`, nunca calculado en el cliente.
- Un pago, una cuota o una imputación no se modifican: se revierten o anulan. El movimiento de caja lo escribe la base.
- `cash_movements` sólo lo escriben disparadores. Un origen nuevo respeta `check_open_period` y se explica en la vista `app.ledger`.
- Organizar una categoría se decide con `app.my_teams()`. Ver su plantel, con `enrollments.read`. No se guardan motivos de salud.
- El estado de un gasto sólo cambia en `app.move_expense`. Disponible y comprometido salen de las vistas `budget_balances` y `expense_balances`, nunca se guardan.
- Lo que use un espacio pasa por `app.occupancies`, que sólo escriben los disparadores. Una reserva sólo cambia por sus funciones (`app.book`, `app.cancel_reservation`…). El candado de pagos (`app.lock_payments`) se toma antes de bloquear una reserva.
- `requireAccount` exige sesión abierta y segundo factor. `requireSession` y `getAccount` no: sólo para las pantallas de seguridad, ingreso e invitación. Un permiso nuevo que toque dinero, accesos o datos personales en cantidad lleva `needs_mfa`.
- Módulos: un permiso nuevo lleva `feature` si su módulo puede faltar en un plan. Se controla con `app.effective_permissions`, nunca con `role_permissions`. Lo que hace una familia sin permiso propio se corta con el disparador `require_feature`.
- Pago en línea: sólo `app.apply_online_order` acredita o revierte, siempre después de consultar la orden al proveedor. Orden de candados: `lock_payments`, `online_payments`, `payment_events`.
- Avisos: `app.notify` en la misma transacción, sin nombres, importes ni documentos. El correo sale sólo por `src/lib/mail.ts`.
- Portería sólo usa las funciones `app.gate_*`; ninguna devuelve importes.
- Permiso por disciplina: en SQL `app.sports_with(permiso)`, en servicio `assertSport`, en pantalla `canSomewhere` y `requireStaffSomewhere`. Un permiso nuevo con ese alcance se agrega a `app.my_scoped_permissions`. `can` sólo vale para permisos de todo el club.
- Dos políticas permisivas sobre la misma operación se suman, también en WITH CHECK: cada una tiene que ser segura sola.
- Un archivo se guarda sólo en el depósito privado y se entrega por `openDocument`, que autoriza y registra.
- Nada de datos personales, tokens ni documentos en logs o auditoría. Seed siempre ficticio.
- Crear recursos pagos, desplegar o usar datos reales requiere autorización de Agustín.

## Convenciones
- Código en inglés; interfaz, mensajes y documentación en español rioplatense.
- `src/modules/<dominio>/`: `schema.ts` (Zod), `service.ts` (reglas y SQL), `actions.ts` (acciones de servidor, sin reglas).
- Una acción auditada nueva suma su texto en `src/modules/tenants/audit-labels.ts`.
- Una migración ya publicada no se edita: se agrega otra.
- Antes de usar una API de Next.js, consultar `node_modules/next/dist/docs/`.

## Terminado significa
Flujo real y persistente, autorizado en servidor y base, auditado, usable a 360 px y con teclado, con pruebas positivas, negativas y de concurrencia si aplica; lint, tipos y build limpios; `docs/STATUS.md` y `docs/DECISIONS.md` al día. Lo que no se probó, se dice.
