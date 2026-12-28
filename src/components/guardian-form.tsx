"use client";
import { useRef, useState } from "react";
import type { ActionState } from "@/lib/action";
import { relationships } from "@/modules/people/schema";
import type { PersonOption } from "@/modules/people/actions";
import { ActionForm, FormField, FormSelect, Submit } from "./action-form";
import { buttonClass } from "./ui";

/** Vincula a esta persona con su tutor o con alguien a cargo. */
export function GuardianForm({ personId, today, action, search }: {
  personId: string; today: string;
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  search: (q: string) => Promise<PersonOption[]>;
}) {
  const [direction, setDirection] = useState<"guardian" | "dependent">("guardian");
  const [options, setOptions] = useState<PersonOption[] | null>(null);
  const [chosen, setChosen] = useState<PersonOption | null>(null);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);

  async function run() {
    const turn = ++latest.current;
    setFailed(false);
    try {
      const found = await search(input.current?.value ?? "");
      if (turn === latest.current) setOptions(found.filter((o) => o.id !== personId));
    } catch {
      setFailed(true);
    }
  }

  const submit = async (state: ActionState, form: FormData) => {
    const result = await action(state, form);
    if (result.status === "ok") {
      setChosen(null);
      setOptions(null);
      if (input.current) input.current.value = "";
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
      <div>
        <label htmlFor="person-search" className="mb-1 block text-sm font-semibold">Buscá por nombre o documento</label>
        <div className="flex gap-2">
          <input id="person-search" ref={input} type="search" className="min-h-11 min-w-0 flex-1 rounded-md border border-field bg-surface px-3"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void run(); } }} />
          <button type="button" onClick={() => void run()} className={buttonClass("secondary")}>Buscar</button>
        </div>
        <div aria-live="polite">
          {failed && <p className="mt-2 text-sm font-semibold text-danger">No pudimos buscar. Probá de nuevo.</p>}
          {options?.length === 0 && <p className="mt-2 text-sm text-muted">No hay personas activas con esos datos. Tiene que estar cargada en el padrón.</p>}
        </div>
        {options && options.length > 0 && (
          <fieldset className="mt-2 rounded-md border border-line bg-surface px-3 py-1">
            <legend className="sr-only">Resultados</legend>
            {options.map((o) => (
              <label key={o.id} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="$choice" checked={chosen?.id === o.id} onChange={() => setChosen(o)} className="size-4" /> {o.label}
              </label>
            ))}
          </fieldset>
        )}
      </div>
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
