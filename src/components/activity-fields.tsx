import { FormField, FormSelect } from "@/components/action-form";
import { today } from "@/lib/format";
import type { Activity } from "@/modules/teams/service";

/** Campos comunes de entrenamientos y partidos. */
export function ActivityFields({ kind, activity: a }: { kind: Activity["kind"]; activity?: Activity }) {
  const match = kind === "match";
  return (
    <>
      {match && <>
        <FormField label="Rival" name="opponent" maxLength={80} defaultValue={a?.opponent ?? undefined} />
        <FormSelect label="Se juega" name="side" defaultValue={a && !a.is_home ? "away" : "home"} options={[{ value: "home", label: "De local" }, { value: "away", label: "De visitante" }]} />
        <FormField label="Competencia (opcional)" name="competition" maxLength={80} defaultValue={a?.competition ?? undefined} hint="Por ejemplo: amistoso o fecha 3 de la liga" />
      </>}
      <FormField label="Fecha" name="date" type="date" defaultValue={a?.date ?? today()} />
      <FormField label="Hora" name="time" type="time" defaultValue={a?.time ?? undefined} />
      <FormField label="Duración en minutos" name="minutes" inputMode="numeric" defaultValue={a?.minutes ?? 90} />
      <FormField label="Lugar (opcional)" name="place" maxLength={120} defaultValue={a?.place ?? undefined} />
      <div className="sm:col-span-2"><FormField label={match ? "Indicaciones (opcional)" : "Objetivo (opcional)"} name="notes" maxLength={500} defaultValue={a?.notes ?? undefined} hint="Lo ve el equipo del club, no las familias." /></div>
    </>
  );
}
