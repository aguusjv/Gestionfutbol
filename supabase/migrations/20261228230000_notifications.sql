-- E7 · Avisos: bandeja interna, comunicados por segmento y cola de correos.
-- Los textos automáticos no llevan nombres, importes ni documentos: el correo puede leerlo otra persona.

insert into app.permissions (key, module, description, sort) values
  ('announcements.manage', 'Comunicación', 'Enviar comunicados y ver cuántos llegaron', 69);
insert into app.role_template_permissions (template_key, permission_key)
  select t, 'announcements.manage' from (values ('admin'), ('secretary'), ('board'), ('coordinator')) x(t) on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key = 'announcements.manage' on conflict do nothing;

create or replace function app.my_scoped_permissions() returns setof text language sql stable security definer set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid() and ra.branch_id is null and app.is_member()
    and rp.permission_key in ('sports.manage', 'enrollments.read', 'enrollments.manage', 'budgets.read', 'expenses.request', 'expenses.approve', 'teams.manage', 'teams.own', 'announcements.manage')
$$;

create table app.announcements (
  id uuid primary key,
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  title text not null check (length(trim(title)) between 3 and 120),
  body text not null check (length(trim(body)) between 3 and 4000),
  audience text not null check (audience in ('club', 'staff', 'branch', 'sport', 'category', 'family')),
  -- Sede, disciplina, categoría o grupo familiar, según la audiencia. Lo valida la función que publica.
  target_id uuid,
  target_name text not null,
  sport_id uuid,
  by_email boolean not null,
  recipients int not null,
  author text not null,
  published_by uuid not null references app.users (id),
  published_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdraw_reason text check (length(withdraw_reason) between 3 and 300),
  unique (tenant_id, id),
  foreign key (tenant_id, sport_id) references app.sports (tenant_id, id),
  check ((audience in ('club', 'staff')) = (target_id is null)),
  check ((withdrawn_at is null) = (withdraw_reason is null))
);
create index announcements_date_idx on app.announcements (tenant_id, published_at desc);

create table app.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants (id) on delete restrict,
  user_id uuid not null references app.users (id),
  topic text not null check (topic in ('announcements', 'schedule', 'reservations', 'billing', 'expenses')),
  title text not null check (length(title) <= 160),
  body text not null check (length(body) <= 4000),
  path text not null,
  -- El mismo hecho no avisa dos veces a la misma cuenta.
  dedupe text not null,
  announcement_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, user_id, dedupe),
  foreign key (tenant_id, announcement_id) references app.announcements (tenant_id, id)
);
create index notifications_inbox_idx on app.notifications (tenant_id, user_id, created_at desc);
create index notifications_announcement_idx on app.notifications (tenant_id, announcement_id) where announcement_id is not null;

-- Cola de correos. La bandeja se escribe en la misma transacción que el hecho; el correo sale después.
create table app.deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  notification_id uuid not null,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'cancelled')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text check (length(last_error) <= 300),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, notification_id),
  foreign key (tenant_id, notification_id) references app.notifications (tenant_id, id)
);
create index deliveries_due_idx on app.deliveries (next_attempt_at) where status in ('queued', 'sending');

-- Sin fila, el correo está activado. La bandeja interna no se desactiva.
create table app.notification_preferences (
  tenant_id uuid not null,
  user_id uuid not null,
  topic text not null check (topic in ('announcements', 'schedule', 'reservations', 'billing', 'expenses')),
  by_email boolean not null,
  primary key (tenant_id, user_id, topic),
  foreign key (tenant_id, user_id) references app.tenant_users (tenant_id, user_id)
);

-- ───────────────────────── Destinatarios ─────────────────────────

