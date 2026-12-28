import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, Section, Select } from "@/components/ui";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { listSports } from "@/modules/tenants/service";
import { ignoreLine, importStatement, matchExact, matchLine, recordLine, releaseLine, removeStatement } from "@/modules/treasury/actions";
import { getReconciliation, type LooseMovement } from "@/modules/treasury/reconcile";
import { filterSchema } from "@/modules/treasury/schema";
import { listCashBalances, listFinancialCategories } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Conciliación" };

const what = (m: Pick<LooseMovement, "concept" | "detail">) => `${m.concept}${m.detail ? `, ${m.detail}` : ""}`;

export default async function ReconcilePage({ params, searchParams }: PageProps<"/app/[club]/treasury/reconcile">) {
  const { club, context, can } = await requireStaff((await params).club, "cash.read");
  const accounts = (await listCashBalances(context)).filter((a) => a.kind !== "cash");
  const wanted = filterSchema.parse(await searchParams).account;
  const account = accounts.find((a) => a.id === wanted) ?? accounts[0];
  if (!account) return <Empty title="No hay cuentas bancarias ni billeteras.">Agregá una desde Cajas.</Empty>;
  const [data, categories, sports] = await Promise.all([getReconciliation(context, account.id), listFinancialCategories(context), listSports(context)]);
  const manage = can("cash.manage");
  const slug = club.slug;
  return (
    <>
      {accounts.length > 1 && (
        <form className="mb-6 flex max-w-md items-end gap-3">
          <div className="flex-1"><Select key={account.id} label="Cuenta" name="account" defaultValue={account.id} options={accounts.map((a) => ({ value: a.id, label: a.name }))} /></div>
          <button className={buttonClass("secondary")}>Ver</button>
        </form>
      )}
      <Section title={`Extracto de ${account.name}`} description="Descargá los movimientos desde tu banco en CSV o Excel y subilos. Si dos extractos se superponen, lo repetido no se carga de nuevo.">
        {manage && (
          <ActionForm action={importStatement.bind(null, slug)} resetOnSuccess className="grid max-w-xl gap-3">
            <input type="hidden" name="accountId" value={account.id} />
            <FormField label="Archivo" name="file" type="file" accept=".csv,.xlsx" className="py-2" hint="Tiene que tener Fecha e Importe, o Fecha, Débito y Crédito." />
            <Submit className="justify-self-start">Subir extracto</Submit>
          </ActionForm>
        )}
      </Section>

      <Section title={data.total ? `Por resolver: ${data.total.toLocaleString("es-AR")}` : "Por resolver"}>
        {data.total === 0 ? <Empty title={data.statements.length ? "Todo lo que muestra el extracto está conciliado." : "Todavía no subiste un extracto."} /> : (
          <>
            {manage && (
              <ActionForm action={matchExact.bind(null, slug)} className="mb-4 flex flex-wrap items-center gap-3">
                <input type="hidden" name="accountId" value={account.id} />
                <Submit variant="secondary">Conciliar las coincidencias únicas</Submit>
              </ActionForm>
            )}
            <ul className="divide-y divide-line border-y border-line">
              {data.pending.map((l) => {
                const incoming = l.amount_minor > 0n;
                const options = categories.filter((c) => c.is_active && c.kind === (incoming ? "income" : "expense")).map((c) => ({ value: c.id, label: c.name }));
                return (
                  <li key={l.id} className="py-3">
                    <div className="grid grid-cols-[1fr_auto] gap-x-4">
                      <div className="min-w-0"><p className="break-words font-semibold">{l.description}</p><p className="text-sm text-muted">{formatDate(l.occurred_on)}{l.reference && `. Ref. ${l.reference}`}</p></div>
                      <p className={`whitespace-nowrap font-semibold tabular-nums ${incoming ? "text-ok" : ""}`}>{incoming && "+"}{formatMoney(l.amount_minor)}</p>
                    </div>
                    {manage && (
                      <>
                        {l.candidates.map((c) => (
                          <ActionForm key={c.id} action={matchLine.bind(null, slug)} className="mt-1 flex flex-wrap items-center justify-between gap-x-4 rounded-md bg-surface px-3">
                            <input type="hidden" name="id" value={l.id} /><input type="hidden" name="movementId" value={c.id} />
                            <span className="py-2">{what(c)} <span className="text-sm text-muted">{formatDate(c.occurred_on)}</span></span>
                            <Submit variant="ghost">Es este</Submit>
                          </ActionForm>
                        ))}
                        <div className="flex flex-wrap items-start gap-x-6">
                          <details>
                            <summary className={buttonClass("ghost", "list-none [&::-webkit-details-marker]:hidden")}>{incoming ? "Registrar como ingreso" : "Registrar como gasto"}</summary>
                            <ActionForm action={recordLine.bind(null, slug)} className="mt-1 grid max-w-xl items-start gap-3 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
                              <input type="hidden" name="lineId" value={l.id} />
                              <FormSelect label="Concepto" name="categoryId" id={`category-${l.id}`} defaultValue="" placeholder={incoming ? "Cobro sin identificar" : "Elegí"} options={options} />
                              <FormSelect label="Disciplina (opcional)" name="sportId" id={`sport-${l.id}`} placeholder="Todo el club" options={sports.filter((s) => s.is_active).map((s) => ({ value: s.id, label: s.name }))} />
                              <FormField label="Detalle" name="description" id={`description-${l.id}`} defaultValue={l.description.slice(0, 200)} maxLength={200} />
                              <div className="sm:col-span-2"><Submit variant="secondary">Registrar y conciliar</Submit></div>
                            </ActionForm>
                          </details>
                          <ConfirmAction action={ignoreLine.bind(null, slug)} fields={{ id: l.id }} label="Descartar" question="El renglón deja de aparecer como pendiente. No cambia el saldo." reason="Motivo" confirmLabel="Descartar renglón" />
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
            {data.total > data.pending.length && <p className="mt-2 text-sm text-muted">Se muestran los primeros {data.pending.length}. Al resolverlos aparecen los siguientes.</p>}
          </>
        )}
      </Section>

      {data.loose.length > 0 && (
        <Section title="Registrado acá, pero no en el extracto" description="Movimientos de las mismas fechas que el banco no muestra. Puede ser una transferencia que no entró o una caja mal elegida.">
          <ul className="divide-y divide-line">
            {data.loose.map((m) => (
              <li key={m.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-2"><span>{what(m)} <span className="text-sm text-muted">{formatDate(m.occurred_on)}</span></span><span className="tabular-nums">{formatMoney(m.amount_minor)}</span></li>
            ))}
          </ul>
        </Section>
      )}

      {data.resolved.length > 0 && (
        <Section title="Resueltos">
          <ul className="divide-y divide-line">
            {data.resolved.map((l) => (
              <li key={l.id} className="grid grid-cols-[1fr_auto] items-start gap-x-4 py-2">
                <div className="min-w-0">
                  <p className="break-words">{l.description} {l.ignore_reason ? <Badge>Descartado</Badge> : <Badge tone="ok">Conciliado</Badge>}</p>
                  <p className="text-sm text-muted">{formatDate(l.occurred_on)}. {l.ignore_reason ?? (l.concept && what({ concept: l.concept, detail: l.detail }))}</p>
                  {manage && <ActionForm action={releaseLine.bind(null, slug)}><input type="hidden" name="id" value={l.id} /><Submit variant="ghost">Deshacer<span className="sr-only"> {l.description}</span></Submit></ActionForm>}
                </div>
                <span className="tabular-nums">{formatMoney(l.amount_minor)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {data.statements.length > 0 && (
        <Section title="Extractos subidos">
          <ul className="divide-y divide-line">
            {data.statements.map((s) => (
              <li key={s.id} className="py-2">
                <p className="break-words font-semibold">{s.file_name}</p>
                <p className="text-sm text-muted">{formatDateTime(s.created_at)}. {s.lines} {s.lines === 1 ? "renglón" : "renglones"}, {s.resolved} {s.resolved === 1 ? "resuelto" : "resueltos"}</p>
                {manage && s.resolved === 0 && <ConfirmAction action={removeStatement.bind(null, slug)} fields={{ id: s.id }} label="Quitar" question="Se borran sus renglones. Los movimientos de la caja no cambian." confirmLabel="Quitar extracto" />}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p><Link href={`/app/${slug}/treasury/accounts/${account.id}`} className="inline-flex min-h-11 items-center text-brand-text underline underline-offset-4">Ir a los cierres de {account.name}</Link></p>
    </>
  );
}
