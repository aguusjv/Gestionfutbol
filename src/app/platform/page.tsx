import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { isPlatformAdmin, requireAccount } from "@/lib/session";
import { logout } from "@/modules/identity/actions";
import { createClub, inviteClubAdmin, setClubStatus, setPlan } from "@/modules/platform/actions";
import { listClubs, listPlans } from "@/modules/platform/service";

export const metadata: Metadata = { title: "Plataforma" };

export default async function PlatformPage() {
  const { userId } = await requireAccount();
  if (!(await isPlatformAdmin())) notFound();
  const [clubs, plans] = await Promise.all([listClubs(userId), listPlans(userId)]);
  const options = plans.filter((p) => p.is_active).map((p) => ({ value: p.id, label: p.name }));
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title="Clubes de la plataforma">
        <Link href="/platform/plans" className={buttonClass("secondary")}>Planes</Link>
        <Link href="/platform/status" className={buttonClass("secondary")}>Estado del sistema</Link>
        <Link href="/security" className={buttonClass("secondary")}>Seguridad</Link>
        <form action={logout}><button className={buttonClass("secondary")}>Cerrar sesión</button></form>
      </PageHeader>
      <Section title="Crear un club" description="Se crea con los roles iniciales. La persona que administra el club recibe un enlace de invitación.">
        <ActionForm action={createClub} className="grid items-start gap-4 sm:grid-cols-2 [&>div:last-child]:sm:col-span-2" resetOnSuccess>
          <FormField label="Nombre" name="name" />
          <FormField label="Dirección web" name="slug" hint="Por ejemplo: club-horizonte" autoCapitalize="none" />
          <FormField label="Correo de quien administra" name="adminEmail" type="email" />
          <FormSelect label="Plan" name="planId" defaultValue={plans.find((p) => p.is_default)?.id} options={options} />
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
                <p className="text-sm">Plan {club.plan}. <span className="text-muted">{club.members} {club.members === 1 ? "socio activo" : "socios activos"}, {club.branches} {club.branches === 1 ? "sede" : "sedes"}.</span></p>
                {options.length > 1 && (
                  <details>
                    <summary className={buttonClass("ghost")}>Cambiar el plan<span className="sr-only"> de {club.name}</span></summary>
                    <ActionForm action={setPlan} className="mt-2 grid max-w-sm gap-3">
                      <input type="hidden" name="tenantId" value={club.id} />
                      <FormSelect label="Plan nuevo" name="planId" id={`plan-${club.id}`} defaultValue="" placeholder="Elegí" options={options.filter((o) => o.value !== club.plan_id)} />
                      <FormField label="Motivo" name="reason" id={`plan-reason-${club.id}`} maxLength={300} hint="El club lo ve en su actividad." />
                      <p className="text-sm text-muted">Rige enseguida. Lo que el plan nuevo no incluye se oculta y no se borra. Si el club ya supera un límite, conserva todo pero no puede sumar más.</p>
                      <Submit variant="secondary" className="justify-self-start">Cambiar el plan</Submit>
                    </ActionForm>
                  </details>
                )}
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
