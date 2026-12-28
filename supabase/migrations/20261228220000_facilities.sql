-- E7 · Espacios y reservas.
-- Una sola ocupación por espacio: entrenamientos, partidos, reservas y bloqueos escriben la misma tabla,
-- y la restricción de exclusión impide que dos se pisen aunque lleguen a la vez.

create extension if not exists btree_gist with schema extensions;

insert into app.permissions (key, module, description, sort) values
  ('facilities.manage', 'Espacios', 'Configurar espacios, horarios y precios, y bloquearlos por mantenimiento o eventos', 66),
  ('reservations.read', 'Espacios', 'Ver quién reservó cada espacio', 67),
  ('reservations.manage', 'Espacios', 'Reservar para otras personas, reprogramar, cancelar y marcar ausencias', 68);
insert into app.role_template_permissions (template_key, permission_key)
  select t, p from (values ('admin'), ('secretary')) x(t), (values ('facilities.manage'), ('reservations.read'), ('reservations.manage')) y(p)
  union all select t, 'reservations.read' from (values ('treasurer'), ('board'), ('auditor')) x(t) on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key in ('facilities.manage', 'reservations.read', 'reservations.manage') on conflict do nothing;

create table app.resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  branch_id uuid not null,
  name text not null check (length(trim(name)) between 2 and 60),
  kind text not null check (kind in ('court', 'gym', 'room', 'grill', 'other')),
  -- Cuánta gente entra. Informa; no habilita reservas compartidas.
  capacity int check (capacity between 1 and 100000),
  is_active boolean not null default true,
  -- Sin alquiler, sólo lo usa el club.
  is_rentable boolean not null default false,
  in_portal boolean not null default false,
  members_only boolean not null default false,
  slot_minutes int not null default 60 check (slot_minutes between 15 and 480),
  max_slots int not null default 2 check (max_slots between 1 and 12),
  member_price_minor bigint not null default 0 check (member_price_minor between 0 and 100000000000),
  guest_price_minor bigint not null default 0 check (guest_price_minor between 0 and 100000000000),
  deposit_percent int not null default 0 check (deposit_percent between 0 and 100),
  hold_hours int not null default 24 check (hold_hours between 1 and 168),
  cancel_hours int not null default 24 check (cancel_hours between 0 and 720),
  late_fee_percent int not null default 0 check (late_fee_percent between 0 and 100),
  days_ahead int not null default 30 check (days_ahead between 1 and 365),
  max_open int not null default 3 check (max_open between 1 and 50),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, branch_id) references app.branches (tenant_id, id),
  check (is_rentable or not in_portal)
);
create unique index resources_name_key on app.resources (tenant_id, branch_id, lower(name));

-- Horario de alquiler por día de la semana (0 = domingo). Sin fila, ese día no se alquila.
create table app.resource_hours (
  tenant_id uuid not null,
  resource_id uuid not null,
  weekday int not null check (weekday between 0 and 6),
  opens time not null,
  closes time not null,
  primary key (tenant_id, resource_id, weekday),
  foreign key (tenant_id, resource_id) references app.resources (tenant_id, id),
  check (closes > opens)
);

create table app.occupancies (
  tenant_id uuid not null,
  resource_id uuid not null,
  kind text not null check (kind in ('activity', 'reservation', 'block')),
  source_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  primary key (tenant_id, kind, source_id),
  foreign key (tenant_id, resource_id) references app.resources (tenant_id, id),
  check (ends_at > starts_at),
  -- Intervalo semiabierto: uno puede empezar cuando termina el otro.
  constraint occupancies_no_overlap exclude using gist (
    tenant_id extensions.gist_uuid_ops with operator(pg_catalog.=), resource_id extensions.gist_uuid_ops with operator(pg_catalog.=), tstzrange(starts_at, ends_at, '[)') with operator(pg_catalog.&&))
);

