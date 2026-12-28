import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { StatusBadge } from "@/components/expense-list";
import { Badge, buttonClass, Section } from "@/components/ui";
import { formatDate, formatDateTime, today } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { formatMoney, moneyInput } from "@/lib/money";
import { requireStaffSomewhere } from "@/lib/session";
import { addDocument, moveExpense, payExpense, removeDocument } from "@/modules/expenses/actions";
import { actions } from "@/modules/expenses/schema";
import { type ExpenseDetail, getExpense } from "@/modules/expenses/service";
import { listCashAccounts } from "@/modules/payments/service";

export const metadata: Metadata = { title: "Gasto" };

const wide = "grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2";
const accept = "application/pdf,image/jpeg,image/png";

/** Qué falta y quién lo tiene que hacer. */
function nextStep(e: ExpenseDetail) {
  switch (e.status) {
    case "draft": return "Es un borrador: todavía nadie lo revisó. Falta enviarlo a aprobar.";
    case "submitted": return e.own ? "Espera la aprobación de otra persona, porque lo pediste vos."
      : e.needs_second ? "Por su importe hacen falta dos aprobaciones de personas distintas." : "Espera la aprobación.";
    case "observed": return "Volvió con observaciones. Hay que corregirlo y enviarlo de nuevo.";
    case "approved": return e.pending_minor > 0n ? `Tesorería tiene que pagar ${formatMoney(e.pending_minor)}.` : "Está pagado. Falta cargar los comprobantes y rendirlo.";
    case "settling": return "La rendición espera que la revise otra persona.";
    case "settled": return "Pagado y rendido. No queda nada por hacer.";
    case "rejected": return "No se aprobó. Si hace falta, se pide de nuevo.";
    case "cancelled": return "Se canceló sin gastar. No ocupa presupuesto.";
  }
}

