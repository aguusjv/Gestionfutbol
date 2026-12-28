-- E8 · Segundo factor, sesiones que se cortan en el acto, registro de errores y alertas.

-- ───────────────────────── Segundo factor ─────────────────────────

-- Quien tenga uno de estos permisos, en cualquier club y con cualquier alcance, necesita el segundo factor.
alter table app.permissions add column needs_mfa boolean not null default false;
update app.permissions set needs_mfa = true where key in (
  'settings.manage', 'users.manage', 'roles.manage', 'people.export', 'people.import', 'guardians.manage', 'portal.manage',
  'documents.files', 'audit.read', 'charges.manage', 'payments.manage', 'fees.manage', 'cash.manage', 'cash.reopen',
  'budgets.manage', 'expenses.approve');

create index role_assignments_user_idx on app.role_assignments (user_id);

create function app.needs_mfa(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.platform_admins where user_id = p_user) or exists (
    select 1 from app.role_assignments ra
    join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id and tu.status = 'active'
    join app.role_permissions rp on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id
    join app.permissions p on p.key = rp.permission_key and p.needs_mfa
    where ra.user_id = p_user)
$$;

create function app.has_mfa(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = p_user and f.status = 'verified')
$$;

-- Estado real de la sesión. El JWT vale una hora; esta consulta corta en el acto una sesión cerrada.
create function app.my_session(p_session uuid) returns table (verified boolean, enrolled boolean, required boolean)
language sql stable security definer set search_path = '' as $$
  select s.aal = 'aal2', app.has_mfa(s.user_id), app.needs_mfa(s.user_id) from auth.sessions s
  where s.id = p_session and s.user_id = app.uid() and (s.not_after is null or s.not_after > now())
$$;

create table app.mfa_recovery_codes (
  user_id uuid not null references app.users (id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, code_hash)
);

