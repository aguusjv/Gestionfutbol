"use client";
import { type ReactNode, useState } from "react";
import type { ActionState } from "@/lib/action";
import type { PersonOption } from "@/modules/people/actions";
import { ActionForm, Submit } from "./action-form";
import { PersonPicker } from "./person-picker";

/** Formulario que se envía con una persona del padrón (`personId`) y los campos que se le agreguen. */
export function ChoosePersonForm({ action, search, exclude, submitLabel, children }: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  search: (q: string) => Promise<PersonOption[]>;
  exclude?: string[]; submitLabel: string; children?: ReactNode;
}) {
  const [chosen, setChosen] = useState<PersonOption | null>(null);
  const [round, setRound] = useState(0);
  const submit = async (state: ActionState, form: FormData) => {
    const result = await action(state, form);
    if (result.status === "ok" && !result.confirm) {
      setChosen(null);
      setRound((n) => n + 1);
    }
    return result;
  };
  return (
    <ActionForm action={submit} className="grid max-w-xl gap-4">
      <PersonPicker key={round} search={search} exclude={exclude} chosen={chosen} onChoose={setChosen} />
      {chosen && (
        <>
          <input type="hidden" name="personId" value={chosen.id} />
          {children}
          <Submit className="justify-self-start">{submitLabel}</Submit>
        </>
      )}
    </ActionForm>
  );
}
