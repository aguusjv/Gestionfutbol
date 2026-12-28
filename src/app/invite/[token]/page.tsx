import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, FormField, Submit } from "@/components/action-form";
import { Crest } from "@/components/crest";
import { Entry } from "@/components/entry";
import { buttonClass } from "@/components/ui";
import { brandStyle } from "@/lib/color";
import { getAccount } from "@/lib/session";
import { acceptAsCurrentAccount, acceptAsNewAccount, logout } from "@/modules/identity/actions";
import { peekInvitation } from "@/modules/identity/service";

export const metadata: Metadata = { title: "Invitación" };

const closed = {
  accepted: "Esta invitación ya se usó. Ingresá con tu cuenta.",
  expired: "La invitación venció. Pedile una nueva a tu club.",
  revoked: "El club anuló esta invitación.",
};

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const invitation = await peekInvitation(token);
  if (!invitation) {
    return (
      <Entry title="El enlace no es válido">
        <p className="mb-5 text-muted">Copialo completo o pedile uno nuevo a tu club.</p>
        <Link href="/login" className={buttonClass()}>Ir al ingreso</Link>
      </Entry>
    );
  }
  const frame = {
    brand: brandStyle(invitation.primary_color, invitation.secondary_color),
    crest: <Crest name={invitation.club_name} primary={invitation.primary_color} secondary={invitation.secondary_color} pattern={invitation.crest_pattern} size={64} />,
  };
  if (invitation.state !== "pending") {
    return (
      <Entry title={invitation.club_name} {...frame}>
        <p className="mb-5">{closed[invitation.state]}</p>
        <Link href="/login" className={buttonClass()}>Ir al ingreso</Link>
      </Entry>
    );
  }

  const account = await getAccount();
  const purpose = invitation.kind === "portal" ? "para usar el portal de familias" : `como ${invitation.role_name}`;
  const intro = <p className="mb-6">Te invitaron {purpose} con el correo <strong className="break-words">{invitation.email}</strong>.</p>;

  if (account && account.email.toLowerCase() !== invitation.email) {
    return (
      <Entry title={`Sumate a ${invitation.club_name}`} {...frame}>
        {intro}
        <p className="mb-5">Ahora estás con otra cuenta. Cerrá la sesión y volvé a abrir este enlace.</p>
        <form action={logout}><button className={buttonClass("secondary")}>Cerrar sesión</button></form>
      </Entry>
    );
  }
  return (
    <Entry title={`Sumate a ${invitation.club_name}`} {...frame}>
      {intro}
      {account ? (
        <ActionForm action={acceptAsCurrentAccount.bind(null, token)} className="grid gap-4"><Submit>Aceptar invitación</Submit></ActionForm>
      ) : invitation.has_account ? (
        <Link href={`/login?next=/invite/${token}`} className={buttonClass()}>Ingresar para aceptar</Link>
      ) : (
        <ActionForm action={acceptAsNewAccount.bind(null, token)} className="grid gap-4">
          <FormField label="Nombre y apellido" name="fullName" autoComplete="name" />
          <FormField label="Creá una contraseña" name="password" type="password" autoComplete="new-password" hint="Al menos 10 caracteres." />
          <Submit>Crear cuenta y entrar</Submit>
        </ActionForm>
      )}
    </Entry>
  );
}
