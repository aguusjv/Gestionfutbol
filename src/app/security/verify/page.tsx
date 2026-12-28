import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Entry } from "@/components/entry";
import { CodeField } from "@/components/second-factor";
import { buttonClass } from "@/components/ui";
import { safeNext } from "@/lib/fields";
import { requireSession } from "@/lib/session";
import { logout, redeemRecoveryCode, verifySecondFactor } from "@/modules/identity/actions";

export const metadata: Metadata = { title: "Segundo factor" };

export default async function VerifyPage({ searchParams }: PageProps<"/security/verify">) {
  const { next } = await searchParams;
  const target = safeNext(typeof next === "string" ? next : undefined);
  const { pending } = await requireSession();
  if (pending !== "verify") redirect(pending ? "/security" : target);
  return (
    <Entry title="Ingresá el código de tu teléfono">
      <ActionForm action={verifySecondFactor} className="grid gap-4">
        <input type="hidden" name="next" value={target} />
        <CodeField id="code" />
        <Submit>Continuar</Submit>
      </ActionForm>
      <details className="mt-4">
        <summary className={buttonClass("ghost")}>No tengo el teléfono</summary>
        <ActionForm action={redeemRecoveryCode} className="mt-2 grid gap-3">
          <p className="text-sm">Usá uno de tus códigos de respaldo. Después configurás el segundo factor de nuevo. Si tampoco los tenés, pedile ayuda a quien administra tu club.</p>
          <FormField label="Código de respaldo" name="code" id="recovery" autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <Submit variant="secondary" className="justify-self-start">Usar código</Submit>
        </ActionForm>
      </details>
      <form action={logout} className="mt-6 border-t border-line pt-4"><button className={buttonClass("ghost")}>Cerrar sesión</button></form>
    </Entry>
  );
}
