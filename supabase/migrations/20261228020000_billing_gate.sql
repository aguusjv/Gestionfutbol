-- E3 · Tarifas, cargos, pagos, imputaciones, recibos, caja mínima, credenciales y portería.
-- Dinero siempre en centavos (bigint). Lo financiero no se borra ni se edita: se anula o se revierte.

insert into app.permissions (key, module, description, sort) values
  ('charges.read', 'Cuotas y pagos', 'Ver cuotas, pagos y saldos', 80),
  ('charges.manage', 'Cuotas y pagos', 'Generar cuotas, agregar y anular cargos', 81),
  ('payments.manage', 'Cuotas y pagos', 'Registrar y revertir pagos, y revisar transferencias informadas', 82),
  ('fees.manage', 'Cuotas y pagos', 'Definir tarifas, descuentos y becas', 83),
  ('cash.read', 'Cuotas y pagos', 'Ver el saldo de las cajas', 84),
  ('gate.use', 'Portería', 'Consultar si una persona está habilitada y registrar ingresos', 90),
  ('gate.override', 'Portería', 'Autorizar ingresos por excepción', 91);

insert into app.role_template_permissions (template_key, permission_key)
  select 'admin', key from app.permissions
  union all select 'treasurer', unnest(array['charges.read','charges.manage','payments.manage','fees.manage','cash.read'])
  union all select 'secretary', unnest(array['charges.read','gate.use','gate.override'])
  union all select 'board', unnest(array['charges.read','cash.read'])
  union all select 'auditor', unnest(array['charges.read','cash.read'])
  union all select 'gatekeeper', 'gate.use'
on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r
  join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key in ('charges.read','charges.manage','payments.manage','fees.manage','cash.read','gate.use','gate.override')
on conflict do nothing;

-- ───────────────────────── Configuración y tarifas ─────────────────────────

create table app.billing_settings (
  tenant_id uuid primary key references app.tenants (id) on delete restrict,
  due_day int not null default 10 check (due_day between 1 and 28),
  -- Descuento a cada cuota del grupo cuando hay esta cantidad de integrantes inscriptos en deportes.
  sibling_min int not null default 2 check (sibling_min between 2 and 10),
  sibling_bp int not null default 0 check (sibling_bp between 0 and 10000),
  sibling_scope text not null default 'all' check (sibling_scope in ('all', 'sports'))
);

create table app.fees (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 80),
  membership_type_id uuid,
  sport_id uuid,
  category_id uuid,
  per_family boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, membership_type_id) references app.membership_types (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  foreign key (tenant_id, category_id) references app.categories (tenant_id, id),
  check (num_nonnulls(membership_type_id, sport_id, category_id) = 1),
  check (not per_family or membership_type_id is not null)
);
create unique index fees_target_key on app.fees (tenant_id, coalesce(membership_type_id, sport_id, category_id)) where is_active;

create table app.fee_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  fee_id uuid not null,
  valid_from date not null check (extract(day from valid_from) = 1),
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, fee_id) references app.fees (tenant_id, id),
  constraint fee_versions_from_key unique (tenant_id, fee_id, valid_from)
);

-- Becas y bonificaciones, para una persona o para todo su grupo.
create table app.benefits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  person_id uuid,
  family_id uuid,
  scope text not null check (scope in ('all', 'membership', 'sports')),
  percent_bp int check (percent_bp between 1 and 10000),
  amount_minor bigint check (amount_minor > 0),
  valid_from date not null check (extract(day from valid_from) = 1),
  valid_to date check (valid_to >= valid_from and extract(day from valid_to) = 1),
  reason text not null check (length(reason) between 3 and 300),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references app.users (id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, family_id) references app.families (tenant_id, id),
  check (num_nonnulls(person_id, family_id) = 1),
  check (num_nonnulls(percent_bp, amount_minor) = 1)
);
create index benefits_person_idx on app.benefits (tenant_id, person_id);

