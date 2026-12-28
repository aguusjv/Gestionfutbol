"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { uuid } from "@/lib/fields";
import { formatMoney } from "@/lib/money";
import { formatPeriod, period } from "@/lib/period";
import { requireStaff } from "@/lib/session";
import { reasonSchema } from "@/modules/payments/schema";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");

export async function saveBillingSettings(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updateBillingSettings(context, parseForm(schema.billingSettingsSchema, form));
    refresh(slug);
    return { message: "Guardado. Vale para las cuotas que se generen de ahora en más." };
  });
}

export async function createFee(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.createFee(context, parseForm(schema.feeSchema, form));
    refresh(slug);
    return { message: "Tarifa creada." };
  });
}

export async function setFeeAmount(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.feeAmountSchema, form);
    await service.setFeeAmount(context, input.id, input.amount, input.validFrom);
    refresh(slug);
    return { message: `Rige desde ${formatPeriod(input.validFrom)}.` };
  });
}

export async function deactivateFee(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.deactivateFee(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(slug);
  });
}

export async function createBenefit(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.createBenefit(context, parseForm(schema.benefitSchema, form));
    refresh(slug);
    return { message: "Beca otorgada. Se aplica a las cuotas que se generen de ahora en más." };
  });
}

export async function revokeBenefit(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.revokeBenefit(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(slug);
  });
}

export async function generateRun(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ period, signature: z.string().length(32) }), form);
    const result = await service.generateRun(context, input.period, input.signature);
    refresh(slug);
    redirect(`/app/${slug}/billing/run?period=${input.period}&created=${result.charges}`);
  });
}

export async function createCharge(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.chargeSchema, form);
    await service.createCharge(context, input);
    refresh(slug);
    return { message: `Cargo de ${formatMoney(input.amount)} agregado.` };
  });
}

export async function voidCharge(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(reasonSchema, form);
    await service.voidCharge(context, input.id, input.reason);
    refresh(slug);
  });
}
