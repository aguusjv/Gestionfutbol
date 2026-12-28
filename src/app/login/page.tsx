import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Entry } from "@/components/entry";
import { buttonClass } from "@/components/ui";
import { getAccount } from "@/lib/session";
import { login } from "@/modules/identity/actions";
import { safeNext } from "@/modules/identity/schema";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const target = safeNext(typeof next === "string" ? next : undefined);
  if (await getAccount()) redirect(target);
  return (
    <Entry title="Ingresá a tu club">
      <ActionForm action={login} className="grid gap-4">
        <input type="hidden" name="next" value={target} />
        <FormField label="Correo" name="email" type="email" autoComplete="username" />
        <FormField label="Contraseña" name="password" type="password" autoComplete="current-password" />
        <Submit>Ingresar</Submit>
      </ActionForm>
      <Link href="/recover" className={buttonClass("ghost", "mt-3")}>Olvidé mi contraseña</Link>
      <p className="mt-6 border-t border-line pt-4 text-sm text-muted">Las cuentas se crean por invitación. Si no tenés una, pedísela a la secretaría de tu club.</p>
    </Entry>
  );
}
