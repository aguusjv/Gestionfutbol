import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { formatDate, formatDateTime, today } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { closeAccount, reopenClosing, setCashAccountActive, setOpening } from "@/modules/treasury/actions";
import { accountKinds } from "@/modules/treasury/schema";
import { getCashAccount, listClosings } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Caja" };

const wide = "grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2";

export default async function CashAccountPage({ params }: PageProps<"/app/[club]/treasury/accounts/[id]">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug, "cash.read");
  const account = await loadOr404(id, () => getCashAccount(context, id));
  const closings = await listClosings(context, id);
  const base = `/app/${club.slug}/treasury`;
  const manage = can("cash.manage");
  return (
    <>
      <div className="mb-8">
        <h2 className="text-2xl">{account.name} {!account.is_active && <Badge>Inactiva</Badge>}</h2>
        <p className="text-sm text-muted">{accountKinds[account.kind]}. {account.closed_through ? `Cerrada hasta el ${formatDate(account.closed_through)}` : "Sin cierres"}</p>
        <p className={`mt-2 text-4xl font-bold tabular-nums [font-stretch:80%] ${account.balance < 0n ? "text-danger" : ""}`}>{formatMoney(account.balance)}</p>
        <div className="mt-3 flex flex-wrap items-start gap-2">
          <Link href={`${base}/movements?account=${id}`} className={buttonClass("secondary")}>Ver movimientos</Link>
          {account.kind !== "cash" && <Link href={`${base}/reconcile?account=${id}`} className={buttonClass("secondary")}>Conciliar</Link>}
          {manage && (
            <ActionForm action={setCashAccountActive.bind(null, slug)} className="grid gap-2">
              <input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={String(!account.is_active)} />
              <Submit variant="ghost" className="px-4">{account.is_active ? "Desactivar" : "Activar"}</Submit>
            </ActionForm>
          )}
        </div>
      </div>

      {manage && !account.has_opening && !account.closed_through && (
        <Section title="Saldo inicial" description="Lo que había en esta caja cuando el club empezó a usar el sistema.">
          <ActionForm action={setOpening.bind(null, slug)} className={wide}>
            <input type="hidden" name="accountId" value={id} /><input type="hidden" name="key" value={randomUUID()} />
            <FormField label="Importe" name="amount" id="opening-amount" inputMode="decimal" autoComplete="off" />
            <FormField label="A la fecha" name="occurredOn" type="date" defaultValue={today()} max={today()} />
            <Submit variant="secondary" className="justify-self-start">Cargar saldo</Submit>
          </ActionForm>
        </Section>
      )}

      {manage && (
        <Section title="Cerrar la caja" description={account.kind === "cash" ? "Contá la plata y compará con lo registrado." : "Compará con el saldo que muestra el banco a esa fecha."}>
          <ActionForm action={closeAccount.bind(null, slug)} resetOnSuccess className={wide}>
            <input type="hidden" name="accountId" value={id} />
            <FormField label="Cerrar hasta el" name="throughOn" type="date" defaultValue={today()} max={today()} hint="Incluye los movimientos de ese día." />
            <FormField label={account.kind === "cash" ? "Contaste" : "Saldo del extracto"} name="counted" inputMode="decimal" autoComplete="off" hint="Por ejemplo: 350.000" />
            <div className="sm:col-span-2"><FormField label="Observaciones" name="notes" maxLength={500} hint="Obligatorias si hay diferencia." /></div>
            <Submit className="justify-self-start">Comparar</Submit>
          </ActionForm>
        </Section>
      )}

      <Section title="Cierres">
        {closings.length === 0 ? <Empty title="Todavía no hay cierres." /> : (
          <ul className="divide-y divide-line">
            {closings.map((k) => (
              <li key={k.id} className="py-3">
                <div className="grid grid-cols-[1fr_auto] gap-x-4">
                  <div>
                    <p><strong>Hasta el {formatDate(k.through_on)}</strong> {k.reopened_at ? <Badge>Reabierto</Badge> : k.difference_minor === 0n ? <Badge tone="ok">Coincide</Badge>
                      : <Badge tone="warn">{k.difference_minor < 0n ? "Faltan" : "Sobran"} {formatMoney(k.difference_minor < 0n ? -k.difference_minor : k.difference_minor)}</Badge>}</p>
                    <p className="text-sm text-muted">{k.author ?? "Sin datos de quién cerró"}, {formatDateTime(k.created_at)}. Esperado: {formatMoney(k.expected_minor)}</p>
                    {k.notes && <p>{k.notes}</p>}
                    {k.reopen_reason && <p className="text-sm">Se reabrió: {k.reopen_reason}</p>}
                  </div>
                  <p className={`font-semibold tabular-nums ${k.reopened_at ? "line-through" : ""}`}>{formatMoney(k.counted_minor)}</p>
                </div>
                {can("cash.reopen") && k.is_last && <ConfirmAction action={reopenClosing.bind(null, slug)} fields={{ id: k.id }} label="Reabrir"
                  question="Se podrán cargar movimientos en ese período y se devuelve el ajuste, si lo hubo. Queda registrado quién lo hizo." reason="Motivo" confirmLabel="Reabrir cierre" />}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
