import "server-only";
import { withContext } from "@/lib/db";
import { createToken } from "@/modules/identity/tokens";

export type PlatformClub = {
  id: string; name: string; slug: string; status: "active" | "suspended"; created_at: Date;
  active_users: string; has_admin: boolean; pending_admin_invite: boolean;
};

const operator = (userId: string) => ({ userId, tenantId: null });

export const listClubs = (userId: string) =>
  withContext(operator(userId), (tx) => tx<PlatformClub[]>`select * from app.platform_list_clubs()`);

export async function createClub(userId: string, input: { name: string; slug: string; adminEmail: string }) {
  const { token, hash } = createToken();
  await withContext(operator(userId), (tx) =>
    tx`select app.platform_create_club(${input.name}, ${input.slug}, ${input.adminEmail}, ${hash})`);
  return token;
}

export async function inviteClubAdmin(userId: string, tenantId: string, email: string) {
  const { token, hash } = createToken();
  await withContext(operator(userId), (tx) =>
    tx`select app.platform_invite_admin(${tenantId}::uuid, ${email}, ${hash})`);
  return token;
}

export const setClubStatus = (userId: string, tenantId: string, status: "active" | "suspended", reason: string) =>
  withContext(operator(userId), (tx) =>
    tx`select app.platform_set_club_status(${tenantId}::uuid, ${status}, ${reason})`);
