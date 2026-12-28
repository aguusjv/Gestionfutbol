"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { uuid } from "@/lib/fields";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { readFile } from "@/modules/documents/files";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");
const activeSchema = z.object({ id: uuid, active: z.enum(["true", "false"]) });

export async function createBudget(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.budgetSchema, form);
    await service.createBudget(context, input);
    refresh(slug);
    redirect(`/app/${slug}/expenses/budgets/${input.id}`);
  });
}

export async function adjustBudget(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.adjustmentSchema, form);
    await service.adjustBudget(context, input);
    refresh(slug);
    return { message: input.amount > 0n ? "Presupuesto ampliado." : "Presupuesto recortado." };
  });
}

export async function setBudgetActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(activeSchema, form);
    await service.setBudgetActive(context, input.id, input.active === "true");
    refresh(slug);
  });
}

export async function saveSettings(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updateExpenseSettings(context, parseForm(schema.settingsSchema, form));
    refresh(slug);
    return { message: "Cambios guardados." };
  });
}

export async function saveExpense(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.expenseSchema, form);
    await service.saveExpense(context, input);
    refresh(slug);
    redirect(`/app/${slug}/expenses/${input.id}`);
  });
}

export async function moveExpense(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.moveSchema, form);
    const status = await service.moveExpense(context, input.id, input.action, input.reason || null);
    refresh(slug);
    if (input.action === "approve" && status === "submitted") return { message: "Quedó tu aprobación. Falta la de otra persona." };
  });
}

export async function payExpense(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const file = await readFile(form);
    const result = await service.payExpense(context, parseForm(schema.paySchema, form), file, form.get("confirmed") === "yes");
    if ("overdraft" in result) {
      return { message: "La caja quedaría en negativo.", confirm: { label: "Pagar igual", items: [`Saldo después: ${formatMoney(result.overdraft)}`, "Revisá que no falte cargar un ingreso o el saldo inicial."] } };
    }
    refresh(slug);
    return { message: "Pago registrado." };
  });
}

export async function addDocument(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const file = await readFile(form);
    await service.addDocument(context, parseForm(schema.documentSchema, form), file);
    refresh(slug);
    return { message: "Agregado." };
  });
}

export async function removeDocument(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.removeDocument(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(slug);
  });
}

export async function createEvent(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.eventSchema, form);
    await service.createEvent(context, input);
    refresh(slug);
    redirect(`/app/${slug}/expenses/events/${input.id}`);
  });
}

export async function setEventActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(activeSchema, form);
    await service.setEventActive(context, input.id, input.active === "true");
    refresh(slug);
  });
}

export async function requestContributions(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const confirmed = form.get("confirmed");
    const result = await service.requestContributions(context, parseForm(schema.contributionSchema, form), typeof confirmed === "string" ? confirmed : null);
    if ("created" in result) {
      refresh(slug);
      return { message: result.created === 1 ? "Se cargó 1 aporte." : `Se cargaron ${result.created.toLocaleString("es-AR")} aportes.` };
    }
    const { people, already, total, signature } = result.plan;
    const shown = people.slice(0, 5).join("; ");
    return {
      message: people.length === 1 ? "Se va a cargar 1 aporte." : `Se van a cargar ${people.length.toLocaleString("es-AR")} aportes.`,
      confirm: { label: "Cargar los aportes", value: signature, items: [
        `En total: ${formatMoney(total)}`, people.length > 5 ? `${shown} y ${people.length - 5} más` : shown,
        ...(already ? [`${already === 1 ? "1 ya lo tiene" : `${already} ya lo tienen`} y no se repite`] : []), "Cada familia lo ve en su cuenta",
      ] },
    };
  });
}
