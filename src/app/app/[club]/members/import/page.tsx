import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Badge, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { startImport } from "@/modules/imports/actions";
import { type Batch, listBatches } from "@/modules/imports/service";

export const metadata: Metadata = { title: "Importar personas" };

const state: Record<Batch["status"], React.ReactNode> = {
  mapping: <Badge tone="warn">Sin terminar</Badge>, preview: <Badge tone="warn">Sin confirmar</Badge>,
  committed: <Badge tone="ok">Importada</Badge>, discarded: <Badge>Descartada</Badge>,
};

export default async function ImportPage({ params }: PageProps<"/app/[club]/members/import">) {
  const { club, context } = await requireStaff((await params).club, "people.import");
  const batches = await listBatches(context);
  const base = `/app/${club.slug}/members`;
  return (
    <>
      <PageHeader title="Importar personas" back={{ href: base, label: "Personas" }} />
      <p className="mb-5 max-w-prose">
        Subí tu planilla de Excel o CSV, con los títulos en la primera fila. Primero ves qué va a pasar con cada fila y recién después confirmás.
        Las fichas que ya existen no se modifican.
      </p>
      <ActionForm action={startImport.bind(null, club.slug)} className="mb-8 grid max-w-md gap-4">
        <FormField label="Planilla" name="file" type="file" className="py-2" hint="Excel (.xlsx) o CSV, hasta 2 MB y 5.000 filas."
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" />
        <Submit className="justify-self-start">Continuar</Submit>
      </ActionForm>
      {batches.length > 0 && (
        <Section title="Importaciones anteriores">
          <ul className="divide-y divide-line">
            {batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 py-2">
                <Link href={`${base}/import/${b.id}`} className="inline-flex min-h-8 min-w-0 items-center break-all font-semibold text-brand-text underline underline-offset-4">{b.file_name}</Link>
                {state[b.status]}
                <span className="text-sm text-muted">{formatDateTime(b.created_at)} · {b.created_by}{b.status === "committed" && ` · ${b.summary.created ?? 0} personas creadas`}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
