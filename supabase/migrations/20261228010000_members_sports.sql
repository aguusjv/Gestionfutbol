-- E2 · Socios, familias, temporadas, categorías, inscripciones, legajos e importación.

create extension if not exists btree_gist with schema extensions;

-- ───────────────────────── Permisos nuevos ─────────────────────────

insert into app.permissions (key, module, description, sort) values
  ('people.import', 'Personas', 'Importar el padrón desde una planilla', 35),
  ('members.manage', 'Socios', 'Dar de alta, suspender y dar de baja socios', 50),
  ('families.manage', 'Socios', 'Armar grupos familiares y elegir quién paga', 51),
  ('sports.manage', 'Disciplinas', 'Crear y editar categorías, cupos y horarios', 60),
  ('enrollments.read', 'Disciplinas', 'Ver categorías con sus inscriptos', 61),
  ('enrollments.manage', 'Disciplinas', 'Inscribir y cambiar el estado de las inscripciones', 62),
  ('documents.read', 'Legajos', 'Ver qué documentación tiene cada persona y si está vigente', 70),
  ('documents.manage', 'Legajos', 'Cargar, aprobar y rechazar documentación', 71),
  ('documents.files', 'Legajos', 'Abrir los archivos adjuntos', 72);

insert into app.role_template_permissions (template_key, permission_key)
  select 'admin', key from app.permissions
  union all select 'secretary', unnest(array['people.import','members.manage','families.manage','sports.manage',
    'enrollments.read','enrollments.manage','documents.read','documents.manage','documents.files'])
  union all select 'treasurer', 'enrollments.read'
  union all select 'board', 'enrollments.read'
  union all select 'auditor', 'enrollments.read'
  union all select 'coordinator', unnest(array['sports.manage','enrollments.read','enrollments.manage'])
  union all select 'coach', 'enrollments.read'
on conflict do nothing;

-- Los clubes que ya existen reciben los permisos nuevos en los roles que vienen de plantilla.
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r
  join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key in ('people.import','members.manage','families.manage','sports.manage','enrollments.read',
    'enrollments.manage','documents.read','documents.manage','documents.files')
on conflict do nothing;

-- Disciplinas donde la cuenta tiene un permiso: todas si es de club, o las de su alcance.
create function app.sports_with(permission text) returns setof uuid language sql stable security definer
  set search_path = '' as $$
  select s.id from app.sports s
  where s.tenant_id = app.tid() and app.is_member() and exists (
    select 1 from app.role_assignments ra
    join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
    where ra.tenant_id = s.tenant_id and ra.user_id = app.uid() and rp.permission_key = permission
      and ra.branch_id is null and (ra.sport_id is null or ra.sport_id = s.id))
$$;

create function app.my_scoped_permissions() returns setof text language sql stable security definer
  set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid() and ra.branch_id is null and app.is_member()
    and rp.permission_key in ('sports.manage', 'enrollments.read', 'enrollments.manage')
$$;

-- ───────────────────────── Catálogos ─────────────────────────

create table app.membership_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index membership_types_name_key on app.membership_types (tenant_id, lower(name));

create table app.seasons (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  starts_on date not null,
  ends_on date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check (ends_on > starts_on)
);
create unique index seasons_name_key on app.seasons (tenant_id, lower(name));

create table app.document_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  requires_expiry boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index document_types_name_key on app.document_types (tenant_id, lower(name));

-- ───────────────────────── Socios ─────────────────────────

create table app.member_counters (
  tenant_id uuid primary key references app.tenants (id) on delete restrict,
  last_number int not null default 0
);

create table app.memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  membership_type_id uuid not null,
  member_number int not null check (member_number between 1 and 99999999),
  status text not null default 'active' check (status in ('pending', 'active', 'suspended', 'ended')),
  status_reason text check (length(status_reason) <= 300),
  starts_on date not null,
  ends_on date,
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, membership_type_id) references app.membership_types (tenant_id, id),
  check ((status = 'ended') = (ends_on is not null)),
  check (ends_on is null or ends_on >= starts_on),
  -- Un número de socio es de una sola persona para siempre, aunque se vaya y vuelva.
  constraint memberships_number_owner exclude using gist (
    tenant_id extensions.gist_uuid_ops with operator(pg_catalog.=),
    member_number extensions.gist_int4_ops with operator(pg_catalog.=),
    person_id extensions.gist_uuid_ops with operator(pg_catalog.<>))
);
create unique index memberships_open_key on app.memberships (tenant_id, person_id) where status <> 'ended';