create function app.set_recovery_codes(p_hashes text[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_mfa(app.uid()) then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  delete from app.mfa_recovery_codes where user_id = app.uid();
  insert into app.mfa_recovery_codes (user_id, code_hash) select app.uid(), unnest(p_hashes);
  insert into app.audit_events (actor_user_id, action, entity_type, entity_id) values (app.uid(), 'mfa.codes_created', 'user', app.uid());
end $$;

create function app.recovery_codes_left() returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.mfa_recovery_codes where user_id = app.uid()
$$;

-- Interna. Quita el segundo factor con sus códigos; p_keep es la sesión que sigue abierta.
create function app.clear_mfa(p_user uuid, p_keep uuid) returns void language sql security definer set search_path = '' as $$
  delete from app.mfa_recovery_codes where user_id = p_user;
  delete from auth.mfa_factors where user_id = p_user;
  delete from auth.sessions where user_id = p_user and id is distinct from p_keep;
$$;

-- Un código de respaldo sirve una vez y obliga a configurar otro teléfono.
create function app.use_recovery_code(p_hash text, p_session uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from app.mfa_recovery_codes where user_id = app.uid() and code_hash = p_hash;
  if not found then return false; end if;
  perform app.clear_mfa(app.uid(), p_session);
  insert into app.audit_events (actor_user_id, action, entity_type, entity_id) values (app.uid(), 'mfa.recovered', 'user', app.uid());
  return true;
end $$;

create function app.remove_my_mfa(p_session uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.sessions s where s.id = p_session and s.user_id = app.uid() and s.aal = 'aal2') then
    raise exception 'forbidden' using errcode = 'P0001'; end if;
  perform app.clear_mfa(app.uid(), p_session);
  insert into app.audit_events (actor_user_id, action, entity_type, entity_id) values (app.uid(), 'mfa.removed', 'user', app.uid());
end $$;

-- Quien administra lo quita sólo si la cuenta es exclusiva de su club: si no, un club bajaría la seguridad de otro.
create function app.reset_mfa(p_user uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can('users.manage') then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if p_user = app.uid() then raise exception 'own_access' using errcode = 'P0001'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'reason_required' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.tenant_users where tenant_id = app.tid() and user_id = p_user and status = 'active') or not app.has_mfa(p_user) then
    raise exception 'not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from app.tenant_users where user_id = p_user and tenant_id <> app.tid() and status = 'active') then
    raise exception 'mfa_other_club' using errcode = 'P0001'; end if;
  perform app.clear_mfa(p_user, null);
  perform app.log_event('mfa.reset', 'user', p_user, trim(p_reason));
end $$;

create function app.users_with_mfa() returns setof uuid language sql stable security definer set search_path = '' as $$
  select tu.user_id from app.tenant_users tu where tu.tenant_id = app.tid() and app.can('users.read') and app.has_mfa(tu.user_id)
$$;

-- ───────────────────────── Operación ─────────────────────────

-- Última vez que cada proceso terminó bien o mal.
create table app.heartbeats (
  name text primary key check (name in ('jobs', 'backup', 'restore_check')),
  ok_at timestamptz,
  failed_at timestamptz,
  detail jsonb not null default '{}'::jsonb
);

-- Errores agrupados por hora. Sin mensajes: el de PostgreSQL puede traer datos personales.
create table app.error_log (
  hour timestamptz not null,
  event text not null check (length(event) <= 60),
  kind text not null check (length(kind) <= 80),
  place text not null check (length(place) <= 160),
  hits int not null default 1,
  last_at timestamptz not null default now(),
  last_code text check (length(last_code) <= 64),
  primary key (hour, event, kind, place)
);

create table app.alerts (
  id uuid primary key default gen_random_uuid(),
  key text not null check (key in ('mail_failed', 'mail_stuck', 'errors', 'backup_late')),
  summary text not null check (length(summary) <= 300),
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  notified_at timestamptz
);
create unique index alerts_open_key on app.alerts (key) where resolved_at is null;

create function app.record_error(p_event text, p_kind text, p_place text, p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare v_hour timestamptz := date_trunc('hour', now());
begin
  -- Tope por hora: una falla en cadena no puede llenar la base.
  if (select count(*) from app.error_log where hour = v_hour) >= 200 then
    p_event := 'overflow'; p_kind := '-'; p_place := '-';
  end if;
  insert into app.error_log as e (hour, event, kind, place, last_code)
    values (v_hour, left(p_event, 60), left(coalesce(p_kind, '-'), 80), left(coalesce(p_place, '-'), 160), left(p_code, 64))
    on conflict (hour, event, kind, place) do update set hits = e.hits + 1, last_at = now(), last_code = excluded.last_code;
end $$;

create function app.beat(p_name text, p_ok boolean, p_detail jsonb default '{}'::jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_background();
  insert into app.heartbeats as h (name, ok_at, failed_at, detail)
    values (p_name, case when p_ok then now() end, case when not p_ok then now() end, coalesce(p_detail, '{}'::jsonb))
    on conflict (name) do update set ok_at = coalesce(excluded.ok_at, h.ok_at), failed_at = coalesce(excluded.failed_at, h.failed_at), detail = excluded.detail;
end $$;

-- Abre una alerta por problema, la mantiene mientras dure y la cierra sola.
create function app.check_alerts() returns table (id uuid, summary text) language plpgsql security definer set search_path = '' as $$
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

create function app.alert_recipients() returns setof text language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_background();
  return query select u.email from app.platform_admins pa join app.users u on u.id = pa.user_id;
end $$;

create function app.mark_alert_notified(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_background();
  update app.alerts set notified_at = now() where id = p_id;
end $$;

-- Para un control externo: sólo dice si algo se atrasó.
create function app.is_late(p_name text, p_after interval) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from app.heartbeats where name = p_name and ok_at > now() - p_after)
$$;

-- Totales sin club ni personas, sólo para quien opera la plataforma.
create function app.platform_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'not_found' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'heartbeats', coalesce((select jsonb_object_agg(name, jsonb_build_object('ok_at', ok_at, 'failed_at', failed_at, 'detail', detail)) from app.heartbeats), '{}'::jsonb),
    'mail', (select jsonb_build_object('waiting', count(*) filter (where status in ('queued', 'sending')), 'failed', count(*) filter (where status = 'failed' and created_at > now() - interval '7 days'),
        'sent', count(*) filter (where status = 'sent' and sent_at > now() - interval '7 days')) from app.deliveries),
    'alerts', coalesce((select jsonb_agg(to_jsonb(a) order by a.opened_at desc) from (select id, summary, opened_at, resolved_at, notified_at from app.alerts order by resolved_at is not null, opened_at desc limit 20) a), '[]'::jsonb),
    'errors', coalesce((select jsonb_agg(to_jsonb(e) order by e.last_at desc) from (
        select event, kind, place, sum(hits)::int as hits, max(last_at) as last_at, (array_agg(last_code order by last_at desc))[1] as last_code
        from app.error_log where hour > now() - interval '7 days' group by 1, 2, 3 order by max(last_at) desc limit 30) e), '[]'::jsonb));
end $$;

do $$ declare t text; begin
  foreach t in array array['mfa_recovery_codes','heartbeats','error_log','alerts'] loop
    execute format('alter table app.%I enable row level security', t); end loop;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function app.my_session(uuid), app.set_recovery_codes(text[]), app.recovery_codes_left(), app.use_recovery_code(text, uuid), app.remove_my_mfa(uuid),
  app.reset_mfa(uuid, text), app.users_with_mfa(), app.record_error(text, text, text, text), app.beat(text, boolean, jsonb), app.check_alerts(), app.alert_recipients(),
  app.mark_alert_notified(uuid), app.is_late(text, interval), app.platform_status() to app_server;
