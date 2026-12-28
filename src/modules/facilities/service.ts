import "server-only";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError, toDomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import { type BlockInput, type BlockKind, type MoveInput, type ReservationInput, type ReservationStatus, type ResourceInput, type ResourceKind, weeklyDates } from "./schema";
import { type Busy, freeStarts, instant, nearest, overlaps, weekday } from "./slots";

const ZONE = "America/Argentina/Buenos_Aires";
const at = (tx: Tx, date: string, time: string) => tx`((${date}::date + ${time}::time) at time zone ${ZONE})`;

// ───────── Espacios

export type Hours = { weekday: number; opens: string; closes: string };
export type Resource = {
  id: string; branch_id: string; branch: string; name: string; kind: ResourceKind; capacity: number | null; is_active: boolean; is_rentable: boolean; in_portal: boolean; members_only: boolean;
  slot_minutes: number; max_slots: number; member_price_minor: bigint; guest_price_minor: bigint; deposit_percent: number; hold_hours: number; cancel_hours: number; late_fee_percent: number;
  days_ahead: number; max_open: number; hours: Hours[];
};
const loadResources = (tx: Tx) => tx<Resource[]>`
  select r.*, b.name as branch, coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', to_char(h.opens, 'HH24:MI'),
      'closes', case when h.closes = '24:00' then '24:00' else to_char(h.closes, 'HH24:MI') end)) from app.resource_hours h where h.resource_id = r.id), '[]') as hours
  from app.resources r join app.branches b on b.id = r.branch_id order by r.is_active desc, b.name, r.name`;

export const listResources = (context: Context) => withContext(context, loadResources);

export const getResource = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "facilities.manage");
    const resource = (await loadResources(tx)).find((r) => r.id === id);
    if (!resource) throw new DomainError("not_found");
    const blocks = await tx<{ id: string; kind: BlockKind; title: string; starts_at: Date; ends_at: Date }[]>`
      select id, kind, title, starts_at, ends_at from app.resource_blocks where resource_id = ${id} and is_active and ends_at > now() order by starts_at limit 100`;
    return { ...resource, blocks: [...blocks] };
  });

export const saveResource = (context: Context, v: ResourceInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "facilities.manage");
    const values = { branch_id: v.branchId, name: v.name, kind: v.kind, capacity: v.capacity, is_rentable: v.rentable, in_portal: v.inPortal, members_only: v.membersOnly, slot_minutes: v.slotMinutes,
      max_slots: v.maxSlots, member_price_minor: v.memberPrice, guest_price_minor: v.guestPrice, deposit_percent: v.depositPercent, hold_hours: v.holdHours, cancel_hours: v.cancelHours,
      late_fee_percent: v.lateFeePercent, days_ahead: v.daysAhead, max_open: v.maxOpen };
    const updated = await tx`update app.resources set ${tx(values)} where id = ${v.id}`;
    if (updated.count === 0) await tx`insert into app.resources ${tx({ ...values, id: v.id, tenant_id: context.tenantId! })}`;
    await tx`delete from app.resource_hours where resource_id = ${v.id}`;
    for (const h of v.hours) await tx`insert into app.resource_hours (tenant_id, resource_id, weekday, opens, closes) values (${context.tenantId}, ${v.id}, ${h.weekday}, ${h.opens}, ${h.closes})`;
    await tx`select app.log_event(${updated.count === 0 ? "resource.created" : "resource.updated"}, 'resource', ${v.id}::uuid, null,
      ${tx.json({ member_price_minor: String(v.memberPrice), guest_price_minor: String(v.guestPrice), deposit_percent: v.depositPercent })})`;
  });

/** Lo ya reservado se respeta: sólo deja de ofrecerse. */
export const setResourceActive = (context: Context, id: string, active: boolean) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "facilities.manage");
    const result = await tx`update app.resources set is_active = ${active} where id = ${id}`;
    if (result.count === 0) throw new DomainError("not_found");
    await tx`select app.log_event('resource.updated', 'resource', ${id}::uuid, null, ${tx.json({ is_active: active })})`;
  });

