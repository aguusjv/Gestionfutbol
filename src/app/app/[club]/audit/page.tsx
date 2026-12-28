import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass, Empty, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { auditLabels } from "@/modules/tenants/audit-labels";
import { listAudit } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Actividad" };
const SIZE = 50;

export default async function AuditPage({ params, searchParams }: PageProps<"/app/[club]/audit">) {
  const { club, context } = await requireStaff((await params).club, "audit.read");
  const page = Math.min(10_000, Math.max(1, Number.parseInt(String((await searchParams).page ?? "1"), 10) || 1));
  const rows = await listAudit(context, page, SIZE);
  const base = `/app/${club.slug}/audit`;
  return (
    <>
      <PageHeader title="Actividad" />
      {rows.length === 0 ? <Empty title="No hay actividad para mostrar." /> : (
        <ol className="divide-y divide-line border-t-2 border-ink">
          {rows.slice(0, SIZE).map((e) => (
            <li key={e.id} className="grid gap-x-4 py-2.5 sm:grid-cols-[10rem_1fr]">
              <time dateTime={e.created_at.toISOString()} className="text-sm tabular-nums text-muted">{formatDateTime(e.created_at)}</time>
              <span><strong>{e.actor ?? "Plataforma"}</strong> · {auditLabels[e.action] ?? e.action}{e.reason && <span className="text-muted"> · Motivo: {e.reason}</span>}</span>
            </li>
          ))}
        </ol>
      )}
      <nav aria-label="Páginas" className="mt-4 flex justify-between">
        {page > 1 ? <Link href={`${base}?page=${page - 1}`} className={buttonClass("secondary")}>Más reciente</Link> : <span />}
        {rows.length > SIZE && <Link href={`${base}?page=${page + 1}`} className={buttonClass("secondary")}>Más antiguo</Link>}
      </nav>
    </>
  );
}
