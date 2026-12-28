"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { env } from "@/lib/env";
import { email, text, uuid } from "@/lib/fields";
import { requireAccount } from "@/lib/session";
import { clubPlanSchema, clubSchema, planSchema } from "./schema";
import * as service from "./service";

export async function createClub(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    const token = await service.createClub(userId, parseForm(clubSchema, form));
    revalidatePath("/platform");
    return { link: `${env().APP_URL}/invite/${token}` };
  });
}

export async function inviteClubAdmin(tenantId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    const input = parseForm(z.object({ email }), form);
    const token = await service.inviteClubAdmin(userId, uuid.parse(tenantId), input.email);
    revalidatePath("/platform");
    return { link: `${env().APP_URL}/invite/${token}` };
  });
}

const statusSchema = z.object({ id: uuid, status: z.enum(["active", "suspended"]), reason: text(3, 300, "Indicá el motivo.") });

export async function setClubStatus(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    const input = parseForm(statusSchema, form);
    await service.setClubStatus(userId, input.id, input.status, input.reason);
    revalidatePath("/platform");
  });
}

export async function savePlan(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    await service.savePlan(userId, parseForm(planSchema, form));
    revalidatePath("/platform", "layout");
    return { message: "Plan guardado." };
  });
}

export async function setPlan(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    const input = parseForm(clubPlanSchema, form);
    await service.setPlan(userId, input.tenantId, input.planId, input.reason);
    revalidatePath("/platform", "layout");
    return { message: "Plan cambiado." };
  });
}
