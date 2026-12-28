import "server-only";
import { withContext } from "@/lib/db";
import { createToken } from "@/modules/identity/tokens";
import type { Feature, PlanInput } from "./schema";

export type PlatformClub = {
  id: string; name: string; slug: string; status: "active" | "suspended"; created_at: Date;
  active_users: string; has_admin: boolean; pending_admin_invite: boolean;
  plan_id: string; plan: string; members: number; branches: number;
};
export type Plan = { id: string; name: string; features: Feature[]; max_members: number | null; max_branches: number | null; is_default: boolean; is_active: boolean; clubs: number };

const operator = (userId: string) => ({ userId, tenantId: null });

export const listClubs = (userId: string) =>
  withContext(operator(userId), (tx) => tx<PlatformClub[]>`select * from app.platform_list_clubs()`);

export async function createClub(userId: string, input: { name: string; slug: string; adminEmail: string; planId: string }) {
  const { token, hash } = createToken();
  await withContext(operator(userId), (tx) =>
    tx`select app.platform_create_club(${input.name}, ${input.slug}, ${input.adminEmail}, ${hash}, ${input.planId}::uuid)`);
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

// ───────── Planes

export const listPlans = (userId: string) => withContext(operator(userId), (tx) => tx<Plan[]>`select * from app.platform_list_plans()`);

export const savePlan = (userId: string, input: PlanInput) =>
  withContext(operator(userId), (tx) =>
    tx`select app.platform_save_plan(${input.id}, ${input.name}, ${input.features}::text[], ${input.maxMembers}, ${input.maxBranches}, ${input.active})`);

export const setPlan = (userId: string, tenantId: string, planId: string, reason: string) =>
  withContext(operator(userId), (tx) => tx`select app.platform_set_plan(${tenantId}::uuid, ${planId}::uuid, ${reason})`);
