import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { ExpenseList } from "@/components/expense-list";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { formatMoney } from "@/lib/money";
import { requireStaffSomewhere } from "@/lib/session";
import { requestContributions, setEventActive } from "@/modules/expenses/actions";
import { getEvent, listContributions, listExpenses } from "@/modules/expenses/service";
import { listCategories } from "@/modules/sports/service";

export const metadata: Metadata = { title: "Viaje o evento" };

export default async function EventPage({ params }: PageProps<"/app/[club]/expenses/events/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can, canSomewhere } = await requireStaffSomewhere(slug, "budgets.read");
  const event = await loadOr404(id, () => getEvent(context, id));
  const charge = can("charges.manage") && canSomewhere("enrollments.read") && event.is_active;
  const [expenses, contributions, categories] = await Promise.all([
    listExpenses(context, { eventId: id }), can("charges.read") ? listContributions(context, id) : null, charge ? listCategories(context) : []]);
  const base = `/app/${club.slug}/expenses`;
  const left = event.cost - event.collected;
  return (
    <>
      <div className="mb-8">
        <h2 className="text-2xl">{event.name} {!event.is_active && <Badge>Cerrado</Badge>}</h2>
        <p className="text-sm text-muted">{formatDate(event.occurs_on)}. {event.sport ?? "Todo el club"}</p>
        <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
          <Figure label="Gasto aprobado" value={event.cost} hint={event.requested > 0n ? `Más ${formatMoney(event.requested)} esperando aprobación` : undefined} />
          <Figure label="Aportes pedidos" value={event.expected} hint={event.people === 1 ? "1 persona" : `${event.people} personas`} />
          <Figure label="Aportes cobrados" value={event.collected} />
          <Figure label={left < 0n ? "Aportes de más" : "Lo cubre el club"} value={left < 0n ? -left : left} hint="Gasto aprobado menos aportes cobrados" />
        </dl>
        <p className="mt-3 max-w-prose text-sm text-muted">Los aportes entran a la caja cuando se pagan. No agrandan el presupuesto: para gastar más hace falta una ampliación.</p>
        <div className="mt-3 flex flex-wrap items-start gap-2">
          {event.can_edit && event.is_active && <Link href={`${base}/new?event=${id}`} className={buttonClass()}>Pedir un gasto</Link>}
          {event.can_edit && (
            <ActionForm action={setEventActive.bind(null, slug)} className="grid gap-2">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={String(!event.is_active)} />
              <Submit variant="ghost" className="px-4">{event.is_active ? "Cerrar evento" : "Reabrir evento"}</Submit>
            </ActionForm>
          )}
        </div>
      </div>
      <Section title="Gastos">
        {expenses.length === 0 ? <Empty title="Todavía no se pidió ningún gasto." /> : <ExpenseList base={base} expenses={expenses} />}
      </Section>
      <Section title="Aportes de las familias" description={contributions ? undefined : "Ves los totales. El detalle por persona lo tiene tesorería."}>
        {contributions && (contributions.length === 0 ? <Empty title="Todavía no se pidieron aportes." /> : (
          <ul className="divide-y divide-line">
            {contributions.map((c) => (
              <li key={c.person_id} className="flex min-h-11 items-center justify-between gap-4 py-1">
                <Link href={`/app/${club.slug}/members/${c.person_id}/account`} className="inline-flex min-h-8 items-center text-brand-text underline underline-offset-4">{c.person}</Link>
                <span className="text-right tabular-nums">{formatMoney(c.net_minor)} {c.paid_minor >= c.net_minor ? <Badge tone="ok">Pagado</Badge> : c.paid_minor > 0n ? <Badge tone="warn">Pagó {formatMoney(c.paid_minor)}</Badge> : <Badge>Pendiente</Badge>}</span>
              </li>
            ))}
          </ul>
        ))}
        {charge && categories.length > 0 && (
          <ActionForm action={requestContributions.bind(null, slug)} resetOnSuccess className="mt-6 grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
            <input type="hidden" name="eventId" value={id} />
            <FormSelect label="A los inscriptos de" name="categoryId" defaultValue="" placeholder="Elegí"
              options={categories.filter((c) => !event.sport_id || c.sport_id === event.sport_id).map((c) => ({ value: c.id, label: `${c.sport} ${c.name}` }))} />
            <FormField label="Aporte por persona" name="amount" inputMode="decimal" autoComplete="off" />
            <FormField label="Vence el" name="dueOn" type="date" defaultValue={event.occurs_on} />
            <div className="sm:col-span-2"><Submit variant="secondary">Pedir aportes</Submit></div>
          </ActionForm>
        )}
      </Section>
    </>
  );
}

function Figure({ label, value, hint }: { label: string; value: bigint; hint?: string }) {
  return <div><dt className="text-sm text-muted">{label}</dt><dd className="text-2xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(value)}</dd>{hint && <dd className="text-sm text-muted">{hint}</dd>}</div>;
}
