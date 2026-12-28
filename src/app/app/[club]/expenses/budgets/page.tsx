import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { formatDate, today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaffSomewhere } from "@/lib/session";
import { createBudget } from "@/modules/expenses/actions";
import { getLiquidity, listBudgets } from "@/modules/expenses/service";
import { listSports } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Presupuestos" };

export default async function BudgetsPage({ params }: PageProps<"/app/[club]/expenses/budgets">) {
  const { club, context, can } = await requireStaffSomewhere((await params).club, "budgets.read");
  const manage = can("budgets.manage");
  const [budgets, liquidity, sports] = await Promise.all([
    listBudgets(context), can("cash.read") && can("budgets.read") ? getLiquidity(context) : null, manage ? listSports(context) : []]);
  const year = today().slice(0, 4);
  return (
    <>
      {liquidity && (
        <dl className="mb-8 grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3">
          <Figure label="Hay en las cajas" value={liquidity.cash} />
          <Figure label="Aprobado sin pagar" value={liquidity.committed} />
          <Figure label="Quedaría al pagarlo" value={liquidity.cash - liquidity.committed} />
        </dl>
      )}
      <Section title="Presupuestos">
        {budgets.length === 0 ? <Empty title="Todavía no hay presupuestos." /> : (
          <ul className="divide-y divide-line">
            {budgets.map((b) => (
              <li key={b.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-3">
                <div>
                  <Link href={`/app/${club.slug}/expenses/budgets/${b.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{b.name}</Link> {!b.is_active && <Badge>Cerrado</Badge>}
                  <p className="text-sm text-muted">{b.sport ?? "Todo el club"}. Del {formatDate(b.starts_on)} al {formatDate(b.ends_on)}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-muted">Disponible</p>
                  <p className="text-xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(b.available_minor)}</p>
                  <p className="text-sm text-muted">de {formatMoney(b.authorized_minor + b.adjustments_minor)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {manage && (
          <details className="mt-4">
            <summary className={buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden")}>Crear un presupuesto</summary>
            <ActionForm action={createBudget.bind(null, club.slug)} className="mt-4 grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
              <input type="hidden" name="id" value={randomUUID()} />
              <FormField label="Nombre" name="name" maxLength={80} hint="Por ejemplo: viajes y torneos de vóley" />
              <FormSelect label="Es de" name="sportId" placeholder="Todo el club" options={sports.filter((s) => s.is_active).map((s) => ({ value: s.id, label: s.name }))} />
              <FormField label="Desde" name="startsOn" type="date" defaultValue={`${year}-01-01`} />
              <FormField label="Hasta" name="endsOn" type="date" defaultValue={`${year}-12-31`} />
              <FormField label="Importe autorizado" name="authorized" inputMode="decimal" autoComplete="off" hint="Después no se edita: se amplía o se recorta, con motivo." />
              <div className="sm:col-span-2"><Submit>Crear presupuesto</Submit></div>
            </ActionForm>
          </details>
        )}
      </Section>
    </>
  );
}

function Figure({ label, value }: { label: string; value: bigint }) {
  return <div><dt className="text-sm text-muted">{label}</dt><dd className={`text-2xl font-bold tabular-nums [font-stretch:80%] ${value < 0n ? "text-danger" : ""}`}>{formatMoney(value)}</dd></div>;
}
