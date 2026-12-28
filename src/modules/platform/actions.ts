"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { env } from "@/lib/env";
import { email, text, uuid } from "@/lib/fields";
import { requireAccount } from "@/lib/session";
import * as service from "./service";

const clubSchema = z.object({
  name: text(2, 120, "Ingresá el nombre del club."),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/, "Usá entre 3 y 50 letras minúsculas, números o guiones."),
  adminEmail: email,
});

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
