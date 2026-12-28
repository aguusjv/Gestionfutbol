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

## Propuesto: P1 (E5)
```mermaid
erDiagram
  committees ||--o{ budgets : administra
  budgets ||--o{ budget_adjustments : ajusta
  budgets ||--o{ expense_requests : recibe
  expense_requests ||--o{ approvals : requiere
  expense_requests ||--o| commitments : reserva
  commitments ||--o{ commitment_events : "aprueba, ejecuta, libera"
  expense_requests ||--o{ expense_payments : paga
  expense_payments ||--|| cash_movements : egresa
  expense_requests ||--o| settlements : rinde
  cash_accounts ||--o{ cash_movements : ""
```
- Aprobar bloquea la fila del presupuesto, recalcula el disponible y recién entonces reserva (T12).
- Pagar crea egreso y ejecuta compromiso en la misma transacción.
- Rendir no genera movimientos. Un aporte de familias es un cargo cobrado: suma caja y no presupuesto (T14).

## Propuesto: P2 (E6 y E7)
Una sola tabla de ocupación, `calendar_events`, para entrenamientos, partidos, reservas y mantenimiento. La superposición la impide la base:
```sql
exclude using gist (tenant_id with =, resource_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
  where (status in ('pending','confirmed'))
```
