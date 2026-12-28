import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { ageOn, today } from "@/lib/format";
import { requireClub } from "@/lib/session";
import { listPortalPeople, type PortalPerson } from "@/modules/people/service";

export const metadata: Metadata = { title: "Mi familia" };

export default async function PortalHome({ params }: PageProps<"/portal/[club]">) {
  const { club, context } = await requireClub((await params).club);
  const people = await listPortalPeople(context);
  const me = people.filter((p) => p.is_me);
  const dependents = people.filter((p) => !p.is_me);
  return (
    <>
      <h1 className="mb-6 text-3xl">{me[0] ? `Hola, ${me[0].first_name}` : "Hola"}</h1>
      <h2 className="mb-2 text-xl">Personas a cargo</h2>
      {dependents.length ? <People list={dependents} slug={club.slug} /> : (
        <p className="mb-6 text-muted">No tenés personas a cargo con vínculo verificado. Si falta alguien, avisale a la secretaría del club.</p>
      )}
      <h2 className="mb-2 mt-8 text-xl">Tu ficha</h2>
      <People list={me} slug={club.slug} />
    </>
  );
}

function People({ list, slug }: { list: PortalPerson[]; slug: string }) {
  return (
    <ul className="divide-y divide-line border-y border-line bg-surface">
      {list.map((p) => (
        <li key={p.id}>
          <Link href={`/portal/${slug}/people/${p.id}`} className="flex min-h-16 items-center justify-between gap-3 px-4 hover:bg-ground">
            <span><span className="block font-semibold">{p.first_name} {p.last_name}</span>
              {p.birth_date && <span className="text-sm text-muted">{ageOn(p.birth_date, today())} años</span>}</span>
            <ChevronRight size={20} aria-hidden className="shrink-0 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
