import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/action-form";
import { ChoosePersonForm } from "@/components/choose-person-form";
import { buttonClass, Empty } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { identifyEntry } from "@/modules/payments/actions";
import { searchPeople } from "@/modules/people/actions";
import { reverseMovement } from "@/modules/treasury/actions";
import { listUnidentified } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Cobros sin identificar" };

export default async function UnidentifiedPage({ params, searchParams }: PageProps<"/app/[club]/treasury/unidentified">) {
  const { club, context, can } = await requireStaff((await params).club, "cash.read");
  const { assign } = await searchParams;
  const entries = await listUnidentified(context);
  const page = `/app/${club.slug}/treasury/unidentified`;
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-muted">Plata que ya está en la caja y falta saber de quién es. Al asignarla baja la deuda y sale el recibo, sin sumar de nuevo.</p>
        {can("cash.manage") && <Link href={`/app/${club.slug}/treasury/new/unidentified`} className={buttonClass("secondary")}>Registrar un cobro</Link>}
      </div>
      {entries.length === 0 ? <Empty title="No hay cobros sin identificar." /> : (
        <ul className="divide-y divide-line border-y border-line">
          {entries.map((e) => (
            <li key={e.id} className="py-3">
              <div className="grid grid-cols-[1fr_auto] gap-x-4">
                <div>
                  <p className="font-semibold">{e.description}</p>
                  <p className="text-sm text-muted">{formatDate(e.occurred_on)}, {e.account}{e.counterpart && `. ${e.counterpart}`}{e.reference && `. Ref. ${e.reference}`}</p>
                </div>
                <p className="text-xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(e.amount_minor)}</p>
              </div>
              {assign === e.id && can("payments.manage") && can("people.read") ? (
                <div className="mt-3 rounded-md border border-line bg-surface p-4">
                  <ChoosePersonForm action={identifyEntry.bind(null, club.slug)} search={searchPeople.bind(null, club.slug)} submitLabel="Revisar">
                    <input type="hidden" name="entryId" value={e.id} /><input type="hidden" name="key" value={randomUUID()} />
                  </ChoosePersonForm>
                  <Link href={page} className={buttonClass("ghost", "mt-2")}>Cancelar</Link>
                </div>
              ) : (
                <div className="flex flex-wrap items-start gap-x-6">
                  {can("payments.manage") && can("people.read") && <Link href={`${page}?assign=${e.id}`} scroll={false} className={buttonClass("ghost")}>Asignar a quien pagó</Link>}
                  {can("cash.manage") && <ConfirmAction action={reverseMovement.bind(null, club.slug)} fields={{ id: e.id, origin: "entry" }} label="Revertir"
                    question="Usalo si se cargó por error o se devolvió la plata. La caja registra la salida." reason="Motivo" confirmLabel="Revertir cobro" />}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
