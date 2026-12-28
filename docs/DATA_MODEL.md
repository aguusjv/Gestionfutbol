# Modelo de datos

La definición exacta de lo construido está en `supabase/migrations`. Abajo, el DDL propuesto para lo que sigue.

**Reglas.** UUID, instantes en UTC, fechas de calendario como `date`. Toda tabla de negocio lleva `tenant_id` y FKs `(tenant_id, …)`. Dinero en `bigint` de centavos. Lo financiero no se borra: se revierte.

## Construido (E1)
```mermaid
erDiagram
  tenants ||--o{ branches : tiene
  tenants ||--o{ sports : ofrece
  tenants ||--o{ tenant_users : habilita
  users ||--o{ tenant_users : integra
  tenants ||--o{ roles : define
  roles ||--o{ role_permissions : otorga
  permissions ||--o{ role_permissions : ""
  tenant_users ||--o{ role_assignments : recibe
  roles ||--o{ role_assignments : ""
  sports |o--o{ role_assignments : acota
  tenants ||--o{ people : registra
  people ||--o| person_user_links : "ingresa como"
  tenant_users ||--o| person_user_links : ""
  people ||--o{ guardianships : "tutor / a cargo"
  tenants ||--o{ invitations : emite
  tenants ||--o{ audit_events : audita
```
Globales y protegidas: `users`, `platform_admins`, `permissions`, `role_templates`, `role_template_permissions`, `rate_limits`.

## Construido (E2)
```mermaid
erDiagram
  people ||--o{ memberships : "es socia"
  families ||--o{ family_members : agrupa
  people ||--o{ family_members : ""
  sports ||--o{ categories : divide
  seasons ||--o{ categories : ""
  categories ||--o{ enrollments : inscribe
  people ||--o{ enrollments : ""
  membership_types ||--o{ memberships : clasifica
  people ||--o{ status_history : "cambia de estado"
  document_types ||--o{ person_documents : clasifica
  people ||--o{ person_documents : presenta
  import_batches ||--o{ import_rows : contiene
```
- El cupo se controla en el disparador `check_enrollment`, que bloquea la categoría antes de contar.
- `status_history` la escribe la base en cada cambio y no admite modificaciones.
- Un número de socio queda atado a una persona por una restricción de exclusión.

## Construido (E3)
```mermaid
erDiagram
  fees ||--o{ fee_versions : versiona
  billing_runs ||--o{ charges : genera
  people ||--o{ charges : debe
  people ||--o{ benefits : "tiene beca"
  charges ||--o{ payment_allocations : ""
  payments ||--o{ payment_allocations : imputa
  payments ||--o{ cash_movements : "ingresa y revierte"
  cash_accounts ||--o{ cash_movements : ""
  payment_notices |o--o| payments : confirma
  people ||--o{ credentials : porta
  people ||--o{ access_events : pasa
  people ||--o{ access_exceptions : ""
```
- El saldo se calcula en la vista `charge_balances`, no se guarda. "Vencido" depende de la fecha y tampoco se guarda.
- `charges.rule` guarda la tarifa y el descuento aplicados.
- `billing_settings`, `access_policies` y `receipt_counters` tienen una fila por club.
- El recibo es el pago numerado; no hay tabla aparte.

## Construido (E4)
```mermaid
erDiagram
  financial_categories ||--o{ cash_entries : clasifica
  cash_accounts ||--o{ cash_entries : ""
  cash_accounts ||--o{ cash_transfers : "sale / entra"
  cash_accounts ||--o{ cash_closings : cierra
  cash_entries ||--o{ cash_movements : ""
  cash_transfers ||--o{ cash_movements : ""
  cash_closings ||--o{ cash_movements : ajusta
  cash_entries ||--o| payments : "se identifica con"
  bank_statements ||--o{ bank_lines : contiene
  bank_lines |o--o| cash_movements : concilia
```
- Cada movimiento tiene un solo origen: pago, registro, transferencia o cierre.
- `ledger` es la vista que explica cada movimiento. Informes, pantalla y CSV salen de ahí.
- `check_open_period` rechaza movimientos con fecha cerrada y espera al cierre que esté en curso.

