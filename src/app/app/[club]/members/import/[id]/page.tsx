import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, PageHeader, Section } from "@/components/ui";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { commitImport, discardImport, previewImport } from "@/modules/imports/actions";
import { type ImportField, importFields, type Outcome } from "@/modules/imports/rows";
import { getBatch, type ImportRow, listRows } from "@/modules/imports/service";

export const metadata: Metadata = { title: "Importación" };

const outcomes: { key: Outcome; label: string; done: string; detail: string }[] = [
  { key: "new", label: "Se van a crear", done: "Creadas", detail: "No están en el padrón." },
  { key: "invalid", label: "Con errores", done: "Con errores", detail: "No se importan. Corregilas en la planilla y volvé a subirla." },
  { key: "possible_duplicate", label: "Posibles repetidas", done: "Posibles repetidas", detail: "Se parecen a una ficha existente. No se importan." },
  { key: "repeated", label: "Repetidas en la planilla", done: "Repetidas en la planilla", detail: "Se toma sólo la primera." },
  { key: "existing", label: "Ya estaban", done: "Ya estaban", detail: "Coincide el documento. La ficha no se modifica." },
];

export default async function ImportBatchPage({ params }: PageProps<"/app/[club]/members/import/[id]">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaff(slug, "people.import");
  const batch = await loadOr404(id, (valid) => getBatch(context, valid));
  const base = `/app/${club.slug}/members`;
  const evaluated = batch.status === "preview" || batch.status === "committed";
  const groups = evaluated
    ? await Promise.all(outcomes.filter((o) => batch.summary[o.key]).map(async (o) => ({ ...o, rows: await listRows(context, id, o.key) })))
    : [];
  const ready = batch.summary.new ?? 0;
  const columns = batch.headers.map((header, i) => ({ value: String(i), label: header || `Columna ${i + 1}` }));
  const committed = batch.status === "committed";

  return (
    <>
      <PageHeader title={committed ? "Importación terminada" : "Revisar planilla"} back={{ href: `${base}/import`, label: "Importar personas" }} />
      <p className="mb-6 break-words text-muted">{batch.file_name}, {batch.rows.toLocaleString("es-AR")} {batch.rows === 1 ? "fila" : "filas"}</p>

      {batch.status === "discarded" && <p>Se descartó sin importar a nadie.</p>}

      {committed && (
        <p role="status" className="mb-6 rounded-md bg-ok-soft px-3 py-2 font-semibold text-ok">
          Se crearon {batch.summary.created ?? 0} personas{batch.summary.members ? `, ${batch.summary.members} con su número de socio` : ""}.
        </p>
      )}

      {!committed && batch.status !== "discarded" && (
        <Section title="Qué es cada columna" description="Las reconocimos por el título. Corregí las que haga falta y dejá sin elegir lo que no quieras importar.">
          <ActionForm action={previewImport.bind(null, slug, id)} key={JSON.stringify(batch.mapping)} className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>div[aria-live]]:col-span-full">
            {(Object.keys(importFields) as ImportField[]).map((field) => (
              <FormSelect key={field} name={field} label={importFields[field].label + ("required" in importFields[field] ? " (obligatorio)" : "")}
                placeholder="No importar" defaultValue={batch.mapping[field] === undefined ? "" : String(batch.mapping[field])} options={columns} />
            ))}
            <Submit variant={evaluated ? "secondary" : "primary"} className="col-span-full justify-self-start">{evaluated ? "Actualizar vista previa" : "Ver qué va a pasar"}</Submit>
          </ActionForm>
        </Section>
      )}

      {evaluated && (
        <Section title={committed ? "Resultado" : "Vista previa"}>
          <div className="grid gap-3">
            {groups.map((group) => (
              <details key={group.key} open={group.key === "invalid" || group.key === "possible_duplicate"} className="border-b border-line pb-3">
                <summary className="min-h-11 py-2">
                  <span className="text-xl font-bold tabular-nums [font-stretch:80%]">{(batch.summary[group.key] ?? 0).toLocaleString("es-AR")}</span>{" "}
                  <span className="font-semibold">{committed ? group.done : group.label}</span>{" "}
                  <span className="text-muted">{group.detail}</span>
                </summary>
                <Rows rows={group.rows} total={batch.summary[group.key] ?? 0} base={base} showErrors={group.key === "invalid"} />
              </details>
            ))}
          </div>
        </Section>
      )}

      {batch.status === "preview" && (
        <div className="flex flex-wrap items-start gap-4">
          {ready > 0 ? (
            <ActionForm action={commitImport.bind(null, slug, id)}><Submit>{ready === 1 ? "Importar 1 persona" : `Importar ${ready.toLocaleString("es-AR")} personas`}</Submit></ActionForm>
          ) : <p className="font-semibold">No hay filas nuevas para importar.</p>}
        </div>
      )}
      {(batch.status === "mapping" || batch.status === "preview") && (
        <ActionForm action={discardImport.bind(null, slug, id)} className="mt-2"><Submit variant="ghost">Descartar esta planilla</Submit></ActionForm>
      )}
      {committed && <Link href={base} className={buttonClass()}>Ver el padrón</Link>}
    </>
  );
}

function Rows({ rows, total, base, showErrors }: { rows: ImportRow[]; total: number; base: string; showErrors: boolean }) {
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.row_number} className="py-1">
            <span className="text-sm text-muted tabular-nums">Fila {r.row_number}</span>{" "}
            {r.person_id ? <Link href={`${base}/${r.person_id}`} className="inline-flex min-h-6 items-center font-semibold text-brand-text underline underline-offset-4">{r.label ?? "Ver ficha"}</Link>
              : <span className="font-semibold">{r.label}</span>}{" "}
            {r.messages.length > 0 && (showErrors ? <><Badge tone="danger">Error</Badge> {r.messages.join(" ")}</> : <span className="text-muted">{r.messages.join(" ")}</span>)}
          </li>
        ))}
      </ul>
      {total > rows.length && <p className="mt-2 text-sm text-muted">Se muestran las primeras {rows.length} de {total.toLocaleString("es-AR")}.</p>}
    </>
  );
}
