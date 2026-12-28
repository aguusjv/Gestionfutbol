import type { Metadata } from "next";
import Link from "next/link";
import { BalanceSummary, ChargeList, NoticeList, PaymentList } from "@/components/account-view";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { PayOnline } from "@/components/pay-online";
import { buttonClass, PageHeader, Section } from "@/components/ui";
import { today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireClub } from "@/lib/session";
import { isOnlineAvailable, listMyOpenOnline } from "@/modules/online/service";
import { informTransfer } from "@/modules/payments/actions";
import { getPortalAccount } from "@/modules/payments/service";
import { listPortalPeople } from "@/modules/people/service";

export const metadata: Metadata = { title: "Cuenta" };

export default async function PortalAccount({ params }: PageProps<"/portal/[club]/account">) {
  const { club, context } = await requireClub((await params).club);
  const [account, people, online, waiting] = await Promise.all([getPortalAccount(context), listPortalPeople(context), isOnlineAvailable(context), listMyOpenOnline(context)]);
  const me = people.find((p) => p.is_me);
  const open = account.charges.filter((c) => !c.voided && c.balance_minor > 0n).reverse();
  const paid = account.charges.filter((c) => !c.voided && c.balance_minor === 0n);
  return (
    <>
      <PageHeader title="Cuotas y pagos" back={{ href: `/portal/${club.slug}`, label: "Mi familia" }} />
      <div className="mb-8"><BalanceSummary account={account} /></div>
      <Section title="Para pagar"><ChargeList charges={open} slug={club.slug} empty="Estás al día." />
        {waiting.map((w) => (
          <p key={w.id} className="mt-3 rounded-md bg-warn-soft px-3 py-2 text-warn">Tenés un pago de {formatMoney(w.amount_minor)} {w.status === "pending" ? "en proceso" : "en revisión"}. <Link href={`/portal/${club.slug}/account/online/${w.id}`} className="font-semibold underline underline-offset-4">Ver cómo está</Link></p>
        ))}
        {online && me && open.length > 0 && <PayOnline slug={club.slug} charges={open} total={account.balance} />}
      </Section>
      {me && (
        <Section id="transferencia" title="Informar una transferencia" description="Avisale al club que transferiste. El saldo cambia cuando tesorería confirma que entró.">
          {account.notices.length > 0 && <NoticeList notices={account.notices.slice(0, 5)} />}
          <details className="mt-3">
            <summary className={buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden")}>Ya transferí</summary>
            <ActionForm action={informTransfer.bind(null, club.slug)} resetOnSuccess className="mt-4 grid gap-4">
              <input type="hidden" name="personId" value={me.id} />
              <FormField label="Importe" name="amount" inputMode="decimal" autoComplete="off" hint="Por ejemplo: 10.000" />
              <FormField label="Fecha de la transferencia" name="paidOn" type="date" defaultValue={today()} max={today()} />
              <FormField label="Número de operación" name="reference" maxLength={120} />
              <FormField label="Comprobante" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="py-2" hint="PDF, JPG o PNG de hasta 4 MB. Alcanza con el número o con el archivo." />
              <Submit className="justify-self-start">Enviar aviso</Submit>
            </ActionForm>
          </details>
        </Section>
      )}
      <Section title="Pagos y recibos"><PaymentList payments={account.payments} slug={club.slug} empty="Todavía no hay pagos a tu nombre." /></Section>
      {paid.length > 0 && <Section title="Cuotas pagadas"><ChargeList charges={paid} slug={club.slug} empty="" /></Section>}
    </>
  );
}
