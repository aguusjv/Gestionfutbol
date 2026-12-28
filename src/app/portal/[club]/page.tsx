import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { getPortalAccount } from "@/modules/payments/service";
import { ageOn, formatDate, today } from "@/lib/format";
import { requireClub } from "@/lib/session";
import { FamilyAgenda } from "@/components/family-agenda";
import { listFamilyAgenda } from "@/modules/teams/service";
import { listResources } from "@/modules/facilities/service";
import { listPortalPeople, type PortalPerson } from "@/modules/people/service";

export const metadata: Metadata = { title: "Mi familia" };

export default async function PortalHome({ params }: PageProps<"/portal/[club]">) {
  const { club, context, has } = await requireClub((await params).club);
  const [people, account, agenda, resources] = await Promise.all([listPortalPeople(context), getPortalAccount(context), listFamilyAgenda(context), listResources(context)]);
  const spaces = resources.filter((r) => r.is_active && r.in_portal);
  const next = account.charges.filter((c) => !c.voided && c.balance_minor > 0n).at(-1);
  const coming = agenda.filter((a) => !a.is_past);
  const me = people.filter((p) => p.is_me);
  const dependents = people.filter((p) => !p.is_me);
  return (
    <>
      <h1 className="mb-6 text-3xl">{me[0] ? `Hola, ${me[0].first_name}` : "Hola"}</h1>
      <Link href={`/portal/${club.slug}/account`} className="mb-8 flex items-center justify-between gap-3 border-y-2 border-ink bg-surface px-4 py-4 hover:bg-ground">
        <span>
          <span className="block text-sm text-muted">{account.balance > 0n ? "Total a pagar" : "Cuotas y pagos"}</span>
          <span className="block text-3xl font-bold tabular-nums [font-stretch:80%]">{account.balance > 0n ? formatMoney(account.balance) : "Estás al día"}</span>
          {next && <span className={next.overdue ? "font-semibold text-danger" : "text-muted"}>{next.overdue ? `Venció el ${formatDate(next.due_on)}` : `Vence el ${formatDate(next.due_on)}`}</span>}
        </span>
        <ChevronRight size={20} aria-hidden className="shrink-0 text-muted" />
      </Link>
      {has("teams") && coming.length > 0 && (
        <div className="mb-8">
          <h2 className="mb-2 text-xl">Lo que viene</h2>
          <FamilyAgenda activities={coming.slice(0, 5)} showPerson />
          {coming.length > 5 && <p className="mt-2 text-sm text-muted">Hay más en la ficha de cada persona.</p>}
        </div>
      )}
      {has("facilities") && spaces.length > 0 && (
        <Link href={`/portal/${club.slug}/reservations`} className="mb-8 flex min-h-16 items-center justify-between gap-3 border-y border-line bg-surface px-4 hover:bg-ground">
          <span><span className="block font-semibold">Reservas</span><span className="text-sm text-muted">Canchas y otros espacios del club</span></span>
          <ChevronRight size={20} aria-hidden className="shrink-0 text-muted" />
        </Link>
      )}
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
