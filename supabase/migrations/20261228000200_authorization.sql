-- E1 · Autorización en la base: funciones de contexto y RLS (denegar por defecto).

-- ¿La cuenta actual pertenece al club actual y el club está activo?
create function app.is_member() returns boolean language sql stable security definer
  set search_path = '' as $$
  select exists (
    select 1 from app.tenant_users tu
    join app.tenants t on t.id = tu.tenant_id
    where tu.tenant_id = app.tid() and tu.user_id = app.uid()
      and tu.status = 'active' and t.status = 'active'
  )
$$;

-- Permiso sobre TODO el club. Los roles acotados a disciplina o sede no alcanzan.
create function app.can(permission text) returns boolean language sql stable security definer
  set search_path = '' as $$
  select app.is_member() and exists (
    select 1 from app.role_assignments ra
    join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
    where ra.tenant_id = app.tid() and ra.user_id = app.uid()
      and ra.sport_id is null and ra.branch_id is null
      and rp.permission_key = permission
  )
$$;

create function app.is_platform_admin() returns boolean language sql stable security definer
  set search_path = '' as $$
  select exists (select 1 from app.platform_admins where user_id = app.uid())
$$;

create function app.today() returns date language sql stable security definer
  set search_path = '' as $$
  select (now() at time zone coalesce(
    (select timezone from app.tenants where id = app.tid()), 'America/Argentina/Buenos_Aires'))::date
$$;

-- Personas que la cuenta puede ver por vínculo propio o tutoría verificada y vigente.
create function app.accessible_person_ids() returns setof uuid language sql stable security definer
  set search_path = '' as $$
  with me as (
    select l.person_id from app.person_user_links l
    where l.tenant_id = app.tid() and l.user_id = app.uid()
      and l.revoked_at is null and app.is_member()
  )
  select person_id from me
  union
  select g.dependent_id from app.guardianships g
  join me on me.person_id = g.guardian_id
  where g.tenant_id = app.tid()
    and g.verified_at is not null and g.revoked_at is null
    and g.starts_on <= app.today() and (g.ends_on is null or g.ends_on >= app.today())
$$;

-- Clubes a los que puede entrar la cuenta. Única consulta que cruza clubes.
create function app.my_clubs() returns table (
  id uuid, name text, slug text, primary_color text, secondary_color text, crest_pattern text,
  is_staff boolean, has_portal boolean
) language sql stable security definer set search_path = '' as $$
  select t.id, t.name, t.slug, t.primary_color, t.secondary_color, t.crest_pattern,
    exists (select 1 from app.role_assignments ra where ra.tenant_id = t.id and ra.user_id = app.uid()),
    exists (select 1 from app.person_user_links l
            where l.tenant_id = t.id and l.user_id = app.uid() and l.revoked_at is null)
  from app.tenants t
  join app.tenant_users tu on tu.tenant_id = t.id
  where tu.user_id = app.uid() and tu.status = 'active' and t.status = 'active'
  order by t.name
$$;

-- Permisos efectivos en el club actual, para armar la navegación.
create function app.my_permissions() returns setof text language sql stable security definer
  set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid()
    and ra.sport_id is null and ra.branch_id is null and app.is_member()
$$;

create function app.log_event(
  p_action text, p_entity_type text, p_entity_id uuid default null,
  p_reason text default null, p_changes jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if app.uid() is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if app.tid() is not null and not app.is_member() then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id, reason, changes, correlation_id)
  values (app.tid(), app.uid(), p_action, p_entity_type, p_entity_id, p_reason, coalesce(p_changes, '{}'::jsonb),
          nullif(current_setting('app.correlation_id', true), ''));
end $$;

-- Límite de intentos por ventana fija. Devuelve true si el intento está permitido.
create function app.take_rate_limit(p_bucket text, p_limit int, p_window interval)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_hits int;
begin
  if random() < 0.01 then
    delete from app.rate_limits where window_start < now() - interval '1 day';
  end if;
  insert into app.rate_limits as r (bucket, window_start, hits) values (p_bucket, now(), 1)
  on conflict (bucket) do update set
    hits = case when r.window_start < now() - p_window then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - p_window then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;

-- ───────────────────────── Reglas de integridad de acceso ─────────────────────────

-- Un club no puede quedarse sin administrador. El bloqueo de la fila del club
-- serializa dos bajas simultáneas.
create function app.ensure_admin_remains() returns trigger language plpgsql security definer
  set search_path = '' as $$
