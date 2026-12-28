import { ActivityBadge, activityTitle } from "@/components/activity-list";
import { Badge } from "@/components/ui";
import { formatDay } from "@/lib/format";
import { attendanceStatus, matchRoles } from "@/modules/teams/schema";
import type { FamilyActivity } from "@/modules/teams/service";

export function FamilyAgenda({ activities, showPerson }: { activities: FamilyActivity[]; showPerson?: boolean }) {
  return (
    <ul className="divide-y divide-line border-y border-line bg-surface">
      {activities.map((a) => (
        <li key={`${a.id}-${a.person_id}`} className="grid grid-cols-[5.5rem_1fr] gap-x-3 px-4 py-3">
          <p className="tabular-nums"><strong className="block">{a.time}</strong><span className="text-sm text-muted">{formatDay(a.date)}</span></p>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong>{showPerson && `${a.person}: `}{activityTitle(a)}</strong> <ActivityBadge activity={a} />
              {a.role && a.status !== "cancelled" && <Badge tone="ok">{matchRoles[a.role]}</Badge>}
              {a.attendance && <Badge tone={a.attendance === "present" ? "ok" : a.attendance === "absent" ? "danger" : "warn"}>{attendanceStatus[a.attendance]}</Badge>}
            </p>
            <p className="text-sm text-muted">{[`${a.sport} ${a.category}`, a.place, a.competition].filter(Boolean).join(". ")}</p>
            {a.status_reason && <p className="text-sm">{a.status_reason}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