export const createBlock = (context: Context, input: BlockInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "facilities.manage");
    const [done] = await tx`select 1 from app.resource_blocks where id = ${input.id}`;
    if (done) return;
    await tx`insert into app.resource_blocks (id, tenant_id, resource_id, kind, title, starts_at, ends_at, created_by)
      values (${input.id}, ${context.tenantId}, ${input.resourceId}, ${input.kind}, ${input.title}, ${at(tx, input.date, input.time)}, ${at(tx, input.endDate, input.endTime)}, ${context.userId})`;
    await tx`select app.log_event('resource.blocked', 'resource', ${input.resourceId}::uuid, ${input.title})`;
  });

export const removeBlock = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "facilities.manage");
    const [row] = await tx<{ resource_id: string }[]>`update app.resource_blocks set is_active = false where id = ${id} and is_active returning resource_id`;
    if (!row) throw new DomainError("not_found");
    await tx`select app.log_event('resource.unblocked', 'resource', ${row.resource_id}::uuid)`;
  });

// ───────── Calendario y disponibilidad

export type CalendarItem = {
  source_id: string; kind: "training" | "match" | "reservation" | BlockKind; resource_id: string | null; starts_at: Date; ends_at: Date; date: string; end_date: string; time: string; end_time: string;
  title: string; detail: string; status: string; sport_id: string | null;
};
export const getCalendar = (context: Context, from: string, to: string, filter: { resourceId?: string | null; branchId?: string | null; sportId?: string | null } = {}) =>
  withContext(context, async (tx) => {
    await tx`select app.sweep_reservations()`;
    return tx<CalendarItem[]>`
      select c.source_id, c.kind, c.resource_id, c.starts_at, c.ends_at, app.local_date(c.starts_at) as date, app.local_date(c.ends_at - interval '1 second') as end_date,
        to_char(c.starts_at at time zone ${ZONE}, 'HH24:MI') as time, to_char(c.ends_at at time zone ${ZONE}, 'HH24:MI') as end_time, c.title, c.detail, c.status, c.sport_id
      from app.calendar(${from}, ${to}) c left join app.resources r on r.id = c.resource_id
      where (${filter.resourceId ?? null}::uuid is null or c.resource_id = ${filter.resourceId ?? null}::uuid)
        and (${filter.branchId ?? null}::uuid is null or r.branch_id = ${filter.branchId ?? null}::uuid)
        and (${filter.sportId ?? null}::uuid is null or c.sport_id = ${filter.sportId ?? null}::uuid)
      order by c.starts_at, c.title`;
  });

const loadDay = async (tx: Tx, date: string) => ({ resources: [...(await loadResources(tx))], busy: [...(await tx<Busy[]>`select * from app.busy_slots(${date}, ${date})`)] });

/** Horarios libres de los espacios que se ofrecen en el portal, para un turno. */
export const getAvailability = (context: Context, date: string, now = new Date()) =>
  withContext(context, async (tx) => {
    const { resources, busy } = await loadDay(tx, date);
    return resources.filter((r) => r.is_active && r.in_portal).map((r) => {
      const open = r.hours.find((h) => h.weekday === weekday(date));
      return { ...r, free: open ? freeStarts({ date, opens: open.opens, closes: open.closes, step: r.slot_minutes, minutes: r.slot_minutes, busy: busy.filter((b) => b.resource_id === r.id), now }) : [] };
    });
  });
export type Availability = Awaited<ReturnType<typeof getAvailability>>[number];

