import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { ActivityFields } from "@/components/activity-fields";
import { TeamHeader } from "@/components/team-header";
import { Section } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { listResources } from "@/modules/facilities/service";
import { getCategory } from "@/modules/sports/service";
import { createTrainings } from "@/modules/teams/actions";
import { weekdays } from "@/modules/teams/schema";
import { canManageTeam } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Programar entrenamientos" };

export default async function NewTraining({ params }: PageProps<"/app/[club]/sports/[id]/schedule/training">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaff(slug);
  const category = await loadOr404(id, (valid) => getCategory(context, valid));
  if (!(await canManageTeam(context, id))) notFound();
  return (
    <>
      <TeamHeader category={category} base={`/app/${club.slug}`} />
      <Section title="Programar entrenamientos">
        <ActionForm action={createTrainings.bind(null, slug, id)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
          <input type="hidden" name="id" value={randomUUID()} />
          <ActivityFields kind="training" spaces={[...(await listResources(context))]} />
          <fieldset className="border-t border-line pt-4 sm:col-span-2">
            <legend className="sr-only">Repetición</legend>
            <p className="font-semibold">¿Se repite cada semana?</p>
            <p className="mb-2 text-sm text-muted">Marcá los días y hasta cuándo. Si es una sola vez, dejalo vacío.</p>
            <div className="flex flex-wrap gap-x-5">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label key={day} className="flex min-h-11 items-center gap-2"><input type="checkbox" name="days" value={day} className="size-4" /> {weekdays[day]}</label>
              ))}
            </div>
            <div className="mt-3 max-w-xs"><FormField label="Repetir hasta el (opcional)" name="until" type="date" /></div>
          </fieldset>
          <div className="sm:col-span-2"><Submit>Programar</Submit></div>
        </ActionForm>
      </Section>
    </>
  );
}
