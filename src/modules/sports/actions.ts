"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { uuid } from "@/lib/fields";
import { requireClub, requireStaff } from "@/lib/session";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");

export async function createCategory(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const id = await service.createCategory(context, parseForm(schema.categorySchema, form));
    refresh(slug);
    redirect(`/app/${slug}/sports/${id}`);
  });
}

export async function updateCategory(slug: string, id: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updateCategory(context, uuid.parse(id), parseForm(schema.categoryEditSchema, form));
    refresh(slug);
    redirect(`/app/${slug}/sports/${id}`);
  });
}

export async function enroll(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const status = await service.enroll(context, parseForm(schema.enrollSchema, form));
    refresh(slug);
    return { message: status === "active" ? "Inscripción confirmada." : "No hay lugares: quedó en lista de espera." };
  });
}

export async function setEnrollmentStatus(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.enrollmentStatusSchema, form);
    await service.setEnrollmentStatus(context, input.id, input.status, input.reason);
    refresh(slug);
  });
}

// ───────── Portal

export async function requestEnrollment(slug: string, personId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    await service.requestEnrollment(context, uuid.parse(personId), parseForm(z.object({ categoryId: uuid }), form).categoryId);
    revalidatePath(`/portal/${slug}`, "layout");
    return { message: "Pedido enviado. El club te va a confirmar el lugar." };
  });
}

export async function withdrawRequest(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    await service.withdrawRequest(context, parseForm(z.object({ id: uuid }), form).id);
    revalidatePath(`/portal/${slug}`, "layout");
  });
}