begin
  perform 1 from app.tenants where id = old.tenant_id for update;
  if tg_table_name = 'tenant_users' then
    if not (old.status = 'active' and new.status <> 'active') then return null; end if;
    if not exists (
      select 1 from app.role_assignments ra join app.roles r on r.id = ra.role_id
      where ra.tenant_id = old.tenant_id and ra.user_id = old.user_id
        and r.template_key = 'admin' and ra.sport_id is null and ra.branch_id is null
    ) then return null; end if;
  else
    if not exists (select 1 from app.roles r where r.id = old.role_id and r.template_key = 'admin')
       or not exists (select 1 from app.tenant_users tu
                      where tu.tenant_id = old.tenant_id and tu.user_id = old.user_id and tu.status = 'active')
    then return null; end if;
  end if;
  if not exists (
    select 1 from app.role_assignments ra
    join app.roles r on r.id = ra.role_id
    join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id
    where ra.tenant_id = old.tenant_id and r.template_key = 'admin' and tu.status = 'active'
      and ra.sport_id is null and ra.branch_id is null
  ) then
    raise exception 'last_admin' using errcode = 'P0001';
  end if;
  return null;
end $$;

create trigger ensure_admin_remains after update on app.tenant_users
  for each row execute function app.ensure_admin_remains();
create trigger ensure_admin_remains after delete on app.role_assignments
  for each row execute function app.ensure_admin_remains();

-- La auditoría es de sólo agregado, incluso para el dueño de la tabla.
create function app.reject_change() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'append_only' using errcode = 'P0001';
end $$;
create trigger append_only before update or delete on app.audit_events
  for each row execute function app.reject_change();

-- ───────────────────────── RLS ─────────────────────────

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
end $$;

grant select on app.permissions, app.role_templates, app.role_template_permissions to app_server;
create policy read on app.permissions for select to app_server using (true);
create policy read on app.role_templates for select to app_server using (true);
create policy read on app.role_template_permissions for select to app_server using (true);

grant select, update (full_name) on app.users to app_server;
create policy read on app.users for select to app_server using (
  id = (select app.uid())
  or ((select app.can('users.read')) or (select app.can('audit.read')))
     and exists (select 1 from app.tenant_users tu where tu.user_id = users.id and tu.tenant_id = (select app.tid()))
);
create policy edit_self on app.users for update to app_server
  using (id = (select app.uid())) with check (id = (select app.uid()));

grant select, update (name, contact_email, contact_phone, primary_color, secondary_color, crest_pattern)
  on app.tenants to app_server;
create policy read on app.tenants for select to app_server
  using (id = (select app.tid()) and (select app.is_member()));
create policy edit on app.tenants for update to app_server
  using (id = (select app.tid()) and (select app.can('settings.manage')))
  with check (id = (select app.tid()));

grant select, insert, update (name, address, is_active) on app.branches to app_server;
create policy read on app.branches for select to app_server
  using (tenant_id = (select app.tid()) and (select app.is_member()));
create policy add on app.branches for insert to app_server
  with check (tenant_id = (select app.tid()) and (select app.can('settings.manage')));
create policy edit on app.branches for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('settings.manage')))
  with check (tenant_id = (select app.tid()));

grant select, insert, update (name, is_active) on app.sports to app_server;
create policy read on app.sports for select to app_server
  using (tenant_id = (select app.tid()) and (select app.is_member()));
create policy add on app.sports for insert to app_server
  with check (tenant_id = (select app.tid()) and (select app.can('settings.manage')));
create policy edit on app.sports for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('settings.manage')))
  with check (tenant_id = (select app.tid()));

grant select, update (status) on app.tenant_users to app_server;
create policy read on app.tenant_users for select to app_server using (
  tenant_id = (select app.tid()) and (select app.is_member())
  and (user_id = (select app.uid()) or (select app.can('users.read')) or (select app.can('audit.read')))
);
-- Nadie cambia su propio acceso.
create policy edit on app.tenant_users for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('users.manage')) and user_id <> (select app.uid()))
  with check (tenant_id = (select app.tid()));

grant select on app.roles to app_server;
create policy read on app.roles for select to app_server using (
  tenant_id = (select app.tid()) and (select app.is_member()));

grant select, insert, delete on app.role_permissions to app_server;
create policy read on app.role_permissions for select to app_server using (
  tenant_id = (select app.tid()) and (select app.is_member()));

-- Se pueden editar permisos de roles no bloqueados que uno mismo no tenga.
create function app.can_edit_role(p_role uuid) returns boolean language sql stable security definer
  set search_path = '' as $$
  select app.can('roles.manage') and exists (
    select 1 from app.roles r where r.id = p_role and r.tenant_id = app.tid() and not r.is_locked
  ) and not exists (
    select 1 from app.role_assignments ra
    where ra.role_id = p_role and ra.tenant_id = app.tid() and ra.user_id = app.uid()
  )
