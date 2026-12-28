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

## Propuesto: P0 (E2 y E3)
```mermaid
erDiagram
  people ||--o{ memberships : "es socia"
  families ||--o{ family_members : agrupa
  people ||--o{ family_members : ""
  sports ||--o{ categories : divide
  seasons ||--o{ categories : ""
  categories ||--o{ enrollments : inscribe
  people ||--o{ enrollments : ""
  fee_plans ||--o{ fee_plan_versions : versiona
  billing_runs ||--o{ charges : genera
  people ||--o{ charges : debe
  charges ||--o{ payment_allocations : ""
  payments ||--o{ payment_allocations : imputa
  payments ||--o| receipts : emite
  payments ||--o| cash_movements : ingresa
  people ||--o{ credential_tokens : porta
  people ||--o{ access_events : pasa
```

```sql
-- Cupo: se bloquea la fila de la categoría antes de contar las inscripciones activas.
create table app.enrollments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  category_id uuid not null,
  status text not null check (status in ('requested','active','waitlisted','suspended','finished','cancelled')),
  starts_on date not null,
  ends_on date check (ends_on >= starts_on),
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, category_id) references app.categories (tenant_id, id)
);
create unique index on app.enrollments (tenant_id, person_id, category_id)
  where status in ('requested','active','waitlisted','suspended');

create table app.charges (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  family_id uuid,                              -- foto de la familia al generar
  concept_id uuid not null,
  source_type text not null check (source_type in ('membership','enrollment','manual','event')),
  source_id uuid not null,
  period date check (extract(day from period) = 1),
  gross_minor bigint not null check (gross_minor > 0),
  discount_minor bigint not null default 0 check (discount_minor between 0 and gross_minor),
  net_minor bigint generated always as (gross_minor - discount_minor) stored,
  rule_snapshot jsonb not null,                -- tarifa y descuento aplicados
  due_on date not null,
  voided_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
-- T05: volver a generar el mes no duplica.
create unique index charges_recurring_key on app.charges (tenant_id, concept_id, source_type, source_id, period)
  where period is not null and voided_at is null;

create table app.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  payer_person_id uuid,                        -- nulo: cobro sin identificar
  amount_minor bigint not null check (amount_minor > 0),
  method text not null check (method in ('cash','transfer','deposit','other')),
  cash_account_id uuid not null,
  paid_on date not null,
  idempotency_key uuid not null,
  reversed_at timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key)          -- T07: repetir el pedido no duplica
);

-- Se bloquean pago y cargos, en orden de id, antes de sumar lo imputado (T07: sin sobreimputar).
create table app.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  payment_id uuid not null,
  charge_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  reversed_at timestamptz,
  foreign key (tenant_id, payment_id) references app.payments (tenant_id, id),
  foreign key (tenant_id, charge_id) references app.charges (tenant_id, id)
);
```
El saldo se calcula, no se guarda: `net_minor` menos imputaciones vigentes. "Vencido" depende de la fecha y tampoco se guarda. E3 crea una caja mínima para que cada cobro tenga su ingreso; E4 suma cierres y conciliación.

## Propuesto: P1 (E4 y E5)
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