create table app.reservations (
  id uuid primary key,
  tenant_id uuid not null,
  resource_id uuid not null,
  person_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- "Completada" no se guarda: es una confirmada que ya pasó.
  status text not null check (status in ('pending', 'confirmed', 'cancelled', 'expired', 'no_show')),
  -- Condiciones aceptadas al reservar: no cambian si después cambian los precios del espacio.
  price_minor bigint not null check (price_minor >= 0),
  deposit_minor bigint not null check (deposit_minor between 0 and price_minor),
  late_fee_minor bigint not null check (late_fee_minor between 0 and price_minor),
  cancel_until timestamptz not null,
  expires_at timestamptz,
  charge_id uuid,
  fee_charge_id uuid,
  series_id uuid,
  notes text check (length(notes) <= 300),
  status_reason text check (length(status_reason) between 3 and 300),
  from_portal boolean not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, resource_id) references app.resources (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, charge_id) references app.charges (tenant_id, id),
  foreign key (tenant_id, fee_charge_id) references app.charges (tenant_id, id),
  check (ends_at > starts_at),
  check ((status = 'pending') = (expires_at is not null))
);
create index reservations_when_idx on app.reservations (tenant_id, starts_at);
create index reservations_person_idx on app.reservations (tenant_id, person_id);
create index reservations_charge_idx on app.reservations (tenant_id, charge_id);
create index reservations_expiry_idx on app.reservations (expires_at) where status = 'pending';

create table app.resource_blocks (
  id uuid primary key,
  tenant_id uuid not null,
  resource_id uuid not null,
  kind text not null check (kind in ('maintenance', 'event', 'internal')),
  title text not null check (length(trim(title)) between 3 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default true,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, resource_id) references app.resources (tenant_id, id),
  check (ends_at > starts_at and ends_at <= starts_at + interval '90 days')
);

alter table app.activities add column resource_id uuid, add foreign key (tenant_id, resource_id) references app.resources (tenant_id, id);
grant insert (resource_id), update (resource_id) on app.activities to app_server;

-- ───────────────────────── Ocupación ─────────────────────────

-- Mismo candado que usa el servicio de pagos. Siempre se toma antes de bloquear una reserva.
create function app.lock_payments(p_tenant uuid) returns void language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('payments:' || p_tenant::text, 0))
$$;

