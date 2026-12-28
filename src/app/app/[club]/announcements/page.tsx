import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { ActionForm, ConfirmAction, FormField, FormSelect, FormTextArea, Submit } from "@/components/action-form";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { requireStaffSomewhere } from "@/lib/session";
import { publishAnnouncement, withdrawAnnouncement } from "@/modules/notifications/actions";
import { type Announcement, listAnnouncements, listAudiences } from "@/modules/notifications/service";

export const metadata: Metadata = { title: "Comunicados" };

const delivery = (a: Announcement) => [
  a.recipients === 1 ? "1 cuenta" : `${a.recipients} cuentas`, a.opened === 1 ? "la abrió 1" : `la abrieron ${a.opened}`,
  !a.by_email ? "sin correo" : [a.sent > 0 && `${a.sent} por correo`, a.queued > 0 && `${a.queued} en cola`, a.failed > 0 && `${a.failed} con error`].filter(Boolean).join(", "),
].filter(Boolean).join(". ");

export default async function AnnouncementsPage({ params }: PageProps<"/app/[club]/announcements">) {
  const { club, context } = await requireStaffSomewhere((await params).club, "announcements.manage");
  const [announcements, audiences] = await Promise.all([listAnnouncements(context), listAudiences(context)]);
  return (
    <>
      <PageHeader title="Comunicados" />
      <Section title="Escribir un comunicado" description="Lo puede leer cualquiera del grupo elegido. No pongas datos personales, de salud ni deudas de nadie.">
        <ActionForm action={publishAnnouncement.bind(null, club.slug)} className="grid max-w-2xl gap-4" resetOnSuccess>
          <input type="hidden" name="id" value={randomUUID()} />
          <FormSelect label="Para" name="audience" placeholder="Elegí un grupo" options={[...audiences]} />
          <FormField label="Título" name="title" maxLength={120} />
          <FormTextArea label="Mensaje" name="body" maxLength={4000} rows={6} />
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="byEmail" defaultChecked className="size-4" /> Enviarlo también por correo</label>
          <Submit className="justify-self-start">Revisar antes de enviar</Submit>
        </ActionForm>
      </Section>
      <Section title="Enviados">
        {announcements.length === 0 ? <Empty title="Todavía no se envió ninguno." /> : (
          <ul className="divide-y divide-line">
            {announcements.map((a) => (
              <li key={a.id} className="py-4">
                <h3 className="flex flex-wrap items-center gap-x-3 text-lg">{a.title}{a.withdraw_reason && <Badge tone="danger">Retirado</Badge>}</h3>
                <p className="text-sm text-muted">{a.target_name}. {a.author}, {formatDateTime(a.published_at)}</p>
                <p className="my-2 max-w-prose whitespace-pre-line break-words">{a.body}</p>
                <p className="text-sm text-muted">{delivery(a)}</p>
                {a.withdraw_reason ? <p className="text-sm">Motivo: {a.withdraw_reason}</p> : (
                  <ConfirmAction action={withdrawAnnouncement.bind(null, club.slug)} fields={{ id: a.id }} label="Retirar" confirmLabel="Retirar comunicado" reason="Motivo"
                    question="Desaparece de los avisos de todos y no salen los correos pendientes. Los que ya se enviaron no se pueden recuperar." />
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
