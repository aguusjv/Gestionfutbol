import Link from "next/link";
import { Badge } from "@/components/ui";
import { formatDay } from "@/lib/format";
import type { Activity } from "@/modules/teams/service";

type Titled = Pick<Activity, "kind" | "opponent" | "is_home">;
export const activityTitle = (a: Titled) => a.kind === "training" ? "Entrenamiento" : a.is_home ? `Partido con ${a.opponent}` : `Partido con ${a.opponent}, de visitante`;

export function ActivityBadge({ activity: a }: { activity: Pick<Activity, "status" | "rescheduled" | "goals_for" | "goals_against"> }) {
  if (a.status === "cancelled") return <Badge tone="danger">Suspendido</Badge>;
  if (a.status === "finished") return <Badge tone="ok">{a.goals_for} a {a.goals_against}</Badge>;
  return a.rescheduled ? <Badge tone="warn">Cambió</Badge> : null;
}

export function ActivityList({ base, activities, showTeam }: { base: string; activities: Activity[]; showTeam?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {activities.map((a) => (
        <li key={a.id} className="grid grid-cols-[6.5rem_1fr] gap-x-4 py-3">
          <p className="tabular-nums"><strong className="block">{a.time}</strong><span className="text-sm text-muted">{formatDay(a.date)}</span></p>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-3">
              <Link href={`${base}/activities/${a.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{activityTitle(a)}</Link>
              <ActivityBadge activity={a} />
            </p>
            <p className="text-sm text-muted">{[showTeam && `${a.sport} ${a.category}`, a.place, a.competition].filter(Boolean).join(". ")}</p>
            {a.kind === "training" && a.marked > 0 && <p className="text-sm text-muted">Asistencia registrada</p>}
            {a.kind === "match" && a.status === "scheduled" && <p className="text-sm text-muted">{a.called === 0 ? "Sin convocatoria" : a.called === 1 ? "1 convocado" : `${a.called} convocados`}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
