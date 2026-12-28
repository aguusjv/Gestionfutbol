import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, Section } from "@/components/ui";
import { formatDate, today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { addCashAccount, addCategory, setCategoryActive } from "@/modules/treasury/actions";
import { accountKinds } from "@/modules/treasury/schema";
import { listCashBalances, listFinancialCategories } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Tesorería" };

const summary = buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden");

export default async function TreasuryPage({ params }: PageProps<"/app/[club]/treasury">) {
  const { club, context, can } = await requireStaff((await params).club, "cash.read");
  const [accounts, categories] = await Promise.all([listCashBalances(context), listFinancialCategories(context)]);
  const base = `/app/${club.slug}/treasury`;
  const manage = can("cash.manage");
  return (
    <>
      <dl className="mb-6">
        <dt className="text-sm text-muted">Entre todas las cajas</dt>
        <dd className="text-4xl font-bold tabular-nums [font-stretch:80%]">{formatMoney(accounts.reduce((sum, a) => sum + a.balance, 0n))}</dd>
      </dl>
      {manage && (
        <div className="mb-8 flex flex-wrap gap-2">
          <Link href={`${base}/new/expense`} className={buttonClass("primary")}>Registrar gasto</Link>
          <Link href={`${base}/new/income`} className={buttonClass("secondary")}>Registrar ingreso</Link>
          <Link href={`${base}/new/transfer`} className={buttonClass("secondary")}>Pasar entre cajas</Link>
        </div>
      )}
      <Section title="Cajas">
        <ul className="divide-y divide-line">
          {accounts.map((a) => (
            <li key={a.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-2">
              <div>
                <Link href={`${base}/accounts/${a.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{a.name}</Link>{" "}
                {!a.is_active && <Badge>Inactiva</Badge>}
                <p className="text-sm text-muted">{accountKinds[a.kind]}. {a.closed_through ? `Cerrada hasta el ${formatDate(a.closed_through)}` : "Sin cierres"}</p>
                <p className="flex flex-wrap gap-x-4 text-sm">
                  {a.pending_lines > 0 && <Link className="inline-flex min-h-8 items-center text-warn underline underline-offset-4" href={`${base}/reconcile?account=${a.id}`}>{a.pending_lines} sin conciliar</Link>}
                  {a.unidentified > 0 && <Link className="inline-flex min-h-8 items-center text-warn underline underline-offset-4" href={`${base}/unidentified`}>{a.unidentified} sin identificar</Link>}
                </p>
              </div>
              <span className={`text-xl font-bold tabular-nums [font-stretch:80%] ${a.balance < 0n ? "text-danger" : ""}`}>{formatMoney(a.balance)}</span>
            </li>
          ))}
        </ul>
        {manage && (
          <details className="mt-4">
            <summary className={summary}>Agregar una caja</summary>
            <ActionForm action={addCashAccount.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
              <input type="hidden" name="key" value={randomUUID()} />
              <FormField label="Nombre" name="name" id="account-name" maxLength={60} />
              <FormSelect label="Tipo" name="kind" id="account-kind" options={Object.entries(accountKinds).map(([value, label]) => ({ value, label }))} />
              <FormField label="Saldo inicial (opcional)" name="opening" inputMode="decimal" autoComplete="off" />
              <FormField label="A la fecha" name="openedOn" type="date" defaultValue={today()} max={today()} />
              <Submit variant="secondary" className="justify-self-start">Agregar</Submit>
            </ActionForm>
          </details>
        )}
      </Section>
      {manage && (
        <Section title="Conceptos" description="Sirven para clasificar ingresos y gastos en los informes.">
          <div className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
            {(["expense", "income"] as const).map((kind) => (
              <div key={kind}>
                <h3 className="font-semibold">{kind === "expense" ? "Gastos" : "Ingresos"}</h3>
                <ul className="divide-y divide-line">
                  {categories.filter((c) => c.kind === kind).map((c) => (
                    <li key={c.id} className="flex min-h-11 items-center justify-between gap-3">
                      <span>{c.name} {!c.is_active && <Badge>Inactivo</Badge>}</span>
                      <ActionForm action={setCategoryActive.bind(null, club.slug)}>
                        <input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={String(!c.is_active)} />
                        <Submit variant="ghost">{c.is_active ? "Desactivar" : "Activar"}<span className="sr-only"> {c.name}</span></Submit>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <details className="mt-4">
            <summary className={summary}>Agregar un concepto</summary>
            <ActionForm action={addCategory.bind(null, club.slug)} resetOnSuccess className="mt-4 grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
              <FormField label="Nombre" name="name" id="category-name" maxLength={60} />
              <FormSelect label="Es un" name="kind" id="category-kind" options={[{ value: "expense", label: "Gasto" }, { value: "income", label: "Ingreso" }]} />
              <Submit variant="secondary" className="justify-self-start">Agregar</Submit>
            </ActionForm>
          </details>
        </Section>
      )}
    </>
  );
}
