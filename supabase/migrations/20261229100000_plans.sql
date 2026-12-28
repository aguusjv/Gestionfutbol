-- E9 · Planes: qué módulos usa cada club y cuánto puede crecer. Sin precios: el abono del SaaS todavía no está definido.
-- Un módulo apagado anula sus permisos en la base, así que corta a la vez pantallas, servicios y RLS. Los datos se conservan.

create table app.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 60),
  features text[] not null default '{}' check (features <@ array['teams', 'facilities', 'announcements', 'expenses', 'gate', 'online_payments']),
  -- Sin valor, sin límite.
  max_members int check (max_members > 0),
  max_branches int check (max_branches > 0),
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (is_active or not is_default)
);
create unique index plans_name_key on app.plans (lower(name));
create unique index plans_default_key on app.plans (is_default) where is_default;
create trigger touch_updated_at before update on app.plans for each row execute function app.touch_updated_at();

insert into app.plans (name, features, is_default)
  values ('Completo', array['teams', 'facilities', 'announcements', 'expenses', 'gate', 'online_payments'], true);

create function app.default_plan() returns uuid language sql stable security definer set search_path = '' as $$
  select id from app.plans where is_default
$$;
alter table app.tenants
  add column plan_id uuid not null default app.default_plan() references app.plans (id) on delete restrict,
  add column setup_finished_at timestamptz;
create index tenants_plan_idx on app.tenants (plan_id);
grant update (setup_finished_at) on app.tenants to app_server;

alter table app.permissions add column feature text check (feature in ('teams', 'facilities', 'announcements', 'expenses', 'gate', 'online_payments'));
update app.permissions set feature = 'teams' where key in ('teams.manage', 'teams.own');
update app.permissions set feature = 'facilities' where key in ('facilities.manage', 'reservations.read', 'reservations.manage');
update app.permissions set feature = 'announcements' where key = 'announcements.manage';
update app.permissions set feature = 'gate' where key in ('gate.use', 'gate.override');
update app.permissions set feature = 'expenses' where key in ('budgets.read', 'budgets.manage', 'expenses.request', 'expenses.approve');

create function app.feature_on(p_tenant uuid, p_feature text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.tenants t join app.plans pl on pl.id = t.plan_id where t.id = p_tenant and p_feature = any(pl.features))
$$;

-- Permisos que valen hoy en el club: los del rol, menos los de módulos apagados.
create view app.effective_permissions as
  select rp.tenant_id, rp.role_id, rp.permission_key from app.role_permissions rp
  join app.permissions p on p.key = rp.permission_key
  where p.feature is null or app.feature_on(rp.tenant_id, p.feature);

