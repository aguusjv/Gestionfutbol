-- E1 · Alta de clubes, invitaciones y catálogo de permisos y roles.

insert into app.permissions (key, module, description, sort) values
  ('settings.manage', 'Configuración', 'Editar datos, escudo, sedes y disciplinas del club', 10),
  ('users.read', 'Usuarios', 'Ver usuarios, sus roles e invitaciones', 20),
  ('users.manage', 'Usuarios', 'Invitar usuarios, asignar roles y revocar accesos', 21),
  ('roles.manage', 'Usuarios', 'Editar qué puede hacer cada rol', 22),
  ('people.read', 'Personas', 'Ver el padrón y las fichas', 30),
  ('people.write', 'Personas', 'Crear y editar personas', 31),
  ('people.export', 'Personas', 'Descargar el padrón', 32),
  ('guardians.manage', 'Personas', 'Vincular, verificar y revocar tutores', 33),
  ('portal.manage', 'Personas', 'Invitar al portal familiar y quitar ese acceso', 34),
  ('audit.read', 'Auditoría', 'Consultar el registro de actividad', 40);

insert into app.role_templates (key, name, description, is_locked, sort) values
  ('admin', 'Administrador', 'Configura el club, los usuarios y los roles', true, 10),
  ('secretary', 'Secretaría', 'Padrón, familias, tutores e invitaciones al portal', false, 20),
  ('treasurer', 'Tesorería', 'Cuotas, cobros y caja', false, 30),
  ('board', 'Comisión directiva', 'Aprueba y consulta el consolidado', false, 40),
  ('committee', 'Subcomisión', 'Solicita y rinde gastos de su disciplina', false, 50),
  ('coordinator', 'Coordinación deportiva', 'Categorías, planteles y calendario', false, 60),
  ('coach', 'Entrenador', 'Sus planteles: asistencia y convocatorias', false, 70),
  ('gatekeeper', 'Portería', 'Valida el ingreso', false, 80),
  ('auditor', 'Auditoría', 'Lectura y descarga del alcance autorizado', false, 90);

insert into app.role_template_permissions (template_key, permission_key)
  select 'admin', key from app.permissions
  union all select 'secretary', unnest(array['people.read','people.write','people.export','guardians.manage','portal.manage'])
  union all select 'treasurer', 'people.read'
  union all select 'board', unnest(array['people.read','users.read','audit.read'])
  union all select 'auditor', unnest(array['people.read','people.export','audit.read']);

-- Interna: sin permiso de ejecución para app_server.
create function app.create_default_roles(p_tenant uuid) returns void language sql security definer
  set search_path = '' as $$
  insert into app.roles (tenant_id, template_key, name, description, is_locked, sort)
    select p_tenant, key, name, description, is_locked, sort from app.role_templates;
  insert into app.role_permissions (tenant_id, role_id, permission_key)
    select p_tenant, r.id, tp.permission_key from app.roles r
    join app.role_template_permissions tp on tp.template_key = r.template_key
    where r.tenant_id = p_tenant;
$$;

-- ───────────────────────── Operador de la plataforma ─────────────────────────
-- Sólo ve datos comerciales del club: ninguna función devuelve personas.

create function app.platform_list_clubs() returns table (
  id uuid, name text, slug text, status text, created_at timestamptz, active_users bigint, has_admin boolean,
  pending_admin_invite boolean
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
              and i.revoked_at is null and i.expires_at > now())
  from app.tenants t order by t.created_at desc;
end $$;

create function app.platform_invite_admin(p_tenant uuid, p_email text, p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  perform 1 from app.tenants where id = p_tenant for update;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from app.platform_admins pa join app.users u on u.id = pa.user_id
             where lower(u.email) = lower(p_email)) then
    raise exception 'operator_cannot_join' using errcode = 'P0001';
  end if;
  -- El operador sólo interviene si el club no tiene quien lo administre.
  if exists (select 1 from app.role_assignments ra join app.roles r on r.id = ra.role_id
             join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id
             where ra.tenant_id = p_tenant and r.template_key = 'admin' and tu.status = 'active') then
    raise exception 'club_has_admin' using errcode = 'P0001';
  end if;
  update app.invitations i set revoked_at = now(), revoked_by = app.uid()
    from app.roles r where r.id = i.role_id and r.template_key = 'admin'
      and i.tenant_id = p_tenant and i.accepted_at is null and i.revoked_at is null;
  insert into app.invitations (tenant_id, kind, email, token_hash, role_id, invited_by, expires_at)
    select p_tenant, 'staff', lower(p_email), p_token_hash, r.id, app.uid(), now() + interval '7 days'
    from app.roles r where r.tenant_id = p_tenant and r.template_key = 'admin'
    returning id into v_id;
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id)
    values (p_tenant, app.uid(), 'platform.admin_invited', 'invitation', v_id);
  return v_id;
end $$;

create function app.platform_create_club(p_name text, p_slug text, p_admin_email text, p_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into app.tenants (name, slug) values (trim(p_name), p_slug) returning id into v_id;
  perform app.create_default_roles(v_id);
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id)
    values (v_id, app.uid(), 'platform.club_created', 'tenant', v_id);
  perform app.platform_invite_admin(v_id, p_admin_email, p_token_hash);
  return v_id;
