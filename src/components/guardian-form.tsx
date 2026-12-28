"use client";
import { useState } from "react";
import type { ActionState } from "@/lib/action";
import type { PersonOption } from "@/modules/people/actions";
import { relationships } from "@/modules/people/schema";
import { ActionForm, FormField, FormSelect, Submit } from "./action-form";
import { PersonPicker } from "./person-picker";

/** Vincula a esta persona con su tutor o con alguien a cargo. */
export function GuardianForm({ personId, today, action, search }: {
  personId: string; today: string;
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  search: (q: string) => Promise<PersonOption[]>;
}) {
  const [direction, setDirection] = useState<"guardian" | "dependent">("guardian");
  const [chosen, setChosen] = useState<PersonOption | null>(null);
  const [round, setRound] = useState(0);

  const submit = async (state: ActionState, form: FormData) => {
    const result = await action(state, form);
    if (result.status === "ok") {
      setChosen(null);
      setRound((n) => n + 1);
    }
    return result;
  };

  return (
    <ActionForm action={submit} className="grid max-w-xl gap-4">
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">La otra persona es</legend>
        <div className="flex flex-wrap gap-x-6">
          {([["guardian", "Quien la tiene a cargo"], ["dependent", "Alguien que tiene a cargo"]] as const).map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="$direction" checked={direction === value} onChange={() => setDirection(value)} className="size-4" /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      <PersonPicker key={round} search={search} exclude={[personId]} chosen={chosen} onChoose={setChosen} />
      {chosen && (
        <>
          <input type="hidden" name="guardianId" value={direction === "guardian" ? chosen.id : personId} />
          <input type="hidden" name="dependentId" value={direction === "guardian" ? personId : chosen.id} />
          <div className="grid gap-4 sm:grid-cols-3">
            <FormSelect label="Vínculo" name="relationship" defaultValue="" placeholder="Elegí"
              options={Object.entries(relationships).map(([value, label]) => ({ value, label }))} />
            <FormField label="Desde" name="startsOn" type="date" defaultValue={today} />
            <FormField label="Hasta (opcional)" name="endsOn" type="date" />
          </div>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="verified" className="mt-1 size-4 shrink-0" />
            <span>Vi la documentación que acredita el vínculo. <span className="text-muted">Sin esta verificación, el tutor no ve los datos en el portal.</span></span>
          </label>
          <Submit className="justify-self-start">Agregar vínculo</Submit>
        </>
      )}
    </ActionForm>
  );
}
