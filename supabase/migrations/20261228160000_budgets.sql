-- E5 · Presupuestos, solicitudes de gasto, aprobación, pago, rendición y aportes para eventos.
-- Aprobar reserva presupuesto y no mueve la caja; pagar mueve la caja; rendir no mueve nada.
-- Los estados sólo cambian en app.move_expense. Lo comprometido y lo disponible se calculan, no se guardan.

insert into app.permissions (key, module, description, sort) values
  ('budgets.read', 'Presupuestos y gastos', 'Ver presupuestos, solicitudes y rendiciones', 100),
  ('budgets.manage', 'Presupuestos y gastos', 'Crear presupuestos y autorizar ampliaciones o recortes', 101),
  ('expenses.request', 'Presupuestos y gastos', 'Pedir gastos, armar viajes o eventos y rendir', 102),
  ('expenses.approve', 'Presupuestos y gastos', 'Aprobar, observar o rechazar gastos', 103);

-- La administración configura el club, pero no aprueba gastos por el solo hecho de administrar.
insert into app.role_template_permissions (template_key, permission_key)
  select 'admin', unnest(array['budgets.read','budgets.manage','expenses.request'])
  union all select 'board', unnest(array['budgets.read','budgets.manage','expenses.approve'])
  union all select 'treasurer', unnest(array['budgets.read','expenses.request'])
  union all select 'committee', unnest(array['budgets.read','expenses.request'])
  union all select 'auditor', 'budgets.read'
on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r
  join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key in ('budgets.read','budgets.manage','expenses.request','expenses.approve') on conflict do nothing;

create table app.expense_settings (
  tenant_id uuid primary key references app.tenants (id) on delete restrict,
  -- Desde este importe aprueban dos personas distintas. Vacío: siempre alcanza con una.
  second_approval_minor bigint check (second_approval_minor > 0),
  allow_self_approval boolean not null default false
);

create table app.budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 80),
  -- Vacío: es de todo el club y no lo ve quien tiene permiso sólo sobre una disciplina.
  sport_id uuid,
  starts_on date not null,
  ends_on date not null,
  authorized_minor bigint not null check (authorized_minor between 1 and 100000000000),
  is_active boolean not null default true,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  check (ends_on > starts_on)
);

create table app.budget_adjustments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  budget_id uuid not null,
  amount_minor bigint not null check (amount_minor <> 0 and abs(amount_minor) <= 100000000000),
  reason text not null check (length(reason) between 3 and 300),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, budget_id) references app.budgets (tenant_id, id)
);
create index budget_adjustments_budget_idx on app.budget_adjustments (tenant_id, budget_id);
create trigger append_only before update or delete on app.budget_adjustments for each row execute function app.reject_change();

create table app.club_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 80),
  sport_id uuid,
  occurs_on date not null,
  is_active boolean not null default true,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id)
);

create table app.expense_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  number int not null,
  budget_id uuid not null,
  event_id uuid,
  category_id uuid not null,
  title text not null check (length(trim(title)) between 3 and 120),
  reason text not null check (length(trim(reason)) between 3 and 1000),
  supplier text check (length(supplier) <= 120),
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  needed_on date,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'observed', 'rejected', 'approved', 'settling', 'settled', 'cancelled')),
  -- Parte aprobada que no se va a gastar: vuelve al presupuesto.
  released_minor bigint not null default 0,
  round int not null default 0,
  submitted_by uuid references app.users (id),
  settled_by uuid references app.users (id),
  requester text not null default '',
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, budget_id) references app.budgets (tenant_id, id),
  foreign key (tenant_id, event_id) references app.club_events (tenant_id, id),
  foreign key (tenant_id, category_id) references app.financial_categories (tenant_id, id),
  check (released_minor between 0 and amount_minor)
);
create index expense_requests_budget_idx on app.expense_requests (tenant_id, budget_id);
create index expense_requests_event_idx on app.expense_requests (tenant_id, event_id) where event_id is not null;

create table app.expense_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  request_id uuid not null,
  round int not null,
  approver_id uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, request_id) references app.expense_requests (tenant_id, id),
  constraint expense_approvals_once unique (tenant_id, request_id, round, approver_id)
);
create trigger append_only before update or delete on app.expense_approvals for each row execute function app.reject_change();

create table app.expense_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  request_id uuid not null,
  action text not null,
  note text check (length(note) <= 500),
  amount_minor bigint,
  actor_id uuid not null references app.users (id),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (tenant_id, request_id) references app.expense_requests (tenant_id, id)
);
create index expense_events_request_idx on app.expense_events (tenant_id, request_id, created_at);
create trigger append_only before update or delete on app.expense_events for each row execute function app.reject_change();