create or replace function app.can(permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_member() and exists (
    select 1 from app.role_assignments ra
    join app.effective_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
    where ra.tenant_id = app.tid() and ra.user_id = app.uid()
      and ra.sport_id is null and ra.branch_id is null
      and rp.permission_key = permission
  )
$$;
create or replace function app.my_permissions() returns setof text language sql stable security definer set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.effective_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid()
    and ra.sport_id is null and ra.branch_id is null and app.is_member()
$$;
create or replace function app.my_scoped_permissions() returns setof text language sql stable security definer set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.effective_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid() and ra.branch_id is null and app.is_member()
    and rp.permission_key in ('sports.manage', 'enrollments.read', 'enrollments.manage', 'budgets.read', 'expenses.request', 'expenses.approve', 'teams.manage', 'teams.own', 'announcements.manage')
$$;
create or replace function app.sports_with(permission text) returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.id from app.sports s
  where s.tenant_id = app.tid() and app.is_member() and exists (
    select 1 from app.role_assignments ra
    join app.effective_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
    where ra.tenant_id = s.tenant_id and ra.user_id = app.uid() and rp.permission_key = permission
      and ra.branch_id is null and (ra.sport_id is null or ra.sport_id = s.id))
$$;
create or replace function app.staff_with(p_tenant uuid, p_permission text, p_sport uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct ra.user_id from app.role_assignments ra
  join app.effective_permissions rp on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id and rp.permission_key = p_permission
  join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id and tu.status = 'active'
  where ra.tenant_id = p_tenant and ra.branch_id is null and (ra.sport_id is null or ra.sport_id = p_sport)
$$;

-- Lo que una familia inicia sin tener un permiso.
create function app.require_feature() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if app.uid() is not null and not app.feature_on(new.tenant_id, tg_argv[0]) then raise exception 'feature_off' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger require_feature before insert on app.reservations for each row execute function app.require_feature('facilities');
create trigger require_feature before insert on app.credentials for each row execute function app.require_feature('gate');

-- ───────────────────────── Límites ─────────────────────────

-- Se controla al sumar. Quien ya está por encima conserva todo, pero no agrega más.
create function app.enforce_limit(p_tenant uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
declare v_max int; v_count int;
begin
  select case p_what when 'members' then pl.max_members else pl.max_branches end into v_max
    from app.tenants t join app.plans pl on pl.id = t.plan_id where t.id = p_tenant;
  if v_max is null then return; end if;
  -- Dos altas simultáneas se cuentan de a una.
  perform pg_advisory_xact_lock(hashtextextended('plan:' || p_tenant::text, 0));
  if p_what = 'members' then select count(*) into v_count from app.memberships where tenant_id = p_tenant and status = 'active';
  else select count(*) into v_count from app.branches where tenant_id = p_tenant and is_active; end if;
  if v_count > v_max then raise exception '%', 'limit_' || p_what using errcode = 'P0001'; end if;
end $$;

-- Por sentencia: una importación de 5.000 socios cuenta una sola vez.
create function app.limit_new_members() returns trigger language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  for t in select distinct tenant_id from added where status = 'active' loop perform app.enforce_limit(t, 'members'); end loop;
  return null;
end $$;
create trigger limit_new_members after insert on app.memberships referencing new table as added for each statement execute function app.limit_new_members();
create function app.limit_active_members() returns trigger language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  for t in select distinct a.tenant_id from added a join removed r on r.id = a.id where a.status = 'active' and r.status <> 'active' loop perform app.enforce_limit(t, 'members'); end loop;
  return null;
end $$;
create trigger limit_active_members after update on app.memberships referencing new table as added old table as removed for each statement execute function app.limit_active_members();
create function app.limit_branches() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_active and (tg_op = 'INSERT' or not old.is_active) then perform app.enforce_limit(new.tenant_id, 'branches'); end if;
  return null;
end $$;
create trigger limit_branches after insert or update on app.branches for each row execute function app.limit_branches();

create function app.my_plan() returns table (name text, features text[], max_members int, max_branches int, members int, branches int)
language sql stable security definer set search_path = '' as $$
  select pl.name, pl.features, pl.max_members, pl.max_branches,
    (select count(*)::int from app.memberships m where m.tenant_id = t.id and m.status = 'active'),
    (select count(*)::int from app.branches b where b.tenant_id = t.id and b.is_active)
  from app.tenants t join app.plans pl on pl.id = t.plan_id where t.id = app.tid() and app.can('settings.manage')
$$;
create function app.my_features() returns setof text language sql stable security definer set search_path = '' as $$
  select unnest(pl.features) from app.tenants t join app.plans pl on pl.id = t.plan_id where t.id = app.tid() and app.is_member()
$$;

-- ───────────────────────── Plataforma ─────────────────────────

create function app.platform_list_plans() returns table (id uuid, name text, features text[], max_members int, max_branches int, is_default boolean, is_active boolean, clubs int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  return query select pl.id, pl.name, pl.features, pl.max_members, pl.max_branches, pl.is_default, pl.is_active,
    (select count(*)::int from app.tenants t where t.plan_id = pl.id) from app.plans pl order by pl.is_active desc, pl.is_default desc, pl.name;
end $$;

-- Cambiar un plan cambia a todos sus clubes, y a cada uno le queda en su actividad.
create function app.platform_save_plan(p_id uuid, p_name text, p_features text[], p_max_members int, p_max_branches int, p_active boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  if p_id is null then
    insert into app.plans (name, features, max_members, max_branches) values (trim(p_name), p_features, p_max_members, p_max_branches) returning id into v_id;
    return v_id;
  end if;
  perform 1 from app.plans where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if not p_active and exists (select 1 from app.tenants where plan_id = p_id) then raise exception 'plan_in_use' using errcode = 'P0001'; end if;
  update app.plans set name = trim(p_name), features = p_features, max_members = p_max_members, max_branches = p_max_branches, is_active = p_active where id = p_id;
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id, changes)
    select t.id, app.uid(), 'platform.plan_edited', 'plan', p_id, jsonb_build_object('features', p_features, 'max_members', p_max_members, 'max_branches', p_max_branches)
    from app.tenants t where t.plan_id = p_id;
  return v_id;
end $$;

create function app.platform_set_plan(p_tenant uuid, p_plan uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = 'P0001'; end if;
  perform 1 from app.plans where id = p_plan and is_active for share;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  update app.tenants set plan_id = p_plan where id = p_tenant and plan_id <> p_plan;
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id, reason, changes)
    values (p_tenant, app.uid(), 'platform.plan_changed', 'tenant', p_tenant, trim(p_reason), jsonb_build_object('plan_id', p_plan));
end $$;

drop function app.platform_create_club(text, text, text, text);
create function app.platform_create_club(p_name text, p_slug text, p_admin_email text, p_token_hash text, p_plan uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform 1 from app.plans where id = p_plan and is_active for share;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into app.tenants (name, slug, plan_id) values (trim(p_name), p_slug, p_plan) returning id into v_id;
  perform app.create_default_roles(v_id);
  perform app.create_default_catalogs(v_id);
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id)
    values (v_id, app.uid(), 'platform.club_created', 'tenant', v_id);
  perform app.platform_invite_admin(v_id, p_admin_email, p_token_hash);
  return v_id;
end $$;

-- Sólo cantidades: el operador no ve datos de personas.
drop function app.platform_list_clubs();
create function app.platform_list_clubs() returns table (
  id uuid, name text, slug text, status text, created_at timestamptz, active_users bigint, has_admin boolean, pending_admin_invite boolean,
  plan_id uuid, plan text, members int, branches int
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  return query
  select t.id, t.name, t.slug, t.status, t.created_at,
    (select count(*) from app.tenant_users tu where tu.tenant_id = t.id and tu.status = 'active'),
    exists (select 1 from app.role_assignments ra join app.roles r on r.id = ra.role_id
            join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id
            where ra.tenant_id = t.id and r.template_key = 'admin' and tu.status = 'active'),
    exists (select 1 from app.invitations i join app.roles r on r.id = i.role_id
            where i.tenant_id = t.id and r.template_key = 'admin' and i.accepted_at is null
              and i.revoked_at is null and i.expires_at > now()),
    pl.id, pl.name,
    (select count(*)::int from app.memberships m where m.tenant_id = t.id and m.status = 'active'),
    (select count(*)::int from app.branches b where b.tenant_id = t.id and b.is_active)
  from app.tenants t join app.plans pl on pl.id = t.plan_id order by t.created_at desc;
end $$;

alter table app.plans enable row level security;
revoke all on app.effective_permissions from app_server;
revoke execute on all functions in schema app from public;
grant execute on function app.my_plan(), app.my_features(), app.platform_list_plans(), app.platform_save_plan(uuid, text, text[], int, int, boolean), app.platform_set_plan(uuid, uuid, text),
  app.platform_create_club(text, text, text, text, uuid), app.platform_list_clubs() to app_server;
