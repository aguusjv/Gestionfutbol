import "server-only";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError, toDomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import { assertSport } from "@/modules/sports/service";
import { type ActivityEdit, type AttendanceStatus, type MatchInput, type MatchRole, type PlayerStats, type ProfileInput, type ResultInput, seriesDates, type TrainingInput } from "./schema";

const ZONE = "America/Argentina/Buenos_Aires";
/** Hora de pared del club a instante. */
const at = (tx: Tx, date: string, time: string) => tx`((${date}::date + ${time}::time) at time zone ${ZONE})`;

async function assertTeam(tx: Tx, categoryId: string) {
  const rows = await tx`select 1 from app.my_teams() t where t = ${categoryId}`;
  if (rows.length === 0) throw new DomainError("forbidden");
}

// ───────── Plantel

export type Player = {
  enrollment_id: string; person_id: string; first_name: string; last_name: string; birth_date: string | null; status: "active" | "suspended";
  shirt_number: number | null; position: string | null; second_position: string | null; is_available: boolean; document_ok: boolean;
  present: number; justified: number; sessions: number; matches: number; goals: number; yellow_cards: number; red_cards: number;
};
export type TeamRecord = { played: number; won: number; drawn: number; lost: number; goals_for: number; goals_against: number };
export type Coach = { user_id: string; full_name: string; assigned: boolean };

export const getTeam = (context: Context, categoryId: string) =>
  withContext(context, async (tx) => {
    const players = await tx<Player[]>`select * from app.team_squad(${categoryId})`;
    const coaches = await tx<Coach[]>`select * from app.category_coach_options(${categoryId})`;
    const [record] = await tx<TeamRecord[]>`select count(*)::int as played, (count(*) filter (where goals_for > goals_against))::int as won,
      (count(*) filter (where goals_for = goals_against))::int as drawn, (count(*) filter (where goals_for < goals_against))::int as lost,
      coalesce(sum(goals_for), 0)::int as goals_for, coalesce(sum(goals_against), 0)::int as goals_against
      from app.activities where category_id = ${categoryId} and status = 'finished'`;
    const [mine] = await tx<{ ok: boolean }[]>`select ${categoryId}::uuid in (select app.my_teams()) as ok`;
    return { players: [...players], coaches: [...coaches], record: record!, canManage: mine!.ok };
  });

export const canManageTeam = (context: Context, categoryId: string) =>
  withContext(context, async (tx) => (await tx<{ ok: boolean }[]>`select ${categoryId}::uuid in (select app.my_teams()) as ok`)[0]!.ok);

export const saveProfile = (context: Context, input: ProfileInput) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ category_id: string }[]>`select category_id from app.enrollments where id = ${input.enrollmentId}`;
    if (!row) throw new DomainError("not_found");
    await assertTeam(tx, row.category_id);
    await tx`insert into app.player_profiles (tenant_id, enrollment_id, shirt_number, position, second_position, is_available)
      values (${context.tenantId}, ${input.enrollmentId}, ${input.shirtNumber}, ${input.position}, ${input.secondPosition}, ${input.available})
      on conflict (tenant_id, enrollment_id) do update set shirt_number = excluded.shirt_number, position = excluded.position,
        second_position = excluded.second_position, is_available = excluded.is_available`;
    await tx`select app.log_event('player.updated', 'enrollment', ${input.enrollmentId}::uuid)`;
  });

export const setCoach = (context: Context, categoryId: string, userId: string, assigned: boolean) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ sport_id: string }[]>`select sport_id from app.categories where id = ${categoryId}`;
    if (!row) throw new DomainError("not_found");
    await assertSport(tx, "sports.manage", row.sport_id);
    if (assigned) {
      const [option] = await tx`select 1 from app.category_coach_options(${categoryId}) where user_id = ${userId}`;
      if (!option) throw new DomainError("not_found");
      await tx`insert into app.category_coaches (tenant_id, category_id, user_id, created_by) values (${context.tenantId}, ${categoryId}, ${userId}, ${context.userId}) on conflict do nothing`;
    } else {
      await tx`delete from app.category_coaches where category_id = ${categoryId} and user_id = ${userId}`;
    }
    await tx`select app.log_event(${assigned ? "coach.assigned" : "coach.removed"}, 'category', ${categoryId}::uuid, null, ${tx.json({ user_id: userId })})`;
  });