-- ───────────────────────── Cargos ─────────────────────────

create table app.billing_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  period date not null check (extract(day from period) = 1),
  charges int not null check (charges > 0),
  total_minor bigint not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create table app.charges (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  kind text not null check (kind in ('membership', 'enrollment', 'manual')),
  description text not null check (length(description) between 2 and 200),
  -- Membresía, inscripción o grupo que lo origina. En los manuales, la clave del envío.
  source_id uuid not null,
  covers uuid[] not null default '{}',
  sport_id uuid,
  fee_id uuid,
  run_id uuid,
  period date check (extract(day from period) = 1),
  gross_minor bigint not null check (gross_minor between 1 and 100000000000),
  discount_minor bigint not null default 0,
  net_minor bigint not null generated always as (gross_minor - discount_minor) stored,
  -- Tarifa y descuento aplicados, para explicar el importe aunque después cambien.
  rule jsonb not null default '{}',
  due_on date not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references app.users (id),
  void_reason text check (length(void_reason) between 3 and 300),
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  foreign key (tenant_id, fee_id) references app.fees (tenant_id, id),
  foreign key (tenant_id, run_id) references app.billing_runs (tenant_id, id),
  check (discount_minor between 0 and gross_minor),
  check ((kind = 'manual') = (period is null)),
  check ((voided_at is null) = (void_reason is null))
);
-- T05: un mismo origen no se cobra dos veces en el mes. Los manuales no se repiten aunque se reenvíen.
create unique index charges_recurring_key on app.charges (tenant_id, source_id, period) where period is not null and voided_at is null;
create unique index charges_manual_key on app.charges (tenant_id, source_id) where kind = 'manual';
create index charges_person_idx on app.charges (tenant_id, person_id, due_on);
create index charges_source_idx on app.charges (tenant_id, source_id);
create index charges_period_idx on app.charges (tenant_id, period);

-- ───────────────────────── Cajas, pagos e imputaciones ─────────────────────────

create table app.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  kind text not null check (kind in ('cash', 'bank', 'wallet')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index cash_accounts_name_key on app.cash_accounts (tenant_id, lower(name));

create table app.receipt_counters (
  tenant_id uuid primary key references app.tenants (id) on delete restrict,
  last_number int not null default 0
);

create table app.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  receipt_number int not null,
  payer_id uuid not null,
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  method text not null check (method in ('cash', 'transfer', 'deposit', 'other')),
  cash_account_id uuid not null,
  paid_on date not null,
  reference text check (length(reference) <= 120),
  idempotency_key uuid not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references app.users (id),
  reverse_reason text check (length(reverse_reason) between 3 and 300),
  unique (tenant_id, id),
  unique (tenant_id, receipt_number),
  constraint payments_idempotency_key unique (tenant_id, idempotency_key),
  foreign key (tenant_id, payer_id) references app.people (tenant_id, id),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id),
  check ((reversed_at is null) = (reverse_reason is null))
);
create index payments_payer_idx on app.payments (tenant_id, payer_id);
create index payments_date_idx on app.payments (tenant_id, paid_on desc);

create table app.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  payment_id uuid not null,
  charge_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  released_at timestamptz,
  foreign key (tenant_id, payment_id) references app.payments (tenant_id, id),
  foreign key (tenant_id, charge_id) references app.charges (tenant_id, id)
);
create index allocations_charge_idx on app.payment_allocations (tenant_id, charge_id) where released_at is null;
create index allocations_payment_idx on app.payment_allocations (tenant_id, payment_id);

create table app.cash_movements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  cash_account_id uuid not null,
  payment_id uuid,
  kind text not null check (kind in ('payment', 'payment_reversal')),
  amount_minor bigint not null check (amount_minor <> 0),
  occurred_on date not null,
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id),
  foreign key (tenant_id, payment_id) references app.payments (tenant_id, id),
  constraint cash_movements_origin_key unique (tenant_id, payment_id, kind)
);
create index cash_movements_account_idx on app.cash_movements (tenant_id, cash_account_id, occurred_on);
create trigger append_only before update or delete on app.cash_movements
  for each row execute function app.reject_change();

