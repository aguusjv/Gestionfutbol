-- E6 · Planteles, entrenamientos con asistencia y partidos.
-- Entrenamientos y partidos comparten tabla: es la agenda única sobre la que E7 suma espacios y reservas.

insert into app.permissions (key, module, description, sort) values
  ('teams.manage', 'Deportes', 'Organizar planteles, entrenamientos y partidos de toda la disciplina', 63),
  ('teams.own', 'Deportes', 'Lo mismo, sólo en las categorías que tiene a cargo', 64);
insert into app.role_template_permissions (template_key, permission_key)
  values ('admin', 'teams.manage'), ('coordinator', 'teams.manage'), ('coach', 'teams.own') on conflict do nothing;
insert into app.role_permissions (tenant_id, role_id, permission_key)
  select r.tenant_id, r.id, tp.permission_key from app.roles r join app.role_template_permissions tp on tp.template_key = r.template_key
  where tp.permission_key in ('teams.manage', 'teams.own') on conflict do nothing;

-- Documento que se revisa al convocar. No impide citar: avisa.
alter table app.categories add column match_document_id uuid,
  add foreign key (tenant_id, match_document_id) references app.document_types (tenant_id, id);
grant insert (match_document_id), update (match_document_id) on app.categories to app_server;

create table app.category_coaches (
  tenant_id uuid not null,
  category_id uuid not null,
  user_id uuid not null,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  primary key (tenant_id, category_id, user_id),
  foreign key (tenant_id, category_id) references app.categories (tenant_id, id),
  foreign key (tenant_id, user_id) references app.tenant_users (tenant_id, user_id)
);

create table app.player_profiles (
  tenant_id uuid not null,
  enrollment_id uuid not null,
  shirt_number int check (shirt_number between 0 and 999),
  position text check (length(position) <= 60),
  second_position text check (length(second_position) <= 60),
  -- Sin motivo a propósito: si es por salud, no se guarda acá.
  is_available boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, enrollment_id),
  foreign key (tenant_id, enrollment_id) references app.enrollments (tenant_id, id)
);

create table app.activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  category_id uuid not null,
  sport_id uuid not null,
  kind text not null check (kind in ('training', 'match')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  place text check (length(place) <= 120),
  notes text check (length(notes) <= 500),
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'finished')),
  status_reason text check (length(status_reason) between 3 and 300),
  series_id uuid,
  opponent text check (length(trim(opponent)) between 2 and 80),
  competition text check (length(competition) <= 80),
  is_home boolean,
  goals_for int check (goals_for between 0 and 999),
  goals_against int check (goals_against between 0 and 999),
  -- La familia ve que cambió el horario o el lugar.
  rescheduled_at timestamptz,
  -- Sube con cada guardado de convocatoria o resultado, para no pisar lo que cargó otra persona.
  version int not null default 1,
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, category_id, sport_id) references app.categories (tenant_id, id, sport_id),
  check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours'),
  check ((kind = 'match') = (opponent is not null)),
  check ((kind = 'match') = (is_home is not null)),
  check ((status = 'cancelled') = (status_reason is not null)),
  check ((status = 'finished') = (goals_for is not null and goals_against is not null)),
  check ((goals_for is null) = (goals_against is null))
);
create unique index activities_slot_key on app.activities (tenant_id, category_id, starts_at) where status <> 'cancelled';
create index activities_when_idx on app.activities (tenant_id, starts_at);

