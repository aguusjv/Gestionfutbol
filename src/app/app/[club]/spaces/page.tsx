import type { Metadata } from "next";
import Link from "next/link";
import { Badge, buttonClass, Empty, PageHeader } from "@/components/ui";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { resourceKinds } from "@/modules/facilities/schema";
import { listResources } from "@/modules/facilities/service";

export const metadata: Metadata = { title: "Espacios" };

export default async function SpacesPage({ params }: PageProps<"/app/[club]/spaces">) {
  const { club, context } = await requireStaff((await params).club, "facilities.manage");
  const spaces = await listResources(context);
  const base = `/app/${club.slug}/spaces`;
  return (
    <>
      <PageHeader title="Espacios"><Link href={`${base}/new`} className={buttonClass()}>Agregar espacio</Link></PageHeader>
      {spaces.length === 0 ? <Empty title="Todavía no hay espacios.">Cargá canchas, gimnasios, salones o quinchos. Los entrenamientos y las reservas comparten la misma agenda y no se pueden pisar.</Empty> : (
        <ul className="divide-y divide-line border-y border-line">
          {spaces.map((s) => (
            <li key={s.id} className="py-3">
              <p className="flex flex-wrap items-center gap-x-3">
                <Link href={`${base}/${s.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{s.name}</Link>
                {!s.is_active && <Badge>Inactivo</Badge>}{s.is_active && s.in_portal && <Badge tone="ok">En el portal</Badge>}
              </p>
              <p className="text-sm text-muted">{resourceKinds[s.kind]}. {s.branch}. {s.is_rentable ? `Turno de ${s.slot_minutes} minutos: ${formatMoney(s.member_price_minor)} socios, ${formatMoney(s.guest_price_minor)} el resto` : "Sólo uso del club"}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