-- Numeración sin huecos: el contador se bloquea hasta confirmar y se deshace si el pago falla.
create function app.number_payment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.receipt_counters as c (tenant_id, last_number) values (new.tenant_id, 1)
    on conflict (tenant_id) do update set last_number = c.last_number + 1
    returning last_number into new.receipt_number;
  return new;
end $$;
create trigger number_payment before insert on app.payments for each row execute function app.number_payment();

-- Todo pago tiene su ingreso en caja, y toda reversión su contrapartida. Lo escribe la base.
create function app.post_payment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into app.cash_movements (tenant_id, cash_account_id, payment_id, kind, amount_minor, occurred_on, created_by)
      values (new.tenant_id, new.cash_account_id, new.id, 'payment', new.amount_minor, new.paid_on, app.uid());
  else
    insert into app.cash_movements (tenant_id, cash_account_id, payment_id, kind, amount_minor, occurred_on, created_by)
      values (new.tenant_id, new.cash_account_id, new.id, 'payment_reversal', -new.amount_minor, app.today(), app.uid());
    update app.payment_allocations set released_at = now()
      where tenant_id = new.tenant_id and payment_id = new.id and released_at is null;
  end if;
  return null;
end $$;
create trigger post_payment after insert or update on app.payments for each row execute function app.post_payment();

-- Un pago sólo cambia una vez, para revertirse; un cargo, para anularse; una imputación, para liberarse.
create function app.only_once() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or to_jsonb(old) ->> tg_argv[0] is not null or to_jsonb(new) ->> tg_argv[0] is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger only_once before update or delete on app.payments for each row execute function app.only_once('reversed_at');
create trigger only_once before update or delete on app.charges for each row execute function app.only_once('voided_at');
create trigger only_once before update or delete on app.payment_allocations for each row execute function app.only_once('released_at');

-- T07: con pago y cargo bloqueados, no se imputa más que lo pagado ni más que lo adeudado.
-- Siempre se bloquea primero el pago y después el cargo; el servicio inserta en orden de cargo.
create function app.check_allocation() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  p app.payments;
  c app.charges;
  v_used bigint;
begin
  select * into p from app.payments where tenant_id = new.tenant_id and id = new.payment_id for update;
  if not found or p.reversed_at is not null then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  select * into c from app.charges where tenant_id = new.tenant_id and id = new.charge_id for update;
  if not found or c.voided_at is not null then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  select coalesce(sum(amount_minor), 0) into v_used from app.payment_allocations
    where tenant_id = new.tenant_id and payment_id = p.id and released_at is null;
  if v_used + new.amount_minor > p.amount_minor then raise exception 'over_allocated' using errcode = 'P0001'; end if;
  select coalesce(sum(amount_minor), 0) into v_used from app.payment_allocations
    where tenant_id = new.tenant_id and charge_id = c.id and released_at is null;
  if v_used + new.amount_minor > c.net_minor then raise exception 'over_allocated' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger check_allocation before insert on app.payment_allocations for each row execute function app.check_allocation();

-- Al anular un cargo, lo que tenía pagado vuelve a ser saldo a favor.
create function app.release_charge() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update app.payment_allocations set released_at = now()
    where tenant_id = new.tenant_id and charge_id = new.id and released_at is null;
  return null;
end $$;
create trigger release_charge after update on app.charges for each row execute function app.release_charge();

-- El saldo se calcula, no se guarda. Respeta las políticas de quien consulta.
create view app.charge_balances with (security_invoker = true) as
  select c.*, coalesce(a.paid, 0)::bigint as paid_minor,
    case when c.voided_at is null then (c.net_minor - coalesce(a.paid, 0))::bigint else 0::bigint end as balance_minor
  from app.charges c left join lateral (
    select sum(x.amount_minor) as paid from app.payment_allocations x
    where x.tenant_id = c.tenant_id and x.charge_id = c.id and x.released_at is null) a on true;