create table app.attendance (
  tenant_id uuid not null,
  activity_id uuid not null,
  person_id uuid not null,
  status text not null check (status in ('present', 'absent', 'justified')),
  recorded_by uuid not null references app.users (id),
  recorded_at timestamptz not null default now(),
  primary key (tenant_id, activity_id, person_id),
  foreign key (tenant_id, activity_id) references app.activities (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
create index attendance_person_idx on app.attendance (tenant_id, person_id);

create table app.match_players (
  tenant_id uuid not null,
  activity_id uuid not null,
  person_id uuid not null,
  role text not null check (role in ('called', 'starter', 'substitute')),
  minutes int check (minutes between 0 and 300),
  goals int not null default 0 check (goals between 0 and 999),
  yellow_cards int not null default 0 check (yellow_cards between 0 and 2),
  red_cards int not null default 0 check (red_cards between 0 and 1),
  created_by uuid not null references app.users (id),
  created_at timestamptz not null default now(),
  primary key (tenant_id, activity_id, person_id),
  foreign key (tenant_id, activity_id) references app.activities (tenant_id, id),
  foreign key (tenant_id, person_id) references app.people (tenant_id, id)
);
create index match_players_person_idx on app.match_players (tenant_id, person_id);

-- ───────────────────────── Alcances ─────────────────────────

create or replace function app.my_scoped_permissions() returns setof text language sql stable security definer set search_path = '' as $$
  select distinct rp.permission_key from app.role_assignments ra
  join app.role_permissions rp on rp.role_id = ra.role_id and rp.tenant_id = ra.tenant_id
  where ra.tenant_id = app.tid() and ra.user_id = app.uid() and ra.branch_id is null and app.is_member()
    and rp.permission_key in ('sports.manage', 'enrollments.read', 'enrollments.manage', 'budgets.read', 'expenses.request', 'expenses.approve', 'teams.manage', 'teams.own')
$$;

-- Categorías que puede organizar: las de su disciplina, o sólo las que tiene a cargo.
create function app.my_teams() returns setof uuid language sql stable security definer set search_path = '' as $$
  select c.id from app.categories c where c.tenant_id = app.tid() and (
    c.sport_id in (select app.sports_with('teams.manage'))
    or c.sport_id in (select app.sports_with('teams.own'))
      and exists (select 1 from app.category_coaches k where k.tenant_id = c.tenant_id and k.category_id = c.id and k.user_id = app.uid()))
$$;

create function app.category_coach_options(p_category uuid) returns table (user_id uuid, full_name text, assigned boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name, k.user_id is not null
  from app.categories c join app.tenant_users tu on tu.tenant_id = c.tenant_id and tu.status = 'active' join app.users u on u.id = tu.user_id
  left join app.category_coaches k on k.tenant_id = c.tenant_id and k.category_id = c.id and k.user_id = u.id
  where c.tenant_id = app.tid() and c.id = p_category and c.sport_id in (select app.sports_with('enrollments.read'))
    and (k.user_id is not null or c.sport_id in (select app.sports_with('sports.manage')) and exists (
      select 1 from app.role_assignments ra join app.role_permissions rp on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id
      where ra.tenant_id = c.tenant_id and ra.user_id = u.id and rp.permission_key = 'teams.own' and ra.branch_id is null
        and (ra.sport_id is null or ra.sport_id = c.sport_id)))
  order by u.full_name
$$;

-- El documento sólo se informa como al día o no: quien entrena no ve el legajo.
create function app.match_document_ok(p_category uuid, p_person uuid, p_on date) returns boolean language sql stable security definer set search_path = '' as $$
  select c.match_document_id is null or exists (select 1 from app.person_documents d
    where d.tenant_id = c.tenant_id and d.person_id = p_person and d.document_type_id = c.match_document_id
      and d.status = 'approved' and (d.expires_on is null or d.expires_on >= p_on))
  from app.categories c where c.tenant_id = app.tid() and c.id = p_category and c.sport_id in (select app.sports_with('enrollments.read'))
$$;

create function app.local_date(p timestamptz) returns date language sql immutable set search_path = '' as $$
  select (p at time zone 'America/Argentina/Buenos_Aires')::date
$$;

-- Plantel con números del año: sólo cuenta lo registrado, y muestra sobre cuántas sesiones.
create function app.team_squad(p_category uuid) returns table (
  enrollment_id uuid, person_id uuid, first_name text, last_name text, birth_date date, status text, shirt_number int, "position" text, second_position text,
  is_available boolean, document_ok boolean, present int, justified int, sessions int, matches int, goals int, yellow_cards int, red_cards int
) language sql stable security definer set search_path = '' as $$
  select e.id, p.id, p.first_name, p.last_name, p.birth_date, e.status, f.shirt_number, f.position, f.second_position, coalesce(f.is_available, true),
    app.match_document_ok(p_category, p.id, app.today()), a.present, a.justified, a.sessions, m.matches, m.goals, m.yellow, m.red
  from app.enrollments e join app.people p on p.tenant_id = e.tenant_id and p.id = e.person_id
  left join app.player_profiles f on f.tenant_id = e.tenant_id and f.enrollment_id = e.id
  cross join lateral (select (count(*) filter (where x.status = 'present'))::int as present, (count(*) filter (where x.status = 'justified'))::int as justified, count(*)::int as sessions
    from app.attendance x join app.activities t on t.tenant_id = x.tenant_id and t.id = x.activity_id
    where x.tenant_id = e.tenant_id and x.person_id = p.id and t.category_id = p_category and t.status <> 'cancelled') a
  cross join lateral (select count(*)::int as matches, coalesce(sum(x.goals), 0)::int as goals, coalesce(sum(x.yellow_cards), 0)::int as yellow, coalesce(sum(x.red_cards), 0)::int as red
    from app.match_players x join app.activities t on t.tenant_id = x.tenant_id and t.id = x.activity_id
    where x.tenant_id = e.tenant_id and x.person_id = p.id and t.category_id = p_category and t.status = 'finished') m
  where e.tenant_id = app.tid() and e.category_id = p_category and e.status in ('active', 'suspended')
    and e.sport_id in (select app.sports_with('enrollments.read'))
  order by p.last_name, p.first_name
$$;

-- Quiénes corresponden a una actividad: inscriptos en esa fecha, más quien ya tenga algo registrado.
create function app.activity_people(p_activity uuid) returns table (
  person_id uuid, first_name text, last_name text, shirt_number int, "position" text, enrolled boolean, can_play boolean, document_ok boolean,
  attendance text, role text, minutes int, goals int, yellow_cards int, red_cards int
) language sql stable security definer set search_path = '' as $$
  select p.id, p.first_name, p.last_name, e.shirt_number, e.position, e.id is not null, coalesce(e.status = 'active' and e.is_available, false),
    app.match_document_ok(t.category_id, p.id, app.local_date(t.starts_at)), a.status, m.role, m.minutes, m.goals, m.yellow_cards, m.red_cards
  from app.activities t join app.people p on p.tenant_id = t.tenant_id
  left join lateral (select x.id, x.status, f.shirt_number, f.position, coalesce(f.is_available, true) as is_available from app.enrollments x
    left join app.player_profiles f on f.tenant_id = x.tenant_id and f.enrollment_id = x.id
    where x.tenant_id = t.tenant_id and x.person_id = p.id and x.category_id = t.category_id and x.status in ('active', 'suspended', 'finished')
      and x.starts_on <= app.local_date(t.starts_at) and (x.ends_on is null or x.ends_on >= app.local_date(t.starts_at))
    order by x.status = 'finished', x.created_at desc limit 1) e on true
  left join app.attendance a on a.tenant_id = t.tenant_id and a.activity_id = t.id and a.person_id = p.id
  left join app.match_players m on m.tenant_id = t.tenant_id and m.activity_id = t.id and m.person_id = p.id
  where t.tenant_id = app.tid() and t.id = p_activity and t.sport_id in (select app.sports_with('enrollments.read'))
    and (e.id is not null or a.person_id is not null or m.person_id is not null)
  order by p.last_name, p.first_name
$$;

create function app.enrolled_on(p_activity app.activities, p_person uuid, p_only_active boolean) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.enrollments e left join app.player_profiles f on f.tenant_id = e.tenant_id and f.enrollment_id = e.id
    where e.tenant_id = p_activity.tenant_id and e.person_id = p_person and e.category_id = p_activity.category_id
      and e.starts_on <= app.local_date(p_activity.starts_at) and (e.ends_on is null or e.ends_on >= app.local_date(p_activity.starts_at))
      and case when p_only_active then e.status = 'active' and coalesce(f.is_available, true) else e.status in ('active', 'suspended', 'finished') end)
$$;

-- ───────────────────────── Reglas ─────────────────────────

create function app.check_player_profile() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_category uuid;
begin
  select category_id into v_category from app.enrollments where tenant_id = new.tenant_id and id = new.enrollment_id and status in ('active', 'suspended');
  if not found then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if new.shirt_number is not null then
    perform 1 from app.categories where tenant_id = new.tenant_id and id = v_category for update;
    if exists (select 1 from app.player_profiles f join app.enrollments e on e.tenant_id = f.tenant_id and e.id = f.enrollment_id
        where f.tenant_id = new.tenant_id and e.category_id = v_category and e.status in ('active', 'suspended')
          and f.shirt_number = new.shirt_number and f.enrollment_id <> new.enrollment_id) then
      raise exception 'shirt_taken' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger check_player_profile before insert or update on app.player_profiles for each row execute function app.check_player_profile();

create function app.check_activity() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_marked boolean;
begin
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
  if new.starts_at <> old.starts_at or new.ends_at <> old.ends_at or new.place is distinct from old.place then
    if old.status = 'finished' or v_marked then raise exception 'activity_recorded' using errcode = 'P0001'; end if;
    new.rescheduled_at := now();
  end if;
  return new;
end $$;
create trigger check_activity before insert or update on app.activities for each row execute function app.check_activity();

create function app.check_attendance() returns trigger language plpgsql security definer set search_path = '' as $$
declare t app.activities;
begin
  select * into t from app.activities where tenant_id = new.tenant_id and id = new.activity_id for share;
  if t.kind <> 'training' or t.status = 'cancelled' then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if app.local_date(t.starts_at) > app.today() then raise exception 'activity_not_started' using errcode = 'P0001'; end if;
  -- Quien ya tiene un registro se puede corregir aunque después haya dejado la categoría.
  if tg_op = 'INSERT' and not app.enrolled_on(t, new.person_id, false)
    and not exists (select 1 from app.attendance a where a.tenant_id = new.tenant_id and a.activity_id = new.activity_id and a.person_id = new.person_id) then raise exception 'player_not_eligible' using errcode = 'P0001'; end if;
  new.recorded_by := app.uid(); new.recorded_at := now();
  return new;
end $$;
create trigger check_attendance before insert or update on app.attendance for each row execute function app.check_attendance();

create function app.check_match_player() returns trigger language plpgsql security definer set search_path = '' as $$
declare t app.activities;
begin
  select * into t from app.activities where tenant_id = new.tenant_id and id = new.activity_id;
  if t.kind <> 'match' or t.status = 'cancelled' then raise exception 'invalid_transition' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' and not app.enrolled_on(t, new.person_id, true) then raise exception 'player_not_eligible' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger check_match_player before insert or update on app.match_players for each row execute function app.check_match_player();

-- ───────────────────────── RLS ─────────────────────────

do $$ declare t text; begin
  foreach t in array array['category_coaches','player_profiles','activities','attendance','match_players'] loop
    execute format('alter table app.%I enable row level security', t); end loop;
end $$;

grant select, insert, delete on app.category_coaches to app_server;
create policy read on app.category_coaches for select to app_server using (tenant_id = (select app.tid())
  and category_id in (select c.id from app.categories c where c.sport_id in (select app.sports_with('enrollments.read'))));
create policy add on app.category_coaches for insert to app_server with check (tenant_id = (select app.tid()) and created_by = (select app.uid())
  and category_id in (select c.id from app.categories c where c.sport_id in (select app.sports_with('sports.manage'))));
create policy remove on app.category_coaches for delete to app_server using (tenant_id = (select app.tid())
  and category_id in (select c.id from app.categories c where c.sport_id in (select app.sports_with('sports.manage'))));

grant select, insert, update (shirt_number, position, second_position, is_available) on app.player_profiles to app_server;
create policy read on app.player_profiles for select to app_server using (tenant_id = (select app.tid()) and enrollment_id in (select e.id from app.enrollments e));
create policy add on app.player_profiles for insert to app_server with check (tenant_id = (select app.tid())
  and enrollment_id in (select e.id from app.enrollments e where e.category_id in (select app.my_teams())));
create policy edit on app.player_profiles for update to app_server
  using (tenant_id = (select app.tid()) and enrollment_id in (select e.id from app.enrollments e where e.category_id in (select app.my_teams())))
  with check (tenant_id = (select app.tid()));

grant select, insert (id, tenant_id, category_id, sport_id, kind, starts_at, ends_at, place, notes, series_id, opponent, competition, is_home, created_by),
  update (starts_at, ends_at, place, notes, opponent, competition, is_home, status, status_reason, goals_for, goals_against, version) on app.activities to app_server;
create policy read on app.activities for select to app_server using (tenant_id = (select app.tid()) and sport_id in (select app.sports_with('enrollments.read')));
-- La familia ve la agenda de las categorías donde alguien a su cargo está inscripto.
create policy family on app.activities for select to app_server using (tenant_id = (select app.tid())
  and category_id in (select e.category_id from app.enrollments e where e.status in ('active', 'suspended') and e.person_id in (select app.accessible_person_ids())));
create policy add on app.activities for insert to app_server with check (
  tenant_id = (select app.tid()) and created_by = (select app.uid()) and category_id in (select app.my_teams()));
create policy edit on app.activities for update to app_server
  using (tenant_id = (select app.tid()) and category_id in (select app.my_teams())) with check (tenant_id = (select app.tid()));

grant select, insert (tenant_id, activity_id, person_id, status), update (status) on app.attendance to app_server;
alter table app.attendance alter column recorded_by set default app.uid();
create policy read on app.attendance for select to app_server using (tenant_id = (select app.tid()) and (person_id in (select app.accessible_person_ids())
  or activity_id in (select a.id from app.activities a where a.sport_id in (select app.sports_with('enrollments.read')))));
create policy add on app.attendance for insert to app_server with check (tenant_id = (select app.tid())
  and activity_id in (select a.id from app.activities a where a.category_id in (select app.my_teams())));
create policy edit on app.attendance for update to app_server
  using (tenant_id = (select app.tid()) and activity_id in (select a.id from app.activities a where a.category_id in (select app.my_teams())))
  with check (tenant_id = (select app.tid()));

grant select, insert, delete, update (role, minutes, goals, yellow_cards, red_cards) on app.match_players to app_server;
create policy read on app.match_players for select to app_server using (tenant_id = (select app.tid()) and (person_id in (select app.accessible_person_ids())
  or activity_id in (select a.id from app.activities a where a.sport_id in (select app.sports_with('enrollments.read')))));
create policy add on app.match_players for insert to app_server with check (tenant_id = (select app.tid()) and created_by = (select app.uid())
  and activity_id in (select a.id from app.activities a where a.category_id in (select app.my_teams())));
create policy edit on app.match_players for update to app_server
  using (tenant_id = (select app.tid()) and activity_id in (select a.id from app.activities a where a.category_id in (select app.my_teams())))
  with check (tenant_id = (select app.tid()));
create policy remove on app.match_players for delete to app_server
  using (tenant_id = (select app.tid()) and activity_id in (select a.id from app.activities a where a.status = 'scheduled' and a.category_id in (select app.my_teams())));

revoke execute on all functions in schema app from public;
grant execute on function app.my_teams(), app.category_coach_options(uuid), app.match_document_ok(uuid, uuid, date), app.local_date(timestamptz),
  app.team_squad(uuid), app.activity_people(uuid) to app_server;
