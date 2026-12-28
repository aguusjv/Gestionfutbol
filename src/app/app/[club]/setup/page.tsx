import type { Metadata } from "next";
import { Check } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { CatalogItems } from "@/components/catalog-items";
import { ClubForm } from "@/components/club-form";
import { Badge, buttonClass, PageHeader } from "@/components/ui";
import type { Context } from "@/lib/db";
import { formatDate, today } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { periodOf, periodOptions } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { createFee } from "@/modules/billing/actions";
import { listFees } from "@/modules/billing/service";
import { inviteStaff } from "@/modules/identity/actions";
import { listRoles, listStaffInvitations } from "@/modules/identity/service";
import { addBranch, addSeason, addSports, finishSetup } from "@/modules/tenants/actions";
import { getOverview, getSettings, listBranches, listMembershipTypes, listSeasons, listSports, type Overview } from "@/modules/tenants/service";
import { canSetUp, commonSports, setupSteps, suggestedSeason } from "@/modules/tenants/setup";

export const metadata: Metadata = { title: "Puesta en marcha" };

const titles: Record<string, { title: string; help: string }> = {
  club: { title: "Datos del club", help: "El nombre, los colores y el escudo aparecen en todas las pantallas, en los recibos y en el portal de las familias." },
  branch: { title: "Sedes", help: "Dónde funciona el club. Con una alcanza para empezar." },
  sports: { title: "Disciplinas", help: "Marcá las que hoy tienen actividad. Las categorías y los cupos se arman después, por temporada." },
  season: { title: "Temporada", help: "Las inscripciones y las categorías se organizan por temporada." },
  fees: { title: "Tarifas", help: "Cuánto se cobra por mes. Las cuotas no se generan solas: alguien del club revisa y confirma cada mes." },
  team: { title: "Equipo", help: "Conviene que administre más de una persona. El enlace es personal y se lo enviás vos." },
  people: { title: "Padrón", help: "Podés subir una planilla de Excel o CSV: antes de guardar te mostramos qué va a pasar con cada fila." },
};

