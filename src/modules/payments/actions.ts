"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { DomainError } from "@/lib/errors";
import { uuid } from "@/lib/fields";
import { formatMoney } from "@/lib/money";
import { requireClub, requireStaff } from "@/lib/session";
import { readFile } from "@/modules/documents/files";
import { rateLimit } from "@/modules/identity/service";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");
const confirmed = (form: FormData) => {
  const value = form.get("confirmed");
  return typeof value === "string" ? value : null;
};

/** Primero muestra cómo se reparte el pago; lo asienta recién cuando se confirma ese mismo reparto. */
function describe(result: service.PaymentResult): Omit<ActionState, "status"> {
  if ("receipt" in result) return { message: `Pago registrado. Recibo N.º ${result.receipt}.` };
  const { lines, credit, signature } = result.plan;
  return {
    message: lines.length ? "Así se va a imputar. Revisalo antes de registrar." : "No hay cuotas pendientes para este pago.",
    confirm: {
      label: "Registrar el pago", value: signature,
      items: [
        ...lines.map((l) => `${l.label}: ${formatMoney(l.amount)}${l.remaining > 0n ? `. Quedan debiendo ${formatMoney(l.remaining)}` : ", queda paga"}`),
        ...(credit > 0n ? [`Queda a favor: ${formatMoney(credit)}`] : []),
      ],
    },
  };
}

export async function registerPayment(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const result = await service.registerPayment(context, parseForm(schema.paymentSchema, form), confirmed(form));
    if ("receipt" in result) refresh(slug);
    return describe(result);
  });
}

export async function reversePayment(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.reasonSchema, form);
    await service.reversePayment(context, input.id, input.reason);
    refresh(slug);
  });
}

export async function applyCredit(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const applied = await service.applyCredit(context, parseForm(z.object({ personId: uuid }), form).personId);
    refresh(slug);
    return { message: `Se aplicaron ${formatMoney(applied)}.` };
  });
}

export async function acceptNotice(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, cashAccountId: uuid }), form);
    const result = await service.acceptNotice(context, input.id, input.cashAccountId, confirmed(form));
    if ("receipt" in result) refresh(slug);
    return describe(result);
  });
}

export async function rejectNotice(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.reasonSchema, form);
    await service.rejectNotice(context, input.id, input.reason);
    refresh(slug);
  });
}

export async function addCashAccount(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addCashAccount(context, parseForm(schema.cashAccountSchema, form));
    refresh(slug);
    return { message: "Caja agregada." };
  });
}

export async function setCashAccountActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, active: z.enum(["true", "false"]) }), form);
    await service.setCashAccountActive(context, input.id, input.active === "true");
    refresh(slug);
  });
}

// ───────── Portal

export async function informTransfer(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    await rateLimit("portal-upload", context.userId, 20, 60);
    const file = await readFile(form);
    const input = parseForm(schema.noticeSchema, form);
    if (!file && !input.reference) throw new DomainError("invalid_input", { fields: { reference: "Indicá el número de operación o subí el comprobante." } });
    await service.createNotice(context, input, file);
    revalidatePath(`/portal/${slug}`, "layout");
    return { message: "Recibimos el aviso. El saldo cambia cuando el club confirme que entró la transferencia." };
  });
}
