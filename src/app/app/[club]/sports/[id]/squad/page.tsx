import type { Metadata } from "next";
import { ActionForm, FormField, FormSelect, Submit } from "@/components/action-form";
import { TeamHeader } from "@/components/team-header";
import { Badge, buttonClass, Empty, Section } from "@/components/ui";
import { ageOn, today } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { getCategory } from "@/modules/sports/service";
import { saveProfile, setCoach } from "@/modules/teams/actions";
import { getTeam, type Player } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Plantel" };

export default async function SquadPage({ params }: PageProps<"/app/[club]/sports/[id]/squad">) {
  const { club: slug, id } = await params;
  const { club, context, can } = await requireStaff(slug);
  const category = await loadOr404(id, (valid) => getCategory(context, valid));
  const { players, coaches, record, canManage } = await getTeam(context, id);
  const [assigned, options] = [coaches.filter((c) => c.assigned), coaches.filter((c) => !c.assigned)];
  return (
    <>
      <TeamHeader category={category} base={`/app/${club.slug}`} />
      {record.played > 0 && (
        <dl className="mb-8 grid grid-cols-3 gap-x-6 gap-y-3 sm:grid-cols-6">
          {([["Jugados", record.played], ["Ganados", record.won], ["Empatados", record.drawn], ["Perdidos", record.lost], ["A favor", record.goals_for], ["En contra", record.goals_against]] as const).map(([label, value]) => (
            <div key={label}><dt className="text-sm text-muted">{label}</dt><dd className="text-2xl font-bold tabular-nums [font-stretch:80%]">{value}</dd></div>
          ))}
        </dl>
      )}
      <Section title={`Plantel (${players.length})`} description="Sale de las inscripciones activas. La asistencia cuenta sólo los entrenamientos con lista tomada.">
        {players.length === 0 ? <Empty title="Todavía no hay inscriptos en esta categoría." /> : (
          <ul className="divide-y divide-line">{players.map((p) => <PlayerRow key={p.person_id} slug={slug} player={p} canManage={canManage} />)}</ul>
        )}
        {can("people.export") && players.length > 0 && (
          <p className="mt-4"><a href={`/api/clubs/${club.slug}/squads/${id}`} className={buttonClass("secondary")}>Descargar lista con documentos (CSV)</a></p>
        )}
      </Section>
      <Section title="A cargo" description="Quien entrena sólo puede organizar las categorías que tiene a cargo.">
        {assigned.length === 0 ? <p className="text-muted">Nadie todavía.</p> : (
          <ul className="divide-y divide-line">
            {assigned.map((c) => (
              <li key={c.user_id} className="flex min-h-11 items-center justify-between gap-3">
                <span>{c.full_name}</span>
                {category.can_edit && (
                  <ActionForm action={setCoach.bind(null, slug, id)}>
                    <input type="hidden" name="userId" value={c.user_id} /><input type="hidden" name="assigned" value="false" />
                    <Submit variant="ghost">Quitar<span className="sr-only"> a {c.full_name}</span></Submit>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        {category.can_edit && (options.length > 0 ? (
          <ActionForm key={options.length} action={setCoach.bind(null, slug, id)} className="mt-4 grid max-w-md gap-3">
            <input type="hidden" name="assigned" value="true" />
            <FormSelect label="Poner a cargo a" name="userId" defaultValue="" placeholder="Elegí" options={options.map((c) => ({ value: c.user_id, label: c.full_name }))} />
            <Submit variant="secondary" className="justify-self-start">Agregar</Submit>
          </ActionForm>
        ) : assigned.length === 0 && <p className="mt-2 text-sm text-muted">Para elegir a alguien, primero dale el rol Entrenador en Usuarios.</p>)}
      </Section>
    </>
  );
}

function PlayerRow({ slug, player: p, canManage }: { slug: string; player: Player; canManage: boolean }) {
  const name = `${p.last_name}, ${p.first_name}`;
  const numbers = [
    p.sessions > 0 ? `Fue a ${p.present} de ${p.sessions} entrenamientos${p.justified > 0 ? ` (${p.justified} con justificación)` : ""}` : "Sin asistencia registrada",
    p.matches > 0 && `${p.matches === 1 ? "1 partido" : `${p.matches} partidos`}, ${p.goals === 1 ? "1 tanto" : `${p.goals} tantos`}`,
    p.yellow_cards > 0 && (p.yellow_cards === 1 ? "1 amarilla" : `${p.yellow_cards} amarillas`), p.red_cards > 0 && (p.red_cards === 1 ? "1 roja" : `${p.red_cards} rojas`),
  ].filter(Boolean).join(". ");
  return (
    <li className="grid grid-cols-[2.5rem_1fr] gap-x-2 py-3">
      <span className="text-2xl font-bold tabular-nums text-muted [font-stretch:80%]">{p.shirt_number ?? ""}</span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <strong>{name}</strong>
          <span className="text-sm text-muted">{[p.birth_date && `${ageOn(p.birth_date, today())} años`, p.position, p.second_position].filter(Boolean).join(", ")}</span>
          {p.status === "suspended" && <Badge tone="danger">Suspendida</Badge>}
          {!p.is_available && <Badge tone="warn">No disponible</Badge>}
          {!p.document_ok && <Badge tone="warn">Requiere revisión</Badge>}
        </p>
        <p className="text-sm text-muted">{numbers}</p>
        {canManage && (
          <details>
            <summary className={buttonClass("ghost", "list-none [&::-webkit-details-marker]:hidden")}>Editar ficha deportiva<span className="sr-only"> de {name}</span></summary>
            <ActionForm action={saveProfile.bind(null, slug)} className="mt-2 grid max-w-xl items-start gap-3 sm:grid-cols-3 [&>div[aria-live]]:sm:col-span-3">
              <input type="hidden" name="enrollmentId" value={p.enrollment_id} />
              <FormField label="Camiseta" name="shirtNumber" id={`shirt-${p.enrollment_id}`} inputMode="numeric" defaultValue={p.shirt_number ?? undefined} />
              <FormField label="Posición" name="position" id={`position-${p.enrollment_id}`} maxLength={60} defaultValue={p.position ?? undefined} />
              <FormField label="Otra posición" name="secondPosition" id={`second-${p.enrollment_id}`} maxLength={60} defaultValue={p.second_position ?? undefined} />
              <label className="flex min-h-11 items-center gap-3 sm:col-span-3"><input type="checkbox" name="available" defaultChecked={p.is_available} className="size-4 shrink-0" /> Disponible para jugar</label>
              <p className="text-sm text-muted sm:col-span-3">Si no está disponible por salud, no escribas el motivo acá.</p>
              <Submit variant="secondary" className="justify-self-start">Guardar</Submit>
            </ActionForm>
          </details>
        )}
      </div>
    </li>
  );
}
