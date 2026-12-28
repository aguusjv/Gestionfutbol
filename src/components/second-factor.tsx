"use client";
import { startTransition, useActionState, useState } from "react";
import type { ActionState } from "@/lib/action";
import { finishSecondFactor, removeSecondFactor, renewRecoveryCodes, startSecondFactor } from "@/modules/identity/actions";
import { ActionForm, FormField, Submit, withConnectionError } from "./action-form";
import { buttonClass } from "./ui";

export const CodeField = ({ id }: { id: string }) =>
  <FormField label="Código de la aplicación" name="code" id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={7} hint="Son 6 números y cambian cada 30 segundos." />;

/** Alta, códigos de respaldo y cambio de teléfono. Los códigos quedan a la vista aunque la página se actualice. */
export function SecondFactor({ enrolled, required, codesLeft, next }: { enrolled: boolean; required: boolean; codesLeft: number; next: string }) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [setup, start, starting] = useActionState(withConnectionError(startSecondFactor), { status: "idle" } as ActionState);
  // Guarda los códigos al recibirlos: después del alta el formulario que los pidió desaparece.
  const keep = (action: (s: ActionState, f: FormData) => Promise<ActionState>) => async (state: ActionState, form: FormData) => {
    const result = await action(state, form);
    if (result.codes) setCodes(result.codes);
    return result;
  };

  if (codes) return <RecoveryCodes codes={codes} next={next} />;
  if (!enrolled) {
    if (setup.setup) {
      return (
        <div className="grid gap-5">
          <p>Escaneá este código con tu aplicación de códigos, por ejemplo Google Authenticator, Microsoft Authenticator o la de contraseñas de tu teléfono.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.setup.qr} alt="Código QR para la aplicación" className="aspect-square w-56 rounded-sm border border-line bg-white" />
          <details>
            <summary className={buttonClass("ghost")}>No puedo escanearlo</summary>
            <p className="mt-1 text-sm">Cargá esta clave a mano en la aplicación:</p>
            <p className="mt-1 break-all font-mono font-semibold">{setup.setup.secret.match(/.{1,4}/g)!.join(" ")}</p>
          </details>
          <ActionForm action={keep(finishSecondFactor)} className="grid gap-4">
            <input type="hidden" name="factorId" value={setup.setup.factorId} />
            <CodeField id="setup-code" />
            <Submit>Activar</Submit>
          </ActionForm>
        </div>
      );
    }
    return (
      <div className="grid gap-4">
        <p>{required
          ? "Tu rol maneja datos o dinero de otras personas. Para entrar vas a necesitar, además de la contraseña, un código que genera tu teléfono."
          : "Podés sumar un código que genera tu teléfono. Así nadie entra a tu cuenta sólo con la contraseña."}</p>
        <button type="button" disabled={starting} onClick={() => startTransition(() => start(new FormData()))} className={buttonClass("primary", "justify-self-start")}>
          {starting ? "Preparando…" : "Configurar"}
        </button>
        {setup.status === "error" && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm font-semibold text-danger">{setup.message}</p>}
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <p>El segundo factor está activo. Te {codesLeft === 1 ? "queda 1 código" : `quedan ${codesLeft} códigos`} de respaldo.</p>
      <details>
        <summary className={buttonClass("ghost")}>Crear códigos de respaldo nuevos</summary>
        <ActionForm action={keep(renewRecoveryCodes)} className="mt-2 grid gap-3">
          <p className="text-sm">Los anteriores dejan de servir.</p>
          <CodeField id="renew-code" />
          <Submit variant="secondary" className="justify-self-start">Crear códigos</Submit>
        </ActionForm>
      </details>
      <details>
        <summary className={buttonClass("ghost")}>{required ? "Cambiar de teléfono" : "Desactivar o cambiar de teléfono"}</summary>
        <ActionForm action={removeSecondFactor} className="mt-2 grid gap-3">
          <p className="text-sm">Se cierran tus otras sesiones y los códigos de respaldo dejan de servir. {required ? "Enseguida configurás el teléfono nuevo." : "Después podés configurar otro."}</p>
          <CodeField id="remove-code" />
          <Submit variant="danger" className="justify-self-start">Quitar este teléfono</Submit>
        </ActionForm>
      </details>
    </div>
  );
}

function RecoveryCodes({ codes, next }: { codes: string[]; next: string }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const shown = codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  return (
    <div className="grid gap-4">
      <p role="status">Guardá estos códigos de respaldo fuera del teléfono. Cada uno sirve una vez para entrar si lo perdés. No se vuelven a mostrar.</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-line bg-surface p-4 font-mono">{shown.map((c) => <li key={c}>{c}</li>)}</ul>
      <button type="button" className={buttonClass("secondary", "justify-self-start")}
        onClick={() => navigator.clipboard.writeText(shown.join("\n")).then(() => setCopied(true), () => setCopied(false))}>{copied ? "Copiados" : "Copiar"}</button>
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={saved} onChange={(e) => setSaved(e.target.checked)} />Ya los guardé</label>
      {/* Navegación completa: la sesión acaba de cambiar. */}
      <button type="button" disabled={!saved} onClick={() => window.location.assign(next)} className={buttonClass("primary", "justify-self-start")}>Continuar</button>
    </div>
  );
}