create table app.expense_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  request_id uuid not null,
  kind text not null check (kind in ('quote', 'receipt')),
  description text not null check (length(trim(description)) between 2 and 200),
  number text check (length(number) <= 60),
  issued_on date,
  amount_minor bigint check (amount_minor between 1 and 100000000000),
  file_path text,
  file_mime text check (file_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  foreign key (tenant_id, request_id) references app.expense_requests (tenant_id, id),
  check ((file_path is null) = (file_mime is null)),
  check (kind = 'quote' or (amount_minor is not null and issued_on is not null and (file_path is not null or number is not null)))
);
create index expense_documents_request_idx on app.expense_documents (tenant_id, request_id) where removed_at is null;

alter table app.cash_entries add column expense_request_id uuid,
  add foreign key (tenant_id, expense_request_id) references app.expense_requests (tenant_id, id),
  add constraint cash_entries_expense_check check (expense_request_id is null or kind = 'expense');
create index cash_entries_expense_idx on app.cash_entries (tenant_id, expense_request_id) where expense_request_id is not null;

-- Un aporte es un cargo común atado a un evento: una vez por persona y evento.
alter table app.charges add column event_id uuid,
  add foreign key (tenant_id, event_id) references app.club_events (tenant_id, id),
  add constraint charges_event_check check (event_id is null or kind = 'manual');
create unique index charges_event_key on app.charges (tenant_id, event_id, person_id) where event_id is not null and voided_at is null;

alter table app.receipt_counters add column last_expense int not null default 0;

-- ───────────────────────── Alcances y cálculos ─────────────────────────

create or replace function app.my_scoped_permissions() returns setof text language sql stable security definer set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid() and ra.branch_id is null and app.is_member()
    and rp.permission_key in ('sports.manage', 'enrollments.read', 'enrollments.manage', 'budgets.read', 'expenses.request', 'expenses.approve')
$$;

create function app.budgets_with(permission text) returns setof uuid language sql stable security definer set search_path = '' as $$
  select b.id from app.budgets b where b.tenant_id = app.tid()
    and (app.can(permission) or b.sport_id in (select app.sports_with(permission)))
$$;

create function app.expense_paid(p_request uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_minor), 0)::bigint from app.cash_entries
  where tenant_id = app.tid() and expense_request_id = p_request and reversed_at is null
$$;

-- Autorizado + ajustes - lo aprobado que no se liberó (esté pagado o por pagar).
create function app.budget_available(p_budget uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select (b.authorized_minor
    + coalesce((select sum(a.amount_minor) from app.budget_adjustments a where a.tenant_id = b.tenant_id and a.budget_id = b.id), 0)
    - coalesce((select sum(r.amount_minor - r.released_minor) from app.expense_requests r
        where r.tenant_id = b.tenant_id and r.budget_id = b.id and r.status in ('approved', 'settling', 'settled')), 0))::bigint
  from app.budgets b where b.tenant_id = app.tid() and b.id = p_budget
$$;

create function app.number_expense() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from app.financial_categories c where c.tenant_id = new.tenant_id and c.id = new.category_id and c.kind = 'expense') then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    insert into app.receipt_counters as c (tenant_id, last_expense) values (new.tenant_id, 1)
      on conflict (tenant_id) do update set last_expense = c.last_expense + 1 returning last_expense into new.number;
    select full_name into new.requester from app.users where id = new.created_by;
  end if;
  return new;
end $$;
create trigger number_expense before insert or update of category_id on app.expense_requests for each row execute function app.number_expense();

create function app.check_adjustment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from app.budgets where tenant_id = new.tenant_id and id = new.budget_id for update;
  if app.budget_available(new.budget_id) + new.amount_minor < 0 then raise exception 'budget_exceeded' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger check_adjustment before insert on app.budget_adjustments for each row execute function app.check_adjustment();

create function app.check_expense_document() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  select status into v_status from app.expense_requests where tenant_id = new.tenant_id and id = new.request_id for update;
  if (new.kind = 'quote' and v_status not in ('draft', 'submitted', 'observed')) or (new.kind = 'receipt' and v_status <> 'approved') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_expense_document before insert or update on app.expense_documents for each row execute function app.check_expense_document();