end $$;

create function app.platform_set_club_status(p_tenant uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  update app.tenants set status = p_status where id = p_tenant and status <> p_status;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id, reason, changes)
    values (p_tenant, app.uid(), 'platform.club_status', 'tenant', p_tenant, p_reason,
            jsonb_build_object('status', p_status));
end $$;

-- ───────────────────────── Invitaciones ─────────────────────────

-- Lectura pública por token: lo mínimo para mostrar la pantalla.
create function app.peek_invitation(p_token_hash text) returns table (
  club_name text, primary_color text, secondary_color text, crest_pattern text,
  email text, kind text, role_name text, state text, has_account boolean
) language sql stable security definer set search_path = '' as $$
  select t.name, t.primary_color, t.secondary_color, t.crest_pattern, i.email, i.kind, r.name,
    case when i.revoked_at is not null or t.status <> 'active' then 'revoked'
         when i.accepted_at is not null then 'accepted'
         when i.expires_at <= now() then 'expired' else 'pending' end,
    exists (select 1 from auth.users u where lower(u.email) = i.email)
  from app.invitations i
  join app.tenants t on t.id = i.tenant_id
  left join app.roles r on r.id = i.role_id
  where i.token_hash = p_token_hash
$$;

-- Acepta la invitación para la cuenta autenticada. Todo o nada.
create function app.accept_invitation(p_token_hash text, p_full_name text default null)
returns table (slug text, kind text) language plpgsql security definer set search_path = '' as $$
declare
  v_inv app.invitations;
  v_email text;
  v_slug text;
  v_status text;
begin
  if app.uid() is null then raise exception 'not_authenticated' using errcode = 'P0001'; end if;
  select * into v_inv from app.invitations i where i.token_hash = p_token_hash for update;
  if not found or v_inv.revoked_at is not null then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;
  if v_inv.accepted_at is not null then raise exception 'invitation_used' using errcode = 'P0001'; end if;
  if v_inv.expires_at <= now() then raise exception 'invitation_expired' using errcode = 'P0001'; end if;

  select t.slug into v_slug from app.tenants t where t.id = v_inv.tenant_id and t.status = 'active';
  if not found then raise exception 'invitation_invalid' using errcode = 'P0001'; end if;

  select lower(u.email) into v_email from auth.users u where u.id = app.uid();
  if v_email is distinct from v_inv.email then
    raise exception 'invitation_other_email' using errcode = 'P0001';
  end if;
  if app.is_platform_admin() then raise exception 'operator_cannot_join' using errcode = 'P0001'; end if;

  insert into app.users (id, email, full_name)
    values (app.uid(), v_email, coalesce(nullif(trim(p_full_name), ''), split_part(v_email, '@', 1)))
    on conflict (id) do nothing;

  select tu.status into v_status from app.tenant_users tu
    where tu.tenant_id = v_inv.tenant_id and tu.user_id = app.uid() for update;
  if not found then
    insert into app.tenant_users (tenant_id, user_id) values (v_inv.tenant_id, app.uid());
  elsif v_status = 'revoked' then
    -- Volver a entrar no devuelve los permisos ni vínculos anteriores.
    delete from app.role_assignments ra where ra.tenant_id = v_inv.tenant_id and ra.user_id = app.uid();
    update app.person_user_links l set revoked_at = now(), revoked_by = v_inv.invited_by
      where l.tenant_id = v_inv.tenant_id and l.user_id = app.uid() and l.revoked_at is null;
    update app.tenant_users tu set status = 'active'
      where tu.tenant_id = v_inv.tenant_id and tu.user_id = app.uid();
  end if;

  if v_inv.kind = 'staff' then
    insert into app.role_assignments (tenant_id, user_id, role_id, sport_id, branch_id, created_by)
      values (v_inv.tenant_id, app.uid(), v_inv.role_id, v_inv.sport_id, v_inv.branch_id, v_inv.invited_by)
      on conflict do nothing;
  else
    if exists (select 1 from app.person_user_links l where l.tenant_id = v_inv.tenant_id
               and l.revoked_at is null and (l.person_id = v_inv.person_id or l.user_id = app.uid())) then
      raise exception 'already_linked' using errcode = 'P0001';
    end if;
    insert into app.person_user_links (tenant_id, person_id, user_id)
      values (v_inv.tenant_id, v_inv.person_id, app.uid());
  end if;

  update app.invitations i set accepted_at = now(), accepted_by = app.uid() where i.id = v_inv.id;
  insert into app.audit_events (tenant_id, actor_user_id, action, entity_type, entity_id, changes)
    values (v_inv.tenant_id, app.uid(), 'invitation.accepted', 'invitation', v_inv.id,
            jsonb_build_object('kind', v_inv.kind));
  return query select v_slug, v_inv.kind;
end $$;

-- PostgreSQL otorga EXECUTE a PUBLIC en cada función nueva: toda migración debe revocarlo.
revoke execute on all functions in schema app from public;

grant execute on function
  app.platform_list_clubs(), app.platform_invite_admin(uuid, text, text),
  app.platform_create_club(text, text, text, text), app.platform_set_club_status(uuid, text, text),
  app.peek_invitation(text), app.accept_invitation(text, text)
to app_server;
