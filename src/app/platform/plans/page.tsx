import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, PageHeader, Section } from "@/components/ui";
import { isPlatformAdmin, requireAccount } from "@/lib/session";
import { savePlan } from "@/modules/platform/actions";
import { type Feature, features } from "@/modules/platform/schema";
import { listPlans, type Plan } from "@/modules/platform/service";

export const metadata: Metadata = { title: "Planes" };
const count = (n: number | null, one: string, many: string) => (n === null ? `${many} sin límite` : `hasta ${n.toLocaleString("es-AR")} ${n === 1 ? one : many}`);

export default async function PlansPage() {
  const { userId } = await requireAccount();
  if (!(await isPlatformAdmin())) notFound();
  const plans = await listPlans(userId);
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title="Planes" back={{ href: "/platform", label: "Clubes de la plataforma" }} />
      <p className="mb-6 max-w-prose">Definen qué módulos usa cada club y hasta dónde puede crecer. Todavía no tienen precio: el abono se acuerda y se cobra por fuera.</p>
      <Section title="Planes creados">
        <ul className="divide-y divide-line">
          {plans.map((p) => (
            <li key={p.id} className="py-3">
              <p className="flex flex-wrap items-center gap-x-3"><strong>{p.name}</strong>{p.is_default && <Badge>Inicial</Badge>}{!p.is_active && <Badge>De baja</Badge>}
                <span className="text-sm text-muted">{p.clubs === 1 ? "1 club" : `${p.clubs} clubes`}</span></p>
              <p className="text-sm first-letter:uppercase">{count(p.max_members, "socio activo", "socios activos")}, {count(p.max_branches, "sede", "sedes")}.</p>
              <p className="text-sm text-muted">{p.features.length === 0 ? "Sólo lo básico." : p.features.map((f) => features[f]).join(". ")}</p>
              <details>
                <summary className={buttonClass("ghost")}>Editar<span className="sr-only"> {p.name}</span></summary>
                {p.clubs > 0 && <p className="my-2 text-sm">El cambio rige enseguida para {p.clubs === 1 ? "el club que lo tiene" : `los ${p.clubs} clubes que lo tienen`}.</p>}
                <PlanForm plan={p} />
              </details>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Nuevo plan"><PlanForm /></Section>
    </main>
  );
}

function PlanForm({ plan }: { plan?: Plan }) {
  const id = plan?.id ?? "new";
  return (
    <ActionForm action={savePlan} resetOnSuccess={!plan} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2">
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <div className="sm:col-span-2"><FormField label="Nombre" name="name" id={`name-${id}`} defaultValue={plan?.name} maxLength={60} /></div>
      <FormField label="Máximo de socios activos" name="maxMembers" id={`members-${id}`} inputMode="numeric" defaultValue={plan?.max_members ?? ""} hint="Vacío: sin límite." />
      <FormField label="Máximo de sedes" name="maxBranches" id={`branches-${id}`} inputMode="numeric" defaultValue={plan?.max_branches ?? ""} hint="Vacío: sin límite." />
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-sm font-semibold">Qué incluye además de lo básico</legend>
        {(Object.keys(features) as Feature[]).map((f) => (
          <label key={f} className="flex min-h-11 items-center gap-3"><input type="checkbox" name="features" value={f} defaultChecked={plan ? plan.features.includes(f) : true} className="size-4 shrink-0" /> {features[f]}</label>
        ))}
      </fieldset>
      {plan && !plan.is_default && <FormSelect label="Estado" name="active" id={`active-${id}`} defaultValue={String(plan.is_active)} options={[{ value: "true", label: "Se puede asignar" }, { value: "false", label: "De baja" }]} />}
      <Submit variant="secondary" className="justify-self-start sm:col-start-1">{plan ? "Guardar cambios" : "Crear plan"}</Submit>
    </ActionForm>
  );
}