-- Pagar un gasto aprobado: hasta lo pendiente, con la solicitud bloqueada. Durante la rendición no se paga ni se revierte.
create or replace function app.check_entry() returns trigger language plpgsql security definer set search_path = '' as $$
declare r app.expense_requests;
begin
  if new.expense_request_id is not null then
    select * into r from app.expense_requests where tenant_id = new.tenant_id and id = new.expense_request_id for update;
    if r.status in ('settling', 'settled') then raise exception 'expense_in_settlement' using errcode = 'P0001'; end if;
    if r.status <> 'approved' then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
    if tg_op = 'INSERT' then
      if app.expense_paid(r.id) + new.amount_minor > r.amount_minor - r.released_minor then
        raise exception 'expense_overpaid' using errcode = 'P0001';
      end if;
      new.category_id := r.category_id;
      select sport_id into new.sport_id from app.budgets where tenant_id = r.tenant_id and id = r.budget_id;
    end if;
  end if;
  if tg_op = 'INSERT' then
    if new.category_id is not null and not exists (select 1 from app.financial_categories c
        where c.tenant_id = new.tenant_id and c.id = new.category_id and c.kind = new.kind and (c.is_active or r.id is not null)) then
      raise exception 'invalid_input' using errcode = 'P0001';
    end if;
  elsif exists (select 1 from app.payments p where p.tenant_id = new.tenant_id and p.entry_id = new.id and p.reversed_at is null) then
    raise exception 'entry_identified' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Único lugar donde una solicitud cambia de estado. Bloquea la solicitud y, para aprobar, también el presupuesto.
create function app.move_expense(p_id uuid, p_action text, p_note text) returns text language plpgsql security definer set search_path = '' as $$
declare
  r app.expense_requests;
  b app.budgets;
  s app.expense_settings;
  v_requests boolean;
  v_approves boolean;
  v_reviews boolean;
  v_note text := nullif(trim(p_note), '');
  v_paid bigint;
  v_receipts bigint;
  v_amount bigint;
  v_self boolean;
begin
  if not p_id in (select q.id from app.expense_requests q where q.tenant_id = app.tid() and q.budget_id in (select app.budgets_with('budgets.read'))) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into r from app.expense_requests where tenant_id = app.tid() and id = p_id for update;
  select * into b from app.budgets where tenant_id = r.tenant_id and id = r.budget_id;
  select * into s from app.expense_settings where tenant_id = r.tenant_id;
  v_requests := b.id in (select app.budgets_with('expenses.request'));
  v_approves := b.id in (select app.budgets_with('expenses.approve'));
  v_reviews := v_approves or app.can('cash.manage');
  v_self := not coalesce(s.allow_self_approval, false);

  if (p_action in ('submit', 'withdraw', 'settle') and not v_requests) or (p_action in ('approve', 'observe', 'reject', 'release') and not v_approves)
    or (p_action in ('accept', 'return') and not v_reviews) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_action in ('observe', 'reject', 'release', 'return') and v_note is null then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not (case p_action
      when 'submit' then r.status in ('draft', 'observed') when 'withdraw' then r.status in ('draft', 'submitted', 'observed')
      when 'approve' then r.status = 'submitted' when 'observe' then r.status = 'submitted' when 'reject' then r.status = 'submitted'
      when 'release' then r.status = 'approved' when 'settle' then r.status = 'approved'
      when 'accept' then r.status = 'settling' when 'return' then r.status in ('settling', 'settled') else false end) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_action in ('submit', 'approve') and not b.is_active then raise exception 'budget_closed' using errcode = 'P0001'; end if;
  v_paid := app.expense_paid(r.id);

  if p_action = 'submit' then
    r.status := 'submitted'; r.round := r.round + 1; r.submitted_by := app.uid(); v_amount := r.amount_minor;
  elsif p_action = 'withdraw' then
    r.status := 'cancelled';
  elsif p_action = 'approve' then
    if v_self and app.uid() in (r.created_by, r.submitted_by) then raise exception 'self_approval' using errcode = 'P0001'; end if;
    perform 1 from app.budgets where tenant_id = r.tenant_id and id = r.budget_id for update;
    if app.budget_available(r.budget_id) < r.amount_minor then raise exception 'budget_exceeded' using errcode = 'P0001'; end if;
    insert into app.expense_approvals (tenant_id, request_id, round, approver_id) values (r.tenant_id, r.id, r.round, app.uid());
    v_amount := r.amount_minor;
    if (select count(*) from app.expense_approvals a where a.tenant_id = r.tenant_id and a.request_id = r.id and a.round = r.round)
        >= (case when r.amount_minor >= s.second_approval_minor then 2 else 1 end) then
      r.status := 'approved';
    end if;
  elsif p_action = 'observe' then r.status := 'observed';
  elsif p_action = 'reject' then r.status := 'rejected';
  elsif p_action = 'release' then
    v_amount := r.amount_minor - r.released_minor - v_paid;
    if v_amount <= 0 then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
    r.released_minor := r.released_minor + v_amount;
    if v_paid = 0 then r.status := 'cancelled'; end if;
  elsif p_action = 'settle' then
    if v_paid = 0 or v_paid < r.amount_minor - r.released_minor then raise exception 'expense_unpaid' using errcode = 'P0001'; end if;
    select sum(amount_minor) into v_receipts from app.expense_documents
      where tenant_id = r.tenant_id and request_id = r.id and kind = 'receipt' and removed_at is null;
    if v_receipts is null then raise exception 'settlement_empty' using errcode = 'P0001'; end if;
    if v_receipts < v_paid and v_note is null then raise exception 'settlement_short' using errcode = 'P0001'; end if;
    r.status := 'settling'; r.settled_by := app.uid(); v_amount := v_receipts;
  elsif p_action = 'accept' then
    if v_self and app.uid() = r.settled_by then raise exception 'self_approval' using errcode = 'P0001'; end if;
    r.status := 'settled';
  elsif p_action = 'return' then r.status := 'approved';
  end if;

  update app.expense_requests set status = r.status, round = r.round, submitted_by = r.submitted_by, settled_by = r.settled_by, released_minor = r.released_minor
    where tenant_id = r.tenant_id and id = r.id;
  insert into app.expense_events (tenant_id, request_id, action, note, amount_minor, actor_id)
    values (r.tenant_id, r.id, case when p_action = 'approve' and r.status = 'submitted' then 'first_approval' else p_action end, v_note, v_amount, app.uid());
  return r.status;
