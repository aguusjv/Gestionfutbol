import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, Empty, Section } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaffSomewhere } from "@/lib/session";
import { createEvent } from "@/modules/expenses/actions";
import { getRequestScope, listEvents } from "@/modules/expenses/service";

export const metadata: Metadata = { title: "Viajes y eventos" };

export default async function EventsPage({ params }: PageProps<"/app/[club]/expenses/events">) {
  const { club, context } = await requireStaffSomewhere((await params).club, "budgets.read");
  const [events, scope] = await Promise.all([listEvents(context), getRequestScope(context)]);
  return (
    <>
      <Section title="Viajes y eventos" description="Juntan los gastos y los aportes de las familias, para saber cuánto falta cubrir.">
        {events.length === 0 ? <Empty title="Todavía no hay viajes ni eventos." /> : (
          <ul className="divide-y divide-line">
            {events.map((e) => (
              <li key={e.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
                <div>
                  <Link href={`/app/${club.slug}/expenses/events/${e.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{e.name}</Link> {!e.is_active && <Badge>Cerrado</Badge>}
                  <p className="text-sm text-muted">{formatDate(e.occurs_on)}. {e.sport ?? "Todo el club"}</p>
                </div>
                <div className="text-right"><p className="text-sm text-muted">Gasto aprobado</p><p className="font-bold tabular-nums">{formatMoney(e.cost)}</p></div>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {(scope.all || scope.sports.length > 0) && (
        <Section title="Crear un viaje o evento">
          <ActionForm action={createEvent.bind(null, club.slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
            <input type="hidden" name="id" value={randomUUID()} />
            <FormField label="Nombre" name="name" maxLength={80} hint="Por ejemplo: torneo en Mendoza" />
            <FormField label="Fecha" name="occursOn" type="date" />
            <FormSelect label="Es de" name="sportId" placeholder={scope.all ? "Todo el club" : undefined} options={scope.sports.map((s) => ({ value: s.id, label: s.name }))} />
            <div className="sm:col-span-2"><Submit>Crear</Submit></div>
          </ActionForm>
        </Section>
      )}
    </>
  );
}
