-- E1 · Base multiclub: identidad, clubes, permisos, auditoría.
-- Convenciones:
--   * Las tablas viven en el esquema `app`, que NO se expone por la API de Supabase.
--   * El servidor se conecta como `app_server` (sin BYPASSRLS, sin ser dueño de nada).
--   * Cada transacción declara app.user_id y app.tenant_id; RLS comprueba la pertenencia.
--   * Toda tabla de negocio lleva tenant_id y FKs compuestas (tenant_id, id).

create extension if not exists pg_trgm with schema extensions;

create schema app;
revoke all on schema app from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_server') then
    -- Sin login: la contraseña se asigna por entorno con `pnpm db:role`, nunca en Git.
    create role app_server nologin noinherit nocreatedb nocreaterole;
  end if;
end $$;

grant usage on schema app to app_server;

-- ───────────────────────── Utilidades ─────────────────────────

create function app.uid() returns uuid language sql stable
  set search_path = '' as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function app.tid() returns uuid language sql stable
  set search_path = '' as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

create function app.touch_updated_at() returns trigger language plpgsql
  set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Texto de búsqueda sin mayúsculas ni tildes. Inmutable para poder indexarlo.
create function app.normalize(value text) returns text language sql immutable parallel safe
  set search_path = '' as $$
  select translate(lower(value), 'áàäâéèëêíìïîóòöôúùüûñç', 'aaaaeeeeiiiioooouuuunc')
$$;

-- ───────────────────────── Tablas globales ─────────────────────────

create table app.users (
  id uuid primary key references auth.users (id) on delete restrict,
  email text not null,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_key on app.users (lower(email));

create table app.platform_admins (
  user_id uuid primary key references app.users (id) on delete restrict,
  created_at timestamptz not null default now()
);

create table app.permissions (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module text not null,
  description text not null,
  sort int not null default 0
);

create table app.role_templates (
  key text primary key,
  name text not null,
  description text not null,
  is_locked boolean not null default false,
  sort int not null default 0
);

create table app.role_template_permissions (
  template_key text not null references app.role_templates (key) on delete cascade,
  permission_key text not null references app.permissions (key) on delete cascade,
  primary key (template_key, permission_key)
);

create table app.rate_limits (
  bucket text primary key,
  window_start timestamptz not null,
  hits int not null
);

-- ───────────────────────── Clubes ─────────────────────────

create table app.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  slug text not null unique
    check (slug ~ '^[a-z0-9]([a-z0-9-]{1,48})[a-z0-9]$'),
  status text not null default 'active' check (status in ('active', 'suspended')),
  timezone text not null default 'America/Argentina/Buenos_Aires',
  currency text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  contact_email text check (length(contact_email) <= 254),
  contact_phone text check (length(contact_phone) <= 40),
  primary_color text not null default '#1f5c46' check (primary_color ~ '^#[0-9a-f]{6}$'),
  secondary_color text not null default '#f2c14e' check (secondary_color ~ '^#[0-9a-f]{6}$'),
  crest_pattern text not null default 'halves'
    check (crest_pattern in ('plain', 'stripes', 'sash', 'halves', 'hoops')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table app.branches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 80),
  address text check (length(address) <= 200),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index branches_name_key on app.branches (tenant_id, lower(name));

create table app.sports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 60),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index sports_name_key on app.sports (tenant_id, lower(name));

