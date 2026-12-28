"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { DomainError } from "@/lib/errors";
import { optionalUuid, text, uuid } from "@/lib/fields";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/lib/session";
import { readFile } from "@/modules/documents/files";
import { reasonSchema } from "@/modules/payments/schema";
import * as reconcile from "./reconcile";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");
const onlyId = z.object({ id: uuid });
const activeSchema = z.object({ id: uuid, active: z.enum(["true", "false"]) });

const confirmOverdraft = ({ overdraft }: service.Overdraft): Omit<ActionState, "status"> => ({
  message: "La caja quedaría en negativo.",
  confirm: { label: "Registrar igual", items: [`Saldo después: ${formatMoney(overdraft)}`, "Revisá que no falte cargar un ingreso o el saldo inicial."] },
});

export async function createEntry(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const file = await readFile(form);
    const input = parseForm(schema.entrySchema, form);
    const result = await service.createEntry(context, input, file, form.get("confirmed") === "yes");
    if ("overdraft" in result) return confirmOverdraft(result);
    refresh(slug);
    redirect(input.kind === "unidentified" ? `/app/${slug}/treasury/unidentified` : `/app/${slug}/treasury/movements?account=${input.cashAccountId}`);
  });
}

export async function createTransfer(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const result = await service.createTransfer(context, parseForm(schema.transferSchema, form), form.get("confirmed") === "yes");
    if ("overdraft" in result) return confirmOverdraft(result);
    refresh(slug);
    redirect(`/app/${slug}/treasury/movements?concept=transfer`);
  });
}

export async function reverseMovement(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(reasonSchema.extend({ origin: z.enum(["entry", "transfer"]) }), form);
    await (input.origin === "entry" ? service.reverseEntry : service.reverseTransfer)(context, input.id, input.reason);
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

export async function setOpening(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.setOpening(context, parseForm(schema.openingSchema, form));
    refresh(slug);
  });
}

export async function setCashAccountActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(activeSchema, form);
    await service.setCashAccountActive(context, input.id, input.active === "true");
    refresh(slug);
  });
}

export async function addCategory(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addFinancialCategory(context, parseForm(schema.categorySchema, form));
    refresh(slug);
    return { message: "Concepto agregado." };
  });
}

export async function setCategoryActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(activeSchema, form);
    await service.setFinancialCategoryActive(context, input.id, input.active === "true");
    refresh(slug);
  });
}

export async function closeAccount(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.closingSchema, form);
    const signature = form.get("confirmed");
    const result = await service.closeAccount(context, input, typeof signature === "string" ? signature : null);
    if ("id" in result) {
      refresh(slug);
      return { message: `Caja cerrada hasta el ${formatDate(input.throughOn)}.` };
    }
    const { expected, difference, later, pendingLines, signature: value } = result.preview;
    return {
      message: difference === 0n ? "Coincide. Revisá antes de cerrar." : difference < 0n ? `Faltan ${formatMoney(-difference)}.` : `Sobran ${formatMoney(difference)}.`,
      confirm: {
        label: "Cerrar la caja", value,
        items: [
          `Tendría que haber ${formatMoney(expected)} y contaste ${formatMoney(input.counted)}`,
          ...(difference === 0n ? [] : ["Se registra un ajuste por la diferencia, con tu explicación"]),
          ...(pendingLines ? [`${pendingLines === 1 ? "Queda 1 renglón" : `Quedan ${pendingLines} renglones`} del extracto sin conciliar hasta esa fecha`] : []),
          ...(later ? [`${later === 1 ? "Hay 1 movimiento posterior" : `Hay ${later} movimientos posteriores`} que no entra${later === 1 ? "" : "n"} en este cierre`] : []),
          `Después no se puede cargar nada con fecha del ${formatDate(input.throughOn)} o anterior`,
        ],
      },
    };
  });
}

export async function reopenClosing(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(reasonSchema, form);
    await service.reopenClosing(context, input.id, input.reason);
    refresh(slug);
  });
}

// ───────── Conciliación

export async function importStatement(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const { accountId } = parseForm(z.object({ accountId: uuid }), form);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new DomainError("invalid_input", { fields: { file: "Elegí el archivo del extracto." } });
    if (file.size > 2 * 1024 * 1024) throw new DomainError("invalid_input", { fields: { file: "El archivo supera los 2 MB." } });
    const { added, repeated, problems } = await reconcile.importStatement(context, accountId, file.name, new Uint8Array(await file.arrayBuffer()));
    refresh(slug);
    return { message: [
      added === 0 ? "No hay renglones nuevos." : added === 1 ? "Se cargó 1 renglón." : `Se cargaron ${added.toLocaleString("es-AR")} renglones.`,
      repeated > 0 && `${repeated === 1 ? "1 ya estaba" : `${repeated.toLocaleString("es-AR")} ya estaban`} y no se repite${repeated === 1 ? "" : "n"}.`,
      problems.length > 0 && `No se entendió la fecha o el importe en ${problems.length === 1 ? "la fila" : "las filas"} ${problems.slice(0, 10).join(", ")}${problems.length > 10 ? ` y ${problems.length - 10} más` : ""}.`,
    ].filter(Boolean).join(" ") };
  });
}

export async function removeStatement(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await reconcile.removeStatement(context, parseForm(onlyId, form).id);
    refresh(slug);
  });
}

export async function matchExact(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const count = await reconcile.matchExact(context, parseForm(z.object({ accountId: uuid }), form).accountId);
    refresh(slug);
    return { message: count === 0 ? "No hay coincidencias únicas. Resolvé los renglones de a uno." : count === 1 ? "Se concilió 1 renglón." : `Se conciliaron ${count.toLocaleString("es-AR")} renglones.` };
  });
}

export async function matchLine(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, movementId: uuid }), form);
    await reconcile.matchLine(context, input.id, input.movementId);
    refresh(slug);
  });
}

export async function recordLine(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await reconcile.recordLine(context, parseForm(z.object({
      lineId: uuid, categoryId: optionalUuid, sportId: optionalUuid, description: text(2, 200, "Contá de qué se trata."),
    }), form));
    refresh(slug);
  });
}

export async function ignoreLine(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(reasonSchema, form);
    await reconcile.ignoreLine(context, input.id, input.reason);
    refresh(slug);
  });
}

export async function releaseLine(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await reconcile.releaseLine(context, parseForm(onlyId, form).id);
    refresh(slug);
  });
}