-- Reserva una tanda de números libres y devuelve el primero. El upsert bloquea el contador
-- del club: dos altas no comparten número.
create function app.reserve_member_numbers(p_count int) returns int language plpgsql security definer
  set search_path = '' as $$
declare
  v_used int;
  v_last int;
begin
  if not app.can('members.manage') then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_count not between 1 and 10000 then raise exception 'invalid_input' using errcode = 'P0001'; end if;
  insert into app.member_counters (tenant_id) values (app.tid()) on conflict do nothing;
  perform 1 from app.member_counters where tenant_id = app.tid() for update;
  select coalesce(max(member_number), 0) into v_used from app.memberships where tenant_id = app.tid();
  update app.member_counters set last_number = greatest(last_number, v_used) + p_count
    where tenant_id = app.tid() returning last_number into v_last;
  return v_last - p_count + 1;
end $$;

-- ───────────────────────── Familias ─────────────────────────
-- Unidad de cuenta y descuentos. NO otorga acceso a datos: eso lo da la tutoría.

create table app.families (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 80),
  payer_id uuid,
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, payer_id) references app.people (tenant_id, id)
);

create table app.family_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  family_id uuid not null,
  person_id uuid not null,
  joined_on date not null,
  left_on date check (left_on >= joined_on),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, family_id) references app.families (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
-- Una persona está en un solo grupo a la vez: su deuda no se suma dos veces.
create unique index family_members_current_key on app.family_members (tenant_id, person_id) where left_on is null;
create index family_members_family_idx on app.family_members (tenant_id, family_id);

-- Quien paga tiene que integrar el grupo. Se comprueba al confirmar la transacción.
create function app.check_family_payer() returns trigger language plpgsql security definer
  set search_path = '' as $$
declare v_family uuid;
begin
  if tg_table_name = 'families' then v_family := new.id; else v_family := new.family_id; end if;
  if exists (
    select 1 from app.families f where f.id = v_family and f.payer_id is not null and not exists (
      select 1 from app.family_members m
      where m.family_id = f.id and m.person_id = f.payer_id and m.left_on is null)
  ) then raise exception 'payer_not_member' using errcode = 'P0001'; end if;
  return null;
end $$;
create constraint trigger check_payer after insert or update on app.families
  deferrable initially deferred for each row execute function app.check_family_payer();
create constraint trigger check_payer after update on app.family_members
  deferrable initially deferred for each row execute function app.check_family_payer();

-- ───────────────────────── Categorías e inscripciones ─────────────────────────

create table app.categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  season_id uuid not null,
  sport_id uuid not null,
  branch_id uuid,
  name text not null check (length(trim(name)) between 1 and 60),
  born_from date,
  born_to date,
  capacity int check (capacity between 1 and 10000),
  schedule text check (length(schedule) <= 200),
  responsible text check (length(responsible) <= 120),
  accepts_requests boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, id, sport_id),
  foreign key (tenant_id, season_id) references app.seasons (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  foreign key (tenant_id, branch_id) references app.branches (tenant_id, id),
  check (born_from is null or born_to is null or born_to >= born_from)
);
create unique index categories_name_key on app.categories (tenant_id, season_id, sport_id, lower(name));

create table app.enrollments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  category_id uuid not null,
  sport_id uuid not null,
  status text not null check (status in ('requested', 'active', 'waitlisted', 'suspended', 'finished', 'cancelled')),
  status_reason text check (length(status_reason) <= 300),
  exception_reason text check (length(trim(exception_reason)) between 3 and 300),
  starts_on date not null,
  ends_on date,
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, category_id, sport_id) references app.categories (tenant_id, id, sport_id),
  check ((status in ('finished', 'cancelled')) = (ends_on is not null)),
  check (ends_on is null or ends_on >= starts_on)
);
create unique index enrollments_open_key on app.enrollments (tenant_id, person_id, category_id)
  where status not in ('finished', 'cancelled');
create index enrollments_category_idx on app.enrollments (tenant_id, category_id, status);

-- Cupo y requisitos. Bloquea la categoría, así dos altas simultáneas cuentan una después de la otra.
create function app.check_enrollment() returns trigger language plpgsql security definer
  set search_path = '' as $$
declare
  c app.categories;
  v_birth date;
  v_person_status text;
  v_taken int;
