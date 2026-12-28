import type { Metadata } from "next";
import { ActionForm, Submit } from "@/components/action-form";
import { PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { saveRolePermissions } from "@/modules/identity/actions";
import { listPermissions, listRoles } from "@/modules/identity/service";

export const metadata: Metadata = { title: "Roles y permisos" };

export default async function RolesPage({ params }: PageProps<"/app/[club]/settings/roles">) {
  const { club, context, can } = await requireStaff((await params).club, "users.read");
  const [roles, permissions] = await Promise.all([listRoles(context), listPermissions(context)]);
  return (
    <>
      <PageHeader title="Roles y permisos" />
      <p className="mb-6 max-w-prose text-muted">Los cambios rigen en el acto para todas las personas con ese rol. Crear, editar o descargar incluye siempre el permiso de ver.</p>
      {roles.map((role) => {
        const editable = can("roles.manage") && !role.is_locked && !role.is_mine;
        const granted = permissions.filter((p) => role.permissions.includes(p.key));
        return (
          <Section key={role.id} title={role.name} description={role.description}>
            {editable ? (
              <details>
                <summary className="min-h-8 font-semibold text-brand-text underline underline-offset-4">
                  {granted.length === 0 ? "Sin permisos en las funciones actuales" : `${granted.length} ${granted.length === 1 ? "permiso" : "permisos"}`}<span className="sr-only"> de {role.name}</span>
                </summary>
                {/* La clave vuelve a montar las casillas con lo que quedó guardado. */}
                <ActionForm key={role.permissions.join()} action={saveRolePermissions.bind(null, club.slug, role.id)} className="mt-3 grid gap-1">
                  {permissions.map((p) => (
                    <label key={p.key} className="flex min-h-10 items-center gap-3">
                      <input type="checkbox" name="permission" value={p.key} defaultChecked={role.permissions.includes(p.key)} className="size-4 shrink-0" />
                      <span><span className="text-muted">{p.module}:</span> {p.description}</span>
                    </label>
                  ))}
                  <Submit variant="secondary" className="mt-2 justify-self-start">Guardar permisos</Submit>
                </ActionForm>
              </details>
            ) : (
              <>
                <ul className="list-disc pl-5">{granted.map((p) => <li key={p.key}>{p.description}</li>)}</ul>
                {granted.length === 0 && <p>Sin permisos en las funciones actuales.</p>}
                {can("roles.manage") && <p className="mt-2 text-sm text-muted">{role.is_locked ? "Este rol no se modifica: garantiza que siempre haya quien administre el club." : "No podés modificar un rol que tenés asignado."}</p>}
              </>
            )}
          </Section>
        );
      })}
    </>
  );
}