end $$;

-- El historial muestra nombres aunque quien mira no pueda ver la lista de usuarios.
create function app.expense_history(p_id uuid) returns table (id uuid, action text, note text, amount_minor bigint, actor text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, e.action, e.note, e.amount_minor, u.full_name, e.created_at
  from app.expense_events e join app.users u on u.id = e.actor_id join app.expense_requests r on r.tenant_id = e.tenant_id and r.id = e.request_id
  where e.tenant_id = app.tid() and e.request_id = p_id and r.budget_id in (select app.budgets_with('budgets.read')) order by e.created_at, e.id
$$;

-- Totales de aportes sin decir quién debe: la subcomisión no ve la deuda de cada familia.
create function app.event_contributions(p_event uuid) returns table (people int, expected bigint, collected bigint)
language sql stable security definer set search_path = '' as $$
  select count(*)::int, coalesce(sum(c.net_minor), 0)::bigint, coalesce(sum(p.paid), 0)::bigint
  from app.charges c join app.club_events e on e.tenant_id = c.tenant_id and e.id = c.event_id
  left join lateral (select sum(a.amount_minor) as paid from app.payment_allocations a
    where a.tenant_id = c.tenant_id and a.charge_id = c.id and a.released_at is null) p on true
  where c.tenant_id = app.tid() and c.event_id = p_event and c.voided_at is null
    and (app.can('budgets.read') or e.sport_id in (select app.sports_with('budgets.read')))
$$;

-- ───────────────────────── RLS ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['expense_settings','budgets','budget_adjustments','club_events','expense_requests','expense_approvals','expense_events','expense_documents']
  loop execute format('alter table app.%I enable row level security', t); end loop;
end $$;

grant select, insert, update (second_approval_minor, allow_self_approval) on app.expense_settings to app_server;
create policy read on app.expense_settings for select to app_server using (
  tenant_id = (select app.tid()) and 'budgets.read' in (select app.my_scoped_permissions()));
create policy add on app.expense_settings for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('settings.manage')));
create policy edit on app.expense_settings for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('settings.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert, update (name, is_active) on app.budgets to app_server;
create policy read on app.budgets for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('budgets.read')) or sport_id in (select app.sports_with('budgets.read'))));
create policy add on app.budgets for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('budgets.manage')) and created_by = (select app.uid()));
create policy edit on app.budgets for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('budgets.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert on app.budget_adjustments to app_server;
create policy read on app.budget_adjustments for select to app_server using (
  tenant_id = (select app.tid()) and budget_id in (select app.budgets_with('budgets.read')));
create policy add on app.budget_adjustments for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('budgets.manage')) and created_by = (select app.uid()));

grant select, insert, update (is_active) on app.club_events to app_server;
create policy read on app.club_events for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('budgets.read')) or sport_id in (select app.sports_with('budgets.read'))));
create policy add on app.club_events for insert to app_server with check (tenant_id = (select app.tid()) and created_by = (select app.uid())
  and ((select app.can('expenses.request')) or sport_id in (select app.sports_with('expenses.request'))));
