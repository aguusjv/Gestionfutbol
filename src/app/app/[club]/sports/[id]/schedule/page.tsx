import type { Metadata } from "next";
import Link from "next/link";
import { ActivityList } from "@/components/activity-list";
import { TeamHeader } from "@/components/team-header";
import { buttonClass, Empty, Section } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { getCategory } from "@/modules/sports/service";
import { canManageTeam, listActivities } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Entrenamientos y partidos" };

export default async function SchedulePage({ params }: PageProps<"/app/[club]/sports/[id]/schedule">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaff(slug);
  const category = await loadOr404(id, (valid) => getCategory(context, valid));
  const [manage, upcoming, past] = await Promise.all([
    canManageTeam(context, id), listActivities(context, { view: "upcoming", categoryId: id }), listActivities(context, { view: "past", categoryId: id })]);
  const base = `/app/${club.slug}`;
  return (
    <>
      <TeamHeader category={category} base={base} />
      {manage && category.is_active && category.season_open && (
        <div className="mb-6 flex flex-wrap gap-2">
          <Link href={`${base}/sports/${id}/schedule/training`} className={buttonClass()}>Programar entrenamientos</Link>
          <Link href={`${base}/sports/${id}/schedule/match`} className={buttonClass("secondary")}>Programar un partido</Link>
        </div>
      )}
      <Section title="Próximos">{upcoming.length === 0 ? <Empty title="No hay nada programado." /> : <ActivityList base={base} activities={upcoming} />}</Section>
      {past.length > 0 && <Section title="Anteriores"><ActivityList base={base} activities={past} /></Section>}
    </>
  );
}
