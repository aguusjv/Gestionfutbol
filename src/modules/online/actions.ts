"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { requireClub, requireStaff } from "@/lib/session";
import { rateLimit } from "@/modules/identity/service";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");

export async function connectOnline(slug: string): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "payments.online");
    redirect(await service.startConnection(context));
  });
}

export async function pauseOnline(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "payments.online");
    const { paused } = parseForm(z.object({ paused: z.enum(["true", "false"]) }), form);
    await service.pauseOnline(context, paused === "true");
    refresh(slug);
  });
}

export async function disconnectOnline(slug: string): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "payments.online");
    await service.disconnectOnline(context);
    refresh(slug);
  });
}

export async function refundOnline(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "payments.online");
    const input = parseForm(schema.reasonSchema, form);
    const outcome = await service.refundOnlinePayment(context, input.id, input.reason);
    refresh(slug);
    return { message: outcome === "refunded" ? "Mercado Pago confirmó la devolución." : "La devolución quedó pedida. El pago cambia cuando Mercado Pago la confirme." };
  });
}

export async function resolveIssue(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug, "payments.online");
    const input = parseForm(schema.reasonSchema, form);
    await service.resolveIssue(context, input.id, input.reason);
    refresh(slug);
  });
}

export async function payOnline(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { club, context } = await requireClub(slug);
    await rateLimit("online-pay", context.userId, 20, 60);
    redirect(await service.startOnlinePayment(context, club, parseForm(schema.payOnlineSchema, form)));
  });
}