begin
  if tg_op = 'UPDATE' then
    if new.status = old.status then return new; end if;
    if old.status in ('finished', 'cancelled') then
      raise exception 'invalid_transition' using errcode = 'P0001';
    end if;
  end if;
  if new.status in ('finished', 'cancelled') then return new; end if;

  select * into c from app.categories where tenant_id = new.tenant_id and id = new.category_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;

  if tg_op = 'INSERT' then
    if not c.is_active or not exists (select 1 from app.seasons s where s.id = c.season_id and s.is_active) then
      raise exception 'category_closed' using errcode = 'P0001';
    end if;
    select birth_date, status into v_birth, v_person_status from app.people
      where tenant_id = new.tenant_id and id = new.person_id for share;
    if v_person_status is distinct from 'active' then
      raise exception 'person_inactive' using errcode = 'P0001';
    end if;
    if new.exception_reason is null and (c.born_from is not null or c.born_to is not null)
       and (v_birth is null or v_birth < coalesce(c.born_from, v_birth) or v_birth > coalesce(c.born_to, v_birth)) then
      raise exception 'not_eligible' using errcode = 'P0001';
    end if;
  end if;

  -- Una inscripción suspendida conserva su lugar.
  if new.status in ('active', 'suspended')
     and (tg_op = 'INSERT' or old.status not in ('active', 'suspended')) and c.capacity is not null then
    select count(*) into v_taken from app.enrollments e
      where e.tenant_id = new.tenant_id and e.category_id = new.category_id and e.status in ('active', 'suspended');
    if v_taken >= c.capacity then raise exception 'category_full' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger check_enrollment before insert or update on app.enrollments
  for each row execute function app.check_enrollment();

create function app.check_membership() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> old.status and (old.status = 'ended' or new.status = 'pending') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger check_membership before update on app.memberships
  for each row execute function app.check_membership();

-- Historial de estados, escrito por la base: no depende de que el código se acuerde.
create table app.status_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  entity_type text not null,
  entity_id uuid not null,
  from_status text,
  to_status text not null,
  reason text,
  actor_user_id uuid references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
create index status_history_person_idx on app.status_history (tenant_id, person_id, created_at desc);

create function app.record_status() returns trigger language plpgsql security definer
  set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then return null; end if;
  insert into app.status_history (tenant_id, person_id, entity_type, entity_id, from_status, to_status, reason, actor_user_id)
  values (new.tenant_id, new.person_id, tg_argv[0], new.id, case when tg_op = 'UPDATE' then old.status end,
          new.status, new.status_reason, app.uid());
  return null;
end $$;
create trigger record_status after insert or update on app.memberships
  for each row execute function app.record_status('membership');
create trigger record_status after insert or update on app.enrollments
  for each row execute function app.record_status('enrollment');
create trigger append_only before update or delete on app.status_history
  for each row execute function app.reject_change();

-- Quien da de baja puede no ver las inscripciones: sólo se le dice si hay algo abierto.
create function app.person_has_open(p_person uuid) returns boolean language sql stable security definer
  set search_path = '' as $$
  select app.can('people.write') and (
    exists (select 1 from app.memberships m where m.tenant_id = app.tid() and m.person_id = p_person and m.status <> 'ended')
    or exists (select 1 from app.enrollments e where e.tenant_id = app.tid() and e.person_id = p_person
               and e.status not in ('finished', 'cancelled')))
$$;

-- Ocupación de una categoría, para quien ve la categoría aunque no vea a los inscriptos.
create function app.category_usage() returns table (category_id uuid, taken int, waiting int, requested int)
language sql stable security definer set search_path = '' as $$
  select e.category_id, (count(*) filter (where e.status in ('active', 'suspended')))::int,
    (count(*) filter (where e.status = 'waitlisted'))::int, (count(*) filter (where e.status = 'requested'))::int
  from app.enrollments e where e.tenant_id = app.tid() and app.is_member() group by e.category_id
$$;

-- Lista de una categoría con lo mínimo: ni documento, ni contacto, ni domicilio.
create function app.category_roster(p_category uuid) returns table (
  enrollment_id uuid, person_id uuid, first_name text, last_name text, birth_date date,
  status text, starts_on date, exception_reason text, created_at timestamptz
) language sql stable security definer set search_path = '' as $$
  select e.id, p.id, p.first_name, p.last_name, p.birth_date, e.status, e.starts_on, e.exception_reason, e.created_at
  from app.enrollments e join app.people p on p.id = e.person_id and p.tenant_id = e.tenant_id
  where e.tenant_id = app.tid() and e.category_id = p_category
    and e.status not in ('finished', 'cancelled')
    and e.sport_id in (select app.sports_with('enrollments.read'))
  order by p.last_name, p.first_name
$$;

-- ───────────────────────── Legajos ─────────────────────────

