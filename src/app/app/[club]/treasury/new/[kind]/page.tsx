import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Section } from "@/components/ui";
import { today } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { listCashAccounts } from "@/modules/payments/service";
import { listSports } from "@/modules/tenants/service";
import { createEntry, createTransfer } from "@/modules/treasury/actions";
import { listFinancialCategories } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Nuevo movimiento" };

const copy = {
  expense: { title: "Registrar un gasto", button: "Registrar gasto", from: "Sale de", who: "Proveedor o a quién se pagó (opcional)" },
  income: { title: "Registrar un ingreso", button: "Registrar ingreso", from: "Entra en", who: "De quién (opcional)",
    note: "Los pagos de cuotas no van acá: se registran desde la cuenta de cada persona, para que bajen su deuda." },
  unidentified: { title: "Registrar un cobro sin identificar", button: "Registrar cobro", from: "Entró en", who: "Nombre que figura en el banco (opcional)",
    note: "Para plata que entró y todavía no sabés de quién es. Suma en la caja ahora y después la asignás a quien pagó, sin contarla dos veces." },
} as const;
const wide = "grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2";

export default async function NewMovementPage({ params }: PageProps<"/app/[club]/treasury/new/[kind]">) {
  const { club: slug, kind } = await params;
  const { context } = await requireStaff(slug, "cash.manage");
  const accounts = (await listCashAccounts(context)).filter((a) => a.is_active).map((a) => ({ value: a.id, label: a.name }));
  if (kind === "transfer") {
    return (
      <Section title="Pasar plata entre cajas" description="Por ejemplo, un depósito de efectivo en el banco. No cuenta como ingreso ni como gasto.">
        <ActionForm action={createTransfer.bind(null, slug)} className={wide}>
          <input type="hidden" name="key" value={randomUUID()} />
          <FormSelect label="Sale de" name="fromId" defaultValue="" placeholder="Elegí" options={accounts} />
          <FormSelect label="Entra en" name="toId" defaultValue="" placeholder="Elegí" options={accounts} />
          <FormField label="Importe" name="amount" inputMode="decimal" autoComplete="off" hint="Por ejemplo: 10.000" />
          <FormField label="Fecha" name="occurredOn" type="date" defaultValue={today()} max={today()} />
          <FormField label="Referencia (opcional)" name="reference" maxLength={120} />
          <div className="sm:col-span-2"><Submit>Pasar la plata</Submit></div>
        </ActionForm>
      </Section>
    );
  }
  if (kind !== "expense" && kind !== "income" && kind !== "unidentified") notFound();
  const text = copy[kind];
  const [categories, sports] = kind === "unidentified" ? [[], []] : await Promise.all([listFinancialCategories(context), listSports(context)]);
  return (
    <Section title={text.title} description={"note" in text ? text.note : undefined}>
      <ActionForm action={createEntry.bind(null, slug)} className={wide}>
        <input type="hidden" name="key" value={randomUUID()} /><input type="hidden" name="kind" value={kind} />
        <FormField label="Importe" name="amount" inputMode="decimal" autoComplete="off" hint="Por ejemplo: 10.000" />
        <FormSelect label={text.from} name="cashAccountId" defaultValue="" placeholder="Elegí" options={accounts} />
        {kind !== "unidentified" && <FormSelect label="Concepto" name="categoryId" defaultValue="" placeholder="Elegí"
          options={categories.filter((c) => c.is_active && c.kind === kind).map((c) => ({ value: c.id, label: c.name }))} />}
        <FormField label="Fecha" name="occurredOn" type="date" defaultValue={today()} max={today()} />
        <FormField label="Detalle" name="description" maxLength={200} />
        <FormField label={text.who} name="counterpart" maxLength={120} />
        {kind !== "unidentified" && <FormSelect label="Disciplina (opcional)" name="sportId" placeholder="Todo el club" options={sports.filter((s) => s.is_active).map((s) => ({ value: s.id, label: s.name }))} />}
        <FormField label="Referencia (opcional)" name="reference" maxLength={120} hint="Número de factura, recibo u operación." />
        <div className="sm:col-span-2">
          <FormField label="Comprobante (opcional)" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="py-2" hint="PDF, JPG o PNG de hasta 4 MB." />
        </div>
        <div className="sm:col-span-2"><Submit>{text.button}</Submit></div>
      </ActionForm>
    </Section>
  );
}
