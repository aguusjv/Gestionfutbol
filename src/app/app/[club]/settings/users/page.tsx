import type { Metadata } from "next";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { Badge, buttonClass, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { assignRole, inviteStaff, removeAssignment, resetMfa, revokeInvitation, revokeUser } from "@/modules/identity/actions";
import { listRoles, listStaffInvitations, listUsers } from "@/modules/identity/service";
import { listSports } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Usuarios" };

export default async function UsersPage({ params }: PageProps<"/app/[club]/settings/users">) {
  const { club, context, can } = await requireStaff((await params).club, "users.read");
  const [users, invitations, roles, sports] = await Promise.all([
    listUsers(context), listStaffInvitations(context), listRoles(context), listSports(context),
  ]);
  const manage = can("users.manage");
  const { slug } = club;
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));
  const sportOptions = sports.filter((s) => s.is_active).map((s) => ({ value: s.id, label: `Sólo ${s.name}` }));

  return (
    <>
      <PageHeader title="Usuarios" />
      {manage && (
        <Section title="Invitar a alguien del equipo" description="Se crea un enlace personal para que elija su contraseña. Enviáselo vos por el medio que uses.">
          <ActionForm action={inviteStaff.bind(null, slug)} resetOnSuccess className="grid items-start gap-4 sm:grid-cols-3 [&>div[aria-live]]:sm:col-span-3">
            <FormField label="Correo" name="email" type="email" />
            <FormSelect label="Rol" name="roleId" defaultValue="" placeholder="Elegí un rol" options={roleOptions} />
            <FormSelect label="Alcance" name="sportId" defaultValue="" placeholder="Todo el club" options={sportOptions} />
            <Submit className="justify-self-start">Crear invitación</Submit>
          </ActionForm>
        </Section>
      )}
      {invitations.length > 0 && (
        <Section title="Invitaciones pendientes">
          <ul className="divide-y divide-line">
            {invitations.map((i) => (
              <li key={i.id} className="py-2">
                <div className="flex flex-wrap items-center gap-x-3"><strong className="break-all">{i.email}</strong>
                  <span className="text-muted">{i.role}{i.scope && `, sólo ${i.scope}`}</span>
                  {i.expired ? <Badge tone="danger">Vencida</Badge> : <span className="text-sm text-muted">Vence el {formatDateTime(i.expires_at)}</span>}
                </div>
                {manage && <ConfirmAction action={revokeInvitation.bind(null, slug)} fields={{ id: i.id }} label="Anular"
                  question="El enlace enviado deja de funcionar." confirmLabel="Anular invitación" />}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Equipo">
        <ul className="divide-y divide-line">
          {users.map((u) => {
            const self = u.user_id === context.userId;
            return (
              <li key={u.user_id} className="py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong>{u.full_name}</strong>{self && <Badge>Vos</Badge>}
                  {u.status === "active" && (u.has_mfa ? <Badge tone="ok">Segundo factor activo</Badge> : u.needs_mfa && <Badge tone="warn">Falta el segundo factor</Badge>)}
                  {u.status === "revoked" && <Badge tone="danger">Sin acceso</Badge>}
                  <span className="break-all text-sm text-muted">{u.email}</span>
                </div>
                <p className="text-sm">{u.assignments.map((a) => a.role + (a.scope ? ` (${a.scope})` : "")).join(", ")}</p>
                {manage && !self && u.status === "active" && (
                  <details>
                    <summary className={buttonClass("ghost")}>Cambiar acceso<span className="sr-only"> de {u.full_name}</span></summary>
                    <div className="mt-2 grid gap-4 rounded-md border border-line bg-surface p-4">
                      {u.assignments.map((a) => (
                        <ConfirmAction key={a.id} action={removeAssignment.bind(null, slug)} fields={{ id: a.id }}
                          label={`Quitar rol ${a.role}${a.scope ? ` (${a.scope})` : ""}`} question={`${u.full_name} pierde los permisos de este rol en el acto.`} confirmLabel="Quitar rol" />
                      ))}
                      <ActionForm action={assignRole.bind(null, slug)} className="grid items-start gap-3 sm:grid-cols-2">
                        <input type="hidden" name="userId" value={u.user_id} />
                        <FormSelect label="Agregar rol" name="roleId" id={`role-${u.user_id}`} defaultValue="" placeholder="Elegí un rol" options={roleOptions} />
                        <FormSelect label="Alcance" name="sportId" id={`sport-${u.user_id}`} defaultValue="" placeholder="Todo el club" options={sportOptions} />
                        <Submit variant="secondary" className="justify-self-start">Agregar rol</Submit>
                      </ActionForm>
                      {u.has_mfa && <ConfirmAction action={resetMfa.bind(null, slug)} fields={{ id: u.user_id }} label="Quitar el segundo factor" reason="Motivo" confirmLabel="Quitar segundo factor"
                        question={`Sólo si ${u.full_name} perdió el teléfono y los códigos de respaldo. Confirmá antes que sea esa persona: se cierran sus sesiones y configura uno nuevo al entrar.`} />}
                      <ConfirmAction action={revokeUser.bind(null, slug)} fields={{ id: u.user_id }} label="Revocar todo el acceso"
                        question={`${u.full_name} deja de poder entrar al club en el acto, incluido el portal. Para volver necesita otra invitación.`} confirmLabel="Revocar acceso" />
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}
