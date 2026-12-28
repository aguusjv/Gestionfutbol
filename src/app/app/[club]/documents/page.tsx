import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { listPendingDocuments } from "@/modules/documents/service";

export const metadata: Metadata = { title: "Documentación a revisar" };

export default async function PendingDocuments({ params }: PageProps<"/app/[club]/documents">) {
  const { club, context } = await requireStaff((await params).club, "documents.manage");
  const pending = await listPendingDocuments(context);
  return (
    <>
      <PageHeader title="Documentación a revisar" />
      {pending.length === 0 ? <Empty title="No hay nada para revisar.">Lo que cargue una familia desde el portal aparece acá.</Empty> : (
        <ul className="divide-y divide-line border-t-2 border-ink">
          {pending.map((d) => (
            <li key={d.id} className="py-2">
              <Link href={`/app/${club.slug}/members/${d.person_id}/documents`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{d.person}: {d.type}</Link>
              <span className="block text-sm text-muted">Cargada el {formatDateTime(d.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
