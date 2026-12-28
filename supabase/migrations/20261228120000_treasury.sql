-- E4 · Ingresos, gastos, transferencias, cobros sin identificar, cierres y conciliación.
-- Los movimientos de caja los sigue escribiendo la base y no se editan: cada origen deja el suyo y, si se revierte, su contrapartida.

insert into app.permissions (key, module, description, sort) values
  ('cash.manage', 'Tesorería', 'Registrar ingresos, gastos y transferencias, conciliar y cerrar cajas', 86),
  ('cash.reopen', 'Tesorería', 'Reabrir un cierre de caja', 87);
update app.permissions set module = 'Tesorería', description = 'Ver cajas, movimientos e informes' where key = 'cash.read';

insert into app.role_template_permissions (template_key, permission_key) values
  ('admin', 'cash.manage'), ('admin', 'cash.reopen'), ('treasurer', 'cash.manage') on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r
  join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key in ('cash.manage', 'cash.reopen') on conflict do nothing;

create table app.financial_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  kind text not null check (kind in ('income', 'expense')),
  is_active boolean not null default true,
  unique (tenant_id, id)
);
create unique index financial_categories_name_key on app.financial_categories (tenant_id, kind, lower(name));

-- Todo lo que mueve una caja y no es un pago de cuotas, una transferencia ni un cierre.
create table app.cash_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  kind text not null check (kind in ('opening', 'income', 'expense', 'unidentified')),
  cash_account_id uuid not null,
  category_id uuid,
  sport_id uuid,
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  occurred_on date not null,
  description text not null check (length(description) between 2 and 200),
  counterpart text check (length(counterpart) <= 120),
  reference text check (length(reference) <= 120),
  file_path text,
  file_mime text check (file_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  idempotency_key uuid not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references app.users (id),
  reverse_reason text check (length(reverse_reason) between 3 and 300),
  unique (tenant_id, id),
  constraint cash_entries_idempotency_key unique (tenant_id, idempotency_key),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id),
  foreign key (tenant_id, category_id) references app.financial_categories (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  check ((kind in ('income', 'expense')) = (category_id is not null)),
  check ((reversed_at is null) = (reverse_reason is null)),
  check ((file_path is null) = (file_mime is null))
);
create unique index cash_entries_opening_key on app.cash_entries (tenant_id, cash_account_id) where kind = 'opening' and reversed_at is null;
create index cash_entries_unidentified_idx on app.cash_entries (tenant_id, occurred_on) where kind = 'unidentified' and reversed_at is null;

create table app.cash_transfers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  from_account_id uuid not null,
  to_account_id uuid not null,
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  occurred_on date not null,
  reference text check (length(reference) <= 120),
  idempotency_key uuid not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references app.users (id),
  reverse_reason text check (length(reverse_reason) between 3 and 300),
  unique (tenant_id, id),
  constraint cash_transfers_idempotency_key unique (tenant_id, idempotency_key),
  foreign key (tenant_id, from_account_id) references app.cash_accounts (tenant_id, id),
  foreign key (tenant_id, to_account_id) references app.cash_accounts (tenant_id, id),
  check (from_account_id <> to_account_id),
  check ((reversed_at is null) = (reverse_reason is null))
);

-- Un cierre congela la caja hasta esa fecha. Lo esperado lo calcula la base.
create table app.cash_closings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  cash_account_id uuid not null,
  from_on date,
  through_on date not null,
  expected_minor bigint not null default 0,
  counted_minor bigint not null,
  difference_minor bigint not null generated always as (counted_minor - expected_minor) stored,
  notes text check (length(notes) between 3 and 500),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  reopened_at timestamptz,
  reopened_by uuid references app.users (id),
  reopen_reason text check (length(reopen_reason) between 3 and 300),
  unique (tenant_id, id),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id),
  check ((reopened_at is null) = (reopen_reason is null))
);
create unique index cash_closings_through_key on app.cash_closings (tenant_id, cash_account_id, through_on) where reopened_at is null;