type Wanted = { resourceId: string | null; date: string; time: string; minutes: number };
/** Si el espacio está ocupado, el error dice qué hay libre cerca: otra hora ahí mismo u otro espacio a esa hora. */
export async function withAlternatives<T>(context: Context, wanted: Wanted | (() => Promise<Wanted>), run: () => Promise<T>, onlyPortal = false): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const domain = toDomainError(error);
    if (domain?.code !== "slot_taken") throw error;
    const w = typeof wanted === "function" ? await wanted() : wanted;
    const { resources, busy } = await withContext(context, (tx) => loadDay(tx, w.date));
    const offered = resources.filter((r) => r.is_active && (!onlyPortal || r.in_portal));
    const chosen = resources.find((r) => r.id === w.resourceId);
    if (!chosen) throw error;
    const now = new Date();
    const rental = chosen.hours.find((h) => h.weekday === weekday(w.date));
    const times = nearest(freeStarts({ date: w.date, opens: rental?.opens ?? "08:00", closes: rental?.closes ?? "23:00", step: rental ? chosen.slot_minutes : 30, minutes: w.minutes,
      busy: busy.filter((b) => b.resource_id === chosen.id), now }), w.time, 3);
    const start = instant(w.date, w.time);
    const end = new Date(start.getTime() + w.minutes * 60_000);
    const others = offered.filter((r) => r.id !== chosen.id && r.kind === chosen.kind && !overlaps(busy.filter((b) => b.resource_id === r.id), start, end)
      && (!onlyPortal || r.hours.some((h) => h.weekday === weekday(w.date) && h.opens <= w.time && instant(w.date, h.closes) >= end)))
      .toSorted((a, b) => Number(b.branch_id === chosen.branch_id) - Number(a.branch_id === chosen.branch_id)).slice(0, 3);
    const message = [`${chosen.name} ya está ocupado en ese horario.`, times.length > 0 ? `Ese día tiene libre a las ${times.join(", ")}.` : "Ese día no le queda lugar para esa duración.",
      others.length > 0 && `A esa hora está libre: ${others.map((r) => r.name).join(", ")}.`].filter(Boolean).join(" ");
    throw new DomainError("slot_taken", { message, fields: { time: "Ocupado." } });
  }
}

// ───────── Reservas

export type Quote = { ends_at: Date; is_member: boolean; price_minor: bigint; deposit_minor: bigint; late_fee_minor: bigint; cancel_until: Date; expires_at: Date | null; resource: string; minutes: number };
type Request = Pick<ReservationInput, "resourceId" | "personId" | "date" | "time" | "slots">;
export const quoteReservation = (context: Context, v: Request) =>
  withContext(context, async (tx) => {
    const [quote] = await tx<Quote[]>`select q.*, r.name as resource, r.slot_minutes * ${v.slots}::int as minutes
    from app.quote_reservation(${v.resourceId}, ${v.personId}, ${at(tx, v.date, v.time)}, ${v.slots}) q join app.resources r on r.id = ${v.resourceId}`;
    if (!quote) throw new DomainError("not_found");
    return quote;
  });

type Booked = { status: ReservationStatus; created: number; taken: string[] };
/** Una, o una por semana hasta la fecha indicada: las semanas ocupadas se saltean y se informan. */
export const createReservation = (context: Context, v: ReservationInput, price: bigint) =>
  withContext(context, async (tx): Promise<Booked> => {
    const book = (sp: Tx, id: string, date: string, series: string | null) =>
      sp<{ status: ReservationStatus }[]>`select app.book(${id}, ${v.resourceId}, ${v.personId}, ${at(sp, date, v.time)}, ${v.slots}, ${price}, ${v.notes}, ${series}) as status`;
    if (!v.until) return { status: (await book(tx, v.id, v.date, null))[0]!.status, created: 1, taken: [] };
    await assertCan(tx, "reservations.manage");
    const [done] = await tx<{ n: number }[]>`select count(*)::int as n from app.reservations where series_id = ${v.id}`;
    if (done!.n > 0) return { status: "confirmed", created: done!.n, taken: [] };
    const taken: string[] = [];
    const dates = weeklyDates(v.date, v.until);
    let status: ReservationStatus = "confirmed";
    for (const [i, date] of dates.entries()) {
      try {
        // La primera lleva el identificador del envío: repetirlo no duplica la serie.
        status = (await tx.savepoint((sp) => book(sp as Tx, i === 0 ? v.id : crypto.randomUUID(), date, v.id)))[0]!.status;
      } catch (error) {
        if (toDomainError(error)?.code !== "slot_taken") throw error;
        taken.push(date);
      }
    }
    if (taken.length === dates.length) throw new DomainError("slot_taken");
    return { status, created: dates.length - taken.length, taken };
  });

