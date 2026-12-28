import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MemberCard } from "@/components/member-card";
import { PageHeader } from "@/components/ui";
import { requireClub } from "@/lib/session";
import { getCredential } from "@/modules/gate/service";
import { listMemberships } from "@/modules/members/service";
import { listPortalPeople } from "@/modules/people/service";

export const metadata: Metadata = { title: "Carnet" };

export default async function PortalCardPage({ params }: PageProps<"/portal/[club]/people/[id]/card">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireClub(slug);
  const person = (await listPortalPeople(context)).find((p) => p.id === id);
  if (!person) notFound();
  const [token, memberships] = await Promise.all([getCredential(context, id), listMemberships(context, id)]);
  if (!token) notFound();
  const name = `${person.first_name} ${person.last_name}`;
  return (
    <>
      <PageHeader title="Carnet" back={{ href: `/portal/${club.slug}/people/${id}`, label: name }} />
      <MemberCard club={club} name={name} number={memberships.find((m) => m.status !== "ended")?.member_number ?? null} token={token} />
      <p className="mt-4 text-muted">Mostralo en portería. No lo compartas: quien tenga el código puede presentarlo. Si lo perdiste, pedile a secretaría que emita otro.</p>
    </>
  );
}