alter table app.cash_movements drop constraint cash_movements_kind_check;
alter table app.cash_movements
  add column entry_id uuid, add column transfer_id uuid, add column closing_id uuid,
  add foreign key (tenant_id, entry_id) references app.cash_entries (tenant_id, id),
  add foreign key (tenant_id, transfer_id) references app.cash_transfers (tenant_id, id),
  add foreign key (tenant_id, closing_id) references app.cash_closings (tenant_id, id),
  add constraint cash_movements_kind_check check (kind in ('payment', 'payment_reversal', 'entry', 'entry_reversal',
    'transfer', 'transfer_reversal', 'adjustment', 'adjustment_reversal')),
  add constraint cash_movements_one_origin check (num_nonnulls(payment_id, entry_id, transfer_id, closing_id) = 1),
  add constraint cash_movements_entry_key unique (tenant_id, entry_id, kind),
  add constraint cash_movements_transfer_key unique (tenant_id, transfer_id, kind, cash_account_id),
  add constraint cash_movements_closing_key unique (tenant_id, closing_id, kind),
  add unique (tenant_id, id);
create index cash_movements_date_idx on app.cash_movements (tenant_id, occurred_on desc, created_at desc);

-- Un pago que ya había entrado como cobro sin identificar no vuelve a mover la caja.
alter table app.payments add column entry_id uuid,
  add foreign key (tenant_id, entry_id) references app.cash_entries (tenant_id, id);
create unique index payments_entry_key on app.payments (tenant_id, entry_id) where entry_id is not null and reversed_at is null;

-- Nada entra con fecha de un período cerrado. El bloqueo compartido espera a un cierre en curso, y el cierre espera a lo que se está asentando.
create function app.check_open_period() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- El ajuste de un cierre lleva la fecha del propio cierre.
  if new.closing_id is not null then return new; end if;
  perform 1 from app.cash_accounts where tenant_id = new.tenant_id and id = new.cash_account_id for share;
  if exists (select 1 from app.cash_closings c where c.tenant_id = new.tenant_id and c.cash_account_id = new.cash_account_id
             and c.reopened_at is null and c.through_on >= new.occurred_on) then
    raise exception 'period_closed' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_open_period before insert on app.cash_movements for each row execute function app.check_open_period();

create function app.check_entry() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.category_id is not null and not exists (select 1 from app.financial_categories c
        where c.tenant_id = new.tenant_id and c.id = new.category_id and c.kind = new.kind and c.is_active) then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  elsif exists (select 1 from app.payments p where p.tenant_id = new.tenant_id and p.entry_id = new.id and p.reversed_at is null) then
    raise exception 'entry_identified' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_entry before insert or update on app.cash_entries for each row execute function app.check_entry();

create function app.post_entry() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_amount bigint := case when new.kind = 'expense' then -new.amount_minor else new.amount_minor end;
begin
  if tg_op = 'INSERT' then
    insert into app.cash_movements (tenant_id, cash_account_id, entry_id, kind, amount_minor, occurred_on, created_by)
      values (new.tenant_id, new.cash_account_id, new.id, 'entry', v_amount, new.occurred_on, app.uid());
  else
    insert into app.cash_movements (tenant_id, cash_account_id, entry_id, kind, amount_minor, occurred_on, created_by)
      values (new.tenant_id, new.cash_account_id, new.id, 'entry_reversal', -v_amount, app.today(), app.uid());
  end if;
  return null;
end $$;
create trigger post_entry after insert or update on app.cash_entries for each row execute function app.post_entry();

create function app.post_transfer() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_kind text := case when tg_op = 'INSERT' then 'transfer' else 'transfer_reversal' end;
  v_on date := case when tg_op = 'INSERT' then new.occurred_on else app.today() end;
  v_amount bigint := case when tg_op = 'INSERT' then new.amount_minor else -new.amount_minor end;
begin
  insert into app.cash_movements (tenant_id, cash_account_id, transfer_id, kind, amount_minor, occurred_on, created_by)
    values (new.tenant_id, new.from_account_id, new.id, v_kind, -v_amount, v_on, app.uid()),
           (new.tenant_id, new.to_account_id, new.id, v_kind, v_amount, v_on, app.uid());
  return null;
end $$;
create trigger post_transfer after insert or update on app.cash_transfers for each row execute function app.post_transfer();

create trigger only_once before update or delete on app.cash_entries for each row execute function app.only_once('reversed_at');
create trigger only_once before update or delete on app.cash_transfers for each row execute function app.only_once('reversed_at');
create trigger only_once before update or delete on app.cash_closings for each row execute function app.only_once('reopened_at');

