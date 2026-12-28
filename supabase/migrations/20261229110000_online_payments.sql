-- E9 · Pago en línea. Cada club cobra en su propia cuenta de Mercado Pago: la plataforma nunca recibe ese dinero.
-- Nada se acredita por lo que diga el navegador ni el cuerpo de una notificación: el servidor consulta la orden y recién ahí asienta.
-- La misma función resuelve notificación, regreso del pagador y control periódico, por eso repetirla o desordenarla no cambia el resultado.

insert into app.permissions (key, module, description, sort, needs_mfa, feature) values
  ('payments.online', 'Cuotas y pagos', 'Conectar la cuenta de cobro en línea, devolver pagos y revisar diferencias', 84, true, 'online_payments');
insert into app.role_template_permissions (template_key, permission_key) values ('admin', 'payments.online'), ('treasurer', 'payments.online') on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key = 'payments.online' on conflict do nothing;

create table app.payment_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  provider_user_id text not null check (length(provider_user_id) between 1 and 40),
  is_test boolean not null,
  -- Cifrados por el servidor con una clave que no está en la base.
  access_cipher text,
  refresh_cipher text,
  expires_at timestamptz not null,
  refresh_after timestamptz not null default now(),
  cash_account_id uuid not null,
  is_paused boolean not null default false,
  connected_by uuid not null references app.users (id),
  connected_at timestamptz not null default now(),
  disconnected_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, cash_account_id) references app.cash_accounts (tenant_id, id),
  check ((disconnected_at is null) = (access_cipher is not null)),
  check ((disconnected_at is null) = (refresh_cipher is not null))
);
create unique index payment_connections_club_key on app.payment_connections (tenant_id) where disconnected_at is null;
-- El club de una notificación sale de la cuenta que cobró: no puede haber dos.
create unique index payment_connections_account_key on app.payment_connections (provider_user_id) where disconnected_at is null;

-- Pedido de autorización en curso. Un solo uso, diez minutos, atado a la cuenta que lo inició.
create table app.online_states (
  state_hash text primary key,
  tenant_id uuid not null references app.tenants (id) on delete cascade,
  user_id uuid not null references app.users (id),
  verifier text not null check (length(verifier) between 43 and 128),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

create table app.online_payments (
  -- Es también la referencia externa y la clave de idempotencia ante el proveedor.
  id uuid primary key,
  tenant_id uuid not null,
  connection_id uuid not null,
  payer_id uuid not null,
  charge_ids uuid[] not null check (cardinality(charge_ids) between 1 and 200),
  amount_minor bigint not null check (amount_minor between 1 and 100000000000),
  currency text not null default 'ARS',
  status text not null default 'created' check (status in ('created', 'pending', 'review', 'approved', 'rejected', 'cancelled', 'refunded', 'charged_back')),
  order_id text check (length(order_id) <= 80),
  checkout_url text check (length(checkout_url) <= 2000),
  payment_id uuid,
  refunded_minor bigint not null default 0,
  -- Lo que el proveedor descuenta va aparte: la cuota se cancela por el total que pagó la familia.
  fee_minor bigint not null default 0 check (fee_minor >= 0),
  withheld_minor bigint not null default 0 check (withheld_minor >= 0),
  fee_entry_id uuid,
  withheld_entry_id uuid,
  issue text check (issue in ('amount', 'partial_refund')),
  issue_note text check (length(issue_note) between 3 and 300),
  issue_resolved_at timestamptz,
  issue_resolved_by uuid references app.users (id),
  provider_updated_at timestamptz,
  next_check_at timestamptz default now() + interval '5 minutes',
  checks int not null default 0,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  credited_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, connection_id) references app.payment_connections (tenant_id, id),
  foreign key (tenant_id, payer_id) references app.people (tenant_id, id),
  foreign key (tenant_id, payment_id) references app.payments (tenant_id, id),
  foreign key (tenant_id, fee_entry_id) references app.cash_entries (tenant_id, id),
  foreign key (tenant_id, withheld_entry_id) references app.cash_entries (tenant_id, id),
  check (status not in ('approved') or payment_id is not null)
);
create unique index online_payments_order_key on app.online_payments (order_id) where order_id is not null;
create unique index online_payments_payment_key on app.online_payments (payment_id) where payment_id is not null;
create index online_payments_club_idx on app.online_payments (tenant_id, created_at desc);
create index online_payments_due_idx on app.online_payments (next_check_at) where next_check_at is not null;
create trigger require_feature before insert on app.online_payments for each row execute function app.require_feature('online_payments');

