import { Tabs } from "@/components/tabs";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";

export default async function TreasuryLayout({ children, params }: LayoutProps<"/app/[club]/treasury">) {
  const { club } = await requireStaff((await params).club, "cash.read");
  const base = `/app/${club.slug}/treasury`;
  return (
    <>
      <PageHeader title="Tesorería" />
      <Tabs label="Tesorería" items={[
        { href: base, label: "Cajas" },
        { href: `${base}/movements`, label: "Movimientos" },
        { href: `${base}/unidentified`, label: "Sin identificar" },
        { href: `${base}/reconcile`, label: "Conciliación" },
        { href: `${base}/reports`, label: "Informes" },
      ]} />
      {children}
    </>
  );
}
