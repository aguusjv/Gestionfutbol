"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import * as schema from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");

export async function createMembership(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const number = await service.createMembership(context, parseForm(schema.membershipSchema, form));
    refresh(slug);
    return { message: `Alta registrada con el número ${number}.` };
  });
}

export async function changeMembershipType(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, typeId: uuid }), form);
    await service.changeMembershipType(context, input.id, input.typeId);
    refresh(slug);
    return { message: "Categoría de socio cambiada." };
  });
}

export async function setMembershipStatus(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.membershipStatusSchema, form);
    await service.setMembershipStatus(context, input.id, input.status, input.reason);
    refresh(slug);
  });
}

export async function createFamily(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const id = await service.createFamily(context, parseForm(schema.familySchema, form));
    refresh(slug);
    redirect(`/app/${slug}/families/${id}`);
  });
}

export async function updateFamily(slug: string, id: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updateFamily(context, uuid.parse(id), parseForm(schema.familyEditSchema, form));
    refresh(slug);
    return { message: "Grupo guardado." };
  });
}

export async function addFamilyMember(slug: string, familyId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addFamilyMember(context, uuid.parse(familyId), parseForm(z.object({ personId: uuid }), form).personId);
    refresh(slug);
    return { message: "Integrante agregado." };
  });
}

export async function removeFamilyMember(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.removeFamilyMember(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(slug);
  });
}