export default async function ExpensePage({ params }: PageProps<"/app/[club]/expenses/[id]">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaffSomewhere(slug, "budgets.read");
  const e = await loadOr404(id, () => getExpense(context, id));
  const accounts = e.can.pay ? (await listCashAccounts(context)).filter((a) => a.is_active) : [];
  const base = `/app/${club.slug}/expenses`;
  const api = `/api/clubs/${club.slug}`;
  const move = moveExpense.bind(null, slug);
  const editable = e.can.request && (e.status === "draft" || e.status === "observed");
  const approved = ["approved", "settling", "settled"].includes(e.status);
  const shortBudget = e.available_minor < e.amount_minor;
  const quotes = e.documents.filter((d) => d.kind === "quote");
  const receipts = e.documents.filter((d) => d.kind === "receipt");
  const gap = e.paid_minor - e.receipts_minor;
  const canSettle = e.can.request && e.status === "approved" && e.pending_minor === 0n && e.paid_minor > 0n;
  const figures: [string, bigint][] = approved
    ? [["Aprobado", e.amount_minor - e.released_minor], ["Pagado", e.paid_minor], ["Falta pagar", e.pending_minor], ["Con comprobante", e.receipts_minor]]
    : [["Pedido", e.amount_minor], ["Disponible en el presupuesto", e.available_minor]];
  return (
    <>
      <div className="mb-8">
        <p className="text-sm text-muted">Gasto N.º {e.number}</p>
        <h2 className="text-2xl">{e.title}</h2>
        <p className="mt-1"><StatusBadge status={e.status} /> <span className="text-sm">{nextStep(e)}</span></p>
        <dl className="mt-4 grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
          {figures.map(([label, value]) => (
            <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className={`text-2xl font-bold tabular-nums [font-stretch:80%] ${value < 0n ? "text-danger" : ""}`}>{formatMoney(value)}</dd></div>
          ))}
        </dl>
        <p className="mt-4 max-w-prose whitespace-pre-line">{e.reason}</p>
        <p className="mt-2 text-sm text-muted">
          <Link href={`${base}/budgets/${e.budget_id}`} className="text-brand-text underline underline-offset-4">{e.budget}</Link>{e.sport && ` (${e.sport})`}. {e.category}.
          {e.event && <> <Link href={`${base}/events/${e.event_id}`} className="text-brand-text underline underline-offset-4">{e.event}</Link>.</>}
          {e.supplier && ` Proveedor: ${e.supplier}.`}{e.needed_on && ` Para el ${formatDate(e.needed_on)}.`} Pidió {e.requester}.
        </p>
        {e.released_minor > 0n && e.status !== "cancelled" && <p className="mt-2 text-sm">Se pidieron {formatMoney(e.amount_minor)} y se liberaron {formatMoney(e.released_minor)} que no se gastaron.</p>}

        <div className="mt-4 flex flex-wrap items-start gap-2">
          {editable && (
            <ActionForm action={move} className="grid gap-2">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="submit" />
              <Submit>Enviar a aprobar</Submit>
            </ActionForm>
          )}
          {e.can.approve && (
            <ActionForm action={move} className="grid gap-2">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="approve" />
              <Submit>Aprobar {formatMoney(e.amount_minor)}</Submit>
            </ActionForm>
          )}
          {editable && <Link href={`${base}/${id}/edit`} className={buttonClass("secondary")}>Editar</Link>}
          <a href={`${api}/expenses/${id}`} className={buttonClass("secondary")}>Descargar expediente (PDF)</a>
        </div>
        {e.status === "submitted" && shortBudget && <p className="mt-3 max-w-prose rounded-md bg-warn-soft px-3 py-2 text-sm font-semibold text-warn">No alcanza el presupuesto: quedan {formatMoney(e.available_minor)}. Para aprobarlo hace falta una ampliación.</p>}
        <div className="mt-2 flex flex-wrap items-start gap-x-6">
          {e.can.approve && <>
            <ConfirmAction action={move} fields={{ id, action: "observe" }} label="Pedir cambios" question="Vuelve a quien lo pidió para que lo corrija." confirmLabel="Devolver" reason="Qué hay que cambiar" />
            <ConfirmAction action={move} fields={{ id, action: "reject" }} label="Rechazar" question="Queda cerrado. Si hace falta, se pide de nuevo." confirmLabel="Rechazar el gasto" reason="Motivo" />
          </>}
          {e.can.request && ["draft", "submitted", "observed"].includes(e.status) &&
            <ConfirmAction action={move} fields={{ id, action: "withdraw" }} label="Cancelar el pedido" question="No se puede volver a enviar." confirmLabel="Sí, cancelar" />}
          {e.can.release && <ConfirmAction action={move} fields={{ id, action: "release" }} label={e.paid_minor > 0n ? "Liberar lo que no se va a gastar" : "Cancelar el gasto"}
            question={`Vuelven ${formatMoney(e.pending_minor)} al presupuesto. ${e.paid_minor > 0n ? "Lo ya pagado no cambia." : ""}`} confirmLabel="Liberar" reason="Motivo" />}
        </div>
      </div>

      {e.can.pay && (
        <Section title="Pagar" description="Sale de la caja y baja lo que falta pagar. Se puede pagar en partes.">
          {/* La clave cambia con cada pago: repetir el envío no paga dos veces. */}
          <ActionForm key={String(e.pending_minor)} action={payExpense.bind(null, slug)} className={wide}>
            <input type="hidden" name="requestId" value={id} /><input type="hidden" name="key" value={randomUUID()} />
            <FormField label="Importe" name="amount" id="pay-amount" inputMode="decimal" autoComplete="off" defaultValue={moneyInput(e.pending_minor)} />
            <FormSelect label="Sale de" name="cashAccountId" defaultValue="" placeholder="Elegí" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
            <FormField label="Fecha" name="occurredOn" type="date" defaultValue={today()} max={today()} />
            <FormField label="Referencia (opcional)" name="reference" maxLength={120} hint="Número de operación o recibo." />
            <div className="sm:col-span-2"><FormField label="Comprobante del pago (opcional)" name="file" id="pay-file" type="file" accept={accept} className="py-2" hint="PDF, JPG o PNG de hasta 4 MB." /></div>
            <Submit className="justify-self-start">Registrar pago</Submit>
          </ActionForm>
        </Section>
      )}

      {e.payments.length > 0 && (
        <Section title="Pagos">
          <ul className="divide-y divide-line">
            {e.payments.map((p) => (
              <li key={p.id} className="flex min-h-11 items-center justify-between gap-4 py-1">
                <span>{formatDate(p.occurred_on)}{p.reference && `, ref. ${p.reference}`} {p.reversed && <Badge tone="danger">Revertido</Badge>}{" "}
                  {p.has_file && <a href={`${api}/expense-files/${p.id}`} target="_blank" className="text-brand-text underline underline-offset-4">Ver comprobante</a>}</span>
                <span className={`tabular-nums ${p.reversed ? "line-through" : "font-semibold"}`}>{formatMoney(p.amount_minor)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(editable || quotes.length > 0) && (
        <Section title="Presupuestos del proveedor">
          <Documents api={api} slug={slug} documents={quotes} removable={editable} empty="No se adjuntó ninguno." />
          {editable && (
            <ActionForm action={addDocument.bind(null, slug)} resetOnSuccess className={`${wide} mt-4`}>
              <input type="hidden" name="requestId" value={id} /><input type="hidden" name="kind" value="quote" />
              <FormField label="Descripción" name="description" id="quote-description" maxLength={200} hint="Por ejemplo: cotización de la empresa de micros" />
              <FormField label="Archivo" name="file" id="quote-file" type="file" accept={accept} className="py-2" hint="PDF, JPG o PNG de hasta 4 MB." />
              <Submit variant="secondary" className="justify-self-start">Adjuntar</Submit>
            </ActionForm>
          )}
        </Section>
      )}

      {approved && (
        <Section title="Rendición" description="Rendir es mostrar en qué se gastó. No mueve plata de la caja.">
          <Documents api={api} slug={slug} documents={receipts} removable={e.can.request && e.status === "approved"} empty="Todavía no se cargaron comprobantes." />
          {e.paid_minor > 0n && gap !== 0n && <p className="mt-3 text-sm">{gap > 0n ? `Faltan comprobantes por ${formatMoney(gap)}.` : `Los comprobantes superan lo pagado en ${formatMoney(-gap)}.`}</p>}
          {e.can.request && e.status === "approved" && (
            <ActionForm action={addDocument.bind(null, slug)} resetOnSuccess className={`${wide} mt-4`}>
              <input type="hidden" name="requestId" value={id} /><input type="hidden" name="kind" value="receipt" />
              <FormField label="Qué se pagó" name="description" id="receipt-description" maxLength={200} />
              <FormField label="Importe" name="amount" id="receipt-amount" inputMode="decimal" autoComplete="off" />
              <FormField label="Fecha" name="issuedOn" type="date" defaultValue={today()} max={today()} />
              <FormField label="Número (opcional si subís el archivo)" name="number" maxLength={60} />
              <div className="sm:col-span-2"><FormField label="Archivo (opcional si ponés el número)" name="file" id="receipt-file" type="file" accept={accept} className="py-2" hint="PDF, JPG o PNG de hasta 4 MB." /></div>
              <Submit variant="secondary" className="justify-self-start">Agregar comprobante</Submit>
            </ActionForm>
          )}
          {canSettle && receipts.length > 0 && (
            <ActionForm action={move} className="mt-6 grid max-w-2xl gap-4">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="settle" />
              <FormField label={gap > 0n ? "Explicá la diferencia" : "Observaciones (opcional)"} name="reason" id="settle-note" maxLength={500} />
              <Submit className="justify-self-start">Presentar la rendición</Submit>
            </ActionForm>
          )}
          <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-2">
            {e.can.review && (
              <ActionForm action={move} className="grid gap-2">
                <input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="accept" />
                <Submit>Aprobar la rendición</Submit>
              </ActionForm>
            )}
            {e.can.returnBack && <ConfirmAction action={move} fields={{ id, action: "return" }} label="Devolver la rendición" question="Se puede corregir y presentar otra vez." confirmLabel="Devolver" reason="Qué falta o qué está mal" />}
          </div>
        </Section>
      )}

      {e.history.length > 0 && (
        <Section title="Recorrido">
          <ol className="divide-y divide-line">
            {e.history.map((h) => (
              <li key={h.id} className="py-2">
                <p><strong>{h.actor}</strong>: {actions[h.action].toLowerCase()}{h.amount_minor !== null && ` (${formatMoney(h.amount_minor)})`}</p>
                {h.note && <p>«{h.note}»</p>}
                <p className="text-sm text-muted">{formatDateTime(h.created_at)}</p>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}

function Documents({ api, slug, documents, removable, empty }: { api: string; slug: string; documents: ExpenseDetail["documents"]; removable: boolean; empty: string }) {
  if (documents.length === 0) return <p className="text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {documents.map((d) => (
        <li key={d.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-2">
          <div>
            <p>{d.description}</p>
            <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted">
              {d.issued_on && <span>{formatDate(d.issued_on)}{d.number && `, N.º ${d.number}`}</span>}
              {d.has_file && <a href={`${api}/expense-files/${d.id}`} target="_blank" className="inline-flex min-h-8 items-center text-brand-text underline underline-offset-4">Ver archivo</a>}
            </p>
          </div>
          <div className="text-right">
            {d.amount_minor !== null && <p className="font-semibold tabular-nums">{formatMoney(d.amount_minor)}</p>}
            {removable && (
              <ActionForm action={removeDocument.bind(null, slug)}>
                <input type="hidden" name="id" value={d.id} />
                <Submit variant="ghost">Quitar<span className="sr-only"> {d.description}</span></Submit>
              </ActionForm>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
