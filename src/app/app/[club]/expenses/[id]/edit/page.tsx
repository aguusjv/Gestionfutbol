import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExpenseForm } from "@/components/expense-form";
import { Section } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaffSomewhere } from "@/lib/session";
import { getExpense } from "@/modules/expenses/service";

export const metadata: Metadata = { title: "Editar gasto" };

export default async function EditExpensePage({ params }: PageProps<"/app/[club]/expenses/[id]/edit">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaffSomewhere(slug, "expenses.request");
  const expense = await loadOr404(id, () => getExpense(context, id));
  if (!expense.can.request || (expense.status !== "draft" && expense.status !== "observed")) notFound();
  return <Section title={`Editar el gasto N.º ${expense.number}`}><ExpenseForm slug={club.slug} context={context} expense={expense} /></Section>;
}