export default async function SetupPage({ params, searchParams }: PageProps<"/app/[club]/setup">) {
  const { club, context, can } = await requireStaff((await params).club, "settings.manage");
  if (!canSetUp(can)) notFound();
  const overview = await getOverview(context);
  const steps = setupSteps(overview);
  const asked = (await searchParams).step;
  const index = Math.max(0, steps.findIndex((s) => s.key === asked));
  const step = steps[index]!, next = steps[index + 1], previous = steps[index - 1];
  const base = `/app/${club.slug}`;
  const pending = steps.filter((s) => !s.done).length;
  const { title, help } = titles[step.key]!;
  return (
    <>
      <PageHeader title="Puesta en marcha" back={{ href: `${base}/dashboard`, label: "Inicio" }} />
      <nav aria-label="Pasos" className="mb-8">
        <ol className="flex flex-wrap gap-2">
          {steps.map((s, i) => (
            <li key={s.key}>
              <Link href={`${base}/setup?step=${s.key}`} aria-current={i === index ? "step" : undefined}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-sm font-semibold ${i === index ? "border-brand bg-brand text-on-brand" : "border-field bg-surface"}`}>
                {s.done ? <Check size={16} aria-hidden /> : <span aria-hidden>{i + 1}</span>}{titles[s.key]!.title}{s.done && <span className="sr-only"> (listo)</span>}
              </Link>
            </li>
          ))}
        </ol>
      </nav>
      <section aria-labelledby="step-title" className="border-t-2 border-ink pt-4">
        <p className="text-sm text-muted">Paso {index + 1} de {steps.length}</p>
        <h2 id="step-title" className="text-2xl">{title}</h2>
        <p className="mb-5 mt-1 max-w-prose text-muted">{help}</p>
        <Step step={step.key} slug={club.slug} context={context} overview={overview} />
      </section>
      <div className="mt-8 flex flex-wrap items-start gap-3 border-t border-line pt-5">
        {previous && <Link href={`${base}/setup?step=${previous.key}`} className={buttonClass("secondary")}>Anterior</Link>}
        {next ? <Link href={`${base}/setup?step=${next.key}`} className={buttonClass(step.done ? "primary" : "secondary")}>{step.done ? "Siguiente" : "Dejar para después"}</Link>
          : !overview.setup_finished && (
            <ActionForm action={finishSetup.bind(null, club.slug)} className="grid gap-2">
              <Submit variant={pending === 0 ? "primary" : "secondary"}>Terminar la puesta en marcha</Submit>
              <p className="max-w-prose text-sm text-muted">{pending === 0 ? "Está todo cargado." : `${pending === 1 ? "Queda 1 paso" : `Quedan ${pending} pasos`} sin completar. Podés cargarlos después desde el menú.`}</p>
            </ActionForm>
          )}
      </div>
    </>
  );
}

const grid = "grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2";

/** Los mismos formularios y permisos de cada pantalla, no una copia aparte. */
async function Step({ step, slug, context, overview }: { step: string; slug: string; context: Context; overview: Overview }) {
  const base = `/app/${slug}`;
  switch (step) {
    case "club": return <ClubForm slug={slug} settings={await getSettings(context)} />;
    case "branch": return (
      <>
        {overview.branches > 0 && <CatalogItems kind="branch" slug={slug} empty="" items={(await listBranches(context)).map((b) => ({ ...b, detail: b.address }))} />}
        <ActionForm action={addBranch.bind(null, slug)} resetOnSuccess className={`mt-4 ${grid}`}>
          <FormField label="Nombre de la sede" name="name" id="branch-name" maxLength={80} />
          <FormField label="Dirección (opcional)" name="address" maxLength={200} />
          <Submit className="justify-self-start">Agregar sede</Submit>
        </ActionForm>
      </>
    );
    case "sports": {
      const sports = await listSports(context);
      const left = commonSports.filter((n) => !sports.some((s) => s.name.toLowerCase() === n.toLowerCase()));
      return (
        <>
          {sports.length > 0 && <CatalogItems kind="sport" slug={slug} empty="" items={sports} />}
          <ActionForm action={addSports.bind(null, slug)} resetOnSuccess className="mt-4 grid max-w-2xl gap-4">
            <fieldset>
              <legend className="mb-1 text-sm font-semibold">Elegí todas las que correspondan</legend>
              <div className="grid grid-cols-2 sm:grid-cols-3">
                {left.map((n) => <label key={n} className="flex min-h-11 items-center gap-3"><input type="checkbox" name="names" value={n} className="size-4 shrink-0" /> {n}</label>)}
              </div>
            </fieldset>
            <div className="max-w-sm"><FormField label="Otra (opcional)" name="other" maxLength={60} /></div>
            <Submit className="justify-self-start">Agregar disciplinas</Submit>
          </ActionForm>
        </>
      );
    }
    case "season": {
      const seasons = await listSeasons(context), idea = suggestedSeason(today());
      return (
        <>
          {seasons.length > 0 && <CatalogItems kind="season" slug={slug} empty="" items={seasons.map((s) => ({ ...s, detail: `${formatDate(s.starts_on)} al ${formatDate(s.ends_on)}` }))} />}
          <ActionForm action={addSeason.bind(null, slug)} className="mt-4 grid max-w-2xl items-start gap-4 sm:grid-cols-3 [&>div[aria-live]]:sm:col-span-3">
            <FormField label="Nombre de la temporada" name="name" id="season-name" maxLength={60} defaultValue={seasons.length ? "" : idea.name} />
            <FormField label="Empieza" name="startsOn" type="date" defaultValue={seasons.length ? "" : idea.startsOn} />
            <FormField label="Termina" name="endsOn" type="date" defaultValue={seasons.length ? "" : idea.endsOn} />
            <Submit className="justify-self-start">Agregar temporada</Submit>
          </ActionForm>
        </>
      );
    }
    case "fees": {
      const [fees, types, sports] = await Promise.all([listFees(context), listMembershipTypes(context), listSports(context)]);
      const targets = [...types.filter((t) => t.is_active).map((t) => ({ value: `membership:${t.id}`, label: `Socios ${t.name}` })), ...sports.filter((s) => s.is_active).map((s) => ({ value: `sport:${s.id}`, label: `${s.name}, todas las categorías` }))];
      const current = periodOf(today());
      return (
        <>
          {fees.length > 0 && (
            <ul className="divide-y divide-line">
              {fees.map((f) => <li key={f.id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4"><span><strong>{f.name}</strong> <span className="text-muted">{f.target}</span></span><span className="font-semibold tabular-nums">{f.versions[0] && formatMoney(BigInt(f.versions[0].amount))}</span></li>)}
            </ul>
          )}
          <ActionForm action={createFee.bind(null, slug)} resetOnSuccess className={`mt-4 ${grid}`}>
            <FormSelect label="A quién se cobra" name="target" defaultValue="" placeholder="Elegí" options={targets} />
            <FormField label="Nombre" name="name" maxLength={80} hint="Es lo que ve la familia: Cuota social." />
            <FormField label="Importe por mes" name="amount" inputMode="decimal" autoComplete="off" />
            <FormSelect label="Rige desde" name="validFrom" options={periodOptions(today(), -2, 6)} defaultValue={current} />
            <Submit className="justify-self-start">Crear tarifa</Submit>
          </ActionForm>
          <p className="mt-4 max-w-prose text-sm text-muted">El vencimiento, el descuento por hermanos y la cuota única por familia están en <Link href={`${base}/billing/fees`} className="text-brand-text underline underline-offset-4">Tarifas</Link>.</p>
        </>
      );
    }
    case "team": {
      const [roles, invitations] = await Promise.all([listRoles(context), listStaffInvitations(context)]);
      return (
        <>
          {invitations.length > 0 && (
            <ul className="mb-4 divide-y divide-line">
              {invitations.map((i) => <li key={i.id} className="flex min-h-11 flex-wrap items-center gap-x-3"><strong className="break-all">{i.email}</strong><span className="text-muted">{i.role}</span>{i.expired ? <Badge tone="danger">Vencida</Badge> : <Badge tone="warn">Sin aceptar</Badge>}</li>)}
            </ul>
          )}
          <ActionForm action={inviteStaff.bind(null, slug)} resetOnSuccess className={grid}>
            <FormField label="Correo" name="email" type="email" />
            <FormSelect label="Rol" name="roleId" defaultValue="" placeholder="Elegí un rol" options={roles.map((r) => ({ value: r.id, label: r.name }))} />
            <input type="hidden" name="sportId" value="" />
            <Submit className="justify-self-start">Crear invitación</Submit>
          </ActionForm>
        </>
      );
    }
    default: return (
      <>
        {(overview.people ?? 0) > 0 && <p className="mb-4"><strong className="tabular-nums">{overview.people!.toLocaleString("es-AR")}</strong> {overview.people === 1 ? "persona cargada" : "personas cargadas"}.</p>}
        <div className="flex flex-wrap gap-3">
          <Link href={`${base}/members/import`} className={buttonClass()}>Subir una planilla</Link>
          <Link href={`${base}/members/new`} className={buttonClass("secondary")}>Cargar una persona</Link>
        </div>
      </>
    );
  }
}