-- Cierra una reserva: anula su cargo (lo pagado vuelve a ser saldo a favor) y, si corresponde,
-- cobra la cancelación tardía usando primero ese mismo dinero.
create function app.release_reservation(r app.reservations, p_status text, p_reason text, p_fee bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_paid jsonb;
  v_fee uuid;
  v_left bigint := p_fee;
  a record;
begin
  select jsonb_agg(jsonb_build_object('payment', x.payment_id, 'amount', x.amount_minor) order by x.payment_id) into v_paid
    from app.payment_allocations x where x.tenant_id = r.tenant_id and x.charge_id = r.charge_id and x.released_at is null;
  update app.charges set voided_at = now(), voided_by = app.uid(), void_reason = p_reason
    where tenant_id = r.tenant_id and id = r.charge_id and voided_at is null;
  if p_fee > 0 then
    insert into app.charges (tenant_id, person_id, kind, description, source_id, gross_minor, due_on, created_by)
      select r.tenant_id, r.person_id, 'manual', 'Cancelación fuera de plazo: ' || s.name || ', ' || to_char(r.starts_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'),
        gen_random_uuid(), p_fee, app.today(), app.uid() from app.resources s where s.tenant_id = r.tenant_id and s.id = r.resource_id
      returning id into v_fee;
    for a in select (x ->> 'payment')::uuid as payment_id, (x ->> 'amount')::bigint as amount from jsonb_array_elements(coalesce(v_paid, '[]')) x loop
      exit when v_left = 0;
      insert into app.payment_allocations (tenant_id, payment_id, charge_id, amount_minor, created_by)
        values (r.tenant_id, a.payment_id, v_fee, least(a.amount, v_left), app.uid());
      v_left := v_left - least(a.amount, v_left);
    end loop;
  end if;
  update app.reservations set status = p_status, status_reason = p_reason, expires_at = null, fee_charge_id = v_fee where tenant_id = r.tenant_id and id = r.id;
end $$;

-- Las pendientes sin seña vencen. Se revisa al consultar y, sobre todo, antes de ocupar: no depende de un proceso de fondo.
create function app.expire_reservations(p_tenant uuid, p_resource uuid default null, p_from timestamptz default '-infinity', p_to timestamptz default 'infinity') returns int
language plpgsql security definer set search_path = '' as $$
declare r app.reservations; v_count int := 0;
begin
  if not exists (select 1 from app.reservations x where x.tenant_id = p_tenant and x.status = 'pending' and x.expires_at <= now()
      and (p_resource is null or x.resource_id = p_resource) and x.starts_at < p_to and x.ends_at > p_from) then return 0; end if;
  perform app.lock_payments(p_tenant);
  for r in select * from app.reservations x where x.tenant_id = p_tenant and x.status = 'pending' and x.expires_at <= now()
      and (p_resource is null or x.resource_id = p_resource) and x.starts_at < p_to and x.ends_at > p_from order by x.id for update loop
    perform app.release_reservation(r, 'expired', 'No se pagó la seña a tiempo', 0);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create function app.sweep_reservations() returns int language sql security definer set search_path = '' as $$
  select case when app.is_member() then app.expire_reservations(app.tid()) else 0 end
$$;

create function app.occupy(p_tenant uuid, p_kind text, p_source uuid, p_resource uuid, p_starts timestamptz, p_ends timestamptz, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from app.occupancies where tenant_id = p_tenant and kind = p_kind and source_id = p_source;
  if p_resource is null or not p_active then return; end if;
  perform app.expire_reservations(p_tenant, p_resource, p_starts, p_ends);
  insert into app.occupancies (tenant_id, resource_id, kind, source_id, starts_at, ends_at) values (p_tenant, p_resource, p_kind, p_source, p_starts, p_ends);
end $$;

create function app.sync_occupancy() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'activities' then
    if tg_op = 'UPDATE' and (new.resource_id, new.starts_at, new.ends_at, new.status) is not distinct from (old.resource_id, old.starts_at, old.ends_at, old.status) then return null; end if;
    perform app.occupy(new.tenant_id, 'activity', new.id, new.resource_id, new.starts_at, new.ends_at, new.status <> 'cancelled');
  elsif tg_table_name = 'reservations' then
    if tg_op = 'UPDATE' and (new.resource_id, new.starts_at, new.ends_at) = (old.resource_id, old.starts_at, old.ends_at)
      and (new.status in ('cancelled', 'expired')) = (old.status in ('cancelled', 'expired')) then return null; end if;
    perform app.occupy(new.tenant_id, 'reservation', new.id, new.resource_id, new.starts_at, new.ends_at, new.status not in ('cancelled', 'expired'));
  else
    perform app.occupy(new.tenant_id, 'block', new.id, new.resource_id, new.starts_at, new.ends_at, new.is_active);
  end if;
  return null;
end $$;
create trigger sync_occupancy after insert or update on app.activities for each row execute function app.sync_occupancy();
create trigger sync_occupancy after insert or update on app.reservations for each row execute function app.sync_occupancy();
create trigger sync_occupancy after insert or update on app.resource_blocks for each row execute function app.sync_occupancy();

create or replace function app.check_activity() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_marked boolean;
begin
  if new.is_home is false then new.resource_id := null; end if;
  if new.resource_id is not null and (tg_op = 'INSERT' or new.resource_id is distinct from old.resource_id) then
    -- El lugar que ven las familias es el nombre del espacio.
    select s.name into new.place from app.resources s where s.tenant_id = new.tenant_id and s.id = new.resource_id and s.is_active;
    if not found then raise exception 'resource_inactive' using errcode = 'P0001'; end if;
  elsif new.resource_id is not null then new.place := old.place;
  end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from app.categories c join app.seasons s on s.tenant_id = c.tenant_id and s.id = c.season_id
        where c.tenant_id = new.tenant_id and c.id = new.category_id and c.is_active and s.is_active) then
      raise exception 'category_closed' using errcode = 'P0001';
    end if;
    return new;
  end if;
  v_marked := exists (select 1 from app.attendance a where a.tenant_id = new.tenant_id and a.activity_id = new.id);
  if old.status = 'cancelled' or old.status = 'finished' and new.status <> 'finished' or new.status = 'cancelled' and v_marked then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if new.status = 'finished' and (new.kind <> 'match' or new.starts_at > now()) then raise exception 'activity_not_started' using errcode = 'P0001'; end if;
  if (new.starts_at, new.ends_at, new.place, new.resource_id) is distinct from (old.starts_at, old.ends_at, old.place, old.resource_id) then
    if old.status = 'finished' or v_marked then raise exception 'activity_recorded' using errcode = 'P0001'; end if;
    if (new.starts_at, new.ends_at, new.place) is distinct from (old.starts_at, old.ends_at, old.place) then new.rescheduled_at := now(); end if;
  end if;
  return new;
end $$;

create function app.check_block() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (not old.is_active or new.is_active) then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger check_block before update on app.resource_blocks for each row execute function app.check_block();

-- ───────────────────────── Reservar ─────────────────────────

create function app.owns_person(p_person uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and exists (select 1 from app.person_user_links l where l.tenant_id = app.tid() and l.person_id = p_person and l.user_id = app.uid() and l.revoked_at is null)
$$;

-- Dentro del horario de alquiler de ese día, sin cruzar la medianoche.
create function app.within_hours(p_tenant uuid, p_resource uuid, p_starts timestamptz, p_ends timestamptz) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.resource_hours h, (select p_starts at time zone 'America/Argentina/Buenos_Aires' as s, p_ends at time zone 'America/Argentina/Buenos_Aires' as e) t
    where h.tenant_id = p_tenant and h.resource_id = p_resource and h.weekday = extract(dow from t.s) and t.s >= t.s::date + h.opens
      and t.e <= t.s::date + (case when h.closes = '24:00' then interval '24 hours' else h.closes::interval end))
$$;

-- Precio y condiciones para una persona. Valida todo menos que el espacio esté libre: eso lo decide la restricción al reservar.
create function app.quote_reservation(p_resource uuid, p_person uuid, p_starts timestamptz, p_slots int)
returns table (ends_at timestamptz, is_member boolean, price_minor bigint, deposit_minor bigint, late_fee_minor bigint, cancel_until timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  s app.resources;
  v_staff boolean := app.can('reservations.manage');
  v_opens time;
begin
  if not (v_staff or app.owns_person(p_person)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  select * into s from app.resources x where x.tenant_id = app.tid() and x.id = p_resource;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not (s.is_active and s.is_rentable and (v_staff or s.in_portal)) then raise exception 'resource_inactive' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.people p where p.tenant_id = s.tenant_id and p.id = p_person and p.status = 'active') then raise exception 'person_inactive' using errcode = 'P0001'; end if;
  if p_slots is null or p_slots not between 1 and s.max_slots then raise exception 'slots_invalid' using errcode = 'P0001'; end if;
  ends_at := p_starts + make_interval(mins => s.slot_minutes * p_slots);
  -- La secretaría puede anotar algo que ya empezó; desde el portal, sólo a futuro.
  if (case when v_staff then ends_at else p_starts end) <= now() then raise exception 'slot_past' using errcode = 'P0001'; end if;
  if not app.within_hours(s.tenant_id, s.id, p_starts, ends_at) then raise exception 'outside_hours' using errcode = 'P0001'; end if;
  is_member := exists (select 1 from app.memberships m where m.tenant_id = s.tenant_id and m.person_id = p_person and m.status = 'active');
  if not is_member and s.members_only then raise exception 'members_only' using errcode = 'P0001'; end if;
  if not v_staff then
    if app.local_date(p_starts) > app.today() + s.days_ahead then raise exception 'too_far_ahead' using errcode = 'P0001'; end if;
    select h.opens into v_opens from app.resource_hours h where h.tenant_id = s.tenant_id and h.resource_id = s.id
      and h.weekday = extract(dow from p_starts at time zone 'America/Argentina/Buenos_Aires');
    if mod(extract(epoch from (p_starts at time zone 'America/Argentina/Buenos_Aires')::time - v_opens)::int, s.slot_minutes * 60) <> 0 then raise exception 'outside_hours' using errcode = 'P0001'; end if;
  end if;
  price_minor := p_slots * (case when is_member then s.member_price_minor else s.guest_price_minor end);
  deposit_minor := (price_minor * s.deposit_percent + 50) / 100;
  late_fee_minor := (price_minor * s.late_fee_percent + 50) / 100;
  cancel_until := p_starts - make_interval(hours => s.cancel_hours);
  expires_at := case when deposit_minor > 0 and p_starts > now() then least(now() + make_interval(hours => s.hold_hours), p_starts) end;
  return next;
end $$;

create function app.book(p_id uuid, p_resource uuid, p_person uuid, p_starts timestamptz, p_slots int, p_price bigint, p_notes text, p_series uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  q record;
  v_old app.reservations;
  v_charge uuid;
  v_status text;
  v_staff boolean := app.can('reservations.manage');
begin
  if not (v_staff or app.owns_person(p_person)) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  -- El candado va antes de buscar: dos envíos iguales a la vez se ven entre sí.
  perform app.lock_payments(app.tid());
  select * into v_old from app.reservations where id = p_id;
  if found then
    if (v_old.tenant_id, v_old.resource_id, v_old.person_id, v_old.starts_at) = (app.tid(), p_resource, p_person, p_starts) then return v_old.status; end if;
    raise exception 'stale' using errcode = 'P0001';
  end if;
  select * into q from app.quote_reservation(p_resource, p_person, p_starts, p_slots);
  if q.price_minor <> p_price then raise exception 'price_changed' using errcode = 'P0001'; end if;
  if not v_staff and (select count(*) from app.reservations r where r.tenant_id = app.tid() and r.resource_id = p_resource and r.person_id = p_person
      and r.ends_at > now() and (r.status = 'confirmed' or r.status = 'pending' and r.expires_at > now()))
      >= (select s.max_open from app.resources s where s.tenant_id = app.tid() and s.id = p_resource) then
    raise exception 'too_many_open' using errcode = 'P0001';
  end if;
  v_status := case when q.expires_at is null then 'confirmed' else 'pending' end;
  insert into app.reservations (id, tenant_id, resource_id, person_id, starts_at, ends_at, status, price_minor, deposit_minor, late_fee_minor, cancel_until, expires_at, series_id, notes, from_portal, created_by)
    values (p_id, app.tid(), p_resource, p_person, p_starts, q.ends_at, v_status, q.price_minor, q.deposit_minor, q.late_fee_minor, q.cancel_until, q.expires_at, p_series, p_notes, not v_staff, app.uid());
  if q.price_minor > 0 then
    insert into app.charges (tenant_id, person_id, kind, description, source_id, gross_minor, due_on, created_by)
      select app.tid(), p_person, 'manual', 'Reserva de ' || s.name || ', ' || to_char(p_starts at time zone 'America/Argentina/Buenos_Aires', 'DD/MM HH24:MI'),
        p_id, q.price_minor, greatest(app.local_date(p_starts), app.today()), app.uid() from app.resources s where s.tenant_id = app.tid() and s.id = p_resource
      returning id into v_charge;
    update app.reservations set charge_id = v_charge where tenant_id = app.tid() and id = p_id;
  end if;
  perform app.log_event('reservation.created', 'reservation', p_id, null, jsonb_build_object('status', v_status, 'price_minor', q.price_minor::text));
  return v_status;
end $$;

create function app.lock_reservation(p_id uuid, p_staff_only boolean) returns app.reservations language plpgsql security definer set search_path = '' as $$
declare r app.reservations; v_staff boolean := app.can('reservations.manage');
begin
  perform app.lock_payments(app.tid());
  select * into r from app.reservations where tenant_id = app.tid() and id = p_id for update;
  if not found or not (v_staff or app.owns_person(r.person_id)) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if p_staff_only and not v_staff then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if r.status = 'pending' and r.expires_at <= now() then raise exception 'reservation_expired' using errcode = 'P0001'; end if;
  return r;
end $$;

-- En plazo no cuesta nada. Fuera de plazo se cobra lo pactado, salvo que la secretaría lo perdone o cancele el club.
create function app.cancel_reservation(p_id uuid, p_reason text, p_waive boolean) returns bigint language plpgsql security definer set search_path = '' as $$
declare r app.reservations := app.lock_reservation(p_id, false); v_staff boolean := app.can('reservations.manage'); v_reason text := nullif(trim(p_reason), ''); v_fee bigint := 0;
begin
  if r.status not in ('pending', 'confirmed') or (case when v_staff then r.ends_at else r.starts_at end) <= now() then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if v_reason is null then
    if v_staff then raise exception 'reason_required' using errcode = 'P0001'; end if;
    v_reason := 'Cancelada desde el portal';
  end if;
  if r.status = 'confirmed' and now() > r.cancel_until and not (v_staff and p_waive) then v_fee := r.late_fee_minor; end if;
  perform app.release_reservation(r, 'cancelled', v_reason, v_fee);
  perform app.log_event('reservation.cancelled', 'reservation', p_id, v_reason, jsonb_build_object('fee_minor', v_fee::text));
  return v_fee;
end $$;

create function app.confirm_reservation(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare r app.reservations := app.lock_reservation(p_id, true);
begin
  if r.status <> 'pending' then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update app.reservations set status = 'confirmed', expires_at = null where tenant_id = r.tenant_id and id = r.id;
  perform app.log_event('reservation.confirmed', 'reservation', p_id, trim(p_reason), null);
end $$;

-- La ausencia no devuelve el cargo.
create function app.mark_no_show(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r app.reservations := app.lock_reservation(p_id, true);
begin
  if r.status <> 'confirmed' or r.starts_at > now() then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  update app.reservations set status = 'no_show' where tenant_id = r.tenant_id and id = r.id;
  perform app.log_event('reservation.no_show', 'reservation', p_id, null, null);
end $$;

-- Conserva duración, precio y pagos.
create function app.move_reservation(p_id uuid, p_resource uuid, p_starts timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare r app.reservations := app.lock_reservation(p_id, true); s app.resources; v_ends timestamptz := p_starts + (r.ends_at - r.starts_at);
begin
  if r.status not in ('pending', 'confirmed') or r.ends_at <= now() then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  select * into s from app.resources where tenant_id = r.tenant_id and id = p_resource and is_active and is_rentable;
  if not found then raise exception 'resource_inactive' using errcode = 'P0001'; end if;
  if p_starts <= now() then raise exception 'slot_past' using errcode = 'P0001'; end if;
  if not app.within_hours(r.tenant_id, s.id, p_starts, v_ends) then raise exception 'outside_hours' using errcode = 'P0001'; end if;
  update app.reservations set resource_id = s.id, starts_at = p_starts, ends_at = v_ends, cancel_until = p_starts - make_interval(hours => s.cancel_hours),
    expires_at = least(expires_at, case when status = 'pending' then p_starts end) where tenant_id = r.tenant_id and id = r.id;
  perform app.log_event('reservation.moved', 'reservation', p_id, null, jsonb_build_object('from', r.starts_at, 'to', p_starts));
end $$;

-- Al cubrir la seña, la reserva queda confirmada sin otro paso.
create function app.confirm_on_payment() returns trigger language plpgsql security definer set search_path = '' as $$
declare r app.reservations;
begin
  select * into r from app.reservations where tenant_id = new.tenant_id and charge_id = new.charge_id and status = 'pending' for update;
  if found and (select sum(a.amount_minor) from app.payment_allocations a where a.tenant_id = new.tenant_id and a.charge_id = new.charge_id and a.released_at is null) >= r.deposit_minor then
    update app.reservations set status = 'confirmed', expires_at = null where tenant_id = r.tenant_id and id = r.id;
    perform app.log_event('reservation.confirmed', 'reservation', r.id, 'Seña pagada', null);
  end if;
  return null;
end $$;
create trigger confirm_on_payment after insert on app.payment_allocations for each row execute function app.confirm_on_payment();

-- ───────────────────────── Consultas ─────────────────────────

-- Horarios ocupados, sin decir por quién. Sirve al portal y para proponer alternativas.
create function app.busy_slots(p_from date, p_to date) returns table (resource_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.resource_id, o.starts_at, o.ends_at from app.occupancies o
  left join app.reservations r on o.kind = 'reservation' and r.tenant_id = o.tenant_id and r.id = o.source_id
  where o.tenant_id = app.tid() and app.is_member() and p_to <= p_from + 62
    and o.starts_at < (p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires' and o.ends_at > p_from::timestamp at time zone 'America/Argentina/Buenos_Aires'
    and (r.id is null or r.status <> 'pending' or r.expires_at > now())
  order by o.starts_at
$$;

-- Agenda del club. El nombre de quien reservó sólo lo ve quien tiene ese permiso; lo que no usa un espacio propio también figura.
create function app.calendar(p_from date, p_to date) returns table (
  source_id uuid, kind text, resource_id uuid, starts_at timestamptz, ends_at timestamptz, title text, detail text, status text, sport_id uuid, category_id uuid
) language sql stable security definer set search_path = '' as $$
  with lim as (select p_from::timestamp at time zone 'America/Argentina/Buenos_Aires' as f, (p_to + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires' as t
    where p_to <= p_from + 62 and (app.can('reservations.read') or exists (select 1 from app.sports_with('enrollments.read'))))
  select a.id, a.kind, a.resource_id, a.starts_at, a.ends_at, s.name || ' ' || c.name, case when a.kind = 'match' then 'Partido con ' || a.opponent else 'Entrenamiento' end || case when a.resource_id is null and a.place is not null then '. ' || a.place else '' end,
      a.status, a.sport_id, a.category_id
    from lim, app.activities a join app.sports s on s.tenant_id = a.tenant_id and s.id = a.sport_id join app.categories c on c.tenant_id = a.tenant_id and c.id = a.category_id
    where a.tenant_id = app.tid() and a.status <> 'cancelled' and a.starts_at < lim.t and a.ends_at > lim.f
  union all
  select r.id, 'reservation', r.resource_id, r.starts_at, r.ends_at, case when app.can('reservations.read') then p.last_name || ', ' || p.first_name else 'Reserva' end, 'Reserva', r.status, null, null
    from lim, app.reservations r join app.people p on p.tenant_id = r.tenant_id and p.id = r.person_id
    where r.tenant_id = app.tid() and r.status not in ('cancelled', 'expired') and (r.status <> 'pending' or r.expires_at > now()) and r.starts_at < lim.t and r.ends_at > lim.f
  union all
  select b.id, b.kind, b.resource_id, b.starts_at, b.ends_at, b.title, case b.kind when 'maintenance' then 'Mantenimiento' when 'event' then 'Evento' else 'Uso interno' end, 'active', null, null
    from lim, app.resource_blocks b where b.tenant_id = app.tid() and b.is_active and b.starts_at < lim.t and b.ends_at > lim.f
  order by 4, 6
$$;

-- ───────────────────────── RLS ─────────────────────────

do $$ declare t text; begin
  foreach t in array array['resources','resource_hours','occupancies','reservations','resource_blocks'] loop
    execute format('alter table app.%I enable row level security', t); end loop;
end $$;

grant select, insert, update (branch_id, name, kind, capacity, is_active, is_rentable, in_portal, members_only, slot_minutes, max_slots, member_price_minor, guest_price_minor,
  deposit_percent, hold_hours, cancel_hours, late_fee_percent, days_ahead, max_open) on app.resources to app_server;
create policy read on app.resources for select to app_server using (tenant_id = (select app.tid()) and (select app.is_member()));
create policy add on app.resources for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('facilities.manage')));
create policy edit on app.resources for update to app_server using (tenant_id = (select app.tid()) and (select app.can('facilities.manage'))) with check (tenant_id = (select app.tid()));

grant select, insert, delete on app.resource_hours to app_server;
create policy read on app.resource_hours for select to app_server using (tenant_id = (select app.tid()) and (select app.is_member()));
create policy add on app.resource_hours for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can('facilities.manage')));
create policy remove on app.resource_hours for delete to app_server using (tenant_id = (select app.tid()) and (select app.can('facilities.manage')));

-- La ocupación la escriben sólo los disparadores, y las reservas sólo sus funciones.
grant select on app.occupancies, app.reservations to app_server;
create policy read on app.occupancies for select to app_server using (tenant_id = (select app.tid()) and (select app.can('reservations.read')));
create policy read on app.reservations for select to app_server using (tenant_id = (select app.tid())
  and ((select app.can('reservations.read')) or person_id in (select app.accessible_person_ids())));

grant select, insert (id, tenant_id, resource_id, kind, title, starts_at, ends_at, created_by), update (is_active) on app.resource_blocks to app_server;
create policy read on app.resource_blocks for select to app_server using (tenant_id = (select app.tid()) and ((select app.can('reservations.read')) or (select app.can('facilities.manage'))));
create policy add on app.resource_blocks for insert to app_server with check (tenant_id = (select app.tid()) and created_by = (select app.uid()) and (select app.can('facilities.manage')));
create policy edit on app.resource_blocks for update to app_server using (tenant_id = (select app.tid()) and (select app.can('facilities.manage'))) with check (tenant_id = (select app.tid()));

revoke execute on all functions in schema app from public;
grant execute on function app.sweep_reservations(), app.quote_reservation(uuid, uuid, timestamptz, int), app.book(uuid, uuid, uuid, timestamptz, int, bigint, text, uuid),
  app.cancel_reservation(uuid, text, boolean), app.confirm_reservation(uuid, text), app.mark_no_show(uuid), app.move_reservation(uuid, uuid, timestamptz),
  app.busy_slots(date, date), app.calendar(date, date) to app_server;
