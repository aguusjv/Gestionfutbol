import type { Metadata } from "next";
import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { getOverview } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Inicio" };

export default async function Dashboard({ params }: PageProps<"/app/[club]/dashboard">) {
  const { club, context, can, canSomewhere } = await requireStaff((await params).club);
  const data = await getOverview(context);
  const base = `/app/${club.slug}`;

  const steps = can("settings.manage") && can("users.read") && can("people.read") ? [
    { done: data.has_contact, label: "Cargar los datos de contacto", href: `${base}/settings` },
    { done: data.branches > 0, label: "Agregar la primera sede", href: `${base}/settings/catalog` },
    { done: data.sports > 0, label: "Agregar las disciplinas", href: `${base}/settings/catalog` },
    { done: data.seasons > 0, label: "Crear la temporada", href: `${base}/settings/catalog` },
    { done: data.fees > 0, label: "Definir las tarifas", href: `${base}/billing/fees` },
    { done: (data.staff ?? 0) > 1, label: "Invitar a otra persona del equipo", href: `${base}/settings/users` },
    { done: (data.people ?? 0) > 0, label: "Importar el padrón o cargar la primera persona", href: `${base}/members/import` },
  ] : [];
  const tasks = [
    { count: data.requests, one: "pedido de inscripción para responder", many: "pedidos de inscripción para responder", href: `${base}/sports` },
    { count: data.documents, one: "documento para revisar", many: "documentos para revisar", href: `${base}/documents` },
    { count: data.notices, one: "transferencia para confirmar", many: "transferencias para confirmar", href: `${base}/billing` },
    { count: data.unidentified, one: "cobro sin identificar", many: "cobros sin identificar", href: `${base}/treasury/unidentified` },
    { count: data.to_approve, one: "gasto para aprobar", many: "gastos para aprobar", href: `${base}/expenses?status=submitted` },
    { count: data.to_pay, one: "gasto aprobado para pagar", many: "gastos aprobados para pagar", href: `${base}/expenses?status=approved` },
    { count: data.to_review, one: "rendición para revisar", many: "rendiciones para revisar", href: `${base}/expenses?status=settling` },
    { count: data.observed, one: "gasto para corregir", many: "gastos para corregir", href: `${base}/expenses?status=observed` },
    { count: data.to_record, one: "actividad sin asistencia o resultado", many: "actividades sin asistencia o resultado", href: `${base}/activities?view=pending` },
    { count: data.reservations, one: "reserva esperando la seña", many: "reservas esperando la seña", href: `${base}/reservations?view=pending` },
  ].filter((t) => t.count > 0);
  const pending = steps.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader title="Inicio">
        {can("people.write") && <Link href={`${base}/members/new`} className={buttonClass()}>Nueva persona</Link>}
      </PageHeader>

      {pending > 0 && (
        <Section title={`Puesta en marcha: ${pending === 1 ? "falta 1 paso" : `faltan ${pending} pasos`}`}>
          <ul className="grid gap-1">
            {steps.map((step) => (
              <li key={step.label} className="flex min-h-11 items-center gap-3">
                {step.done ? <Check size={18} className="text-ok" aria-hidden /> : <Circle size={18} className="text-field" aria-hidden />}
                {step.done ? <span className="text-muted">{step.label}<span className="sr-only"> (listo)</span></span>
                  : <Link href={step.href} className="font-semibold text-brand-text underline underline-offset-4">{step.label}</Link>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {tasks.length > 0 && (
        <Section title="Para resolver">
          <ul>
            {tasks.map((t) => (
              <li key={t.href}><Link href={t.href} className="inline-flex min-h-11 items-center font-semibold text-brand-text underline underline-offset-4">{t.count} {t.count === 1 ? t.one : t.many}</Link></li>
            ))}
          </ul>
        </Section>
      )}

      {data.people !== null ? (
        <Section title="Padrón">
          <dl className="grid gap-x-8 gap-y-4 grid-cols-2 sm:grid-cols-4">
            <Figure label="Personas activas" value={data.people} href={`${base}/members?status=active`} />
            <Figure label="Socios activos" value={data.members ?? 0} />
            <Figure label="Con acceso al portal" value={data.portal_users ?? 0} />
            <Figure label="Tutorías sin verificar" value={data.unverified ?? 0} />
          </dl>
        </Section>
      ) : canSomewhere("enrollments.read") ? (
        <Section title="Tus categorías">
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/activities`} className={buttonClass()}>Ver la agenda</Link>
            <Link href={`${base}/sports`} className={buttonClass("secondary")}>Ver categorías e inscriptos</Link>
          </div>
        </Section>
      ) : canSomewhere("budgets.read") ? (
        <Section title="Gastos y presupuestos">
          <Link href={`${base}/expenses`} className={buttonClass("secondary")}>Ver gastos y pedir uno</Link>
        </Section>
      ) : (
        can("gate.use") ? <Link href={`${base}/gate`} className={buttonClass("primary", "min-h-16 w-full max-w-md text-lg")}>Ir a portería</Link> : <Empty title="Tu rol todavía no tiene tareas en el sistema.">
          Las funciones de tu área se habilitan en las próximas etapas. Si necesitás consultar algo ahora, pedile el permiso a quien administra el club.
        </Empty>
      )}
    </>
  );
}

function Figure({ label, value, href }: { label: string; value: number; href?: string }) {
  return (
    <div>
      <dt className="text-sm text-muted">{href ? <Link href={href} className="text-brand-text underline underline-offset-4">{label}</Link> : label}</dt>
      <dd className="text-4xl font-bold tabular-nums [font-stretch:80%]">{value.toLocaleString("es-AR")}</dd>
    </div>
  );
}
