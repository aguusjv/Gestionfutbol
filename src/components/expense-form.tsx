import { randomUUID } from "node:crypto";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Empty } from "@/components/ui";
import type { Context } from "@/lib/db";
import { formatMoney, moneyInput } from "@/lib/money";
import { saveExpense } from "@/modules/expenses/actions";
import { type Expense, listBudgets, listEvents, listExpenseCategories } from "@/modules/expenses/service";

export async function ExpenseForm({ slug, context, expense, budgetId, eventId }: { slug: string; context: Context; expense?: Expense; budgetId?: string; eventId?: string }) {
  const [allBudgets, categories, events] = await Promise.all([listBudgets(context), listExpenseCategories(context), listEvents(context)]);
  const budgets = allBudgets.filter((b) => b.can_request && (b.is_active || b.id === expense?.budget_id));
  if (budgets.length === 0) return <Empty title="No hay un presupuesto abierto para pedir gastos.">La comisión directiva tiene que cargar uno para tu disciplina.</Empty>;
  const event = events.find((e) => e.id === eventId);
  const suggested = budgets.find((b) => b.id === budgetId) ?? budgets.find((b) => event && b.sport_id === event.sport_id);
  const openEvents = events.filter((e) => e.is_active || e.id === expense?.event_id);
  const concepts = [...categories, ...(expense && !categories.some((c) => c.id === expense.category_id) ? [{ id: expense.category_id, name: expense.category }] : [])];
  return (
    <ActionForm action={saveExpense.bind(null, slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
      <input type="hidden" name="id" value={expense?.id ?? randomUUID()} />
      <div className="sm:col-span-2"><FormField label="Qué hace falta" name="title" maxLength={120} defaultValue={expense?.title} hint="Por ejemplo: micro para el torneo de Mendoza" /></div>
      <FormField label="Importe" name="amount" inputMode="decimal" autoComplete="off" defaultValue={expense && moneyInput(expense.amount_minor)} hint="Por ejemplo: 280.000" />
      <FormSelect label="Presupuesto" name="budgetId" defaultValue={expense?.budget_id ?? suggested?.id ?? (budgets.length === 1 ? budgets[0]!.id : "")} placeholder="Elegí"
        options={budgets.map((b) => ({ value: b.id, label: `${b.name}: quedan ${formatMoney(b.available_minor)}` }))} />
      <FormSelect label="Concepto" name="categoryId" defaultValue={expense?.category_id ?? ""} placeholder="Elegí" options={concepts.map((c) => ({ value: c.id, label: c.name }))} />
      <FormSelect label="Viaje o evento (opcional)" name="eventId" defaultValue={expense?.event_id ?? event?.id ?? ""} placeholder="Ninguno" options={openEvents.map((e) => ({ value: e.id, label: e.name }))} />
      <FormField label="Proveedor (opcional)" name="supplier" maxLength={120} defaultValue={expense?.supplier ?? undefined} />
      <FormField label="Se necesita para el (opcional)" name="neededOn" type="date" defaultValue={expense?.needed_on ?? undefined} />
      <div className="sm:col-span-2"><FormField label="Para qué es" name="reason" maxLength={1000} defaultValue={expense?.reason} hint="Lo que tiene que saber quien aprueba." /></div>
      <div className="sm:col-span-2"><Submit>{expense ? "Guardar cambios" : "Guardar borrador"}</Submit></div>
    </ActionForm>
  );
}