create function app.check_closing() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_last date;
begin
  perform 1 from app.cash_accounts where tenant_id = new.tenant_id and id = new.cash_account_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  select max(through_on) into v_last from app.cash_closings
    where tenant_id = new.tenant_id and cash_account_id = new.cash_account_id and reopened_at is null;
  if tg_op = 'UPDATE' then
    -- Se reabre de a uno, desde el último.
    if old.through_on <> v_last then raise exception 'closing_order' using errcode = 'P0001'; end if;
    return new;
  end if;
  if new.through_on <= v_last or new.through_on > app.today() then raise exception 'closing_order' using errcode = 'P0001'; end if;
  new.from_on := v_last + 1;
  select coalesce(sum(amount_minor), 0) into new.expected_minor from app.cash_movements
    where tenant_id = new.tenant_id and cash_account_id = new.cash_account_id and occurred_on <= new.through_on;
  if new.counted_minor <> new.expected_minor and new.notes is null then
    raise exception 'difference_needs_note' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_closing before insert or update on app.cash_closings for each row execute function app.check_closing();

-- La diferencia queda asentada como ajuste, así el próximo cierre parte de lo contado.
create function app.post_closing() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.difference_minor <> 0 then
    insert into app.cash_movements (tenant_id, cash_account_id, closing_id, kind, amount_minor, occurred_on, created_by)
      values (new.tenant_id, new.cash_account_id, new.id,
        case when tg_op = 'INSERT' then 'adjustment' else 'adjustment_reversal' end,
        case when tg_op = 'INSERT' then new.difference_minor else -new.difference_minor end, new.through_on, app.uid());
  end if;
  return null;
end $$;
create trigger post_closing after insert or update on app.cash_closings for each row execute function app.post_closing();

create function app.check_payment_entry() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.entry_id is null then return new; end if;
  perform 1 from app.cash_entries e where e.tenant_id = new.tenant_id and e.id = new.entry_id and e.kind = 'unidentified'
    and e.reversed_at is null and e.amount_minor = new.amount_minor and e.cash_account_id = new.cash_account_id
    and e.occurred_on = new.paid_on for update;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger check_payment_entry before insert on app.payments for each row execute function app.check_payment_entry();

create or replace function app.post_payment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.entry_id is null then
      insert into app.cash_movements (tenant_id, cash_account_id, payment_id, kind, amount_minor, occurred_on, created_by)
        values (new.tenant_id, new.cash_account_id, new.id, 'payment', new.amount_minor, new.paid_on, app.uid());
    end if;
  else
    -- Si venía de un cobro sin identificar, la plata sigue en la caja y el cobro vuelve a quedar sin identificar.
    if new.entry_id is null then
      insert into app.cash_movements (tenant_id, cash_account_id, payment_id, kind, amount_minor, occurred_on, created_by)
        values (new.tenant_id, new.cash_account_id, new.id, 'payment_reversal', -new.amount_minor, app.today(), app.uid());
    end if;
    update app.payment_allocations set released_at = now()
      where tenant_id = new.tenant_id and payment_id = new.id and released_at is null;
  end if;
  return null;
end $$;

-- ───────────────────────── Conciliación ─────────────────────────

create table app.bank_statements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  cash_account_id uuid not null,
  file_name text not null check (length(file_name) between 1 and 200),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id)
);

create table app.bank_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  statement_id uuid not null,
  cash_account_id uuid not null,
  occurred_on date not null,
  description text not null check (length(description) <= 300),
  reference text check (length(reference) <= 120),
  amount_minor bigint not null check (amount_minor <> 0),
  -- Distingue renglones iguales de un mismo extracto y reconoce los que ya se cargaron en otro.
  fingerprint text not null,
  movement_id uuid,
  ignore_reason text check (length(ignore_reason) between 3 and 300),
  resolved_by uuid references app.users (id),
  resolved_at timestamptz,
  foreign key (tenant_id, statement_id) references app.bank_statements (tenant_id, id),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id),
  foreign key (tenant_id, movement_id) references app.cash_movements (tenant_id, id),
  constraint bank_lines_fingerprint_key unique (tenant_id, cash_account_id, fingerprint),
  constraint bank_lines_movement_key unique (tenant_id, movement_id),
  check (movement_id is null or ignore_reason is null)
);
create index bank_lines_statement_idx on app.bank_lines (tenant_id, statement_id);
create index bank_lines_pending_idx on app.bank_lines (tenant_id, cash_account_id, occurred_on) where movement_id is null and ignore_reason is null;