-- Cuentas de esas personas y de quienes las tienen a cargo hoy, con vínculo verificado.
create function app.people_users(p_tenant uuid, p_people uuid[]) returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct l.user_id from app.person_user_links l
  join app.tenant_users tu on tu.tenant_id = l.tenant_id and tu.user_id = l.user_id and tu.status = 'active'
  where l.tenant_id = p_tenant and l.revoked_at is null and (l.person_id = any(p_people) or exists (
    select 1 from app.guardianships g where g.tenant_id = p_tenant and g.guardian_id = l.person_id and g.dependent_id = any(p_people)
      and g.verified_at is not null and g.revoked_at is null and g.starts_on <= app.today() and (g.ends_on is null or g.ends_on >= app.today())))
$$;

create function app.staff_with(p_tenant uuid, p_permission text, p_sport uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct ra.user_id from app.role_assignments ra
  join app.role_permissions rp on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id and rp.permission_key = p_permission
  join app.tenant_users tu on tu.tenant_id = ra.tenant_id and tu.user_id = ra.user_id and tu.status = 'active'
  where ra.tenant_id = p_tenant and ra.branch_id is null and (ra.sport_id is null or ra.sport_id = p_sport)
$$;

create function app.notify(p_tenant uuid, p_users uuid[], p_topic text, p_title text, p_body text, p_path text, p_dedupe text, p_announcement uuid, p_email boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  with added as (
    insert into app.notifications (tenant_id, user_id, topic, title, body, path, dedupe, announcement_id)
      select p_tenant, u, p_topic, p_title, p_body, p_path, p_dedupe, p_announcement from (select distinct unnest(p_users) as u) x where u is not null
      on conflict (tenant_id, user_id, dedupe) do nothing returning id, user_id
  ), queued as (
    insert into app.deliveries (tenant_id, notification_id) select p_tenant, a.id from added a
      where p_email and not exists (select 1 from app.notification_preferences f where f.tenant_id = p_tenant and f.user_id = a.user_id and f.topic = p_topic and not f.by_email)
  ) select count(*) into v_count from added;
  return v_count;
end $$;

create function app.portal_path(p_tenant uuid, p_path text) returns text language sql stable security definer set search_path = '' as $$
  select '/portal/' || t.slug || p_path from app.tenants t where t.id = p_tenant
$$;

-- ───────────────────────── Comunicados ─────────────────────────

create function app.can_announce(p_audience text, p_target uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can('announcements.manage') or case p_audience
    when 'sport' then p_target in (select app.sports_with('announcements.manage'))
    when 'category' then (select c.sport_id from app.categories c where c.tenant_id = app.tid() and c.id = p_target) in (select app.sports_with('announcements.manage'))
    else false end
$$;

create function app.audience_people(p_audience text, p_target uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from app.people p where p.tenant_id = app.tid() and p.status = 'active' and case p_audience
    when 'club' then true
    when 'family' then exists (select 1 from app.family_members f where f.tenant_id = p.tenant_id and f.person_id = p.id and f.family_id = p_target and f.left_on is null)
    when 'staff' then false
    else exists (select 1 from app.enrollments e join app.categories c on c.tenant_id = e.tenant_id and c.id = e.category_id
      where e.tenant_id = p.tenant_id and e.person_id = p.id and e.status in ('active', 'suspended')
        and p_target = case p_audience when 'branch' then c.branch_id when 'sport' then c.sport_id when 'category' then c.id end) end
$$;

create function app.audience_users(p_audience text, p_target uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select tu.user_id from app.tenant_users tu where tu.tenant_id = app.tid() and tu.status = 'active' and p_audience in ('club', 'staff')
    and (p_audience = 'club' or exists (select 1 from app.role_assignments ra where ra.tenant_id = tu.tenant_id and ra.user_id = tu.user_id))
  union
  select app.people_users(app.tid(), array(select app.audience_people(p_audience, p_target)))
$$;

create function app.audience_name(p_audience text, p_target uuid) returns text language sql stable security definer set search_path = '' as $$
  select case p_audience when 'club' then 'Todo el club' when 'staff' then 'Equipo del club'
    when 'branch' then (select b.name from app.branches b where b.tenant_id = app.tid() and b.id = p_target)
    when 'sport' then (select s.name from app.sports s where s.tenant_id = app.tid() and s.id = p_target)
    when 'category' then (select s.name || ' ' || c.name from app.categories c join app.sports s on s.tenant_id = c.tenant_id and s.id = c.sport_id where c.tenant_id = app.tid() and c.id = p_target)
    when 'family' then (select f.name from app.families f where f.tenant_id = app.tid() and f.id = p_target) end
$$;

-- "unreached": personas del segmento sin ninguna cuenta que pueda leerlo. Se muestra antes de enviar.
create function app.preview_audience(p_audience text, p_target uuid) returns table (name text, accounts int, unreached int) language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not app.can_announce(p_audience, p_target) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  if app.audience_name(p_audience, p_target) is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  return query select app.audience_name(p_audience, p_target), (select count(*)::int from app.audience_users(p_audience, p_target)),
    (select count(*)::int from app.audience_people(p_audience, p_target) x where not exists (select 1 from app.people_users(app.tid(), array[x])));
end $$;

create function app.publish_announcement(p_id uuid, p_title text, p_body text, p_audience text, p_target uuid, p_email boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare v_users uuid[]; v_old app.announcements; v_name text; v_sport uuid; v_slug text; u record;
begin
  if not app.can_announce(p_audience, p_target) then raise exception 'forbidden' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('announcement:' || p_id::text, 0));
  select * into v_old from app.announcements where id = p_id;
  if found then
    if v_old.tenant_id = app.tid() then return v_old.recipients; end if;
    raise exception 'stale' using errcode = 'P0001';
  end if;
  v_name := app.audience_name(p_audience, p_target);
  if v_name is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  v_users := array(select app.audience_users(p_audience, p_target));
  if cardinality(v_users) = 0 then raise exception 'audience_empty' using errcode = 'P0001'; end if;
  v_sport := case p_audience when 'sport' then p_target when 'category' then (select c.sport_id from app.categories c where c.tenant_id = app.tid() and c.id = p_target) end;
  insert into app.announcements (id, tenant_id, title, body, audience, target_id, target_name, sport_id, by_email, recipients, author, published_by)
    select p_id, app.tid(), trim(p_title), trim(p_body), p_audience, p_target, v_name, v_sport, p_email, cardinality(v_users), x.full_name, x.id from app.users x where x.id = app.uid();
  -- Cada cuenta lo abre donde entra: portal si tiene, si no el panel.
  select t.slug into v_slug from app.tenants t where t.id = app.tid();
  for u in select exists (select 1 from app.person_user_links l where l.tenant_id = app.tid() and l.user_id = x and l.revoked_at is null) as portal, array_agg(x) as ids
      from unnest(v_users) x group by 1 loop
    perform app.notify(app.tid(), u.ids, 'announcements', trim(p_title), trim(p_body), (case when u.portal then '/portal/' else '/app/' end) || v_slug || '/inbox', 'announcement:' || p_id, p_id, p_email);
  end loop;
  perform app.log_event('announcement.published', 'announcement', p_id, null, jsonb_build_object('audience', p_audience, 'recipients', cardinality(v_users)));
  return cardinality(v_users);
end $$;

-- Lo quita de las bandejas y frena los correos que no salieron. Los enviados no se pueden recuperar.
create function app.withdraw_announcement(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare a app.announcements;
begin
  select * into a from app.announcements where tenant_id = app.tid() and id = p_id for update;
  if not found or not app.can_announce(a.audience, a.target_id) then raise exception 'not_found' using errcode = 'P0001'; end if;
  if a.withdrawn_at is not null then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'reason_required' using errcode = 'P0001'; end if;
  update app.announcements set withdrawn_at = now(), withdraw_reason = trim(p_reason) where tenant_id = a.tenant_id and id = a.id;
  update app.deliveries d set status = 'cancelled' from app.notifications n
    where n.tenant_id = a.tenant_id and n.announcement_id = a.id and d.tenant_id = n.tenant_id and d.notification_id = n.id and d.status = 'queued';
  perform app.log_event('announcement.withdrawn', 'announcement', p_id, trim(p_reason));
end $$;

create function app.announcement_log() returns table (id uuid, opened int, queued int, sent int, failed int) language sql stable security definer set search_path = '' as $$
  select a.id, (count(*) filter (where n.read_at is not null))::int, (count(*) filter (where d.status in ('queued', 'sending')))::int,
    (count(*) filter (where d.status = 'sent'))::int, (count(*) filter (where d.status = 'failed'))::int
  from app.announcements a join app.notifications n on n.tenant_id = a.tenant_id and n.announcement_id = a.id
  left join app.deliveries d on d.tenant_id = n.tenant_id and d.notification_id = n.id
  where a.tenant_id = app.tid() and (app.can('announcements.manage') or a.sport_id in (select app.sports_with('announcements.manage'))) group by a.id
$$;

-- ───────────────────────── Avisos automáticos ─────────────────────────

create function app.when_text(p timestamptz) returns text language sql stable set search_path = '' as $$
  select to_char(p at time zone 'America/Argentina/Buenos_Aires', 'DD/MM "a las" HH24:MI')
$$;

-- Una serie completa avisa una sola vez.
create function app.notify_activity() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_team text; v_what text := case when new.kind = 'match' then 'El partido' else 'El entrenamiento' end;
begin
  if old.starts_at < now() or not (new.status = 'cancelled' and old.status <> 'cancelled' or new.rescheduled_at is distinct from old.rescheduled_at) then return null; end if;
  select s.name || ' ' || c.name into v_team from app.categories c join app.sports s on s.tenant_id = c.tenant_id and s.id = c.sport_id where c.tenant_id = new.tenant_id and c.id = new.category_id;
  perform app.notify(new.tenant_id, array(select u from app.people_users(new.tenant_id, array(select e.person_id from app.enrollments e
      where e.tenant_id = new.tenant_id and e.category_id = new.category_id and e.status in ('active', 'suspended'))) u where u is distinct from app.uid()),
    'schedule', case when new.status = 'cancelled' then 'Se suspendió una actividad de ' else 'Cambió la agenda de ' end || v_team,
    v_what || ' del ' || app.when_text(old.starts_at) || case when new.status = 'cancelled' then ' se suspendió.' else ' pasa al ' || app.when_text(new.starts_at) || coalesce(', en ' || new.place, '') || '.' end
      || ' Mirá la agenda completa en el portal.',
    app.portal_path(new.tenant_id, ''), 'activity:' || coalesce(new.series_id, new.id)::text || ':' || pg_current_xact_id()::text, null, true);
  return null;
end $$;
create trigger notify_activity after update on app.activities for each row execute function app.notify_activity();

create function app.notify_reservation() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_place text; v_title text; v_body text;
begin
  select name into v_place from app.resources where tenant_id = new.tenant_id and id = new.resource_id;
  if tg_op = 'UPDATE' and new.starts_at > now() and (new.starts_at, new.resource_id) <> (old.starts_at, old.resource_id) then
    v_title := 'Cambió tu reserva'; v_body := 'Ahora es en ' || v_place || ', el ' || app.when_text(new.starts_at) || '.';
  elsif tg_op = 'UPDATE' and new.status = old.status then return null;
  elsif new.status = 'confirmed' then v_title := 'Reserva confirmada'; v_body := v_place || ', el ' || app.when_text(new.starts_at) || '.';
  elsif new.status = 'cancelled' then v_title := 'Se canceló tu reserva'; v_body := v_place || ', el ' || app.when_text(new.starts_at) || '.';
  elsif new.status = 'expired' then v_title := 'Venció tu reserva'; v_body := v_place || ', el ' || app.when_text(new.starts_at) || '. No se registró la seña a tiempo y el horario quedó libre.';
  else return null; end if;
  -- Quien hace el cambio ya lo está viendo; el vencimiento no lo hace nadie.
  perform app.notify(new.tenant_id, array(select l.user_id from app.person_user_links l where l.tenant_id = new.tenant_id and l.person_id = new.person_id and l.revoked_at is null
      and (new.status = 'expired' or l.user_id is distinct from app.uid())), 'reservations', v_title, v_body, app.portal_path(new.tenant_id, '/reservations'),
    'reservation:' || new.id::text || ':' || new.status || ':' || pg_current_xact_id()::text, null, true);
  return null;
end $$;
create trigger notify_reservation after insert or update on app.reservations for each row execute function app.notify_reservation();

create function app.notify_expense() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_users uuid[]; v_title text; v_slug text; v_self boolean;
begin
  if new.status = old.status then return null; end if;
  select slug into v_slug from app.tenants where id = new.tenant_id;
  if new.status = 'submitted' then
    select coalesce(s.allow_self_approval, false) into v_self from app.expense_settings s where s.tenant_id = new.tenant_id;
    v_title := 'Hay un gasto para aprobar';
    v_users := array(select u from app.budgets b, app.staff_with(new.tenant_id, 'expenses.approve', b.sport_id) u where b.tenant_id = new.tenant_id and b.id = new.budget_id
      and (coalesce(v_self, false) or u not in (new.created_by, new.submitted_by)));
  elsif new.status in ('approved', 'observed', 'rejected') and old.status = 'submitted' then
    v_title := case new.status when 'approved' then 'Se aprobó un gasto que pediste' when 'observed' then 'Te devolvieron un gasto para corregir' else 'Se rechazó un gasto que pediste' end;
    v_users := array[new.submitted_by];
  else return null; end if;
  perform app.notify(new.tenant_id, array(select u from unnest(v_users) u where u is distinct from app.uid()), 'expenses', v_title, 'Gasto N.º ' || new.number || '. Entrá para ver el detalle.',
    '/app/' || v_slug || '/expenses/' || new.id::text, 'expense:' || new.id::text || ':' || new.status || ':' || new.round, null, true);
  return null;
end $$;
create trigger notify_expense after update on app.expense_requests for each row execute function app.notify_expense();

-- ───────────────────────── Proceso de fondo ─────────────────────────

-- Lo que sigue recorre todos los clubes: sólo se puede llamar sin usuario ni club en el contexto.
create function app.assert_background() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if app.uid() is not null or app.tid() is not null then raise exception 'forbidden' using errcode = 'P0001'; end if;
end $$;

create function app.queue_due_reminders() returns int language plpgsql security definer set search_path = '' as $$
declare r record; v_count int := 0;
begin
  perform app.assert_background();
  for r in select c.tenant_id, c.due_on, u as user_id from app.charges c cross join lateral app.people_users(c.tenant_id, array[c.person_id]) u
      where c.voided_at is null and c.due_on in (app.today() + 3, app.today() - 1)
        and c.net_minor > coalesce((select sum(a.amount_minor) from app.payment_allocations a where a.tenant_id = c.tenant_id and a.charge_id = c.id and a.released_at is null), 0)
      group by 1, 2, 3 loop
    v_count := v_count + app.notify(r.tenant_id, array[r.user_id], 'billing', case when r.due_on > app.today() then 'Tenés una cuota por vencer' else 'Se venció una cuota' end,
      case when r.due_on > app.today() then 'Vence el ' else 'Venció el ' end || to_char(r.due_on, 'DD/MM') || '. Si ya la pagaste, puede estar pendiente de registro. Mirá el detalle en el portal.',
      app.portal_path(r.tenant_id, '/account'), 'due:' || r.due_on || case when r.due_on > app.today() then ':before' else ':after' end, null, true);
  end loop;
  return v_count;
end $$;

create function app.expire_all_reservations() returns int language plpgsql security definer set search_path = '' as $$
declare t uuid; v_count int := 0;
begin
  perform app.assert_background();
  for t in select distinct tenant_id from app.reservations where status = 'pending' and expires_at <= now() order by 1 loop v_count := v_count + app.expire_reservations(t); end loop;
  return v_count;
end $$;

-- Dos procesos a la vez nunca toman el mismo correo. Si uno se cae, el turno vence y se reintenta.
create function app.claim_deliveries(p_limit int) returns table (id uuid, email text, club text, title text, body text, path text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform app.assert_background();
  update app.deliveries d set status = 'failed', last_error = 'Se interrumpió demasiadas veces', locked_until = null where d.status = 'sending' and d.locked_until < now() and d.attempts >= 5;
  return query
    with taken as (
      select d.id from app.deliveries d where d.status = 'queued' and d.next_attempt_at <= now() or d.status = 'sending' and d.locked_until < now()
        order by d.created_at limit least(p_limit, 100) for update skip locked
    ), marked as (
      update app.deliveries d set status = 'sending', attempts = d.attempts + 1, locked_until = now() + interval '5 minutes' from taken where d.id = taken.id returning d.id, d.tenant_id, d.notification_id
    ) select m.id, u.email, t.name, n.title, n.body, n.path from marked m
      join app.notifications n on n.tenant_id = m.tenant_id and n.id = m.notification_id join app.users u on u.id = n.user_id join app.tenants t on t.id = m.tenant_id;
end $$;

-- Reintenta a los 2, 4, 8 y 16 minutos; al quinto error queda como fallido.
create function app.finish_delivery(p_id uuid, p_error text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.assert_background();
  update app.deliveries d set locked_until = null, last_error = left(p_error, 300), sent_at = case when p_error is null then now() end,
    status = case when p_error is null then 'sent' when d.attempts >= 5 then 'failed' else 'queued' end, next_attempt_at = now() + make_interval(mins => (2 ^ d.attempts)::int)
    where d.id = p_id and d.status = 'sending';
end $$;

-- ───────────────────────── RLS ─────────────────────────

do $$ declare t text; begin
  foreach t in array array['announcements','notifications','deliveries','notification_preferences'] loop
    execute format('alter table app.%I enable row level security', t); end loop;
end $$;

grant select on app.announcements, app.deliveries to app_server;
create policy read on app.announcements for select to app_server using (tenant_id = (select app.tid())
  and ((select app.can('announcements.manage')) or sport_id in (select app.sports_with('announcements.manage'))));
create policy read on app.deliveries for select to app_server using (tenant_id = (select app.tid()) and notification_id in (select n.id from app.notifications n));

create function app.is_withdrawn(p_announcement uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.announcements a where a.tenant_id = app.tid() and a.id = p_announcement and a.withdrawn_at is not null)
$$;
grant select, update (read_at) on app.notifications to app_server;
create policy read on app.notifications for select to app_server using (tenant_id = (select app.tid()) and user_id = (select app.uid()) and (select app.is_member()) and not app.is_withdrawn(announcement_id));
create policy edit on app.notifications for update to app_server using (tenant_id = (select app.tid()) and user_id = (select app.uid()) and (select app.is_member())) with check (user_id = (select app.uid()));

grant select, insert, update (by_email) on app.notification_preferences to app_server;
create policy own on app.notification_preferences for all to app_server
  using (tenant_id = (select app.tid()) and user_id = (select app.uid()) and (select app.is_member())) with check (tenant_id = (select app.tid()) and user_id = (select app.uid()) and (select app.is_member()));

revoke execute on all functions in schema app from public;
grant execute on function app.preview_audience(text, uuid), app.publish_announcement(uuid, text, text, text, uuid, boolean), app.withdraw_announcement(uuid, text), app.announcement_log(),
  app.is_withdrawn(uuid), app.queue_due_reminders(), app.expire_all_reservations(), app.claim_deliveries(int), app.finish_delivery(uuid, text) to app_server;
