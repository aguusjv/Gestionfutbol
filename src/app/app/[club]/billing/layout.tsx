import { Tabs } from "@/components/tabs";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";

export default async function BillingLayout({ children, params }: LayoutProps<"/app/[club]/billing">) {
  const { club, can } = await requireStaff((await params).club, "charges.read");
  const base = `/app/${club.slug}/billing`;
  return (
    <>
      <PageHeader title="Cuotas y pagos" />
      <Tabs label="Cuotas y pagos" items={[
        { href: base, label: "Resumen" },
        ...(can("charges.manage") ? [{ href: `${base}/run`, label: "Generar cuotas" }] : []),
        { href: `${base}/payments`, label: "Pagos" },
        ...(can("payments.online") ? [{ href: `${base}/online`, label: "Pago en línea" }] : []),
        { href: `${base}/fees`, label: "Tarifas" },
      ]} />
      {children}
    </>
  );
}
