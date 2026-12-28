import "server-only";
import { type Context, withContext } from "@/lib/db";

const background: Context = { userId: null, tenantId: null };
export type HeartbeatName = "jobs" | "backup" | "restore_check";

export const recordError = (event: string, kind: string, place: string, code?: string) =>
  withContext(background, (tx) => tx`select app.record_error(${event}, ${kind}, ${place}, ${code ?? null})`);

export const beat = (name: HeartbeatName, ok: boolean, detail: Record<string, number> = {}) =>
  withContext(background, (tx) => tx`select app.beat(${name}, ${ok}, ${tx.json(detail)})`);

export const checkAlerts = () => withContext(background, (tx) => tx<{ id: string; summary: string }[]>`select * from app.check_alerts()`);
export const alertRecipients = () => withContext(background, async (tx) => (await tx<{ email: string }[]>`select app.alert_recipients() as email`).map((r) => r.email));
export const markNotified = (id: string) => withContext(background, (tx) => tx`select app.mark_alert_notified(${id}::uuid)`);

export const lateness = () => withContext(background, async (tx) =>
  (await tx<{ jobs: boolean; backup: boolean }[]>`select app.is_late('jobs', interval '15 minutes') as jobs, app.is_late('backup', interval '26 hours') as backup`)[0]!);

type Heartbeat = { ok_at: string | null; failed_at: string | null; detail: Record<string, number> };
export type PlatformStatus = {
  heartbeats: Partial<Record<HeartbeatName, Heartbeat>>;
  mail: { waiting: number; failed: number; sent: number };
  alerts: { id: string; summary: string; opened_at: string; resolved_at: string | null; notified_at: string | null }[];
  errors: { event: string; kind: string; place: string; hits: number; last_at: string; last_code: string | null }[];
};
export const getStatus = (userId: string) =>
  withContext({ userId, tenantId: null }, async (tx) => (await tx<{ status: PlatformStatus }[]>`select app.platform_status() as status`)[0]!.status);