/** Lista de buena fe: lleva documento, así que pide el mismo permiso que exportar el padrón. */
export const exportSquad = (context: Context, categoryId: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.export");
    await assertCan(tx, "people.read");
    const rows = await tx<{ shirt_number: number | null; last_name: string; first_name: string; document_type: string | null; document_number: string | null; birth_date: string | null; position: string | null }[]>`
      select s.shirt_number, p.last_name, p.first_name, p.document_type, p.document_number, p.birth_date, s.position
      from app.team_squad(${categoryId}) s join app.people p on p.id = s.person_id where s.status = 'active' order by p.last_name, p.first_name`;
    await tx`select app.log_event('squad.exported', 'category', ${categoryId}::uuid, null, ${tx.json({ rows: rows.length })})`;
    return rows;
  });

// ───────── Agenda

export type Activity = {
  id: string; category_id: string; category: string; sport: string; kind: "training" | "match"; starts_at: Date; ends_at: Date; date: string; time: string; minutes: number;
  resource_id: string | null; place: string | null; notes: string | null; status: "scheduled" | "cancelled" | "finished"; status_reason: string | null; series_id: string | null;
  opponent: string | null; competition: string | null; is_home: boolean | null; goals_for: number | null; goals_against: number | null;
  version: number; marked: number; called: number; started: boolean; can_manage: boolean; rescheduled: boolean;
};
const activitySelect = (tx: Tx) => tx`
  select a.id, a.category_id, c.name as category, s.name as sport, a.kind, a.starts_at, a.ends_at, app.local_date(a.starts_at) as date,
    to_char(a.starts_at at time zone ${ZONE}, 'HH24:MI') as time, (extract(epoch from a.ends_at - a.starts_at) / 60)::int as minutes,
    a.resource_id, a.place, a.notes, a.status, a.status_reason, a.series_id, a.opponent, a.competition, a.is_home, a.goals_for, a.goals_against, a.version,
    (select count(*)::int from app.attendance x where x.activity_id = a.id) as marked, (select count(*)::int from app.match_players x where x.activity_id = a.id) as called,
    app.local_date(a.starts_at) <= app.today() as started, a.category_id in (select app.my_teams()) as can_manage, a.rescheduled_at is not null as rescheduled
  from app.activities a join app.categories c on c.id = a.category_id join app.sports s on s.id = a.sport_id`;

export type ActivityFilter = { view: "upcoming" | "past" | "pending"; categoryId?: string | null };
/** Pendiente: ya pasó, está a mi cargo y falta la asistencia o el resultado. */
export const listActivities = (context: Context, { view, categoryId = null }: ActivityFilter) =>
  withContext(context, (tx) => tx<Activity[]>`${activitySelect(tx)}
    where a.sport_id in (select app.sports_with('enrollments.read')) and (${categoryId}::uuid is null or a.category_id = ${categoryId}::uuid)
      and ${view === "upcoming" ? tx`a.ends_at >= now()` : view === "past" ? tx`a.ends_at < now()` : tx`a.id in (${pendingIds(tx)})`}
    order by ${view === "upcoming" ? tx`a.starts_at, c.name` : tx`a.starts_at desc, c.name`} limit 200`);

export const pendingIds = (tx: Tx) => tx`select p.id from app.activities p where p.status = 'scheduled' and p.ends_at < now() and p.ends_at > now() - interval '30 days'
  and p.category_id in (select app.my_teams())
  and (p.kind = 'match' or not exists (select 1 from app.attendance x where x.activity_id = p.id)
    and exists (select 1 from app.enrollments e where e.category_id = p.category_id and e.status = 'active' and e.starts_on <= app.local_date(p.starts_at)))`;

export type Participant = {
  person_id: string; first_name: string; last_name: string; shirt_number: number | null; position: string | null; enrolled: boolean; can_play: boolean; document_ok: boolean;
  attendance: AttendanceStatus | null; role: MatchRole | null; minutes: number | null; goals: number | null; yellow_cards: number | null; red_cards: number | null;
};
export const getActivity = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [activity] = await tx<Activity[]>`${activitySelect(tx)} where a.id = ${id} and a.sport_id in (select app.sports_with('enrollments.read'))`;
    if (!activity) throw new DomainError("not_found");
    const people = await tx<Participant[]>`select * from app.activity_people(${id})`;
    return { ...activity, people: [...people] };
  });

