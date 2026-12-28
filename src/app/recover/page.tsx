import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Entry } from "@/components/entry";
import { buttonClass } from "@/components/ui";
import { requestRecovery } from "@/modules/identity/actions";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RecoverPage() {
  return (
    <Entry title="Recuperá tu contraseña">
      <ActionForm action={requestRecovery} className="grid gap-4">
        <FormField label="Correo" name="email" type="email" autoComplete="username" />
        <Submit>Enviar enlace</Submit>
      </ActionForm>
      <Link href="/login" className={buttonClass("ghost", "mt-3")}>Volver a ingresar</Link>
    </Entry>
  );
}