-- Transferencias que informa una familia: no acreditan nada hasta que tesorería las confirma.
create table app.payment_notices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  paid_on date not null,
  reference text check (length(reference) <= 120),
  file_path text,
  file_mime text check (file_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  payment_id uuid,
  reject_reason text check (length(reject_reason) between 3 and 300),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  reviewed_by uuid references app.users (id),
  reviewed_at timestamptz,
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, payment_id) references app.payments (tenant_id, id),
  check ((status = 'accepted') = (payment_id is not null)),
  check ((status = 'rejected') = (reject_reason is not null)),
  check ((file_path is null) = (file_mime is null))
);
create index payment_notices_pending_idx on app.payment_notices (tenant_id) where status = 'pending';
create index payment_notices_person_idx on app.payment_notices (tenant_id, person_id);

-- ───────────────────────── Portería ─────────────────────────

create table app.access_policies (
  tenant_id uuid primary key references app.tenants (id) on delete restrict,
  require_active boolean not null default true,
  block_on_debt boolean not null default true,
  grace_days int not null default 0 check (grace_days between 0 and 365),
  max_debt_minor bigint not null default 0 check (max_debt_minor >= 0),
  document_type_id uuid,
  foreign key (tenant_id, document_type_id) references app.document_types (tenant_id, id)
);

create table app.access_exceptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  valid_until date not null,
  reason text not null check (length(reason) between 3 and 300),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
create index access_exceptions_person_idx on app.access_exceptions (tenant_id, person_id);

