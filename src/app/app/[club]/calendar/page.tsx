import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Badge, buttonClass, Empty, PageHeader, Select } from "@/components/ui";
import { formatDay, today } from "@/lib/format";
import { addMonths, formatPeriod, periodOf } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { type CalendarItem, getCalendar, listResources, type Resource } from "@/modules/facilities/service";
import { addDays, weekday, weekStart } from "@/modules/facilities/slots";
import { listSports } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Calendario" };

const views = { day: "Día", week: "Semana", month: "Mes" } as const;
type View = keyof typeof views;
const valid = (v: unknown, schema: z.ZodType<string>) => (schema.safeParse(v).success ? (v as string) : "");

export default async function CalendarPage({ params, searchParams }: PageProps<"/app/[club]/calendar">) {
  const { club, context, can, canSomewhere } = await requireStaff((await params).club);
  if (!can("reservations.read") && !canSomewhere("enrollments.read")) notFound();
  const q = await searchParams;
  const view: View = q.view === "day" || q.view === "month" ? q.view : "week";
  const date = valid(q.date, z.iso.date()) || today();
  const filter = { resourceId: valid(q.space, z.uuid()), branchId: valid(q.branch, z.uuid()), sportId: valid(q.sport, z.uuid()) };
  const first = view === "day" ? date : weekStart(view === "week" ? date : periodOf(date));
  const last = view === "day" ? date : view === "week" ? addDays(first, 6) : addDays(weekStart(addDays(addMonths(periodOf(date), 1), -1)), 6);
  const [items, resources, sports] = await Promise.all([
    getCalendar(context, first, last, { resourceId: filter.resourceId || null, branchId: filter.branchId || null, sportId: filter.sportId || null }), listResources(context), listSports(context)]);
  const base = `/app/${club.slug}`;
  const link = (change: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ view, date, space: filter.resourceId, branch: filter.branchId, sport: filter.sportId, ...change }).filter(([, v]) => v));
    return `${base}/calendar?${p}`;
  };
  const step = (n: number) => link({ date: view === "month" ? addMonths(periodOf(date), n) : addDays(date, n * (view === "day" ? 1 : 7)) });
  const days = Array.from({ length: Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1 }, (_, i) => addDays(first, i));
  const on = (d: string) => items.filter((i) => i.date <= d && i.end_date >= d);
  const title = view === "day" ? formatDay(date) : view === "week" ? `${formatDay(first)} al ${formatDay(last)}` : formatPeriod(periodOf(date));
  const branches = [...new Map(resources.map((r) => [r.branch_id, r.branch]))].map(([value, label]) => ({ value, label }));
  const names = new Map(resources.map((r) => [r.id, r.name]));
  const canRead = can("reservations.read");
  const shared = { base, names, canRead };
  return (
    <>
      <PageHeader title="Calendario">{can("reservations.manage") && <Link href={`${base}/reservations/new?date=${date}`} className={buttonClass()}>Reservar</Link>}</PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Vista" className="flex gap-2">
          {(Object.keys(views) as View[]).map((v) => <Link key={v} href={link({ view: v })} aria-current={v === view ? "page" : undefined} className={buttonClass(v === view ? "primary" : "secondary")}>{views[v]}</Link>)}
        </nav>
        <nav aria-label="Moverse en el tiempo" className="flex gap-2">
          <Link href={step(-1)} className={buttonClass("secondary")}>Anterior</Link>
          <Link href={link({ date: today() })} className={buttonClass("secondary")}>Hoy</Link>
          <Link href={step(1)} className={buttonClass("secondary")}>Siguiente</Link>
        </nav>
      </div>
      <details className="mb-6" open={Object.values(filter).some(Boolean)}>
      <summary className={buttonClass("ghost", "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>Filtrar por espacio, sede o disciplina</summary>
      <form className="mt-2 grid items-end gap-3 sm:grid-cols-4">
        <input type="hidden" name="view" value={view} /><input type="hidden" name="date" value={date} />
        <Select label="Espacio" name="space" defaultValue={filter.resourceId} placeholder="Todos" options={resources.map((r) => ({ value: r.id, label: r.name }))} />
        <Select label="Sede" name="branch" defaultValue={filter.branchId} placeholder="Todas" options={branches} />
        <Select label="Disciplina" name="sport" defaultValue={filter.sportId} placeholder="Todas" options={sports.map((s) => ({ value: s.id, label: s.name }))} />
        <button className={buttonClass("secondary")}>Filtrar</button>
      </form>
      </details>
      <h2 className="mb-3 text-xl first-letter:uppercase">{title}</h2>
      {view === "month" ? <Month days={days} month={periodOf(date)} on={on} link={link} /> : view === "day"
        ? <Day day={date} items={items} resources={resources.filter((r) => (r.is_active || items.some((i) => i.resource_id === r.id)) && (!filter.resourceId || r.id === filter.resourceId) && (!filter.branchId || r.branch_id === filter.branchId))} {...shared} />
        : (
          <ol className="grid gap-4 lg:grid-cols-7 lg:gap-2">
            {days.map((d) => (
              <li key={d} className={clsx("min-w-0 border-t-2 pt-2", d === today() ? "border-brand" : "border-line")}>
                <h3 className="text-base"><Link href={link({ view: "day", date: d })} className="inline-flex min-h-8 items-center text-brand-text underline underline-offset-4">{formatDay(d)}</Link>{d === today() && <span className="ml-2 text-sm text-muted">hoy</span>}</h3>
                {on(d).length === 0 ? <p className="text-sm text-muted">Nada programado</p> : <ul className="grid gap-2">{on(d).map((i) => <Item key={i.source_id} item={i} day={d} {...shared} />)}</ul>}
              </li>
            ))}
          </ol>
        )}
    </>
  );
}

type Shared = { base: string; names: Map<string, string>; canRead: boolean };
const tones = { training: "border-brand", match: "border-brand-2", reservation: "border-ok", maintenance: "border-danger", event: "border-warn", internal: "border-field" } as const;

/** El color acompaña: el tipo siempre está escrito. */
function Item({ item: i, day, base, names, canRead, hideSpace }: Shared & { item: CalendarItem; day: string; hideSpace?: boolean }) {
  const href = i.kind === "reservation" ? (canRead ? `${base}/reservations/${i.source_id}` : null) : i.kind === "training" || i.kind === "match" ? `${base}/activities/${i.source_id}` : null;
  const from = i.date < day ? "00:00" : i.time;
  const to = i.end_date > day ? "24:00" : i.end_time;
  return (
    <li className={clsx("min-w-0 border-l-4 bg-surface px-2 py-1.5 text-sm", tones[i.kind])}>
      <p className="font-semibold tabular-nums">{from} a {to === "00:00" ? "24:00" : to}</p>
      <p className="break-words">{href ? <Link href={href} className="inline-flex min-h-6 items-center text-brand-text underline underline-offset-4">{i.title}</Link> : i.title}</p>
      <p className="break-words text-muted">{[i.detail, !hideSpace && i.resource_id && names.get(i.resource_id)].filter(Boolean).join(". ")}</p>
      {i.status === "pending" && <Badge tone="warn">Espera la seña</Badge>}
      {i.status === "no_show" && <Badge tone="danger">No se presentó</Badge>}
    </li>
  );
}

function Day({ day, items, resources, ...shared }: Shared & { day: string; items: CalendarItem[]; resources: Resource[] }) {
  const groups = [...resources.map((r) => ({ id: r.id as string | null, name: r.name, detail: r.branch })), { id: null, name: "Fuera del club o sin espacio", detail: "" }]
    .map((g) => ({ ...g, items: items.filter((i) => i.resource_id === g.id) })).filter((g) => g.id || g.items.length > 0);
  if (groups.length === 0) return <Empty title="No hay espacios ni actividades para mostrar." />;
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {groups.map((g) => (
        <section key={g.id ?? "none"} className="border-t-2 border-ink pt-2">
          <h3 className="text-lg">{g.name}</h3>
          <p className="mb-2 text-sm text-muted">{g.detail}</p>
          {g.items.length === 0 ? <p className="text-sm text-muted">Libre todo el día</p> : <ul className="grid gap-2">{g.items.map((i) => <Item key={i.source_id} item={i} day={day} hideSpace {...shared} />)}</ul>}
        </section>
      ))}
    </div>
  );
}

function Month({ days, month, on, link }: { days: string[]; month: string; on: (d: string) => CalendarItem[]; link: (change: Record<string, string>) => string }) {
  return (
    <ol className="grid grid-cols-7 border-l border-t border-line">
      {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => <li key={i} aria-hidden className="border-b border-r border-line py-1 text-center text-sm font-semibold">{d}</li>)}
      {days.map((d) => {
        const n = on(d).length;
        return (
          <li key={d} className={clsx("border-b border-r border-line", d.slice(0, 7) === month.slice(0, 7) ? "bg-surface" : "text-muted", weekday(d) === 0 && "font-semibold")}>
            <Link href={link({ view: "day", date: d })} aria-label={`${formatDay(d)}: ${n === 0 ? "nada programado" : n === 1 ? "1 actividad" : `${n} actividades`}`}
              className={clsx("flex min-h-14 flex-col items-center justify-start gap-1 py-1 hover:bg-ground sm:min-h-20", d === today() && "outline-2 -outline-offset-2 outline-brand")}>
              <span className="tabular-nums">{Number(d.slice(8))}</span>
              {n > 0 && <span className="rounded-sm bg-brand px-1.5 text-xs font-bold text-on-brand">{n}</span>}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
