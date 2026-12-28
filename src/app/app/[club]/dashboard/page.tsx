import type { Metadata } from "next";
import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { getOverview } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Inicio" };

export default async function Dashboard({ params }: PageProps<"/app/[club]/dashboard">) {
  const { club, context, can } = await requireStaff((await params).club);
  const data = await getOverview(context);
  const base = `/app/${club.slug}`;

  const steps = can("settings.manage") && can("users.read") && can("people.read") ? [
    { done: data.has_contact, label: "Cargar los datos de contacto", href: `${base}/settings` },
    { done: data.branches > 0, label: "Agregar la primera sede", href: `${base}/settings/catalog` },
    { done: data.sports > 0, label: "Agregar las disciplinas", href: `${base}/settings/catalog` },
    { done: (data.staff ?? 0) > 1, label: "Invitar a otra persona del equipo", href: `${base}/settings/users` },
    { done: (data.people ?? 0) > 0, label: "Cargar la primera persona del padrón", href: `${base}/members/new` },
  ] : [];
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

      {data.people !== null ? (
        <Section title="Padrón">
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
            <Figure label="Personas activas" value={data.people} href={`${base}/members?status=active`} />
            <Figure label="Con acceso al portal" value={data.portal_users ?? 0} />
            <Figure label="Tutorías sin verificar" value={data.unverified ?? 0} />
          </dl>
        </Section>
      ) : (
        <Empty title="Tu rol todavía no tiene tareas en el sistema.">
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