-- Código opaco y revocable: el QR no lleva ningún dato de la persona.
create table app.credentials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  token text not null unique default encode(extensions.gen_random_bytes(20), 'hex'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references app.users (id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
create unique index credentials_current_key on app.credentials (tenant_id, person_id) where revoked_at is null;

create table app.access_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  result text not null check (result in ('allowed', 'review', 'denied')),
  reason text not null,
  method text not null check (method in ('qr', 'search')),
  entered boolean not null,
  actor_user_id uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
create index access_events_date_idx on app.access_events (tenant_id, created_at desc);
create trigger append_only before update or delete on app.access_events
  for each row execute function app.reject_change();

-- Motor de la política. Interno: devuelve un motivo en código, nunca importes.
create function app.gate_evaluate(p_person uuid) returns table (result text, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare
  pol app.access_policies;
  v_status text;
  v_family uuid;
  v_debt bigint;
begin
  select * into pol from app.access_policies where tenant_id = app.tid();
  select status into v_status from app.people where tenant_id = app.tid() and id = p_person;
  if v_status is distinct from 'active' then return query select 'denied', 'inactive'; return; end if;
  if exists (select 1 from app.access_exceptions x where x.tenant_id = app.tid() and x.person_id = p_person
             and x.revoked_at is null and x.valid_until >= app.today()) then
    return query select 'allowed', 'exception'; return;
  end if;
  if coalesce(pol.require_active, true)
     and not exists (select 1 from app.memberships m where m.tenant_id = app.tid() and m.person_id = p_person
                     and m.status = 'active' and m.starts_on <= app.today())
     and not exists (select 1 from app.enrollments e where e.tenant_id = app.tid() and e.person_id = p_person
                     and e.status = 'active' and e.starts_on <= app.today()) then
    return query select 'denied', 'no_membership'; return;
  end if;
  if coalesce(pol.block_on_debt, true) then
    -- La cuenta es la del grupo familiar, si integra uno.
    select family_id into v_family from app.family_members
      where tenant_id = app.tid() and person_id = p_person and left_on is null;
    select coalesce(sum(b.balance_minor), 0) into v_debt from app.charge_balances b
      where b.tenant_id = app.tid() and b.voided_at is null and b.due_on + coalesce(pol.grace_days, 0) < app.today()
        and (b.person_id = p_person or b.source_id = v_family or b.person_id in (
          select fm.person_id from app.family_members fm
          where fm.tenant_id = app.tid() and fm.family_id = v_family and fm.left_on is null));
    if v_debt > coalesce(pol.max_debt_minor, 0) then return query select 'denied', 'account'; return; end if;
  end if;
  if pol.document_type_id is not null and not exists (
    select 1 from app.person_documents d where d.tenant_id = app.tid() and d.person_id = p_person
      and d.document_type_id = pol.document_type_id and d.status = 'approved'
      and (d.expires_on is null or d.expires_on >= app.today())) then
    return query select 'review', 'document'; return;
  end if;
  return query select 'allowed', 'ok';
end $$;

-- Portería no ve el padrón: esta búsqueda devuelve lo justo para reconocer a la persona.
create function app.gate_search(p_query text) returns table (id uuid, first_name text, last_name text, document_tail text, member_number int)
language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, right(p.document_number, 3),
    (select m.member_number from app.memberships m where m.tenant_id = p.tenant_id and m.person_id = p.id and m.status <> 'ended')
  from app.people p
  where p.tenant_id = app.tid() and app.can('gate.use') and length(trim(p_query)) >= 3
    and (p.search_text like all (
           select '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
           from unnest(string_to_array(app.normalize(trim(p_query)), ' ')) w where w <> '')
      or exists (select 1 from app.memberships m where m.tenant_id = p.tenant_id and m.person_id = p.id
                 and m.status <> 'ended' and m.member_number::text = trim(p_query)))
  order by p.last_name, p.first_name limit 10
$$;

create function app.gate_check(p_person uuid, p_token text) returns table (
  person_id uuid, first_name text, last_name text, member_number int, birth_year int, result text, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare v_person uuid := p_person;
begin
  if not app.can('gate.use') then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_token is not null then
    select c.person_id into v_person from app.credentials c
      where c.tenant_id = app.tid() and c.token = p_token and c.revoked_at is null;
    if not found then raise exception 'credential_invalid' using errcode = 'P0001'; end if;
  end if;
  return query select p.id, p.first_name, p.last_name,
      (select m.member_number from app.memberships m where m.tenant_id = p.tenant_id and m.person_id = p.id and m.status <> 'ended'),
      extract(year from p.birth_date)::int, g.result, g.reason
    from app.people p cross join lateral app.gate_evaluate(p.id) g
    where p.tenant_id = app.tid() and p.id = v_person;
end $$;

-- Vuelve a evaluar al registrar: la pantalla puede haber quedado vieja.
create function app.gate_register(p_person uuid, p_method text, p_entered boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare g record;
begin
  if not app.can('gate.use') then raise exception 'forbidden' using errcode = 'P0001'; end if;
  perform 1 from app.people where tenant_id = app.tid() and id = p_person for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  select * into g from app.gate_evaluate(p_person);
  if p_entered and g.result = 'denied' then raise exception 'gate_denied' using errcode = 'P0001'; end if;
  -- Un doble toque no cuenta dos ingresos.
  if exists (select 1 from app.access_events e where e.tenant_id = app.tid() and e.person_id = p_person
             and e.entered = p_entered and e.created_at > now() - interval '30 seconds') then return; end if;
  insert into app.access_events (tenant_id, person_id, result, reason, method, entered, actor_user_id)
    values (app.tid(), p_person, g.result, g.reason, p_method, p_entered, app.uid());
end $$;

create function app.gate_log() returns table (id uuid, person text, result text, reason text, entered boolean, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, p.last_name || ', ' || p.first_name, e.result, e.reason, e.entered, e.created_at
  from app.access_events e join app.people p on p.id = e.person_id
  where e.tenant_id = app.tid() and app.can('gate.use')
    and e.created_at >= (app.today()::timestamp at time zone 'America/Argentina/Buenos_Aires')
  order by e.created_at desc limit 30
$$;

-- El carnet de alguien propio o a cargo, o el de cualquiera para secretaría. Se crea la primera vez.
create function app.current_credential(p_person uuid) returns text language plpgsql security definer
  set search_path = '' as $$
declare v_token text;
begin
  if not (app.can('people.write') or p_person in (select app.accessible_person_ids())) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into app.credentials (tenant_id, person_id)
    select app.tid(), p.id from app.people p where p.tenant_id = app.tid() and p.id = p_person and p.status = 'active'
    on conflict do nothing;
  select token into v_token from app.credentials
    where tenant_id = app.tid() and person_id = p_person and revoked_at is null;
  return v_token;
end $$;

create function app.renew_credential(p_person uuid) returns void language plpgsql security definer
  set search_path = '' as $$
begin
  if not app.can('people.write') then raise exception 'forbidden' using errcode = 'P0001'; end if;
  update app.credentials set revoked_at = now(), revoked_by = app.uid()
    where tenant_id = app.tid() and person_id = p_person and revoked_at is null;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end $$;

-- ───────────────────────── RLS ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['billing_settings','fees','fee_versions','benefits','billing_runs','charges','cash_accounts','receipt_counters',
    'payments','payment_allocations','cash_movements','payment_notices','access_policies','access_exceptions','credentials','access_events']
  loop execute format('alter table app.%I enable row level security', t); end loop;
end $$;

grant select, update (due_day, sibling_min, sibling_bp, sibling_scope) on app.billing_settings to app_server;
create policy read on app.billing_settings for select to app_server using (tenant_id = (select app.tid()) and (select app.can('charges.read')));
create policy edit on app.billing_settings for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('fees.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert, update (name, is_active) on app.fees to app_server;
create policy read on app.fees for select to app_server using (tenant_id = (select app.tid()) and (select app.can('charges.read')));
create policy add on app.fees for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('fees.manage')));
create policy edit on app.fees for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('fees.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert, update (amount_minor, created_by, created_at) on app.fee_versions to app_server;
create policy read on app.fee_versions for select to app_server using (tenant_id = (select app.tid()) and (select app.can('charges.read')));
create policy add on app.fee_versions for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('fees.manage')) and created_by = (select app.uid()));
create policy edit on app.fee_versions for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('fees.manage')))
  with check (tenant_id = (select app.tid()) and created_by = (select app.uid()));

grant select, insert, update (revoked_at, revoked_by) on app.benefits to app_server;
create policy read on app.benefits for select to app_server using (tenant_id = (select app.tid()) and (select app.can('charges.read')));
create policy add on app.benefits for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('fees.manage')) and created_by = (select app.uid()) and revoked_at is null);
create policy edit on app.benefits for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('fees.manage')) and revoked_at is null)
  with check (tenant_id = (select app.tid()) and revoked_by = (select app.uid()));

