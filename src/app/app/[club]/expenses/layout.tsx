import { Tabs } from "@/components/tabs";
import { PageHeader } from "@/components/ui";
import { requireStaffSomewhere } from "@/lib/session";

export default async function ExpensesLayout({ children, params }: LayoutProps<"/app/[club]/expenses">) {
  const { club, can } = await requireStaffSomewhere((await params).club, "budgets.read");
  const base = `/app/${club.slug}/expenses`;
  return (
    <>
      <PageHeader title="Gastos y presupuestos" />
      <Tabs label="Gastos y presupuestos" items={[
        { href: base, label: "Gastos" },
        { href: `${base}/budgets`, label: "Presupuestos" },
        { href: `${base}/events`, label: "Viajes y eventos" },
        ...(can("settings.manage") ? [{ href: `${base}/rules`, label: "Reglas" }] : []),
      ]} />
      {children}
    </>
  );
}
