import type { Metadata } from "next";
import { ExpenseForm } from "@/components/expense-form";
import { Section } from "@/components/ui";
import { requireStaffSomewhere } from "@/lib/session";

export const metadata: Metadata = { title: "Pedir un gasto" };

export default async function NewExpensePage({ params, searchParams }: PageProps<"/app/[club]/expenses/new">) {
  const { club, context } = await requireStaffSomewhere((await params).club, "expenses.request");
  const { budget, event } = await searchParams;
  return (
    <Section title="Pedir un gasto" description="Se guarda como borrador. Después podés adjuntar los presupuestos del proveedor y enviarlo a aprobar.">
      <ExpenseForm slug={club.slug} context={context} budgetId={typeof budget === "string" ? budget : undefined} eventId={typeof event === "string" ? event : undefined} />
    </Section>
  );
}
