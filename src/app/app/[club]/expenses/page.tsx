import type { Metadata } from "next";
import Link from "next/link";
import { ExpenseList } from "@/components/expense-list";
import { buttonClass, Empty, Select } from "@/components/ui";
import { requireStaffSomewhere } from "@/lib/session";
import { type ExpenseStatus, statuses } from "@/modules/expenses/schema";
import { listBudgets, listExpenses } from "@/modules/expenses/service";

export const metadata: Metadata = { title: "Gastos" };

export default async function ExpensesPage({ params, searchParams }: PageProps<"/app/[club]/expenses">) {
  const { club, context, canSomewhere } = await requireStaffSomewhere((await params).club, "budgets.read");
  const query = await searchParams;
  const status = typeof query.status === "string" && query.status in statuses ? (query.status as ExpenseStatus) : null;
  const budgets = await listBudgets(context);
  const budgetId = budgets.find((b) => b.id === query.budget)?.id ?? null;
  const expenses = await listExpenses(context, { status, budgetId });
  const base = `/app/${club.slug}/expenses`;
  return (
    <>
      {canSomewhere("expenses.request") && <p className="mb-6"><Link href={`${base}/new`} className={buttonClass()}>Pedir un gasto</Link></p>}
      <form className="mb-4 grid max-w-2xl items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Select label="Estado" name="status" defaultValue={status ?? ""} placeholder="Todos" options={Object.entries(statuses).map(([value, label]) => ({ value, label }))} />
        <Select label="Presupuesto" name="budget" defaultValue={budgetId ?? ""} placeholder="Todos" options={budgets.map((b) => ({ value: b.id, label: b.name }))} />
        <button className={buttonClass("secondary")}>Filtrar</button>
      </form>
      {expenses.length === 0 ? <Empty title={status || budgetId ? "Ningún gasto coincide con el filtro." : "Todavía no hay gastos pedidos."}>
        {budgets.length === 0 && "Primero la comisión directiva tiene que cargar un presupuesto."}
      </Empty> : <ExpenseList base={base} expenses={expenses} />}
      {expenses.length === 200 && <p className="mt-3 text-sm text-muted">Se muestran 200. Usá los filtros para ver el resto.</p>}
    </>
  );
}