-- Qué avisó el proveedor. Sin el cuerpo: trae datos del pagador.
create table app.payment_events (
  id text primary key check (length(id) = 64),
  tenant_id uuid references app.tenants (id) on delete restrict,
  order_id text not null check (length(order_id) <= 80),
  action text not null check (length(action) <= 60),
  outcome text not null default 'received' check (length(outcome) <= 30),
  hits int not null default 1,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index payment_events_order_idx on app.payment_events (order_id);

alter table app.payments drop constraint payments_method_check, add constraint payments_method_check check (method in ('cash', 'transfer', 'deposit', 'other', 'online'));
-- Un pago en línea no se carga ni se revierte a mano: sigue lo que pasó en la cuenta del proveedor.
create policy no_manual_online on app.payments as restrictive for insert to app_server with check (method <> 'online');
create policy no_manual_reversal on app.payments as restrictive for update to app_server using (method <> 'online');

-- ───────────────────────── Cuenta del club ─────────────────────────

create function app.require_online() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can('payments.online') then raise exception 'forbidden' using errcode = 'P0001'; end if;
end $$;

create function app.start_connection(p_state_hash text, p_verifier text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_online();
  delete from app.online_states where expires_at < now() or (tenant_id = app.tid() and user_id = app.uid());
  insert into app.online_states (state_hash, tenant_id, user_id, verifier) values (p_state_hash, app.tid(), app.uid(), p_verifier);
end $$;

-- El regreso no trae el club: sale de lo que esta misma cuenta inició.
create function app.take_connection_state(p_state_hash text) returns table (tenant_id uuid, slug text, verifier text) language sql security definer set search_path = '' as $$
  with taken as (delete from app.online_states s where s.state_hash = p_state_hash and s.user_id = app.uid() and s.expires_at > now() returning s.tenant_id, s.verifier)
  select k.tenant_id, t.slug, k.verifier from taken k join app.tenants t on t.id = k.tenant_id
$$;

create function app.save_connection(p_account text, p_test boolean, p_access text, p_refresh text, p_expires timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare c app.payment_connections; v_cash uuid;
begin
  perform app.require_online();
  perform app.lock_payments(app.tid());
  select * into c from app.payment_connections where tenant_id = app.tid() and disconnected_at is null for update;
  if found and c.provider_user_id <> p_account then raise exception 'connection_exists' using errcode = 'P0001'; end if;
  if found then
    update app.payment_connections set access_cipher = p_access, refresh_cipher = p_refresh, expires_at = p_expires, refresh_after = now(), is_test = p_test where id = c.id;
  else
    -- Caja propia: el saldo de Mercado Pago no se mezcla con el del banco.
    insert into app.cash_accounts (tenant_id, name, kind) values (app.tid(), 'Mercado Pago', 'wallet') on conflict do nothing;
    update app.cash_accounts set is_active = true where tenant_id = app.tid() and lower(name) = 'mercado pago' returning id into v_cash;
    insert into app.payment_connections (tenant_id, provider_user_id, is_test, access_cipher, refresh_cipher, expires_at, cash_account_id, connected_by)
      values (app.tid(), p_account, p_test, p_access, p_refresh, p_expires, v_cash, app.uid());
  end if;
  perform app.log_event('online.connected', 'tenant', app.tid());
end $$;

create function app.pause_online(p_paused boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_online();
  update app.payment_connections set is_paused = p_paused where tenant_id = app.tid() and disconnected_at is null and is_paused <> p_paused;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  perform app.log_event(case when p_paused then 'online.paused' else 'online.resumed' end, 'tenant', app.tid());
end $$;

-- Con pagos sin definir no se desconecta: sin la autorización no habría cómo saber si se acreditaron.
create function app.disconnect_online() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_online();
  perform app.lock_payments(app.tid());
  if exists (select 1 from app.online_payments where tenant_id = app.tid() and order_id is not null and status in ('created', 'pending', 'review')) then
    raise exception 'online_open' using errcode = 'P0001';
  end if;
  update app.payment_connections set disconnected_at = now(), access_cipher = null, refresh_cipher = null where tenant_id = app.tid() and disconnected_at is null;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  update app.online_payments set next_check_at = null where tenant_id = app.tid();
  perform app.log_event('online.disconnected', 'tenant', app.tid());
end $$;

-- ───────────────────────── Iniciar un pago ─────────────────────────

create function app.online_available() returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and app.feature_on(app.tid(), 'online_payments')
    and exists (select 1 from app.payment_connections where tenant_id = app.tid() and disconnected_at is null and not is_paused)
$$;

-- El importe lo calcula la base con el saldo del momento. Sin p_amount se paga el total de lo elegido.
create function app.start_online_payment(p_id uuid, p_charges uuid[], p_amount bigint) returns table (id uuid, order_id text, checkout_url text, amount_minor bigint, access_cipher text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c app.payment_connections; v_payer uuid; v_total bigint; v_count int; v_charges uuid[] := array(select distinct x from unnest(p_charges) x order by x); o app.online_payments;
begin
  if not app.online_available() then raise exception 'online_unavailable' using errcode = 'P0001'; end if;
  perform app.lock_payments(app.tid());
  select * into c from app.payment_connections k where k.tenant_id = app.tid() and k.disconnected_at is null and not k.is_paused;
  if not found then raise exception 'online_unavailable' using errcode = 'P0001'; end if;
  select l.person_id into v_payer from app.person_user_links l where l.tenant_id = app.tid() and l.user_id = app.uid() and l.revoked_at is null;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  select coalesce(sum(b.balance_minor), 0), count(*) into v_total, v_count from app.charge_balances b
    where b.tenant_id = app.tid() and b.id = any(v_charges) and b.voided_at is null and b.balance_minor > 0 and b.person_id in (select app.accessible_person_ids());
  if v_count = 0 or v_count <> cardinality(v_charges) then raise exception 'over_allocated' using errcode = 'P0001'; end if;
  if coalesce(p_amount, v_total) not between 1 and v_total then raise exception 'online_amount' using errcode = 'P0001'; end if;
  if exists (select 1 from app.online_payments y where y.tenant_id = app.tid() and y.status in ('pending', 'review') and y.issue_resolved_at is null and y.charge_ids && v_charges) then
    raise exception 'online_in_progress' using errcode = 'P0001';
  end if;
  -- Volver a tocar el botón lleva al mismo pago, no a otro.
  select * into o from app.online_payments y where y.tenant_id = app.tid() and y.created_by = app.uid() and y.connection_id = c.id and y.status = 'created' and y.checkout_url is not null
    and y.charge_ids = v_charges and y.amount_minor = coalesce(p_amount, v_total) and y.created_at > now() - interval '23 hours' order by y.created_at desc limit 1;
  if not found then
    insert into app.online_payments (id, tenant_id, connection_id, payer_id, charge_ids, amount_minor, created_by)
      values (p_id, app.tid(), c.id, v_payer, v_charges, coalesce(p_amount, v_total), app.uid()) returning * into o;
    perform app.log_event('online.started', 'online_payment', p_id, null, jsonb_build_object('amount_minor', o.amount_minor::text));
  end if;
  return query select o.id, o.order_id, o.checkout_url, o.amount_minor, c.access_cipher;
end $$;

create function app.set_online_order(p_id uuid, p_order text, p_url text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update app.online_payments set order_id = p_order, checkout_url = p_url where tenant_id = app.tid() and id = p_id and created_by = app.uid() and order_id is null;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
end $$;

-- ───────────────────────── Asentar lo que informó el proveedor ─────────────────────────

-- Comisión o retención como gasto de la misma caja. Si el proveedor la corrige o la devuelve, se revierte y se asienta la nueva.
create function app.sync_online_cost(o app.online_payments, p_entry uuid, p_amount bigint, p_category text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_old bigint; v_category uuid; v_id uuid; c app.payment_connections;
begin
  select amount_minor into v_old from app.cash_entries where tenant_id = o.tenant_id and id = p_entry and reversed_at is null;
  if coalesce(v_old, 0) = p_amount then return p_entry; end if;
  if v_old is not null then
    update app.cash_entries set reversed_at = now(), reverse_reason = 'Lo corrigió Mercado Pago' where tenant_id = o.tenant_id and id = p_entry;
  end if;
  if p_amount = 0 then return null; end if;
  select * into c from app.payment_connections where id = o.connection_id;
  insert into app.financial_categories (tenant_id, kind, name) values (o.tenant_id, 'expense', p_category) on conflict do nothing;
  update app.financial_categories set is_active = true where tenant_id = o.tenant_id and kind = 'expense' and lower(name) = lower(p_category) returning id into v_category;
  insert into app.cash_entries (tenant_id, kind, cash_account_id, category_id, amount_minor, occurred_on, description, counterpart, reference, idempotency_key, created_by)
    values (o.tenant_id, 'expense', c.cash_account_id, v_category, p_amount, app.today(), p_category || ' de un pago en línea', 'Mercado Pago', o.order_id, gen_random_uuid(), c.connected_by) returning id into v_id;
  return v_id;
end $$;

create function app.online_event(o app.online_payments, p_action text) returns void language sql security definer set search_path = '' as $$
  insert into app.audit_events (tenant_id, action, entity_type, entity_id, changes) values (o.tenant_id, p_action, 'online_payment', o.id, jsonb_build_object('amount_minor', o.amount_minor::text))
$$;
create function app.notify_online_staff(o app.online_payments, p_title text, p_key text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(o.tenant_id, array(select app.staff_with(o.tenant_id, 'payments.online', null)), 'billing', p_title, 'Entrá para ver el detalle.',
    (select '/app/' || slug || '/billing/online' from app.tenants where id = o.tenant_id), 'online:' || o.id || ':' || p_key, null, true);
end $$;

-- p_state ya viene traducido a nuestros estados; importes y moneda, tal como los informó el proveedor.
create function app.apply_online_order(p_account text, p_reference uuid, p_order text, p_state text, p_amount bigint, p_paid bigint, p_currency text, p_refunded bigint,
  p_fee bigint, p_withheld bigint, p_paid_on date, p_updated timestamptz) returns text language plpgsql security definer set search_path = '' as $$
declare o app.online_payments; c app.payment_connections; pay app.payments; v_on date; v_left bigint; v_part bigint; r record;
begin
  perform app.assert_background();
  select k.* into c from app.payment_connections k where k.provider_user_id = p_account and k.disconnected_at is null;
  if not found then return 'unknown_account'; end if;
  -- El club es el de la cuenta que cobró. Una referencia de otro club no se encuentra.
  perform app.lock_payments(c.tenant_id);
  select * into o from app.online_payments where tenant_id = c.tenant_id and id = p_reference for update;
  if not found or o.order_id is distinct from p_order then return 'unknown_order'; end if;
  if p_updated < o.provider_updated_at then return 'stale'; end if;
  select * into pay from app.payments where tenant_id = o.tenant_id and id = o.payment_id;

  if p_state = 'approved' then
    if p_currency <> o.currency or p_amount <> o.amount_minor or p_paid < o.amount_minor then
      if o.issue is distinct from 'amount' then
        update app.online_payments set status = case when payment_id is null then 'review' else status end, issue = 'amount', issue_note = null, issue_resolved_at = null, issue_resolved_by = null where id = o.id;
        perform app.online_event(o, 'online.review');
        perform app.notify_online_staff(o, 'Un pago en línea no coincide y hay que revisarlo', 'amount');
      end if;
      update app.online_payments set provider_updated_at = p_updated, next_check_at = now() + interval '1 day' where id = o.id;
      return 'review';
    end if;
    if pay.id is null or pay.reversed_at is not null then
      -- Sin pago todavía, o un contracargo que se resolvió a favor del club.
      select greatest(p_paid_on, max(k.through_on) + 1) into v_on from app.cash_closings k where k.tenant_id = o.tenant_id and k.cash_account_id = c.cash_account_id and k.reopened_at is null;
      v_on := case when pay.id is null then coalesce(v_on, p_paid_on) else app.today() end;
      if v_on > app.today() then raise exception 'period_closed' using errcode = 'P0001'; end if;
      insert into app.payments (tenant_id, receipt_number, payer_id, amount_minor, method, cash_account_id, paid_on, reference, idempotency_key, created_by)
        values (o.tenant_id, 0, o.payer_id, o.amount_minor, 'online', c.cash_account_id, v_on, p_order, case when pay.id is null then o.id else gen_random_uuid() end, o.created_by) returning * into pay;
      -- De lo más viejo a lo más nuevo entre lo elegido. Si mientras tanto se pagó de otra forma, queda a favor.
      v_left := o.amount_minor;
      for r in select b.id, b.balance_minor from app.charge_balances b where b.tenant_id = o.tenant_id and b.id = any(o.charge_ids) and b.voided_at is null and b.balance_minor > 0 order by b.due_on, b.id loop
        exit when v_left = 0;
        v_part := least(v_left, r.balance_minor);
        insert into app.payment_allocations (tenant_id, payment_id, charge_id, amount_minor, created_by) values (o.tenant_id, pay.id, r.id, v_part, o.created_by);
        v_left := v_left - v_part;
      end loop;
      update app.online_payments set status = 'approved', payment_id = pay.id, credited_at = now() where id = o.id;
      perform app.online_event(o, 'online.credited');
      perform app.notify(o.tenant_id, array[o.created_by], 'billing', 'Se acreditó tu pago', 'Ya podés bajar el recibo desde el portal.', app.portal_path(o.tenant_id, '/account'), 'online:' || o.id || ':credited:' || pay.id, null, true);
    end if;
    if p_refunded > 0 and p_refunded <> o.refunded_minor then
      update app.online_payments set issue = 'partial_refund', issue_note = null, issue_resolved_at = null, issue_resolved_by = null where id = o.id;
      perform app.online_event(o, 'online.review');
      perform app.notify_online_staff(o, 'Se devolvió una parte de un pago en línea', 'partial:' || p_refunded);
    end if;
  elsif p_state in ('refunded', 'charged_back') then
    if pay.id is not null and pay.reversed_at is null then
      update app.payments set reversed_at = now(), reverse_reason = case when p_state = 'refunded' then 'Se devolvió en Mercado Pago' else 'Contracargo: quien pagó lo desconoció' end where tenant_id = o.tenant_id and id = pay.id;
    end if;
    if o.status <> p_state then
      update app.online_payments set status = p_state, issue = null, issue_note = null, issue_resolved_at = null, issue_resolved_by = null where id = o.id;
      perform app.online_event(o, 'online.' || p_state);
      if p_state = 'charged_back' then perform app.notify_online_staff(o, 'Desconocieron un pago en línea', 'charged_back'); end if;
      perform app.notify(o.tenant_id, array[o.created_by], 'billing', case when p_state = 'refunded' then 'Se devolvió tu pago' else 'Se anuló tu pago' end, 'Las cuotas que cubría vuelven a figurar pendientes.', app.portal_path(o.tenant_id, '/account'),
        'online:' || o.id || ':' || p_state || ':' || pg_current_xact_id()::text, null, true);
    end if;
  elsif pay.id is null then
    update app.online_payments set status = p_state where id = o.id;
  else
    -- Un estado anterior no deshace lo acreditado.
    return 'stale';
  end if;

  if pay.id is not null then
    update app.online_payments set fee_entry_id = app.sync_online_cost(o, o.fee_entry_id, coalesce(p_fee, o.fee_minor), 'Comisiones de cobro en línea'),
      withheld_entry_id = app.sync_online_cost(o, o.withheld_entry_id, coalesce(p_withheld, o.withheld_minor), 'Retenciones de cobro en línea') where id = o.id;
  end if;
  -- Lo que falta definir se vuelve a consultar cada vez más espaciado; lo acreditado, una vez por semana durante dos meses por si hubo devolución.
  update app.online_payments set provider_updated_at = p_updated, refunded_minor = p_refunded, fee_minor = coalesce(p_fee, fee_minor), withheld_minor = coalesce(p_withheld, withheld_minor),
    next_check_at = case when status in ('created', 'pending') then now() + least(interval '5 minutes' * power(2, least(checks, 8)), interval '12 hours')
      when status = 'approved' and credited_at > now() - interval '60 days' then now() + interval '7 days' end where id = o.id;
  return p_state;
end $$;

-- Deja constancia y programa la consulta: si el proceso se corta, la retoma el control periódico.
create function app.record_online_event(p_id text, p_account text, p_order text, p_action text) returns table (tenant_id uuid, access_cipher text, seen boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c app.payment_connections; v_done boolean;
begin
  perform app.assert_background();
  select k.* into c from app.payment_connections k where k.provider_user_id = p_account and k.disconnected_at is null;
  if not found then return; end if;
  -- El pago antes que el aviso, en el mismo orden que al asentar: al revés, dos avisos juntos se traban entre sí.
  perform 1 from app.online_payments o where o.tenant_id = c.tenant_id and o.order_id = p_order for update;
  insert into app.payment_events as e (id, tenant_id, order_id, action) values (p_id, c.tenant_id, p_order, left(p_action, 60))
    on conflict (id) do update set hits = e.hits + 1 returning e.processed_at is not null into v_done;
  if not v_done then update app.online_payments o set next_check_at = now(), checks = 0 where o.tenant_id = c.tenant_id and o.order_id = p_order; end if;
  return query select c.tenant_id, c.access_cipher, v_done;
end $$;
-- Una consulta responde por todos los avisos de esa orden que llegaron antes de hacerla.
create function app.close_online_events(p_order text, p_outcome text, p_before timestamptz) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_background();
  update app.payment_events set outcome = p_outcome, processed_at = now() where order_id = p_order and processed_at is null and received_at <= p_before;
end $$;

-- Dos procesos a la vez no consultan la misma orden.
create function app.claim_online_checks(p_limit int) returns table (order_id text, access_cipher text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.assert_background();
  -- Sin orden, la familia nunca llegó a la pantalla de pago.
  update app.online_payments set status = 'cancelled', next_check_at = null where order_id is null and status = 'created' and created_at < now() - interval '1 hour';
  return query with due as (
      select o.id, k.access_cipher from app.online_payments o join app.payment_connections k on k.id = o.connection_id and k.disconnected_at is null
      where o.next_check_at <= now() and o.order_id is not null order by o.next_check_at limit least(p_limit, 100) for update of o skip locked)
    update app.online_payments o set next_check_at = now() + interval '10 minutes', checks = o.checks + 1 from due where o.id = due.id returning o.order_id, due.access_cipher;
end $$;

create function app.online_order_access(p_id uuid) returns table (order_id text, access_cipher text, status text) language sql stable security definer set search_path = '' as $$
  select o.order_id, k.access_cipher, o.status from app.online_payments o join app.payment_connections k on k.id = o.connection_id and k.disconnected_at is null
  where o.tenant_id = app.tid() and o.id = p_id and o.order_id is not null and (o.created_by = app.uid() and app.is_member() or app.can('payments.online'))
$$;

create function app.request_online_refund(p_id uuid, p_reason text) returns table (order_id text, access_cipher text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.require_online();
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.online_payments o join app.payment_connections k on k.id = o.connection_id and k.disconnected_at is null where o.tenant_id = app.tid() and o.id = p_id and o.status = 'approved') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  perform app.log_event('online.refund_requested', 'online_payment', p_id, trim(p_reason));
  return query select x.order_id, x.access_cipher from app.online_order_access(p_id) x;
end $$;

create function app.resolve_online_issue(p_id uuid, p_note text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_online();
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update app.online_payments set issue_note = trim(p_note), issue_resolved_at = now(), issue_resolved_by = app.uid() where tenant_id = app.tid() and id = p_id and issue is not null and issue_resolved_at is null;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  perform app.log_event('online.issue_resolved', 'online_payment', p_id, trim(p_note));
end $$;

-- La autorización dura 180 días: se renueva un mes antes, para tener margen si falla.
create function app.claim_token_refresh() returns table (id uuid, refresh_cipher text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.assert_background();
  return query with due as (select k.id from app.payment_connections k where k.disconnected_at is null and k.expires_at < now() + interval '30 days' and k.refresh_after <= now() limit 20 for update skip locked)
    update app.payment_connections k set refresh_after = now() + interval '6 hours' from due where k.id = due.id returning k.id, k.refresh_cipher;
end $$;
create function app.save_token(p_id uuid, p_access text, p_refresh text, p_expires timestamptz) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_background();
  update app.payment_connections set access_cipher = p_access, refresh_cipher = p_refresh, expires_at = p_expires where id = p_id and disconnected_at is null;
end $$;

-- ───────────────────────── Alertas ─────────────────────────

alter table app.alerts drop constraint alerts_key_check, add constraint alerts_key_check check (key in ('mail_failed', 'mail_stuck', 'errors', 'backup_late', 'online_late', 'online_token'));
create or replace function app.check_alerts() returns table (id uuid, summary text) language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare r record;
begin
  perform app.assert_background();
  -- Dos procesos a la vez no abren dos veces la misma.
  perform pg_advisory_xact_lock(hashtextextended('app.alerts', 0));
  for r in
    select 'mail_failed' as key, count(*) as n, 'Correos que no salieron después de cinco intentos: ' as label from app.deliveries where status = 'failed' and created_at > now() - interval '2 days'
    union all select 'mail_stuck', count(*), 'Correos demorados más de 30 minutos: ' from app.deliveries where status in ('queued', 'sending') and next_attempt_at < now() - interval '30 minutes'
    -- Los envíos fallidos ya tienen su propia alerta.
    union all select 'errors', case when coalesce(sum(hits), 0) >= 5 then sum(hits) else 0 end, 'Errores del sistema en la última hora: ' from app.error_log where last_at > now() - interval '1 hour' and event <> 'mail_failed'
    union all select 'backup_late', case when exists (select 1 from app.heartbeats where name = 'backup' and ok_at > now() - interval '26 hours') then 0 else 1 end, 'No hay una copia de seguridad de las últimas 26 horas.'
    union all select 'online_late', count(*), 'Pagos en línea avisados hace más de una hora y sin asentar: ' from app.payment_events where processed_at is null and received_at < now() - interval '1 hour'
    union all select 'online_token', count(*), 'Cuentas de cobro con la autorización por vencer y sin renovar: ' from app.payment_connections where disconnected_at is null and expires_at < now() + interval '15 days'
  loop
    if r.n > 0 then
      insert into app.alerts (key, summary) values (r.key, r.label || case when r.key = 'backup_late' then '' else r.n::text end) on conflict (key) where resolved_at is null do nothing;
    else
      update app.alerts a set resolved_at = now() where a.key = r.key and a.resolved_at is null;
    end if;
  end loop;
  delete from app.error_log where hour < now() - interval '90 days';
  return query select a.id, a.summary from app.alerts a where a.resolved_at is null and a.notified_at is null order by a.opened_at;
end $$;

-- ───────────────────────── RLS ─────────────────────────

do $$ declare t text; begin
  foreach t in array array['payment_connections','online_states','online_payments','payment_events'] loop
    execute format('alter table app.%I enable row level security', t); end loop;
end $$;
-- La autorización cifrada no se puede leer con un SELECT.
grant select (id, tenant_id, provider_user_id, is_test, expires_at, cash_account_id, is_paused, connected_by, connected_at, disconnected_at) on app.payment_connections to app_server;
create policy read on app.payment_connections for select to app_server using (tenant_id = (select app.tid()) and (select app.can('payments.online')));
grant select on app.online_payments to app_server;
create policy read on app.online_payments for select to app_server using (
  tenant_id = (select app.tid()) and ((select app.can('charges.read')) or (select app.is_member()) and created_by = (select app.uid())));

revoke execute on all functions in schema app from public;
grant execute on function app.start_connection(text, text), app.take_connection_state(text), app.save_connection(text, boolean, text, text, timestamptz), app.pause_online(boolean), app.disconnect_online(),
  app.online_available(), app.start_online_payment(uuid, uuid[], bigint), app.set_online_order(uuid, text, text),
  app.apply_online_order(text, uuid, text, text, bigint, bigint, text, bigint, bigint, bigint, date, timestamptz), app.record_online_event(text, text, text, text), app.close_online_events(text, text, timestamptz),
  app.claim_online_checks(int), app.online_order_access(uuid), app.request_online_refund(uuid, text), app.resolve_online_issue(uuid, text), app.claim_token_refresh(), app.save_token(uuid, text, text, timestamptz) to app_server;
