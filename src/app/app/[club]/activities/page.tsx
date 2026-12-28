import type { Metadata } from "next";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { buttonClass, Empty, PageHeader } from "@/components/ui";
import { requireStaffSomewhere } from "@/lib/session";
import { type ActivityFilter, listActivities } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Agenda deportiva" };

const views = { upcoming: "Próximas", past: "Anteriores", pending: "Para completar" } as const;
const empty = { upcoming: "No hay entrenamientos ni partidos programados.", past: "Todavía no hay actividades anteriores.", pending: "No falta cargar ninguna asistencia ni resultado." };

export default async function ActivitiesPage({ params, searchParams }: PageProps<"/app/[club]/activities">) {
  const { club, context, canSomewhere } = await requireStaffSomewhere((await params).club, "enrollments.read");
  const organizes = canSomewhere("teams.manage") || canSomewhere("teams.own");
  const { view: raw } = await searchParams;
  const view: ActivityFilter["view"] = raw === "past" || (raw === "pending" && organizes) ? raw : "upcoming";
  const activities = await listActivities(context, { view });
  const base = `/app/${club.slug}`;
  return (
    <>
      <PageHeader title="Agenda deportiva" />
      <nav aria-label="Qué mostrar" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(views) as (keyof typeof views)[]).filter((v) => v !== "pending" || organizes).map((v) => (
          <Link key={v} href={v === "upcoming" ? `${base}/activities` : `${base}/activities?view=${v}`} aria-current={v === view ? "page" : undefined}
            className={buttonClass(v === view ? "primary" : "secondary")}>{views[v]}</Link>
        ))}
      </nav>
      {activities.length === 0 ? <Empty title={empty[view]}>{view === "upcoming" && organizes && <>Se programan desde cada <Link href={`${base}/sports`} className="text-brand-text underline">categoría</Link>.</>}</Empty>
        : <ActivityList base={base} activities={activities} showTeam />}
      {activities.length === 200 && <p className="mt-3 text-sm text-muted">Se muestran 200. Para ver el resto, entrá a cada categoría.</p>}
    </>
  );
}
