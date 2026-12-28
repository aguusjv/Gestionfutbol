import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, Submit } from "@/components/action-form";
import { ActivityFields } from "@/components/activity-fields";
import { TeamHeader } from "@/components/team-header";
import { Section } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { listResources } from "@/modules/facilities/service";
import { getCategory } from "@/modules/sports/service";
import { createMatch } from "@/modules/teams/actions";
import { canManageTeam } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Programar un partido" };

export default async function NewMatch({ params }: PageProps<"/app/[club]/sports/[id]/schedule/match">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaff(slug);
  const category = await loadOr404(id, (valid) => getCategory(context, valid));
  if (!(await canManageTeam(context, id))) notFound();
  return (
    <>
      <TeamHeader category={category} base={`/app/${club.slug}`} />
      <Section title="Programar un partido">
        <ActionForm action={createMatch.bind(null, slug, id)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
          <input type="hidden" name="id" value={randomUUID()} />
          <ActivityFields kind="match" spaces={[...(await listResources(context))]} />
          <div className="sm:col-span-2"><Submit>Programar</Submit></div>
        </ActionForm>
      </Section>
    </>
  );
}