grant select, insert on app.billing_runs to app_server;
create policy read on app.billing_runs for select to app_server using (tenant_id = (select app.tid()) and (select app.can('charges.read')));
create policy add on app.billing_runs for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('charges.manage')) and created_by = (select app.uid()));

grant select, insert, update (voided_at, voided_by, void_reason) on app.charges to app_server;
create policy read on app.charges for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('charges.read')) or person_id in (select app.accessible_person_ids())));
create policy add on app.charges for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('charges.manage')) and created_by = (select app.uid()) and voided_at is null);
create policy void on app.charges for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('charges.manage')))
  with check (tenant_id = (select app.tid()) and voided_by = (select app.uid()));

grant select, insert, update (name, is_active) on app.cash_accounts to app_server;
create policy read on app.cash_accounts for select to app_server using (tenant_id = (select app.tid()) and (select app.can('charges.read')));
create policy add on app.cash_accounts for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('fees.manage')));
create policy edit on app.cash_accounts for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('fees.manage'))) with check (tenant_id = (select app.tid()));

grant select on app.cash_movements to app_server;
create policy read on app.cash_movements for select to app_server using (tenant_id = (select app.tid()) and (select app.can('cash.read')));

-- Quien pagó ve su pago; quien tiene a cargo a alguien ve también lo imputado a sus cuotas.
grant select, insert, update (reversed_at, reversed_by, reverse_reason) on app.payments to app_server;
create policy read on app.payments for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('charges.read')) or payer_id in (select app.accessible_person_ids())));
create policy add on app.payments for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('payments.manage')) and created_by = (select app.uid()) and reversed_at is null);
create policy reverse on app.payments for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('payments.manage')))
  with check (tenant_id = (select app.tid()) and reversed_by = (select app.uid()));

