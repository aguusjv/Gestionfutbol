import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Entry } from "@/components/entry";
import { buttonClass } from "@/components/ui";
import { resetPassword } from "@/modules/identity/actions";

export const metadata: Metadata = { title: "Contraseña nueva" };

/** El token se consume al enviar el formulario, no al abrir: los antivirus de correo visitan los enlaces. */
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const { token_hash: token, type } = await searchParams;
  if (typeof token !== "string" || type !== "recovery") {
    return (
      <Entry title="El enlace no es válido">
        <Link href="/recover" className={buttonClass()}>Pedir otro enlace</Link>
      </Entry>
    );
  }
  return (
    <Entry title="Elegí una contraseña nueva">
      <ActionForm action={resetPassword} className="grid gap-4">
        <input type="hidden" name="token" value={token} />
        <FormField label="Contraseña nueva" name="password" type="password" autoComplete="new-password" hint="Al menos 10 caracteres." />
        <FormField label="Código de la aplicación" name="code" inputMode="numeric" autoComplete="one-time-code" hint="Sólo si tu cuenta tiene segundo factor." />
        <Submit>Guardar y entrar</Submit>
      </ActionForm>
    </Entry>
  );
}
