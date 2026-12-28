import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { ExpenseList } from "@/components/expense-list";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { formatMoney } from "@/lib/money";
import { requireStaffSomewhere } from "@/lib/session";
import { adjustBudget, setBudgetActive } from "@/modules/expenses/actions";
import { getBudget, listExpenses } from "@/modules/expenses/service";

export const metadata: Metadata = { title: "Presupuesto" };

export default async function BudgetPage({ params }: PageProps<"/app/[club]/expenses/budgets/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaffSomewhere(slug, "budgets.read");
  const budget = await loadOr404(id, () => getBudget(context, id));
  const expenses = await listExpenses(context, { budgetId: id });
  const base = `/app/${club.slug}/expenses`;
  const manage = can("budgets.manage");
  const rows: [string, bigint, string?][] = [
    ["Autorizado", budget.authorized_minor], ...(budget.adjustments.length ? [["Ampliaciones y recortes", budget.adjustments_minor] as [string, bigint]] : []),
    ["Pagado", -budget.executed_minor], ["Aprobado sin pagar", -budget.committed_minor, "Reservado: no se puede usar para otra cosa."],
  ];
  return (
    <>
      <div className="mb-8">
        <h2 className="text-2xl">{budget.name} {!budget.is_active && <Badge>Cerrado</Badge>}</h2>
        <p className="text-sm text-muted">{budget.sport ?? "Todo el club"}. Del {formatDate(budget.starts_on)} al {formatDate(budget.ends_on)}</p>
        <dl className="mt-4 max-w-md">
          {rows.map(([label, value, hint]) => (
            <div key={label} className="grid grid-cols-[1fr_auto] gap-x-4 border-b border-line py-2">
              <dt>{label}{hint && <span className="block text-sm text-muted">{hint}</span>}</dt><dd className="font-semibold tabular-nums">{formatMoney(value)}</dd>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-t-2 border-ink py-2">
            <dt className="font-bold">Disponible</dt><dd className="text-2xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(budget.available_minor)}</dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap items-start gap-2">
          {budget.can_request && budget.is_active && <Link href={`${base}/new?budget=${id}`} className={buttonClass()}>Pedir un gasto</Link>}
          {manage && (
            <ActionForm action={setBudgetActive.bind(null, slug)} className="grid gap-2">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={String(!budget.is_active)} />
              <Submit variant="ghost" className="px-4">{budget.is_active ? "Cerrar presupuesto" : "Reabrir presupuesto"}</Submit>
            </ActionForm>
          )}
        </div>
      </div>
      <Section title="Gastos">
        {expenses.length === 0 ? <Empty title="Todavía no se pidió ningún gasto." /> : <ExpenseList base={base} expenses={expenses} />}
      </Section>
      {(manage || budget.adjustments.length > 0) && (
        <Section title="Ampliaciones y recortes" description="El importe autorizado no se edita. Cada cambio queda con su motivo.">
          {budget.adjustments.length > 0 && (
            <ul className="mb-4 divide-y divide-line">
              {budget.adjustments.map((a) => (
                <li key={a.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-2">
                  <div><p>{a.reason}</p><p className="text-sm text-muted">{formatDateTime(a.created_at)}</p></div>
                  <span className="font-semibold tabular-nums">{a.amount_minor > 0n && "+"}{formatMoney(a.amount_minor)}</span>
                </li>
              ))}
            </ul>
          )}
          {manage && (
            <ActionForm key={budget.adjustments.length} action={adjustBudget.bind(null, slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
              <input type="hidden" name="id" value={randomUUID()} /><input type="hidden" name="budgetId" value={id} />
              <FormSelect label="Qué hacer" name="direction" options={[{ value: "up", label: "Ampliar" }, { value: "down", label: "Recortar" }]} />
              <FormField label="Importe" name="amount" inputMode="decimal" autoComplete="off" />
              <div className="sm:col-span-2"><FormField label="Motivo" name="reason" maxLength={300} hint="Por ejemplo: aprobado en reunión del 12 de marzo" /></div>
              <Submit variant="secondary" className="justify-self-start">Registrar</Submit>
            </ActionForm>
          )}
        </Section>
      )}
    </>
  );
}
