"use client";
import clsx from "clsx";
import { unstable_rethrow } from "next/navigation";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { ActionState } from "@/lib/action";
import { buttonClass, Field, Select, TextArea } from "./ui";

type Action = (state: ActionState, form: FormData) => Promise<ActionState>;
const FormContext = createContext<{ state: ActionState; pending: boolean }>({ state: { status: "idle" }, pending: false });

/** Sin respuesta no se sabe si el servidor llegó a guardar: se avisa y no se pierde lo escrito. */
export const withConnectionError = (action: Action): Action => async (state, form) => {
  try {
    return await action(state, form);
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error", message: "No pudimos confirmar si se guardó. Revisá tu conexión y, antes de repetirlo, actualizá la página para ver si quedó registrado." };
  }
};

/**
 * Formulario con envío único, errores por campo y foco en el primero que falla.
 * No usa el envío nativo para que React no borre lo escrito cuando hay un error.
 */
export function ActionForm({ action, children, className, resetOnSuccess, successText }: {
  action: Action; children: ReactNode; className?: string; resetOnSuccess?: boolean; successText?: string;
}) {
  const [state, dispatch, pending] = useActionState(withConnectionError(action), { status: "idle" } as ActionState);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "error") {
      ref.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    }
    if (state.status === "ok" && resetOnSuccess && !state.confirm) ref.current?.reset();
  }, [state, resetOnSuccess]);

  const submit = (form: FormData) => startTransition(() => dispatch(form));

  return (
    <form ref={ref} method="post" noValidate className={className} aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) submit(new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter));
      }}>
      <FormContext value={{ state, pending }}>
        {children}
        <div aria-live="polite" className="empty:hidden">
          {state.status === "error" && !pending && (
            <p className="rounded-md bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{state.message}</p>
          )}
          {state.status === "ok" && !pending && !state.confirm && !state.link && (state.message ?? successText) && (
            <p className="rounded-md bg-ok-soft px-3 py-2 text-sm font-semibold text-ok">{state.message ?? successText}</p>
          )}
          {state.link && !pending && <CopyLink key={state.link} link={state.link} />}
          {state.confirm && !pending && (
            <div className="rounded-md bg-warn-soft px-3 py-3 text-sm text-warn">
              <p className="font-semibold">{state.message}</p>
              <ul className="my-2 list-disc pl-5">{state.confirm.items.map((item) => <li key={item}>{item}</li>)}</ul>
              <button type="submit" name="confirmed" value={state.confirm.value ?? "yes"} className={buttonClass("secondary")}>{state.confirm.label}</button>
            </div>
          )}
        </div>
      </FormContext>
    </form>
  );
}

function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="rounded-md bg-ok-soft p-3 text-sm">
      <label htmlFor="invite-link" className="font-semibold text-ok">Invitación creada. Copiá el enlace ahora: no se vuelve a mostrar.</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()}
          className="min-h-11 min-w-0 flex-1 basis-48 rounded-md border border-field bg-surface px-3" />
        <button type="button" className={buttonClass("secondary")}
          onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? "Copiado" : "Copiar enlace"}
        </button>
      </div>
      <p className="mt-2 text-muted">Vence en 7 días, sirve una sola vez y sólo para ese correo.</p>
    </div>
  );
}

export function FormField(props: Omit<React.ComponentProps<typeof Field>, "error">) {
  const { state } = useContext(FormContext);
  return <Field {...props} error={state.fields?.[props.name]} />;
}

export function FormSelect(props: Omit<React.ComponentProps<typeof Select>, "error">) {
  const { state } = useContext(FormContext);
  return <Select {...props} error={state.fields?.[props.name]} />;
}

export function FormTextArea(props: Omit<React.ComponentProps<typeof TextArea>, "error">) {
  const { state } = useContext(FormContext);
  return <TextArea {...props} error={state.fields?.[props.name]} />;
}

export function Submit({ children, variant = "primary", className }: {
  children: ReactNode; variant?: "primary" | "secondary" | "danger" | "ghost"; className?: string;
}) {
  const { pending } = useContext(FormContext);
  // Sin esto, un envío muy temprano usaría el formulario nativo.
  const hydrated = useHydrated();
  return (
    <button type="submit" disabled={pending || !hydrated} className={buttonClass(variant, className)}>
      {pending ? "Guardando…" : children}
    </button>
  );
}

const subscribe = () => () => {};
/** false hasta que React toma el control de la página. */
const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);

/** Botón que pide confirmación en el lugar, sin diálogos del navegador. */
export function ConfirmAction({ action, fields, label, question, confirmLabel, reason, className }: {
  action: Action; fields: Record<string, string>; label: string; question: string; confirmLabel: string;
  reason?: string; className?: string;
}) {
  return (
    <details className={clsx("group", className)}>
      <summary className={buttonClass("ghost", "list-none text-danger [&::-webkit-details-marker]:hidden")}>{label}</summary>
      <ActionForm action={action} className="mt-1 grid gap-3 rounded-md border border-danger bg-surface p-3 text-left">
        {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <p className="max-w-prose text-sm">{question}</p>
        {reason && <ReasonField label={reason} id={Object.values(fields).join("-")} />}
        <Submit variant="danger" className="justify-self-start">{confirmLabel}</Submit>
      </ActionForm>
    </details>
  );
}

function ReasonField({ label, id }: { label: string; id: string }) {
  const { state } = useContext(FormContext);
  return <Field label={label} name="reason" id={`reason-${id}`} maxLength={300} error={state.fields?.reason} />;
}