create function app.check_bank_line() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.movement_id is not null and not exists (select 1 from app.cash_movements m where m.tenant_id = new.tenant_id
      and m.id = new.movement_id and m.cash_account_id = new.cash_account_id and m.amount_minor = new.amount_minor) then
    raise exception 'line_mismatch' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_bank_line before insert or update on app.bank_lines for each row execute function app.check_bank_line();

-- ───────────────────────── RLS ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['financial_categories','cash_entries','cash_transfers','cash_closings','bank_statements','bank_lines']
  loop execute format('alter table app.%I enable row level security', t); end loop;
  foreach t in array array['financial_categories','cash_transfers','cash_closings','bank_statements','bank_lines'] loop
    execute format('create policy read on app.%I for select to app_server using (tenant_id = (select app.tid()) and (select app.can(''cash.read'')))', t);
  end loop;
end $$;

drop policy read on app.cash_accounts;
drop policy add on app.cash_accounts;
drop policy edit on app.cash_accounts;
create policy read on app.cash_accounts for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('charges.read')) or (select app.can('cash.read'))));
create policy add on app.cash_accounts for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('cash.manage')));
create policy edit on app.cash_accounts for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('cash.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert, update (is_active) on app.financial_categories to app_server;
create policy add on app.financial_categories for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('cash.manage')));
create policy edit on app.financial_categories for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('cash.manage'))) with check (tenant_id = (select app.tid()));

-- Quien registra pagos necesita ver los cobros sin identificar para no cargarlos dos veces.
grant select, insert, update (reversed_at, reversed_by, reverse_reason) on app.cash_entries to app_server;
create policy read on app.cash_entries for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('cash.read')) or kind = 'unidentified' and (select app.can('payments.manage'))));
create policy add on app.cash_entries for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('cash.manage')) and created_by = (select app.uid()) and reversed_at is null);
create policy reverse on app.cash_entries for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('cash.manage')))
  with check (tenant_id = (select app.tid()) and reversed_by = (select app.uid()));

grant select, insert, update (reversed_at, reversed_by, reverse_reason) on app.cash_transfers to app_server;
create policy add on app.cash_transfers for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('cash.manage')) and created_by = (select app.uid()) and reversed_at is null);
create policy reverse on app.cash_transfers for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('cash.manage')))
  with check (tenant_id = (select app.tid()) and reversed_by = (select app.uid()));

grant select, insert (tenant_id, cash_account_id, through_on, counted_minor, notes, created_by),
  update (reopened_at, reopened_by, reopen_reason) on app.cash_closings to app_server;
create policy add on app.cash_closings for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('cash.manage')) and created_by = (select app.uid()));
create policy reopen on app.cash_closings for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('cash.reopen')))
  with check (tenant_id = (select app.tid()) and reopened_by = (select app.uid()));

grant select, insert, delete on app.bank_statements to app_server;
create policy add on app.bank_statements for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('cash.manage')) and created_by = (select app.uid()));
create policy remove on app.bank_statements for delete to app_server using (tenant_id = (select app.tid()) and (select app.can('cash.manage')));

grant select, insert, delete, update (movement_id, ignore_reason, resolved_by, resolved_at) on app.bank_lines to app_server;
create policy add on app.bank_lines for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('cash.manage')) and movement_id is null and ignore_reason is null);
create policy resolve on app.bank_lines for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('cash.manage'))) with check (tenant_id = (select app.tid()));
create policy remove on app.bank_lines for delete to app_server using (
  tenant_id = (select app.tid()) and (select app.can('cash.manage')) and movement_id is null and ignore_reason is null);

-- ───────────────────────── Libro de movimientos ─────────────────────────

