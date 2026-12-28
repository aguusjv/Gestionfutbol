import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { type Feature, features } from "@/modules/platform/schema";
import { getPlan } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Plan" };

export default async function PlanPage({ params }: PageProps<"/app/[club]/settings/plan">) {
  const { context } = await requireStaff((await params).club, "settings.manage");
  const plan = await getPlan(context);
  return (
    <>
      <PageHeader title={`Plan ${plan.name}`} />
      <Section title="Uso">
        <div className="grid max-w-2xl gap-6 sm:grid-cols-2">
          <Usage label="Socios activos" used={plan.members} max={plan.max_members} />
          <Usage label="Sedes" used={plan.branches} max={plan.max_branches} />
        </div>
      </Section>
      <Section title="Qué incluye" description="Personas, socios, familias, categorías, documentación, cuotas y tesorería están en todos los planes.">
        <ul className="grid gap-1">
          {(Object.keys(features) as Feature[]).map((f) => {
            const on = plan.features.includes(f);
            return (
              <li key={f} className="flex min-h-9 items-center gap-3">
                {on ? <Check size={18} aria-hidden className="shrink-0 text-ok" /> : <Minus size={18} aria-hidden className="shrink-0 text-muted" />}
                <span className={on ? undefined : "text-muted"}>{features[f]}{!on && ". No incluido"}</span>
              </li>
            );
          })}
        </ul>
        <p className="mt-4 max-w-prose text-muted">El plan lo cambia quien opera la plataforma. Lo que un plan deja de incluir se oculta, no se borra.</p>
      </Section>
    </>
  );
}

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  const percent = max ? Math.min(100, Math.floor((used * 100) / max)) : 0;
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className="text-3xl font-bold tabular-nums [font-stretch:80%]">{used.toLocaleString("es-AR")}{max !== null && <span className="text-lg text-muted"> de {max.toLocaleString("es-AR")}</span>}</p>
      {max === null ? <p className="text-sm text-muted">Sin límite</p> : (
        <>
          <div aria-hidden className="mt-1 h-2 bg-line"><div className={`h-full ${percent >= 90 ? "bg-danger" : "bg-brand"}`} style={{ width: `${percent}%` }} /></div>
          {used >= max ? <p className="mt-1 text-sm font-semibold text-danger">Llegó al máximo. Lo cargado sigue igual, pero no se puede sumar más.</p> : percent >= 90 && <p className="mt-1 text-sm font-semibold">Está cerca del máximo.</p>}
        </>
      )}
    </div>
  );
}
