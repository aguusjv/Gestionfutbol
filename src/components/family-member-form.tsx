"use client";
import { useState } from "react";
import type { ActionState } from "@/lib/action";
import type { PersonOption } from "@/modules/people/actions";
import { ActionForm, FormField, Submit } from "./action-form";
import { PersonPicker } from "./person-picker";

/** Elige una persona del padrón para sumarla a un grupo, o para crear uno con ella. */
export function FamilyMemberForm({ action, search, exclude, withName, submitLabel }: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  search: (q: string) => Promise<PersonOption[]>;
  exclude?: string[]; withName?: boolean; submitLabel: string;
}) {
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
      {withName && <FormField label="Nombre del grupo" name="name" hint="Por ejemplo: Familia Acosta" maxLength={80} />}
      <PersonPicker key={round} search={search} exclude={exclude} chosen={chosen} onChoose={setChosen} />
      {chosen && (
        <>
          <input type="hidden" name="personId" value={chosen.id} />
          <Submit className="justify-self-start">{submitLabel}</Submit>
        </>
      )}
    </ActionForm>
  );
}
