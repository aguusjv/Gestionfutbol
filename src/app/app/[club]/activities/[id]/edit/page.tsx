import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/action-form";
import { ActivityFields } from "@/components/activity-fields";
import { activityTitle } from "@/components/activity-list";
import { PageHeader } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaffSomewhere } from "@/lib/session";
import { listResources } from "@/modules/facilities/service";
import { updateActivity } from "@/modules/teams/actions";
import { getActivity } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Editar actividad" };

export default async function EditActivity({ params }: PageProps<"/app/[club]/activities/[id]/edit">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaffSomewhere(slug, "enrollments.read");
  const a = await loadOr404(id, (valid) => getActivity(context, valid));
  if (!a.can_manage || a.status === "cancelled") notFound();
  return (
    <>
      <PageHeader title={`Editar: ${activityTitle(a)}`} back={{ href: `/app/${club.slug}/activities/${id}`, label: "Volver" }} />
      <ActionForm action={updateActivity.bind(null, slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
        <input type="hidden" name="id" value={id} />
        <ActivityFields kind={a.kind} activity={a} spaces={[...(await listResources(context))]} />
        <p className="text-sm text-muted sm:col-span-2">Si cambia el horario o el lugar, las familias lo ven marcado en su agenda.</p>
        <div className="sm:col-span-2"><Submit>Guardar cambios</Submit></div>
      </ActionForm>
    </>
  );
}