export type Reservation = {
  id: string; resource_id: string; resource: string; person_id: string; person: string; date: string; time: string; end_time: string; status: ReservationStatus; starts_at: Date;
  price_minor: bigint; deposit_minor: bigint; late_fee_minor: bigint; paid_minor: bigint | null; cancel_until: Date; expires_at: Date | null; series_id: string | null; notes: string | null; status_reason: string | null;
  from_portal: boolean; created_at: Date; is_late: boolean; is_over: boolean; has_started: boolean;
};
const reservationSelect = (tx: Tx) => tx`
  select r.id, r.resource_id, s.name as resource, r.person_id, p.last_name || ', ' || p.first_name as person, app.local_date(r.starts_at) as date, to_char(r.starts_at at time zone ${ZONE}, 'HH24:MI') as time,
    to_char(r.ends_at at time zone ${ZONE}, 'HH24:MI') as end_time, case when r.status = 'confirmed' and r.ends_at <= now() then 'completed' else r.status end as status, r.starts_at,
    r.price_minor, r.deposit_minor, r.late_fee_minor, b.paid_minor, r.cancel_until, r.expires_at, r.series_id, r.notes, r.status_reason, r.from_portal, r.created_at,
    now() > r.cancel_until as is_late, r.ends_at <= now() as is_over, r.starts_at <= now() as has_started
  from app.reservations r join app.resources s on s.id = r.resource_id join app.people p on p.id = r.person_id left join app.charge_balances b on b.id = r.charge_id`;

export const reservationViews = { upcoming: "Próximas", pending: "Esperando la seña", past: "Anteriores y canceladas" } as const;
export type ReservationView = keyof typeof reservationViews;
export const listReservations = (context: Context, view: ReservationView) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "reservations.read");
    await tx`select app.sweep_reservations()`;
    return tx<Reservation[]>`${reservationSelect(tx)} where ${view === "pending" ? tx`r.status = 'pending'`
      : view === "upcoming" ? tx`r.status in ('pending', 'confirmed') and r.ends_at > now()` : tx`(r.status not in ('pending', 'confirmed') or r.ends_at <= now())`}
      order by ${view === "past" ? tx`r.starts_at desc` : tx`r.starts_at`}, r.id limit 200`;
  });

export const getReservation = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "reservations.read");
    await tx`select app.sweep_reservations()`;
    const [row] = await tx<Reservation[]>`${reservationSelect(tx)} where r.id = ${id}`;
    if (!row) throw new DomainError("not_found");
    return row;
  });

export const cancelReservation = (context: Context, id: string, reason: string | null, waive = false) =>
  withContext(context, async (tx) => (await tx<{ fee: bigint }[]>`select app.cancel_reservation(${id}, ${reason}, ${waive}) as fee`)[0]!.fee);
export const confirmReservation = (context: Context, id: string, reason: string) => withContext(context, (tx) => tx`select app.confirm_reservation(${id}, ${reason})`);
export const markNoShow = (context: Context, id: string) => withContext(context, (tx) => tx`select app.mark_no_show(${id})`);
export const moveReservation = (context: Context, v: MoveInput) => withContext(context, (tx) => tx`select app.move_reservation(${v.id}, ${v.resourceId}, ${at(tx, v.date, v.time)})`);

// ───────── Portal

/** Persona propia de la cuenta: a su nombre se reserva y se cobra. */
export const getOwnPerson = (context: Context) =>
  withContext(context, async (tx) => (await tx<{ id: string; is_member: boolean }[]>`select l.person_id as id, exists (select 1 from app.memberships m where m.person_id = l.person_id and m.status = 'active') as is_member
    from app.person_user_links l where l.user_id = ${context.userId} and l.revoked_at is null order by l.person_id limit 1`)[0] ?? null);

export const listMyReservations = (context: Context) =>
  withContext(context, async (tx) => {
    await tx`select app.sweep_reservations()`;
    return tx<Reservation[]>`${reservationSelect(tx)} where r.person_id in (select l.person_id from app.person_user_links l where l.user_id = ${context.userId} and l.revoked_at is null)
      order by r.ends_at > now() and r.status in ('pending', 'confirmed') desc, abs(extract(epoch from r.starts_at - now())) limit 50`;
  });
