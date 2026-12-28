import "server-only";
import { type Context, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { type AnnouncementInput, type Audience, type Topic, topics } from "./schema";

export type Notification = { id: string; topic: Topic; title: string; body: string; path: string; created_at: Date; unread: boolean };

export const countUnread = (context: Context) =>
  withContext(context, async (tx) => (await tx<{ n: number }[]>`select count(*)::int as n from app.notifications where read_at is null`)[0]!.n);

export const getInbox = (context: Context) =>
  withContext(context, async (tx) => {
    const items = await tx<Notification[]>`select id, topic, title, body, path, created_at, read_at is null as unread from app.notifications order by created_at desc, id limit 100`;
    const off = await tx<{ topic: Topic }[]>`select topic from app.notification_preferences where not by_email`;
    return { items: [...items], byEmail: (Object.keys(topics) as Topic[]).filter((t) => !off.some((o) => o.topic === t)) };
  });

/** Devuelve adónde lleva el aviso. */
export const openNotification = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    const [row] = await tx<{ path: string }[]>`select path from app.notifications where id = ${id}`;
    if (!row) throw new DomainError("not_found");
    await tx`update app.notifications set read_at = now() where id = ${id} and read_at is null`;
    return row.path;
  });

export const markAllRead = (context: Context) => withContext(context, (tx) => tx`update app.notifications set read_at = now() where read_at is null`);

export const savePreferences = (context: Context, byEmail: Topic[]) =>
  withContext(context, (tx) => tx`insert into app.notification_preferences (tenant_id, user_id, topic, by_email)
    select ${context.tenantId}, ${context.userId}, t, t = any(${byEmail}::text[]) from unnest(${Object.keys(topics)}::text[]) t
    on conflict (tenant_id, user_id, topic) do update set by_email = excluded.by_email`);

// ───────── Comunicados

export type Announcement = {
  id: string; title: string; body: string; target_name: string; by_email: boolean; recipients: number; author: string; published_at: Date; withdraw_reason: string | null;
  opened: number; queued: number; sent: number; failed: number;
};
export const listAnnouncements = (context: Context) =>
  withContext(context, (tx) => tx<Announcement[]>`
    select a.id, a.title, a.body, a.target_name, a.by_email, a.recipients, a.author, a.published_at, a.withdraw_reason, l.opened, l.queued, l.sent, l.failed
    from app.announcements a join app.announcement_log() l on l.id = a.id order by a.published_at desc limit 50`);

/** Grupos a los que puede escribir esta cuenta. */
export const listAudiences = (context: Context) =>
  withContext(context, (tx) => tx<{ value: string; label: string }[]>`
    with can as (select app.can('announcements.manage') as club)
    select value, label from (
      select 1 as o, 'club' as value, 'Todo el club' as label from can where club
      union all select 2, 'staff', 'Equipo del club' from can where club
      union all select 3, 'branch:' || b.id, 'Sede: ' || b.name from app.branches b, can where club and b.is_active
      union all select 4, 'sport:' || s.id, 'Disciplina: ' || s.name from app.sports s where s.is_active and s.id in (select app.sports_with('announcements.manage'))
      union all select 5, 'category:' || c.id, 'Categoría: ' || s.name || ' ' || c.name from app.categories c join app.sports s on s.id = c.sport_id
        where c.is_active and c.sport_id in (select app.sports_with('announcements.manage'))
      union all select 6, 'family:' || f.id, 'Grupo familiar: ' || f.name from app.families f, can where club
    ) x order by o, label`);

export type AudiencePreview = { name: string; accounts: number; unreached: number };
export const previewAudience = (context: Context, audience: { kind: Audience; id: string | null }) =>
  withContext(context, async (tx) => (await tx<AudiencePreview[]>`select * from app.preview_audience(${audience.kind}, ${audience.id})`)[0]!);

export const publishAnnouncement = (context: Context, input: AnnouncementInput) =>
  withContext(context, async (tx) =>
    (await tx<{ n: number }[]>`select app.publish_announcement(${input.id}, ${input.title}, ${input.body}, ${input.audience.kind}, ${input.audience.id}, ${input.byEmail}) as n`)[0]!.n);

export const withdrawAnnouncement = (context: Context, id: string, reason: string) =>
  withContext(context, (tx) => tx`select app.withdraw_announcement(${id}, ${reason})`);