-- Una fila por movimiento, explicada. Las uniones no descartan filas: lo que quien consulta no puede ver queda vacío, pero el importe suma.
create view app.ledger with (security_invoker = true) as
  select m.id, m.tenant_id, m.cash_account_id, a.name as account, m.occurred_on, m.created_at, m.amount_minor, m.kind,
    case when m.transfer_id is not null then 'transfer' when m.closing_id is not null then 'adjustment'
      when e.kind = 'opening' then 'opening' when e.kind = 'expense' then 'expense' else 'income' end as flow,
    case when m.transfer_id is not null then 'transfer' when m.closing_id is not null then 'adjustment' when e.kind = 'opening' then 'opening'
      when e.category_id is not null then e.category_id::text
      when m.payment_id is not null or ip.id is not null then 'payments' else 'unidentified' end as concept_key,
    case when m.transfer_id is not null then 'Transferencia entre cajas' when m.closing_id is not null then 'Ajuste de cierre'
      when e.kind = 'opening' then 'Saldo inicial' when e.category_id is not null then coalesce(c.name, 'Sin categoría')
      when m.payment_id is not null or ip.id is not null then 'Cuotas y cargos' else 'Cobro sin identificar' end as concept,
    coalesce(e.description, case when m.transfer_id is not null then case when m.cash_account_id = t.from_account_id then 'Hacia ' || ta.name else 'Desde ' || fa.name end end,
      case when m.closing_id is not null then k.notes end) as detail,
    coalesce(e.counterpart, pe.last_name || ', ' || pe.first_name) as counterpart,
    coalesce(e.reference, y.reference, t.reference) as reference,
    coalesce(y.receipt_number, ip.receipt_number) as receipt_number, coalesce(y.payer_id, ip.payer_id) as payer_id,
    e.sport_id, s.name as sport, m.payment_id, m.entry_id, m.transfer_id, m.closing_id,
    e.file_path is not null as has_file, m.kind like '%\_reversal' as is_reversal,
    coalesce(e.reversed_at, t.reversed_at, y.reversed_at, k.reopened_at) is not null as reversed,
    ip.id is not null as identified
  from app.cash_movements m
  left join app.cash_accounts a on a.tenant_id = m.tenant_id and a.id = m.cash_account_id
  left join app.cash_entries e on e.tenant_id = m.tenant_id and e.id = m.entry_id
  left join app.financial_categories c on c.tenant_id = m.tenant_id and c.id = e.category_id
  left join app.sports s on s.tenant_id = m.tenant_id and s.id = e.sport_id
  left join app.payments y on y.tenant_id = m.tenant_id and y.id = m.payment_id
  left join app.payments ip on ip.tenant_id = m.tenant_id and ip.entry_id = m.entry_id and ip.reversed_at is null
  left join app.people pe on pe.tenant_id = m.tenant_id and pe.id = coalesce(y.payer_id, ip.payer_id)
  left join app.cash_transfers t on t.tenant_id = m.tenant_id and t.id = m.transfer_id
  left join app.cash_accounts fa on fa.tenant_id = m.tenant_id and fa.id = t.from_account_id
  left join app.cash_accounts ta on ta.tenant_id = m.tenant_id and ta.id = t.to_account_id
  left join app.cash_closings k on k.tenant_id = m.tenant_id and k.id = m.closing_id;
grant select on app.ledger to app_server;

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
  insert into app.financial_categories (tenant_id, kind, name)
    select p_tenant, 'income', unnest(array['Aportes y donaciones', 'Eventos', 'Alquileres', 'Subsidios', 'Otros ingresos'])
    union all select p_tenant, 'expense', unnest(array['Servicios', 'Sueldos y honorarios', 'Mantenimiento', 'Material deportivo',
      'Viajes', 'Ligas y árbitros', 'Gastos bancarios', 'Otros gastos']) on conflict do nothing;
$$;
insert into app.financial_categories (tenant_id, kind, name)
  select t.id, v.kind, v.name from app.tenants t cross join (
    select 'income' as kind, unnest(array['Aportes y donaciones', 'Eventos', 'Alquileres', 'Subsidios', 'Otros ingresos']) as name
    union all select 'expense', unnest(array['Servicios', 'Sueldos y honorarios', 'Mantenimiento', 'Material deportivo',
      'Viajes', 'Ligas y árbitros', 'Gastos bancarios', 'Otros gastos'])) v on conflict do nothing;

revoke execute on all functions in schema app from public;