async function insertActivity(tx: Tx, context: Context, categoryId: string, kind: "training" | "match", input: { id: string; date: string; time: string; minutes: number; resourceId: string | null; place: string | null; notes: string | null },
  extra: { seriesId?: string; opponent?: string; competition?: string | null; isHome?: boolean } = {}) {
  const starts = at(tx, input.date, input.time);
  return tx`insert into app.activities (id, tenant_id, category_id, sport_id, kind, starts_at, ends_at, resource_id, place, notes, series_id, opponent, competition, is_home, created_by)
    select ${input.id}, ${context.tenantId}, c.id, c.sport_id, ${kind}, ${starts}, ${starts} + make_interval(mins => ${input.minutes}), ${input.resourceId}, ${input.place}, ${input.notes},
      ${extra.seriesId ?? null}, ${extra.opponent ?? null}, ${extra.competition ?? null}, ${extra.isHome ?? null}, ${context.userId}
    from app.categories c where c.id = ${categoryId}`;
}

/** Uno, o uno por cada día elegido hasta la fecha indicada. Los horarios ya ocupados se saltean y se informan. */
export const createTrainings = (context: Context, categoryId: string, input: TrainingInput) =>
  withContext(context, async (tx) => {
    await assertTeam(tx, categoryId);
    const [done] = await tx`select 1 from app.activities where id = ${input.id} or series_id = ${input.id}`;
    if (done) return { created: 0, skipped: 0, taken: [] as string[] };
    if (!input.until) {
      await insertActivity(tx, context, categoryId, "training", input);
      await tx`select app.log_event('activity.created', 'activity', ${input.id}::uuid)`;
      return { created: 1, skipped: 0, taken: [] as string[] };
    }
    // Serializa altas simultáneas de la misma categoría: la segunda ve los horarios de la primera.
    await tx`select pg_advisory_xact_lock(hashtextextended(${categoryId}, 6))`;
    const dates = seriesDates(input.date, input.until, input.days);
    const busy = new Set((await tx<{ date: string }[]>`select d as date from unnest(${dates}::date[]) d where exists (select 1 from app.activities a
      where a.category_id = ${categoryId} and a.status <> 'cancelled' and a.starts_at = (d + ${input.time}::time) at time zone ${ZONE})`).map((r) => r.date));
    const free = dates.filter((d) => !busy.has(d));
    if (free.length === 0) throw new DomainError("activity_exists");
    // Si el espacio está ocupado un día, se saltea sólo ese día.
    const taken: string[] = [];
    for (const date of free) {
      try {
        await tx.savepoint((sp) => insertActivity(sp as Tx, context, categoryId, "training", { ...input, id: crypto.randomUUID(), date }, { seriesId: input.id }));
      } catch (error) {
        if (toDomainError(error)?.code !== "slot_taken") throw error;
        taken.push(date);
      }
    }
    if (taken.length === free.length) throw new DomainError("slot_taken");
    await tx`select app.log_event('activity.series_created', 'category', ${categoryId}::uuid, null, ${tx.json({ count: free.length - taken.length, from: free[0]!, to: free.at(-1)! })})`;
    return { created: free.length - taken.length, skipped: busy.size, taken };
  });

export const createMatch = (context: Context, categoryId: string, input: MatchInput) =>
  withContext(context, async (tx) => {
    await assertTeam(tx, categoryId);
    const [done] = await tx`select 1 from app.activities where id = ${input.id}`;
    if (done) return;
    await insertActivity(tx, context, categoryId, "match", input, { opponent: input.opponent, competition: input.competition, isHome: input.side === "home" });
    await tx`select app.log_event('activity.created', 'activity', ${input.id}::uuid)`;
  });

async function lockActivity(tx: Tx, id: string) {
  const [row] = await tx<{ category_id: string; kind: "training" | "match"; status: string; version: number; series_id: string | null; starts_at: Date; goals_for: number | null; goals_against: number | null }[]>`
    select category_id, kind, status, version, series_id, starts_at, goals_for, goals_against from app.activities where id = ${id}`;
  if (!row) throw new DomainError("not_found");
  await assertTeam(tx, row.category_id);
  const [locked] = await tx<(typeof row)[]>`select category_id, kind, status, version, series_id, starts_at, goals_for, goals_against from app.activities where id = ${id} for update`;
  return locked!;
}