grant select, insert on app.payment_allocations to app_server;
create policy read on app.payment_allocations for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('charges.read')) or charge_id in (select c.id from app.charges c)));
create policy add on app.payment_allocations for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('payments.manage')) and created_by = (select app.uid()) and released_at is null);

grant select, insert, update (status, payment_id, reject_reason, reviewed_by, reviewed_at) on app.payment_notices to app_server;
create policy read on app.payment_notices for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('charges.read')) or person_id in (select app.accessible_person_ids())));
create policy add on app.payment_notices for insert to app_server with check (
  tenant_id = (select app.tid()) and created_by = (select app.uid()) and status = 'pending'
  and person_id in (select app.accessible_person_ids()));
create policy review on app.payment_notices for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('payments.manage')) and status = 'pending')
  with check (tenant_id = (select app.tid()) and status <> 'pending' and reviewed_by = (select app.uid()));

grant select, update (require_active, block_on_debt, grace_days, max_debt_minor, document_type_id) on app.access_policies to app_server;
create policy read on app.access_policies for select to app_server using (tenant_id = (select app.tid()) and (select app.can('settings.manage')));
create policy edit on app.access_policies for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('settings.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert, update (revoked_at) on app.access_exceptions to app_server;
create policy read on app.access_exceptions for select to app_server using (tenant_id = (select app.tid()) and (select app.can('gate.override')));
create policy add on app.access_exceptions for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('gate.override')) and created_by = (select app.uid()));
create policy edit on app.access_exceptions for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('gate.override'))) with check (tenant_id = (select app.tid()));

-- credentials, access_events y receipt_counters sólo se tocan desde funciones.

create or replace function app.create_default_catalogs(p_tenant uuid) returns void language sql security definer
  set search_path = '' as $$
  insert into app.membership_types (tenant_id, name)
    select p_tenant, unnest(array['Activo', 'Cadete', 'Vitalicio']) on conflict do nothing;
  insert into app.document_types (tenant_id, name, requires_expiry)
    select p_tenant, n, e from (values ('Documento de identidad', false), ('Apto médico', true),
      ('Autorización de tutor', false)) v(n, e) on conflict do nothing;
  insert into app.billing_settings (tenant_id) values (p_tenant) on conflict do nothing;
  insert into app.access_policies (tenant_id) values (p_tenant) on conflict do nothing;
  insert into app.cash_accounts (tenant_id, name, kind)
    values (p_tenant, 'Caja', 'cash'), (p_tenant, 'Banco', 'bank') on conflict do nothing;
$$;
select app.create_default_catalogs(id) from app.tenants;

revoke execute on all functions in schema app from public;
grant execute on function app.gate_search(text), app.gate_check(uuid, text), app.gate_register(uuid, text, boolean), app.gate_log(),
  app.current_credential(uuid), app.renew_credential(uuid) to app_server;
grant select on app.charge_balances to app_server;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('comprobantes', 'comprobantes', false, 4194304, array['application/pdf', 'image/jpeg', 'image/png'])
  on conflict (id) do nothing;