$$;
create policy add on app.role_permissions for insert to app_server
  with check (tenant_id = (select app.tid()) and app.can_edit_role(role_id));
create policy remove on app.role_permissions for delete to app_server
  using (tenant_id = (select app.tid()) and app.can_edit_role(role_id));

grant select, insert, delete on app.role_assignments to app_server;
create policy read on app.role_assignments for select to app_server using (
  tenant_id = (select app.tid()) and (select app.is_member())
  and (user_id = (select app.uid()) or (select app.can('users.read'))));
create policy add on app.role_assignments for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('users.manage'))
  and user_id <> (select app.uid()) and created_by = (select app.uid()));
create policy remove on app.role_assignments for delete to app_server using (
  tenant_id = (select app.tid()) and (select app.can('users.manage')) and user_id <> (select app.uid()));

grant select, insert, update (first_name, last_name, document_type, document_number, birth_date,
  email, phone, address, status) on app.people to app_server;
create policy read on app.people for select to app_server using (
  tenant_id = (select app.tid())
  and ((select app.can('people.read')) or id in (select app.accessible_person_ids())));
create policy add on app.people for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('people.write')) and created_by = (select app.uid()));
create policy edit on app.people for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('people.write')))
  with check (tenant_id = (select app.tid()));

grant select, update (revoked_at, revoked_by) on app.person_user_links to app_server;
create policy read on app.person_user_links for select to app_server using (
  tenant_id = (select app.tid()) and (select app.is_member())
  and (user_id = (select app.uid()) or (select app.can('people.read'))));
create policy edit on app.person_user_links for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('portal.manage')) and revoked_at is null)
  with check (tenant_id = (select app.tid()) and revoked_by = (select app.uid()));

grant select, insert, update (ends_on, verified_at, verified_by, revoked_at, revoked_by, revoke_reason)
  on app.guardianships to app_server;
create policy read on app.guardianships for select to app_server using (
  tenant_id = (select app.tid())
  and ((select app.can('people.read'))
       or (guardian_id in (select app.accessible_person_ids())
           and dependent_id in (select app.accessible_person_ids()))));
create policy add on app.guardianships for insert to app_server with check (
  tenant_id = (select app.tid()) and (select app.can('guardians.manage')) and created_by = (select app.uid())
  and revoked_at is null and (verified_by is null or verified_by = (select app.uid())));
-- Una relación revocada queda cerrada: no se reactiva, se crea otra.
create policy edit on app.guardianships for update to app_server
  using (tenant_id = (select app.tid()) and (select app.can('guardians.manage')) and revoked_at is null)
  with check (tenant_id = (select app.tid()));

-- token_hash se puede escribir pero no leer.
grant insert, update (revoked_at, revoked_by) on app.invitations to app_server;
grant select (id, tenant_id, kind, email, role_id, sport_id, branch_id, person_id, invited_by,
  expires_at, accepted_at, accepted_by, revoked_at, revoked_by, created_at) on app.invitations to app_server;
create policy read on app.invitations for select to app_server using (
  tenant_id = (select app.tid()) and (
    (kind = 'staff' and (select app.can('users.read')))
    or (kind = 'portal' and (select app.can('people.read')))));
create policy add on app.invitations for insert to app_server with check (
  tenant_id = (select app.tid()) and invited_by = (select app.uid())
  and accepted_at is null and revoked_at is null and (
    (kind = 'staff' and (select app.can('users.manage')))
    or (kind = 'portal' and (select app.can('portal.manage')))));
create policy edit on app.invitations for update to app_server
  using (tenant_id = (select app.tid()) and accepted_at is null and revoked_at is null and (
    (kind = 'staff' and (select app.can('users.manage')))
    or (kind = 'portal' and (select app.can('portal.manage')))))
  with check (tenant_id = (select app.tid()) and revoked_by = (select app.uid()));

grant select on app.audit_events to app_server;
create policy read on app.audit_events for select to app_server using (
  tenant_id = (select app.tid()) and (select app.can('audit.read')));

-- PostgreSQL otorga EXECUTE a PUBLIC en cada función nueva: toda migración debe revocarlo.
revoke execute on all functions in schema app from public;

grant execute on function
  app.uid(), app.tid(), app.normalize(text), app.is_member(), app.can(text), app.is_platform_admin(),
  app.today(), app.accessible_person_ids(), app.my_clubs(), app.my_permissions(),
  app.log_event(text, text, uuid, text, jsonb), app.take_rate_limit(text, int, interval),
  app.can_edit_role(uuid)
to app_server;
