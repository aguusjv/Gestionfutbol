"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { DomainError, toDomainError } from "@/lib/errors";
import { text, uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import { formatDay } from "@/lib/format";
import { withAlternatives } from "@/modules/facilities/service";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => {
  revalidatePath(`/app/${slug}`, "layout");
  revalidatePath(`/portal/${slug}`, "layout");
};

/** Campos por persona: `nombre:<id>`. Un ID mal escrito invalida el envío. */
function perPerson(form: FormData, name: string) {
  const values = new Map<string, string>();
  for (const [key, value] of form) {
    if (!key.startsWith(`${name}:`) || typeof value !== "string") continue;
    const id = uuid.safeParse(key.slice(name.length + 1));
    if (!id.success) throw new DomainError("invalid_input");
    values.set(id.data, value);
  }
  return values;
}

export async function saveProfile(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    try {
      await service.saveProfile(context, parseForm(schema.profileSchema, form));
    } catch (error) {
      const domain = toDomainError(error);
      if (domain?.code === "shirt_taken") throw new DomainError("shirt_taken", { fields: { shirtNumber: domain.message } });
      throw error;
    }
    refresh(slug);
    return { message: "Guardado." };
  });
}

export async function setCoach(slug: string, categoryId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ userId: uuid, assigned: z.enum(["true", "false"]) }), form);
    await service.setCoach(context, uuid.parse(categoryId), input.userId, input.assigned === "true");
    refresh(slug);
  });
}

export async function createTrainings(slug: string, categoryId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.trainingSchema, form);
    const { created, skipped, taken } = await withAlternatives(context, input, () => service.createTrainings(context, uuid.parse(categoryId), input));
    refresh(slug);
    if (skipped + taken.length === 0) redirect(`/app/${slug}/sports/${categoryId}/schedule`);
    return { message: [`Se programaron ${created}.`, skipped > 0 && `${skipped === 1 ? "1 fecha ya tenía" : `${skipped} fechas ya tenían`} una actividad en ese horario y quedó como estaba.`,
      taken.length > 0 && `El espacio estaba ocupado y no se programó: ${taken.map(formatDay).join("; ")}.`].filter(Boolean).join(" ") };
  });
}

export async function createMatch(slug: string, categoryId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.matchSchema, form);
    await withAlternatives(context, input, () => service.createMatch(context, uuid.parse(categoryId), input));
    refresh(slug);
    redirect(`/app/${slug}/activities/${input.id}`);
  });
}

export async function updateActivity(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.activityEditSchema, form);
    await withAlternatives(context, input, () => service.updateActivity(context, input));
    refresh(slug);
    redirect(`/app/${slug}/activities/${input.id}`);
  });
}

export async function cancelActivity(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo."), following: z.literal("yes").optional() }), form);
    await service.cancelActivity(context, input.id, input.reason, input.following === "yes");
    refresh(slug);
  });
}

export async function saveAttendance(slug: string, id: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const status = z.enum(["present", "absent", "justified"]);
    const marks = [...perPerson(form, "attendance")].map(([personId, value]) => ({ personId, status: status.parse(value) }));
    await service.saveAttendance(context, uuid.parse(id), marks);
    refresh(slug);
    return { message: "Asistencia guardada." };
  });
}

export async function saveCallUp(slug: string, id: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const { version } = parseForm(z.object({ version: z.coerce.number().int() }), form);
    const role = z.enum(["called", "starter", "substitute"]);
    const players = [...perPerson(form, "role")].filter(([, value]) => value !== "").map(([personId, value]) => ({ personId, role: role.parse(value) }));
    const result = await service.saveCallUp(context, uuid.parse(id), version, players, form.get("confirmed") === "yes");
    if ("warning" in result) {
      return { message: "Requieren revisión: les falta el documento para jugar o está vencido.", confirm: { label: "Convocar igual", items: result.warning.names } };
    }
    refresh(slug);
    return { message: result.called === 1 ? "1 persona convocada." : `${result.called} personas convocadas.` };
  });
}

export async function saveResult(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.resultSchema, form);
    const [minutes, goals, yellow, red] = ["minutes", "goals", "yellow", "red"].map((name) => perPerson(form, name)) as [Map<string, string>, Map<string, string>, Map<string, string>, Map<string, string>];
    const stats = [...goals.keys()].map((personId) => {
      const parsed = schema.playerStatsSchema.safeParse({ minutes: minutes.get(personId), goals: goals.get(personId), yellow: yellow.get(personId), red: red.get(personId) });
      if (!parsed.success) {
        const issue = parsed.error.issues[0]!;
        throw new DomainError("invalid_input", { fields: { [`${String(issue.path[0])}:${personId}`]: issue.message } });
      }
      return { personId, ...parsed.data };
    });
    await service.saveResult(context, input, stats);
    refresh(slug);
    return { message: "Resultado guardado." };
  });
}
