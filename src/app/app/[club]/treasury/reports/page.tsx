import type { Metadata } from "next";
import Link from "next/link";
import { buttonClass, Empty, Field, Section, Select } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { formatPeriod } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { filterSchema, flows, rangeOf } from "@/modules/treasury/schema";
import { getReport, listCashBalances } from "@/modules/treasury/service";

export const metadata: Metadata = { title: "Informes" };

const th = "py-2 pl-3 text-right font-semibold first:pl-0 first:text-left";
const td = "py-2 pl-3 text-right first:pl-0 first:text-left";

export default async function ReportsPage({ params, searchParams }: PageProps<"/app/[club]/treasury/reports">) {
  const { club, context } = await requireStaff((await params).club, "cash.read");
  const filter = filterSchema.parse(await searchParams);
  const range = rangeOf(filter.from, filter.to);
  const [report, accounts] = await Promise.all([getReport(context, range, filter.account), listCashBalances(context)]);
  const net = (flow: string) => report.lines.filter((l) => l.flow === flow).reduce((sum, l) => sum + l.net, 0n);
  const query = (concept?: string) => new URLSearchParams({ ...range, ...(filter.account ? { account: filter.account } : {}), ...(concept ? { concept } : {}) });
  const movements = `/app/${club.slug}/treasury/movements`;
  // Entre todas las cajas una transferencia da cero: sólo se muestra al mirar una.
  const shown = (["income", "expense", "adjustment", "opening", "transfer"] as const).filter((f) => report.lines.some((l) => l.flow === f) && (f !== "transfer" || filter.account));
  const top = report.months.flatMap((m) => [m.income, m.expense]).reduce((max, v) => (v > max ? v : max), 1n);
  const width = (v: bigint) => ({ width: `${Number((v < 0n ? 0n : v) * 100n / top)}%` });
  return (
    <>
      <form className="mb-8 grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <Field label="Desde" name="from" type="date" defaultValue={range.from} />
        <Field label="Hasta" name="to" type="date" defaultValue={range.to} />
        <Select label="Caja" name="account" defaultValue={filter.account ?? ""} placeholder="Todas" options={accounts.map((a) => ({ value: a.id, label: a.name }))} />
        <button className={buttonClass("secondary")}>Ver</button>
      </form>

      <Section title={`Del ${formatDate(range.from)} al ${formatDate(range.to)}`} description="Lo que entró y salió de las cajas. Las reversiones ya están descontadas.">
        <table className="w-full tabular-nums">
          <tbody>
            <tr className="border-b border-line"><th scope="row" className="py-2 text-left font-semibold">Saldo al empezar</th><td className="py-2 text-right font-semibold">{formatMoney(report.opening)}</td></tr>
          </tbody>
          {shown.map((flow) => (
            <tbody key={flow} className="border-b border-line">
              <tr><th scope="row" className="pt-3 text-left font-semibold">{flows[flow]}</th><td className="pt-3 text-right font-semibold">{formatMoney(net(flow))}</td></tr>
              {report.lines.filter((l) => l.flow === flow).map((l) => (
                <tr key={l.concept_key}>
                  <td className="pl-4"><Link href={`${movements}?${query(l.concept_key)}`} className="inline-flex min-h-9 items-center text-brand-text underline underline-offset-4">{l.concept}</Link></td>
                  <td className="text-right">{formatMoney(l.net)}</td>
                </tr>
              ))}
            </tbody>
          ))}
          <tbody>
            <tr className="text-lg"><th scope="row" className="py-3 text-left font-bold">Saldo al terminar</th><td className="py-3 text-right font-bold">{formatMoney(report.closing)}</td></tr>
          </tbody>
        </table>
        <a href={`/api/clubs/${club.slug}/ledger?${query()}`} className={buttonClass("secondary", "mt-2")}>Descargar los movimientos en CSV</a>
      </Section>

      <Section title="Mes a mes">
        {report.months.length === 0 ? <Empty title="No hay movimientos en ese período." /> : (
          <ul className="grid gap-5">
            {report.months.map((m) => (
              <li key={m.month} className="grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_1fr]">
                <span className="font-semibold first-letter:uppercase">{formatPeriod(m.month)}</span>
                <div className="grid gap-1 text-sm tabular-nums">
                  <p>Ingresos {formatMoney(m.income)}</p><div aria-hidden className="h-2 bg-line"><div className="h-full bg-brand" style={width(m.income)} /></div>
                  <p>Gastos {formatMoney(m.expense)}</p><div aria-hidden className="h-2 bg-line"><div className="h-full bg-ink" style={width(m.expense)} /></div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {report.sports && report.sports.length > 0 && (
        <Section title="Por disciplina" description="Cuotas cobradas de cada disciplina, más los ingresos y gastos que se cargaron con ella. No incluye pagos a cuenta.">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Resultado por disciplina">
            <table className="w-full min-w-md tabular-nums">
              <thead className="border-b border-line text-sm text-muted"><tr><th scope="col" className={th}>Disciplina</th><th scope="col" className={th}>Cuotas</th><th scope="col" className={th}>Otros ingresos</th><th scope="col" className={th}>Gastos</th></tr></thead>
              <tbody className="divide-y divide-line">
                {report.sports.map((s) => <tr key={s.name}><th scope="row" className={`${td} font-semibold`}>{s.name}</th><td className={td}>{formatMoney(s.collected)}</td><td className={td}>{formatMoney(s.income)}</td><td className={td}>{formatMoney(s.expense)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {report.debt && report.debt.sports.length > 0 && (
        <Section title="Deuda por cobrar, hoy" description="No depende de las fechas elegidas.">
          <dl className="mb-4 flex flex-wrap gap-x-10 gap-y-3 tabular-nums">
            {([["Vencida hasta 30 días", report.debt.upTo30], ["De 31 a 90 días", report.debt.upTo90], ["Más de 90 días", report.debt.over90]] as const).map(([label, value]) => (
              <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="text-2xl font-bold [font-stretch:80%]">{formatMoney(value)}</dd></div>
            ))}
          </dl>
          <table className="w-full tabular-nums">
            <thead className="border-b border-line text-sm text-muted"><tr><th scope="col" className={th}>Origen</th><th scope="col" className={th}>Vencido</th><th scope="col" className={th}>Total</th></tr></thead>
            <tbody className="divide-y divide-line">
              {report.debt.sports.map((s) => <tr key={s.name}><th scope="row" className={`${td} font-semibold`}>{s.name}</th><td className={td}>{formatMoney(s.overdue)}</td><td className={td}>{formatMoney(s.owed)}</td></tr>)}
            </tbody>
          </table>
        </Section>
      )}
    </>
  );
}