## Presupuestos y gastos (E5)
```mermaid
erDiagram
  sports |o--o{ budgets : "de una disciplina o de todo el club"
  budgets ||--o{ budget_adjustments : ajusta
  budgets ||--o{ expense_requests : recibe
  club_events |o--o{ expense_requests : agrupa
  club_events |o--o{ charges : aportes
  expense_requests ||--o{ expense_approvals : "una por persona y vuelta"
  expense_requests ||--o{ expense_events : recorrido
  expense_requests ||--o{ expense_documents : "cotizaciones y comprobantes"
  expense_requests ||--o{ cash_entries : "se paga con"
```
- `move_expense` es el único camino para cambiar el estado: borrador, enviado, observado, rechazado, aprobado, en rendición, rendido o cancelado.
- Disponible = autorizado + ajustes - aprobado sin liberar. Comprometido = aprobado - liberado - pagado. Los dan `budget_balances` y `expense_balances`.
- Pagar es un egreso común de `cash_entries` atado al gasto. Rendir no genera movimientos.

## Deportes (E6)
```mermaid
erDiagram
  categories ||--o{ category_coaches : "a cargo de"
  enrollments ||--o| player_profiles : "ficha deportiva"
  categories ||--o{ activities : "entrenamiento o partido"
  activities ||--o{ attendance : asistencia
  activities ||--o{ match_players : "convocados y datos del partido"
```
- `my_teams()` devuelve las categorías que la cuenta puede organizar. La usan todas las políticas de escritura.
- Una categoría no tiene dos actividades vigentes a la misma hora (`activities_slot_key`).
- La hora se guarda como instante y se escribe en hora argentina.

## Espacios y reservas (E7)
```mermaid
erDiagram
  branches ||--o{ resources : tiene
  resources ||--o{ resource_hours : "horario de alquiler"
  resources ||--o{ occupancies : "ocupado por"
  activities |o--o| occupancies : ocupa
  reservations |o--o| occupancies : ocupa
  resource_blocks |o--o| occupancies : ocupa
  people ||--o{ reservations : "a nombre de"
  reservations |o--o| charges : "genera"
```
- `occupancies` la escriben sólo los disparadores. La restricción `occupancies_no_overlap` rechaza dos intervalos `[inicio, fin)` del mismo espacio.
- Estados de una reserva: pendiente, confirmada, cancelada, vencida o ausente. "Completada" se calcula.
- La seña es un mínimo sobre el cargo: al cubrirla, un disparador confirma la reserva.
- `busy_slots()` da intervalos sin nombres; `calendar()` arma la agenda según los permisos de quien mira.

## Avisos (E7)
```mermaid
erDiagram
  announcements ||--o{ notifications : "llega como"
  users ||--o{ notifications : recibe
  notifications ||--o| deliveries : "correo en cola"
  tenant_users ||--o{ notification_preferences : elige
```
- `notifications` es única por cuenta y hecho (`dedupe`). `deliveries` se toma con `for update skip locked` y vence a los 5 minutos si el proceso se cae.

## Seguridad y operación (E8)
| Tabla | Uso |
|---|---|
| `permissions.needs_mfa` | Permisos que obligan al segundo factor |
| `mfa_recovery_codes` | Hash de los códigos de respaldo; se borran al usarlos |
| `heartbeats` | Última vez que los procesos, la copia y el ensayo terminaron bien o mal |
| `error_log` | Errores agrupados por hora, sin mensaje. Se conservan 90 días |
| `alerts` | Una alerta abierta por problema, con aviso y cierre |

El teléfono (`auth.mfa_factors`) y las sesiones (`auth.sessions`) son de Supabase Auth. `app.my_session` los lee en cada pedido; `app.clear_mfa` es la única que los borra. Ninguna de estas tablas da permisos a `app_server`: se usan por funciones.

## Planes y pago en línea (E9)
```mermaid
erDiagram
  plans ||--o{ tenants : asigna
  tenants ||--o{ payment_connections : "conecta su cuenta"
  payment_connections ||--o{ online_payments : cobra
  online_payments |o--o| payments : "se acredita como"
  online_payments ||--o{ payment_events : "avisos por orden"
```
- `plans.features` y `permissions.feature` deciden qué permisos quedan vigentes en `effective_permissions`.
- `online_payments.id` es la referencia externa y la clave de idempotencia. Hay una sola conexión activa por club y por cuenta.
- `payment_events` guarda qué se avisó y cómo terminó, sin el cuerpo.
- Comisión y retención son movimientos de gasto enlazados al pago en línea.
