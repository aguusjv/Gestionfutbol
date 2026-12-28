import { Bell } from "lucide-react";
import Link from "next/link";
import { ActionForm, Submit } from "@/components/action-form";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import type { Context } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { markAllRead, openNotification, savePreferences } from "@/modules/notifications/actions";
import { topics, type Topic } from "@/modules/notifications/schema";
import { countUnread, getInbox } from "@/modules/notifications/service";

export async function InboxLink({ area, slug, context }: { area: "app" | "portal"; slug: string; context: Context }) {
  const unread = await countUnread(context);
  return (
    <Link href={`/${area}/${slug}/inbox`} className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap underline-offset-4 hover:underline">
      <Bell size={18} aria-hidden /> <span className={area === "app" ? "sr-only md:not-sr-only" : undefined}>Avisos</span>
      {unread > 0 && <span className="rounded-full bg-surface px-2 text-sm font-bold text-ink">{unread > 99 ? "99+" : unread}<span className="sr-only"> sin leer</span></span>}
    </Link>
  );
}

/** La misma bandeja sirve al panel del club y al portal. */
export async function Inbox({ area, slug, context, shown }: { area: "app" | "portal"; slug: string; context: Context; shown: Topic[] }) {
  const { items, byEmail } = await getInbox(context);
  return (
    <>
      <PageHeader title="Avisos">
        {items.some((n) => n.unread) && <ActionForm action={markAllRead.bind(null, area, slug)}><Submit variant="secondary">Marcar todo como leído</Submit></ActionForm>}
      </PageHeader>
      {items.length === 0 ? <Empty title="No tenés avisos.">Acá aparecen los comunicados del club y los cambios que te interesan.</Empty> : (
        <ul className="mb-8 divide-y divide-line border-y border-line bg-surface">
          {items.map((n) => (
            <li key={n.id} className="px-4 py-3">
              <p className="flex flex-wrap items-center gap-x-3"><strong>{n.title}</strong>{n.unread && <Badge tone="warn">Nuevo</Badge>}</p>
              <p className="text-sm text-muted">{formatDateTime(n.created_at)}. {topics[n.topic]}</p>
              <p className="mt-1 max-w-prose whitespace-pre-line break-words">{n.body}</p>
              {(n.unread || !n.path.endsWith("/inbox")) && (
                <ActionForm action={openNotification.bind(null, area, slug)}>
                  <input type="hidden" name="id" value={n.id} />
                  <Submit variant="ghost">{n.path.endsWith("/inbox") ? "Marcar como leído" : "Ver"}<span className="sr-only">: {n.title}</span></Submit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
      <Section title="Qué te llega también por correo" description="Los avisos siempre quedan en esta página.">
        <ActionForm action={savePreferences.bind(null, area, slug)} className="grid gap-1">
          {(Object.keys(topics) as Topic[]).map((t) => shown.includes(t)
            ? <label key={t} className="flex min-h-11 items-center gap-2"><input type="checkbox" name="topic" value={t} defaultChecked={byEmail.includes(t)} className="size-4" /> {topics[t]}</label>
            : byEmail.includes(t) && <input key={t} type="hidden" name="topic" value={t} />)}
          <Submit variant="secondary" className="mt-2 justify-self-start">Guardar</Submit>
        </ActionForm>
      </Section>
    </>
  );
}