-- Pertenencia de una cuenta a un club. No confundir con ser socio (E2: memberships).
create table app.tenant_users (
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  user_id uuid not null references app.users (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index tenant_users_user_idx on app.tenant_users (user_id) where status = 'active';

create table app.roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  template_key text references app.role_templates (key),
  name text not null check (length(trim(name)) between 2 and 60),
  description text not null default '',
  is_locked boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index roles_name_key on app.roles (tenant_id, lower(name));

create table app.role_permissions (
  tenant_id uuid not null,
  role_id uuid not null,
  permission_key text not null references app.permissions (key) on delete cascade,
  primary key (role_id, permission_key),
  foreign key (tenant_id, role_id) references app.roles (tenant_id, id) on delete cascade
);

-- Un rol puede darse para todo el club o acotado a una disciplina o sede.
create table app.role_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  role_id uuid not null,
  sport_id uuid,
  branch_id uuid,
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, user_id) references app.tenant_users (tenant_id, user_id),
  foreign key (tenant_id, role_id) references app.roles (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  foreign key (tenant_id, branch_id) references app.branches (tenant_id, id),
  unique nulls not distinct (tenant_id, user_id, role_id, sport_id, branch_id)
);

-- ───────────────────────── Personas y tutores ─────────────────────────

create table app.people (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  first_name text not null check (length(trim(first_name)) between 1 and 80),
  last_name text not null check (length(trim(last_name)) between 1 and 80),
  document_type text check (document_type in ('DNI', 'CUIL', 'PASAPORTE', 'OTRO')),
  document_number text check (document_number ~ '^[A-Z0-9]{5,20}$'),
  birth_date date check (birth_date >= date '1900-01-01'),
  email text check (length(email) <= 254),
  phone text check (length(phone) <= 40),
  address text check (length(address) <= 200),
  status text not null default 'active' check (status in ('active', 'inactive')),
  search_text text generated always as (
    app.normalize(last_name || ' ' || first_name || ' ' || last_name || ' ' || coalesce(document_number, ''))
  ) stored,
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  check ((document_type is null) = (document_number is null))
);
create unique index people_document_key on app.people (tenant_id, document_type, document_number)
  where document_number is not null;
create index people_list_idx on app.people (tenant_id, last_name, first_name, id);
create index people_search_idx on app.people using gin (search_text extensions.gin_trgm_ops);

create table app.person_user_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  person_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references app.users (id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  foreign key (tenant_id, user_id) references app.tenant_users (tenant_id, user_id)
);
create unique index person_user_links_person_key on app.person_user_links (tenant_id, person_id)
  where revoked_at is null;
create unique index person_user_links_user_key on app.person_user_links (tenant_id, user_id)
  where revoked_at is null;

create table app.guardianships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  guardian_id uuid not null,
  dependent_id uuid not null,
  relationship text not null check (relationship in ('madre', 'padre', 'tutor_legal', 'otro')),
  starts_on date not null,
  ends_on date,
  verified_at timestamptz,
  verified_by uuid references app.users (id),
  revoked_at timestamptz,
  revoked_by uuid references app.users (id),
  revoke_reason text check (length(revoke_reason) <= 300),
  created_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, guardian_id) references app.people (tenant_id, id),
  foreign key (tenant_id, dependent_id) references app.people (tenant_id, id),
  check (guardian_id <> dependent_id),
  check (ends_on is null or ends_on >= starts_on),
  check ((verified_at is null) = (verified_by is null)),
  check ((revoked_at is null) = (revoked_by is null)),
  check (revoked_at is null or length(trim(revoke_reason)) >= 3)
);
create unique index guardianships_active_key on app.guardianships (tenant_id, guardian_id, dependent_id)
  where revoked_at is null;
create index guardianships_dependent_idx on app.guardianships (tenant_id, dependent_id);

-- ───────────────────────── Invitaciones y auditoría ─────────────────────────

create table app.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  kind text not null check (kind in ('staff', 'portal')),
  email text not null check (email = lower(email) and length(email) between 5 and 254),
  -- SHA-256 del token. El token en claro sólo existe en el enlace.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  role_id uuid,
  sport_id uuid,
  branch_id uuid,
  person_id uuid,
  invited_by uuid not null references app.users (id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references app.users (id),
  revoked_at timestamptz,
  revoked_by uuid references app.users (id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, role_id) references app.roles (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  foreign key (tenant_id, branch_id) references app.branches (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  check (
    (kind = 'staff' and role_id is not null and person_id is null)
    or (kind = 'portal' and person_id is not null and role_id is null
        and sport_id is null and branch_id is null)
  )
);
create index invitations_tenant_idx on app.invitations (tenant_id, created_at desc);

create table app.audit_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references app.tenants (id) on delete restrict,
  actor_user_id uuid references app.users (id),
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_type text not null,
  entity_id uuid,
  reason text check (length(reason) <= 300),
  changes jsonb not null default '{}'::jsonb,
  correlation_id text check (length(correlation_id) <= 64),
  created_at timestamptz not null default now()
);
create index audit_events_tenant_idx on app.audit_events (tenant_id, created_at desc, id);

do $$
declare t text;
begin
  foreach t in array array['users','tenants','branches','sports','tenant_users','roles','people','guardianships'] loop
    execute format(
      'create trigger touch_updated_at before update on app.%I for each row execute function app.touch_updated_at()', t);
  end loop;
end $$;
