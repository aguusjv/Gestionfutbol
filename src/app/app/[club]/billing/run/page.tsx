import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { buttonClass, Empty, Section, Select } from "@/components/ui";
import { formatDate, today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { formatPeriod, periodOf, periodOptions } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { generateRun } from "@/modules/billing/actions";
import { previewRun } from "@/modules/billing/service";

export const metadata: Metadata = { title: "Generar cuotas" };

const SHOWN = 100;

export default async function RunPage({ params, searchParams }: PageProps<"/app/[club]/billing/run">) {
  const { club, context } = await requireStaff((await params).club, "charges.manage");
  const query = await searchParams;
  const options = periodOptions(today(), -12, 1).reverse();
  const period = options.find((o) => o.value === query.period)?.value ?? periodOf(today());
  const created = /^\d{1,6}$/.test(String(query.created)) ? Number(query.created) : 0;
  const plan = await previewRun(context, period);
  const count = plan.lines.length;
  return (
    <>
      <form className="mb-6 flex max-w-md items-end gap-3">
        <div className="flex-1"><Select key={period} label="Mes" name="period" defaultValue={period} options={options} /></div>
        <button className={buttonClass("secondary")}>Ver</button>
      </form>
      {created > 0 && <p role="status" className="mb-6 rounded-md bg-ok-soft px-3 py-2 font-semibold text-ok">Listo: se {created === 1 ? "generó 1 cuota" : `generaron ${created.toLocaleString("es-AR")} cuotas`} de {formatPeriod(period)}.</p>}

      {plan.missing.length > 0 && (
        <div className="mb-6 rounded-md bg-warn-soft px-4 py-3 text-warn">
          <p className="font-semibold">Hay quienes no se van a cobrar porque les falta una tarifa:</p>
          <ul className="list-disc pl-5">{plan.missing.map((m) => <li key={m.label}>{m.label}: {m.count} {m.count === 1 ? "persona" : "personas"}</li>)}</ul>
          <Link href={`/app/${club.slug}/billing/fees`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Ir a tarifas</Link>
        </div>
      )}

      {count === 0 ? (
        <Empty title={plan.existing > 0 ? "Las cuotas de este mes ya están generadas." : "No hay cuotas para generar en este mes."}>
          {plan.existing > 0 ? "Si alguien se suma, volvé acá y vas a ver sólo lo que falta." : "Hacen falta socios o inscripciones activas, con su tarifa."}
        </Empty>
      ) : (
        <Section title={`Vista previa de ${formatPeriod(period)}`} description="Todavía no se generó nada. Se cobra el mes entero a cada socio e inscripción activos.">
          <dl className="mb-5 flex flex-wrap gap-x-10 gap-y-3 tabular-nums">
            {[["Cuotas nuevas", count.toLocaleString("es-AR")], ["Descuentos", formatMoney(plan.discount)], ["Total a cobrar", formatMoney(plan.net)], ["Vencen el", formatDate(plan.dueOn)]].map(([label, value]) => (
              <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="text-2xl font-bold [font-stretch:80%]">{value}</dd></div>
            ))}
          </dl>
          {plan.existing > 0 && <p className="mb-4 text-muted">Hay {plan.existing.toLocaleString("es-AR")} que ya tenían su cuota y no se repiten.</p>}
          <ActionForm action={generateRun.bind(null, club.slug)} className="mb-6 grid justify-items-start gap-3">
            <input type="hidden" name="period" value={period} /><input type="hidden" name="signature" value={plan.signature} />
            <Submit>{count === 1 ? "Generar 1 cuota" : `Generar ${count.toLocaleString("es-AR")} cuotas`}</Submit>
          </ActionForm>
          <ul className="divide-y divide-line border-t border-line">
            {plan.lines.slice(0, SHOWN).map((l) => (
              <li key={l.sourceId} className="grid grid-cols-[1fr_auto] gap-x-4 py-2">
                <div><span className="font-semibold">{l.person}</span> <span>{l.description}</span>{l.discount > 0n && <span className="block text-sm text-muted">{formatMoney(l.gross)} menos {formatMoney(l.discount)}. {l.discountLabel}</span>}</div>
                <span className="tabular-nums">{formatMoney(l.gross - l.discount)}</span>
              </li>
            ))}
          </ul>
          {count > SHOWN && <p className="mt-2 text-sm text-muted">Se muestran {SHOWN} de {count.toLocaleString("es-AR")}.</p>}
        </Section>
      )}
    </>
  );
}
