"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { toDomainError } from "@/lib/errors";
import { uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import { rateLimit } from "@/modules/identity/service";
import * as schema from "./schema";
import * as service from "./service";

export type GateAnswer = { check: service.GateCheck } | { error: string };

/** Consulta por código de carnet o por persona elegida. No registra nada. */
export async function consult(slug: string, by: { personId: string } | { token: string }): Promise<GateAnswer> {
  const input = z.union([z.object({ personId: uuid }), z.object({ token: z.string().max(200) })]).parse(by);
  const { context } = await requireStaff(slug, "gate.use");
  try {
    // Un carnet por segundo durante diez minutos: sobra para un partido y frena probar códigos al azar.
    await rateLimit("gate", context.userId, 600, 10);
    return { check: await service.checkGate(context, input) };
  } catch (error) {
    const domain = toDomainError(error);
    if (domain) return { error: domain.message };
    throw error;
  }
}

export async function searchGate(slug: string, q: string) {
  const { context } = await requireStaff(slug, "gate.use");
  await rateLimit("gate", context.userId, 600, 10);
  return typeof q === "string" ? service.searchGate(context, q) : [];
}

export async function registerAccess(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ personId: uuid, method: z.enum(["qr", "search"]), entered: z.enum(["yes", "no"]) }), form);
    await service.registerAccess(context, input.personId, input.method, input.entered === "yes");
    revalidatePath(`/app/${slug}/gate`);
    return { message: input.entered === "yes" ? "Ingreso registrado." : "Quedó registrado que no ingresó." };
  });
}

export async function createException(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.createException(context, parseForm(schema.exceptionSchema, form));
    revalidatePath(`/app/${slug}`, "layout");
    return { message: "Excepción autorizada." };
  });
}

export async function revokeException(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.revokeException(context, parseForm(z.object({ id: uuid }), form).id);
    revalidatePath(`/app/${slug}`, "layout");
  });
}

export async function savePolicy(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updatePolicy(context, parseForm(schema.policySchema, form));
    revalidatePath(`/app/${slug}`, "layout");
    return { message: "Política guardada. Rige desde ahora." };
  });
}

export async function renewCredential(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.renewCredential(context, parseForm(z.object({ personId: uuid }), form).personId);
    revalidatePath(`/app/${slug}`, "layout");
  });
}