export const updateActivity = (context: Context, input: ActivityEdit) =>
  withContext(context, async (tx) => {
    const row = await lockActivity(tx, input.id);
    if (row.kind === "match" && (!input.opponent || input.opponent.length < 2)) throw new DomainError("invalid_input", { fields: { opponent: "Ingresá el rival." } });
    const match = row.kind === "match";
    const starts = at(tx, input.date, input.time);
    await tx`update app.activities set starts_at = ${starts}, ends_at = ${starts} + make_interval(mins => ${input.minutes}), resource_id = ${input.resourceId}, place = ${input.place}, notes = ${input.notes},
      opponent = ${match ? input.opponent : null}, competition = ${match ? input.competition : null}, is_home = ${match ? input.side !== "away" : null} where id = ${input.id}`;
    await tx`select app.log_event('activity.updated', 'activity', ${input.id}::uuid, null, ${tx.json({ date: input.date, time: input.time, place: input.place })})`;
  });

/** Suspende una actividad, o también las que siguen de la misma serie si nadie registró asistencia. */
export const cancelActivity = (context: Context, id: string, reason: string, following: boolean) =>
  withContext(context, async (tx) => {
    const row = await lockActivity(tx, id);
    const result = await tx`update app.activities a set status = 'cancelled', status_reason = ${reason} where a.status = 'scheduled'
      and (a.id = ${id} or ${following} and a.series_id = ${row.series_id} and a.starts_at > ${row.starts_at}
        and not exists (select 1 from app.attendance x where x.activity_id = a.id))`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event('activity.cancelled', 'activity', ${id}::uuid, ${reason}, ${tx.json({ count: result.count })})`;
    return result.count;
  });

// ───────── Asistencia

/** Sólo llega lo marcado: dos personas pueden pasar lista a la vez sin borrarse. */
export const saveAttendance = (context: Context, id: string, marks: { personId: string; status: AttendanceStatus }[]) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ category_id: string }[]>`select category_id from app.activities where id = ${id}`;
    if (!row) throw new DomainError("not_found");
    await assertTeam(tx, row.category_id);
    if (marks.length === 0) throw new DomainError("invalid_input", { message: "Marcá al menos a una persona." });
    // Siempre en el mismo orden, para que dos guardados cruzados no se traben.
    const sorted = marks.toSorted((a, b) => a.personId.localeCompare(b.personId));
    const changed = await tx<{ person_id: string }[]>`insert into app.attendance as a (tenant_id, activity_id, person_id, status)
      select ${context.tenantId}, ${id}, p, s from unnest(${sorted.map((m) => m.personId)}::uuid[], ${sorted.map((m) => m.status)}::text[]) v(p, s)
      on conflict (tenant_id, activity_id, person_id) do update set status = excluded.status where a.status <> excluded.status returning person_id`;
    if (changed.length > 0) await tx`select app.log_event('attendance.saved', 'activity', ${id}::uuid, null, ${tx.json({ changed: changed.length })})`;
    return changed.length;
  });

// ───────── Partido

export type CallUpWarning = { names: string[] };
/** Guarda la convocatoria completa. Avisa si a alguien le falta el documento que pide la categoría; no decide por el club. */
export const saveCallUp = (context: Context, id: string, version: number, players: { personId: string; role: MatchRole }[], confirmed = false) =>
  withContext(context, async (tx): Promise<{ called: number } | { warning: CallUpWarning }> => {
    const row = await lockActivity(tx, id);
    if (row.kind !== "match" || row.status !== "scheduled") throw new DomainError("invalid_transition");
    if (row.version !== version) throw new DomainError("stale");
    const ids = players.map((p) => p.personId);
    if (!confirmed) {
      const missing = await tx<{ name: string }[]>`select last_name || ', ' || first_name as name from app.activity_people(${id}) where person_id = any(${ids}::uuid[]) and not document_ok`;
      if (missing.length > 0) return { warning: { names: missing.map((m) => m.name) } };
    }
    await tx`delete from app.match_players where activity_id = ${id} and person_id <> all(${ids}::uuid[])`;
    if (ids.length > 0) {
      await tx`insert into app.match_players (tenant_id, activity_id, person_id, role, created_by)
        select ${context.tenantId}, ${id}, p, r, ${context.userId} from unnest(${ids}::uuid[], ${players.map((p) => p.role)}::text[]) v(p, r)
        where not exists (select 1 from app.match_players m where m.activity_id = ${id} and m.person_id = p)`;
      await tx`update app.match_players m set role = v.r from unnest(${ids}::uuid[], ${players.map((p) => p.role)}::text[]) v(p, r) where m.activity_id = ${id} and m.person_id = v.p and m.role <> v.r`;
    }
    await tx`update app.activities set version = version + 1 where id = ${id}`;
    await tx`select app.log_event('match.squad_saved', 'activity', ${id}::uuid, null, ${tx.json({ called: ids.length })})`;
    return { called: ids.length };
  });

/** Resultado interno del club. Se puede corregir: queda registrado el anterior. */
export const saveResult = (context: Context, input: ResultInput, stats: ({ personId: string } & PlayerStats)[]) =>
  withContext(context, async (tx) => {
    const row = await lockActivity(tx, input.id);
    if (row.kind !== "match" || row.status === "cancelled") throw new DomainError("invalid_transition");
    if (row.version !== input.version) throw new DomainError("stale");
    if (stats.reduce((sum, s) => sum + s.goals, 0) > input.goalsFor) {
      throw new DomainError("invalid_input", { fields: { goalsFor: "Los tantos cargados por jugador superan el resultado." } });
    }
    for (const s of stats) {
      const result = await tx`update app.match_players set minutes = ${s.minutes}, goals = ${s.goals}, yellow_cards = ${s.yellow}, red_cards = ${s.red}
        where activity_id = ${input.id} and person_id = ${s.personId}`;
      if (result.count === 0) throw new DomainError("stale");
    }
    await tx`update app.activities set status = 'finished', goals_for = ${input.goalsFor}, goals_against = ${input.goalsAgainst}, version = version + 1 where id = ${input.id}`;
    const before = row.goals_for === null ? null : `${row.goals_for}-${row.goals_against}`;
    await tx`select app.log_event(${before === null ? "match.result_saved" : "match.result_corrected"}, 'activity', ${input.id}::uuid, null,
      ${tx.json({ before, after: `${input.goalsFor}-${input.goalsAgainst}` })})`;
  });

// ───────── Portal

export type FamilyActivity = Pick<Activity, "id" | "category" | "sport" | "kind" | "date" | "time" | "place" | "status" | "status_reason" | "opponent" | "competition" | "is_home" | "goals_for" | "goals_against" | "rescheduled"> & {
  person_id: string; person: string; role: MatchRole | null; attendance: AttendanceStatus | null; is_past: boolean;
};
/** Agenda de una persona a cargo o de todas: próximos 30 días y últimos 14. */
export const listFamilyAgenda = (context: Context, personId: string | null = null) =>
  withContext(context, (tx) => tx<FamilyActivity[]>`
    select a.id, c.name as category, s.name as sport, a.kind, app.local_date(a.starts_at) as date, to_char(a.starts_at at time zone ${ZONE}, 'HH24:MI') as time,
      a.place, a.status, a.status_reason, a.opponent, a.competition, a.is_home, a.goals_for, a.goals_against, a.rescheduled_at is not null as rescheduled,
      p.id as person_id, p.first_name as person, m.role, t.status as attendance, a.ends_at < now() as is_past
    from app.activities a join app.enrollments e on e.category_id = a.category_id and e.status in ('active', 'suspended') and e.starts_on <= app.local_date(a.starts_at)
    join app.people p on p.id = e.person_id join app.categories c on c.id = a.category_id join app.sports s on s.id = a.sport_id
    left join app.match_players m on m.activity_id = a.id and m.person_id = p.id left join app.attendance t on t.activity_id = a.id and t.person_id = p.id
    where p.id in (select app.accessible_person_ids()) and (${personId}::uuid is null or p.id = ${personId}::uuid)
      and a.starts_at between now() - interval '14 days' and now() + interval '30 days'
    order by a.starts_at, p.first_name`);

export type AttendanceSummary = { category: string; sport: string; present: number; absent: number; justified: number };
export const getAttendanceSummary = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<AttendanceSummary[]>`
    select c.name as category, s.name as sport, (count(*) filter (where t.status = 'present'))::int as present,
      (count(*) filter (where t.status = 'absent'))::int as absent, (count(*) filter (where t.status = 'justified'))::int as justified
    from app.attendance t join app.activities a on a.id = t.activity_id join app.categories c on c.id = a.category_id join app.sports s on s.id = a.sport_id
    where t.person_id = ${personId} and a.status <> 'cancelled' group by c.id, c.name, s.name order by s.name, c.name`);
