import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { env } from "@/lib/env";
import { formatDate, formatDateTime, today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { DomainError, type ErrorCode } from "@/lib/errors";
import { connectOnline, disconnectOnline, pauseOnline, refundOnline, resolveIssue } from "@/modules/online/actions";
import { issues, onlineStatuses } from "@/modules/online/schema";
import { getConnection, listOnlinePayments } from "@/modules/online/service";

export const metadata: Metadata = { title: "Pago en línea" };
const shown: ErrorCode[] = ["connection_invalid", "connection_exists", "account_in_use", "online_failed", "forbidden"];

export default async function OnlinePage({ params, searchParams }: PageProps<"/app/[club]/billing/online">) {
  const { club, context } = await requireStaff((await params).club, "payments.online");
  const query = await searchParams;
  const page = Math.max(1, Number(query.page) || 1);
  const [connection, { rows, pages }] = await Promise.all([getConnection(context), listOnlinePayments(context, page)]);
  const enabled = env().PAYMENTS_ADAPTER !== "none";
  const error = shown.find((code) => code === query.error);
  const base = `/app/${club.slug}/billing/online`;
  return (
    <>
      {enabled && <p className="mb-6 max-w-prose rounded-md bg-warn-soft px-4 py-3 text-warn"><strong>Modo de prueba.</strong> Los pagos pasan por un simulador en lugar de Mercado Pago: no se mueve dinero.</p>}
      {error && <p role="alert" className="mb-6 max-w-prose rounded-md bg-danger-soft px-4 py-3 font-semibold text-danger">{new DomainError(error).message}</p>}
      {query.ok === "1" && connection && <p role="status" className="mb-6 max-w-prose rounded-md bg-ok-soft px-4 py-3 font-semibold text-ok">La cuenta quedó conectada. Las familias ya pueden pagar desde el portal.</p>}

      <Section title="Cuenta del club" description="Las familias pagan en la cuenta de Mercado Pago del club. La plataforma no recibe ese dinero ni ve los datos de las tarjetas.">
        {!enabled ? <Empty title="El pago en línea no está habilitado en este servidor." /> : !connection ? (
          <ActionForm action={connectOnline.bind(null, club.slug)}><Submit>Conectar Mercado Pago</Submit></ActionForm>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-x-3"><strong>Cuenta {connection.provider_user_id}</strong>
              {connection.is_paused ? <Badge tone="warn">Pausada</Badge> : <Badge tone="ok">Recibiendo pagos</Badge>}{connection.is_test && <Badge tone="warn">De prueba</Badge>}</p>
            <p className="text-sm text-muted">La conectó {connection.connected_by} el {formatDate(today(connection.connected_at))}. Lo que entra se asienta en la caja {connection.cash}.</p>
            <div className="mt-2 flex flex-wrap items-start gap-x-6">
              <ActionForm action={pauseOnline.bind(null, club.slug)}>
                <input type="hidden" name="paused" value={String(!connection.is_paused)} />
                <Submit variant="ghost">{connection.is_paused ? "Volver a recibir pagos" : "Pausar"}</Submit>
              </ActionForm>
              <ConfirmAction action={disconnectOnline.bind(null, club.slug)} fields={{}} label="Desconectar" confirmLabel="Desconectar la cuenta"
                question="Nadie más va a poder pagar en línea. Las devoluciones y los contracargos que lleguen después no se van a asentar solos." />
            </div>
          </>
        )}
      </Section>

      <Section title="Pagos en línea" description="Se asientan solos cuando Mercado Pago confirma que la plata entró. La comisión y las retenciones van aparte, como gastos de la misma caja.">
        {rows.length === 0 ? <Empty title="Todavía no hay pagos en línea." /> : (
          <ul className="divide-y divide-line">
            {rows.map((o) => {
              const status = onlineStatuses[o.status];
              return (
                <li key={o.id} className="py-3">
                  <div className="grid grid-cols-[1fr_auto] items-start gap-x-4">
                    <div className="min-w-0">
                      <p><Link href={`/app/${club.slug}/members/${o.payer_id}/account`} className="font-semibold text-brand-text underline underline-offset-4">{o.payer}</Link> <Badge tone={status.tone}>{status.label}</Badge></p>
                      <p className="text-sm text-muted">Empezado el {formatDateTime(o.created_at)}{o.receipt_number && `. Recibo N.º ${o.receipt_number}`}</p>
                      {o.fee_minor + o.withheld_minor > 0n && o.status === "approved" && (
                        <p className="text-sm text-muted">Comisión {formatMoney(o.fee_minor)}{o.withheld_minor > 0n && `, retenciones ${formatMoney(o.withheld_minor)}`}. Netos {formatMoney(o.amount_minor - o.fee_minor - o.withheld_minor)}</p>
                      )}
                      {o.order_id && <p className="break-all text-sm text-muted">Orden {o.order_id}</p>}
                    </div>
                    <p className={`tabular-nums ${["refunded", "charged_back"].includes(o.status) ? "line-through" : "font-semibold"}`}>{formatMoney(o.amount_minor)}</p>
                  </div>
                  {o.issue && (
                    <div className={o.open_issue ? "mt-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn" : "text-sm text-muted"}>
                      <p>{o.issue === "partial_refund" ? `Se devolvieron ${formatMoney(o.refunded_minor)}. ` : ""}{issues[o.issue]}</p>
                      {o.issue_note && <p>Revisado: {o.issue_note}</p>}
                    </div>
                  )}
                  <div className="flex flex-wrap items-start gap-x-6">
                    {o.open_issue && <ConfirmAction action={resolveIssue.bind(null, club.slug)} fields={{ id: o.id }} label="Marcar como revisado" question="Queda registrado quién lo revisó y qué se hizo. No mueve dinero." reason="Qué se hizo" confirmLabel="Cerrar la revisión" />}
                    {o.status === "approved" && connection && <ConfirmAction action={refundOnline.bind(null, club.slug)} fields={{ id: o.id }} label="Devolver" reason="Motivo" confirmLabel="Devolver el pago entero"
                      question={`Mercado Pago le devuelve ${formatMoney(o.amount_minor)} a quien pagó y las cuotas vuelven a deberse. No se puede deshacer.`} />}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Páginas" className="mt-4 flex items-center gap-4">
            {page > 1 && <Link href={`${base}?page=${page - 1}`} className={buttonClass("secondary")}>Anterior</Link>}
            <span>Página {page} de {pages}</span>
            {page < pages && <Link href={`${base}?page=${page + 1}`} className={buttonClass("secondary")}>Siguiente</Link>}
          </nav>
        )}
      </Section>
    </>
  );
}
