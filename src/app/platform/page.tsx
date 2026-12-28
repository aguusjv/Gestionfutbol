import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmAction, FormField, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { isPlatformAdmin, requireAccount } from "@/lib/session";
import { logout } from "@/modules/identity/actions";
import { createClub, inviteClubAdmin, setClubStatus } from "@/modules/platform/actions";
import { listClubs } from "@/modules/platform/service";

export const metadata: Metadata = { title: "Plataforma" };

export default async function PlatformPage() {
  const { userId } = await requireAccount();
  if (!(await isPlatformAdmin())) notFound();
  const clubs = await listClubs(userId);
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title="Clubes de la plataforma">
        <Link href="/platform/status" className={buttonClass("secondary")}>Estado del sistema</Link>
        <Link href="/security" className={buttonClass("secondary")}>Seguridad</Link>
        <form action={logout}><button className={buttonClass("secondary")}>Cerrar sesión</button></form>
      </PageHeader>
      <Section title="Crear un club" description="Se crea con los roles iniciales. La persona que administra el club recibe un enlace de invitación.">
        <ActionForm action={createClub} className="grid gap-4 sm:grid-cols-3 [&>div:last-child]:sm:col-span-3" resetOnSuccess>
          <FormField label="Nombre" name="name" />
          <FormField label="Dirección web" name="slug" hint="Por ejemplo: club-horizonte" autoCapitalize="none" />
          <FormField label="Correo de quien administra" name="adminEmail" type="email" />
          <Submit className="sm:col-start-1">Crear club</Submit>
        </ActionForm>
      </Section>
      <Section title="Clubes">
        {clubs.length === 0 ? <Empty title="Todavía no hay clubes." /> : (
          <ul className="divide-y divide-line">
            {clubs.map((club) => (
              <li key={club.id} className="grid gap-2 py-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <strong>{club.name}</strong>
                  <span className="text-sm text-muted">/{club.slug}</span>
                  {club.status === "active" ? <Badge tone="ok">Activo</Badge> : <Badge tone="danger">Suspendido</Badge>}
                  {!club.has_admin && <Badge tone="warn">{club.pending_admin_invite ? "Invitación pendiente" : "Sin administrador"}</Badge>}
                  <span className="text-sm text-muted">{club.active_users} cuentas · alta {formatDateTime(club.created_at)}</span>
                </div>
                {!club.has_admin && (
                  <details>
                    <summary className={buttonClass("ghost")}>Volver a invitar a quien administra</summary>
                    <ActionForm action={inviteClubAdmin.bind(null, club.id)} className="mt-2 grid max-w-sm gap-3">
                      <FormField label="Correo" name="email" id={`email-${club.id}`} type="email" />
                      <Submit variant="secondary">Crear enlace nuevo</Submit>
                    </ActionForm>
                  </details>
                )}
                {club.status === "active" ? (
                  <ConfirmAction action={setClubStatus} fields={{ id: club.id, status: "suspended" }} label="Suspender"
                    question={`Nadie de ${club.name} va a poder entrar hasta que lo reactives. Los datos se conservan.`} reason="Motivo" confirmLabel="Suspender club" />
                ) : (
                  <ConfirmAction action={setClubStatus} fields={{ id: club.id, status: "active" }} label="Reactivar"
                    question={`Las cuentas de ${club.name} vuelven a entrar con los permisos que tenían.`} reason="Motivo" confirmLabel="Reactivar club" />
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </main>
  );
}