create policy edit on app.club_events for update to app_server
  using (tenant_id = (select app.tid()) and ((select app.can('expenses.request')) or sport_id in (select app.sports_with('expenses.request'))))
  with check (tenant_id = (select app.tid()));

-- El estado y lo liberado no se pueden escribir directamente.
grant select, insert (id, tenant_id, number, budget_id, event_id, category_id, title, reason, supplier, amount_minor, needed_on, created_by),
  update (budget_id, event_id, category_id, title, reason, supplier, amount_minor, needed_on) on app.expense_requests to app_server;
create policy read on app.expense_requests for select to app_server using (
  tenant_id = (select app.tid()) and budget_id in (select app.budgets_with('budgets.read')));
create policy add on app.expense_requests for insert to app_server with check (
  tenant_id = (select app.tid()) and budget_id in (select app.budgets_with('expenses.request')) and created_by = (select app.uid()));
create policy edit on app.expense_requests for update to app_server
  using (tenant_id = (select app.tid()) and budget_id in (select app.budgets_with('expenses.request')) and status in ('draft', 'observed'))
  with check (tenant_id = (select app.tid()) and budget_id in (select app.budgets_with('expenses.request')));

grant select on app.expense_approvals to app_server;
create policy read on app.expense_approvals for select to app_server using (
  tenant_id = (select app.tid()) and request_id in (select r.id from app.expense_requests r));
-- expense_events se lee con app.expense_history.

grant select, insert, update (removed_at) on app.expense_documents to app_server;
create policy read on app.expense_documents for select to app_server using (
  tenant_id = (select app.tid()) and request_id in (select r.id from app.expense_requests r));
create policy add on app.expense_documents for insert to app_server with check (
  tenant_id = (select app.tid()) and created_by = (select app.uid()) and removed_at is null
  and request_id in (select r.id from app.expense_requests r where r.budget_id in (select app.budgets_with('expenses.request'))));
create policy remove on app.expense_documents for update to app_server
  using (tenant_id = (select app.tid()) and removed_at is null
    and request_id in (select r.id from app.expense_requests r where r.budget_id in (select app.budgets_with('expenses.request'))))
  with check (tenant_id = (select app.tid()));

-- Quien ve una solicitud ve sus pagos, aunque no vea el resto de la caja.
create policy expense on app.cash_entries for select to app_server using (
  tenant_id = (select app.tid()) and expense_request_id in (select r.id from app.expense_requests r));
-- Para pedir un gasto hay que poder elegir el concepto.
drop policy read on app.financial_categories;
create policy read on app.financial_categories for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('cash.read')) or 'budgets.read' in (select app.my_scoped_permissions())));

create view app.expense_balances with (security_invoker = true) as
  select r.*, b.name as budget, b.sport_id, app.expense_paid(r.id) as paid_minor,
    case when r.status in ('approved', 'settling', 'settled') then r.amount_minor - r.released_minor - app.expense_paid(r.id) else 0 end::bigint as pending_minor,
    (select coalesce(sum(d.amount_minor), 0) from app.expense_documents d
      where d.tenant_id = r.tenant_id and d.request_id = r.id and d.kind = 'receipt' and d.removed_at is null)::bigint as receipts_minor
  from app.expense_requests r join app.budgets b on b.tenant_id = r.tenant_id and b.id = r.budget_id;

create view app.budget_balances with (security_invoker = true) as
  select b.*, coalesce(j.total, 0)::bigint as adjustments_minor, coalesce(x.paid, 0)::bigint as executed_minor, coalesce(x.pending, 0)::bigint as committed_minor,
    (b.authorized_minor + coalesce(j.total, 0) - coalesce(x.paid, 0) - coalesce(x.pending, 0))::bigint as available_minor
  from app.budgets b
  left join lateral (select sum(a.amount_minor) as total from app.budget_adjustments a where a.tenant_id = b.tenant_id and a.budget_id = b.id) j on true
  left join lateral (select sum(e.paid_minor) as paid, sum(e.pending_minor) as pending from app.expense_balances e
    where e.tenant_id = b.tenant_id and e.budget_id = b.id and e.status in ('approved', 'settling', 'settled')) x on true;
grant select on app.expense_balances, app.budget_balances to app_server;

revoke execute on all functions in schema app from public;
grant execute on function app.budgets_with(text), app.expense_paid(uuid), app.move_expense(uuid, text, text), app.expense_history(uuid),
  app.event_contributions(uuid) to app_server;