create table app.person_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  document_type_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  issued_on date,
  expires_on date check (expires_on >= issued_on),
  file_path text,
  file_mime text check (file_mime in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size int check (file_size between 1 and 4194304),
  reject_reason text check (length(reject_reason) <= 300),
  uploaded_by uuid not null references app.users (id),
  reviewed_by uuid references app.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, document_type_id) references app.document_types (tenant_id, id),
  check ((file_path is null) = (file_mime is null) and (file_path is null) = (file_size is null)),
  -- La ruta siempre empieza por el club: un archivo ajeno no se puede referenciar.
  check (file_path is null or file_path = tenant_id::text || '/' || id::text),
  check ((status = 'pending') = (reviewed_at is null))
);
create index person_documents_person_idx on app.person_documents (tenant_id, person_id, created_at desc);
create index person_documents_pending_idx on app.person_documents (tenant_id) where status = 'pending';

-- ───────────────────────── Importación ─────────────────────────

create table app.import_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  file_name text not null check (length(file_name) <= 200),
  status text not null default 'mapping' check (status in ('mapping', 'preview', 'committed', 'discarded')),
  headers text[] not null,
  mapping jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (tenant_id, id)
);

create table app.import_rows (
  tenant_id uuid not null,
  batch_id uuid not null,
  row_number int not null,
  -- Contenido de la planilla. Se borra al terminar el lote.
  cells text[],
  data jsonb,
  outcome text check (outcome in ('new', 'existing', 'possible_duplicate', 'repeated', 'invalid')),
  messages text[] not null default '{}',
  person_id uuid,
  primary key (batch_id, row_number),
  foreign key (tenant_id, batch_id) references app.import_batches (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['membership_types','seasons','document_types','memberships','families','categories',
                           'enrollments','person_documents'] loop
    execute format('create trigger touch_updated_at before update on app.%I for each row execute function app.touch_updated_at()', t);
  end loop;
  foreach t in array array['membership_types','seasons','document_types','member_counters','memberships','families',
    'family_members','categories','enrollments','status_history','person_documents','import_batches','import_rows'] loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end $$;

-- ───────────────────────── Accesos ─────────────────────────

do $$
declare r record;
begin
  for r in select * from (values
    ('membership_types', 'name, is_active'), ('seasons', 'name, starts_on, ends_on, is_active'),
    ('document_types', 'name, requires_expiry, is_active')) v(tbl, cols)
  loop
    execute format('grant select, insert, update (%s) on app.%I to app_server', r.cols, r.tbl);
    execute format('create policy read on app.%I for select to app_server using (tenant_id = (select app.tid()) and (select app.is_member()))', r.tbl);
    execute format('create policy add on app.%I for insert to app_server with check (tenant_id = (select app.tid()) and (select app.can(''settings.manage'')))', r.tbl);
    execute format('create policy edit on app.%I for update to app_server using (tenant_id = (select app.tid()) and (select app.can(''settings.manage''))) with check (tenant_id = (select app.tid()))', r.tbl);
  end loop;
end $$;

grant select, insert, update (membership_type_id, status, status_reason, ends_on) on app.memberships to app_server;
create policy read on app.memberships for select to app_server using (
  tenant_id = (select app.tid())
  and ((select app.can('people.read')) or person_id in (select app.accessible_person_ids())));
create policy add on app.memberships for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('members.manage')) and created_by = (select app.uid()));
create policy edit on app.memberships for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('members.manage')))
  with check (tenant_id = (select app.tid()));

grant select, insert, update (name, payer_id) on app.families to app_server;
create policy read on app.families for select to app_server using (
  tenant_id = (select app.tid()) and (select app.can('people.read')));
create policy add on app.families for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('families.manage')) and created_by = (select app.uid()));
create policy edit on app.families for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('families.manage')))
  with check (tenant_id = (select app.tid()));

grant select, insert, update (left_on) on app.family_members to app_server;
create policy read on app.family_members for select to app_server using (
  tenant_id = (select app.tid()) and (select app.can('people.read')));
create policy add on app.family_members for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('families.manage')));
create policy edit on app.family_members for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('families.manage')))
  with check (tenant_id = (select app.tid()));

grant select, insert, update (name, branch_id, born_from, born_to, capacity, schedule, responsible, accepts_requests, is_active)
  on app.categories to app_server;
create policy read on app.categories for select to app_server using (
  tenant_id = (select app.tid()) and (select app.is_member()));
create policy add on app.categories for insert to app_server with check (
  tenant_id = (select app.tid()) and sport_id in (select app.sports_with('sports.manage')));
create policy edit on app.categories for update to app_server
  using (tenant_id = (select app.tid()) and sport_id in (select app.sports_with('sports.manage')))
  with check (tenant_id = (select app.tid()));

