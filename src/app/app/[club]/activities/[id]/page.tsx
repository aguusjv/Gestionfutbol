import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { ActivityBadge, activityTitle } from "@/components/activity-list";
import { AttendanceForm } from "@/components/attendance-form";
import { Badge, buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { formatDay } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { requireStaffSomewhere } from "@/lib/session";
import { cancelActivity, saveAttendance, saveCallUp, saveResult } from "@/modules/teams/actions";
import { attendanceStatus, matchRoles } from "@/modules/teams/schema";
import { getActivity, type Participant } from "@/modules/teams/service";

export const metadata: Metadata = { title: "Actividad" };

type Loaded = Awaited<ReturnType<typeof getActivity>>;
const nameOf = (p: Participant) => `${p.last_name}, ${p.first_name}`;

export default async function ActivityPage({ params }: PageProps<"/app/[club]/activities/[id]">) {
  const { club: slug, id } = await params;
  const { club, context } = await requireStaffSomewhere(slug, "enrollments.read");
  const a = await loadOr404(id, (valid) => getActivity(context, valid));
  const base = `/app/${club.slug}`;
  const open = a.can_manage && a.status !== "cancelled";
  return (
    <>
      <PageHeader title={activityTitle(a)} back={{ href: `${base}/sports/${a.category_id}/schedule`, label: `${a.sport} ${a.category}` }}>
        {open && <Link href={`${base}/activities/${id}/edit`} className={buttonClass("secondary")}>Editar</Link>}
      </PageHeader>
      <div className="mb-8">
        <p className="text-xl font-semibold">{formatDay(a.date)}, {a.time} <ActivityBadge activity={a} /></p>
        <p className="text-muted">{[a.place, a.competition, `${a.minutes} minutos`].filter(Boolean).join(". ")}</p>
        {a.notes && <p className="mt-2 max-w-prose">{a.notes}</p>}
        {a.status_reason && <p className="mt-2 font-semibold text-danger">{a.status_reason}</p>}
        {open && a.status === "scheduled" && a.marked === 0 && (
          <div className="mt-2 flex flex-wrap items-start gap-x-6">
            <ConfirmAction action={cancelActivity.bind(null, slug)} fields={{ id }} label={a.series_id ? "Suspender sólo este" : "Suspender"} question="Las familias lo ven como suspendido, con el motivo." confirmLabel="Suspender" reason="Motivo" />
            {a.series_id && <ConfirmAction action={cancelActivity.bind(null, slug)} fields={{ id, following: "yes" }} label="Suspender este y los que siguen" question="Suspende también los entrenamientos posteriores de esta serie que no tengan asistencia." confirmLabel="Suspender todos" reason="Motivo" />}
          </div>
        )}
      </div>
      {a.status !== "cancelled" && (a.kind === "training" ? <Training a={a} slug={slug} open={open} /> : <Match a={a} slug={slug} open={open} />)}
    </>
  );
}

function Training({ a, slug, open }: { a: Loaded; slug: string; open: boolean }) {
  return (
    <Section title="Asistencia">
      {a.people.length === 0 ? <Empty title="No había inscriptos en esa fecha." />
        : !a.started ? <p className="text-muted">Se puede pasar lista desde el día del entrenamiento. Corresponden {a.people.length} personas.</p>
        : open ? <AttendanceForm action={saveAttendance.bind(null, slug, a.id)} rows={a.people.map((p) => ({ id: p.person_id, name: nameOf(p), shirt: p.shirt_number, status: p.attendance }))} />
        : (
          <ul className="divide-y divide-line">
            {a.people.map((p) => <li key={p.person_id} className="flex min-h-11 items-center justify-between gap-3"><span>{nameOf(p)}</span><span className="text-muted">{p.attendance ? attendanceStatus[p.attendance] : "Sin marcar"}</span></li>)}
          </ul>
        )}
    </Section>
  );
}

function Match({ a, slug, open }: { a: Loaded; slug: string; open: boolean }) {
  const called = a.people.filter((p) => p.role);
  const order = { starter: 0, called: 1, substitute: 2 };
  called.sort((x, y) => order[x.role!] - order[y.role!]);
  return (
    <>
      {a.status === "scheduled" && open ? (
        <Section title="Convocatoria" description="Cada familia ve sólo si convocaron a quien tiene a cargo.">
          {a.people.length === 0 ? <Empty title="No hay inscriptos en esta categoría." /> : (
            <ActionForm action={saveCallUp.bind(null, slug, a.id)} className="grid max-w-2xl gap-4">
              <input type="hidden" name="version" value={a.version} />
              <ul className="divide-y divide-line">
                {a.people.map((p) => (
                  <li key={p.person_id} className="grid grid-cols-[1fr_10rem] items-center gap-3 py-2">
                    <div>
                      <span id={`n-${p.person_id}`} className="font-semibold">{p.shirt_number !== null && <span className="mr-2 text-muted tabular-nums">{p.shirt_number}</span>}{nameOf(p)}</span>
                      <p className="flex flex-wrap gap-x-2 text-sm text-muted">{p.position}{!p.document_ok && <Badge tone="warn">Requiere revisión</Badge>}{!p.can_play && <Badge tone="danger">No disponible</Badge>}</p>
                    </div>
                    {p.can_play || p.role ? (
                      <select name={`role:${p.person_id}`} aria-labelledby={`n-${p.person_id}`} defaultValue={p.role ?? ""} className="min-h-11 w-full rounded-md border border-field bg-surface px-2">
                        <option value="">No va</option>
                        {Object.entries(matchRoles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    ) : <span />}
                  </li>
                ))}
              </ul>
              <Submit className="justify-self-start">Guardar convocatoria</Submit>
            </ActionForm>
          )}
        </Section>
      ) : (
        <Section title={`Convocados (${called.length})`}>
          {called.length === 0 ? <p className="text-muted">Sin convocatoria.</p> : (
            <ul className="divide-y divide-line">
              {called.map((p) => (
                <li key={p.person_id} className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-1">
                  <span><strong>{nameOf(p)}</strong> <span className="text-sm text-muted">{matchRoles[p.role!]}</span></span>
                  <span className="text-sm text-muted">{[p.minutes !== null && `${p.minutes} min`, p.goals ? (p.goals === 1 ? "1 tanto" : `${p.goals} tantos`) : null, p.yellow_cards ? (p.yellow_cards === 1 ? "1 amarilla" : `${p.yellow_cards} amarillas`) : null, p.red_cards ? "Roja" : null].filter(Boolean).join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {open && (a.starts_at <= new Date() ? (
        <Section title={a.status === "finished" ? "Corregir el resultado" : "Resultado"} description="Es el registro interno del club, no un resultado oficial de la liga.">
          <ActionForm action={saveResult.bind(null, slug)} className="grid max-w-2xl gap-4">
            <input type="hidden" name="id" value={a.id} /><input type="hidden" name="version" value={a.version} />
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Nosotros" name="goalsFor" inputMode="numeric" autoComplete="off" defaultValue={a.goals_for ?? undefined} />
              <FormField label={a.opponent!} name="goalsAgainst" inputMode="numeric" autoComplete="off" defaultValue={a.goals_against ?? undefined} />
            </div>
            {called.length > 0 && (
              <details>
                <summary className={buttonClass("secondary", "list-none [&::-webkit-details-marker]:hidden")}>Cargar datos de cada jugador (opcional)</summary>
                <ul className="mt-3 divide-y divide-line">
                  {called.map((p) => (
                    <li key={p.person_id} className="py-3">
                      <fieldset>
                        <legend className="mb-1 font-semibold">{nameOf(p)}</legend>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <FormField label="Minutos" name={`minutes:${p.person_id}`} inputMode="numeric" defaultValue={p.minutes ?? undefined} />
                          <FormField label="Tantos" name={`goals:${p.person_id}`} inputMode="numeric" defaultValue={p.goals || undefined} />
                          <FormSelect label="Amarillas" name={`yellow:${p.person_id}`} defaultValue={String(p.yellow_cards ?? 0)} options={["0", "1", "2"].map((v) => ({ value: v, label: v }))} />
                          <FormSelect label="Rojas" name={`red:${p.person_id}`} defaultValue={String(p.red_cards ?? 0)} options={["0", "1"].map((v) => ({ value: v, label: v }))} />
                        </div>
                      </fieldset>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <Submit className="justify-self-start">Guardar resultado</Submit>
          </ActionForm>
        </Section>
      ) : <p className="text-muted">El resultado se carga desde la hora del partido.</p>)}
    </>
  );
}