grant select, insert, update (status, status_reason, ends_on) on app.enrollments to app_server;
create policy read on app.enrollments for select to app_server using (
  tenant_id = (select app.tid())
  and (sport_id in (select app.sports_with('enrollments.read')) or person_id in (select app.accessible_person_ids())));
create policy add on app.enrollments for insert to app_server with check (
  tenant_id = (select app.tid()) and created_by = (select app.uid())
  and sport_id in (select app.sports_with('enrollments.manage')));
-- Las políticas se suman con OR, también en WITH CHECK: cada una tiene que ser segura por sí sola.
-- Una familia sólo puede pedir, sin excepciones, y en categorías que aceptan pedidos.
create policy request on app.enrollments for insert to app_server with check (
  tenant_id = (select app.tid()) and created_by = (select app.uid())
  and status = 'requested' and exception_reason is null
  and person_id in (select app.accessible_person_ids())
  and exists (select 1 from app.categories c where c.id = category_id and c.accepts_requests));
create policy edit on app.enrollments for update to app_server
  using (tenant_id = (select app.tid()) and sport_id in (select app.sports_with('enrollments.manage')))
  with check (tenant_id = (select app.tid()) and sport_id in (select app.sports_with('enrollments.manage')));
create policy withdraw on app.enrollments for update to app_server
  using (tenant_id = (select app.tid()) and status = 'requested' and person_id in (select app.accessible_person_ids()))
  with check (tenant_id = (select app.tid()) and status = 'cancelled' and person_id in (select app.accessible_person_ids()));

grant select on app.status_history to app_server;
create policy read on app.status_history for select to app_server using (
  tenant_id = (select app.tid()) and (select app.can('people.read')));

grant select, insert, update (status, reject_reason, reviewed_by, reviewed_at) on app.person_documents to app_server;
create policy read on app.person_documents for select to app_server using (
  tenant_id = (select app.tid())
  and ((select app.can('documents.read')) or person_id in (select app.accessible_person_ids())));
create policy add on app.person_documents for insert to app_server with check (
  tenant_id = (select app.tid()) and uploaded_by = (select app.uid()) and status = 'pending'
  and ((select app.can('documents.manage')) or person_id in (select app.accessible_person_ids())));
create policy review on app.person_documents for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('documents.manage')) and status = 'pending')
  with check (tenant_id = (select app.tid()) and status <> 'pending' and reviewed_by = (select app.uid()));

grant select, insert, update (status, mapping, summary, finished_at) on app.import_batches to app_server;
create policy manage on app.import_batches for all to app_server
  using (tenant_id = (select app.tid()) and (select app.can('people.import')))
  with check (tenant_id = (select app.tid()) and (select app.can('people.import')));
grant select, insert, update (cells, data, outcome, messages, person_id) on app.import_rows to app_server;
create policy manage on app.import_rows for all to app_server
  using (tenant_id = (select app.tid()) and (select app.can('people.import')))
  with check (tenant_id = (select app.tid()) and (select app.can('people.import')));

revoke execute on all functions in schema app from public;
grant execute on function app.sports_with(text), app.my_scoped_permissions(), app.reserve_member_numbers(int), app.person_has_open(uuid),
  app.category_usage(), app.category_roster(uuid) to app_server;

-- ───────────────────────── Valores iniciales de cada club ─────────────────────────

create function app.create_default_catalogs(p_tenant uuid) returns void language sql security definer
  set search_path = '' as $$
  insert into app.membership_types (tenant_id, name)
    select p_tenant, unnest(array['Activo', 'Cadete', 'Vitalicio']) on conflict do nothing;
  insert into app.document_types (tenant_id, name, requires_expiry)
    select p_tenant, n, e from (values ('Documento de identidad', false), ('Apto médico', true),
      ('Autorización de tutor', false)) v(n, e) on conflict do nothing;
$$;
revoke execute on function app.create_default_catalogs(uuid) from public;
select app.create_default_catalogs(id) from app.tenants;

create or replace function app.platform_create_club(p_name text, p_slug text, p_admin_email text, p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into app.tenants (name, slug) values (trim(p_name), p_slug) returning id into v_id;
  perform app.create_default_roles(v_id);
  perform app.create_default_catalogs(v_id);
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id)
    values (v_id, app.uid(), 'platform.club_created', 'tenant', v_id);
  perform app.platform_invite_admin(v_id, p_admin_email, p_token_hash);
  return v_id;
end $$;

-- Archivos: depósito privado y sin políticas. Sólo el servidor, después de autorizar, firma enlaces cortos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('legajos', 'legajos', false, 4194304, array['application/pdf', 'image/jpeg', 'image/png'])
  on conflict (id) do nothing;
