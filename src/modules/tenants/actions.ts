"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import { branchSchema, clubSettingsSchema, documentTypeSchema, membershipTypeSchema, seasonSchema, sportSchema, sportsSchema } from "./schema";
import * as service from "./service";

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");

export async function saveSettings(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updateSettings(context, parseForm(clubSettingsSchema, form));
    refresh(slug);
    return { message: "Datos del club guardados." };
  });
}

export async function addBranch(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addBranch(context, parseForm(branchSchema, form));
    refresh(slug);
    return { message: "Sede agregada." };
  });
}

export async function addSport(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addSport(context, parseForm(sportSchema, form));
    refresh(slug);
    return { message: "Disciplina agregada." };
  });
}

export async function addSports(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const added = await service.addSports(context, parseForm(sportsSchema, form));
    refresh(slug);
    return { message: added === 0 ? "Ya estaban cargadas." : added === 1 ? "Se agregó una disciplina." : `Se agregaron ${added} disciplinas.` };
  });
}

export async function finishSetup(slug: string): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.finishSetup(context);
    refresh(slug);
    redirect(`/app/${slug}/dashboard`);
  });
}

export async function addSeason(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addSeason(context, parseForm(seasonSchema, form));
    refresh(slug);
    return { message: "Temporada agregada." };
  });
}

export async function addMembershipType(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addMembershipType(context, parseForm(membershipTypeSchema, form));
    refresh(slug);
    return { message: "Categoría de socio agregada." };
  });
}

export async function addDocumentType(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addDocumentType(context, parseForm(documentTypeSchema, form));
    refresh(slug);
    return { message: "Tipo de documentación agregado." };
  });
}

const activeSchema = z.object({ kind: z.enum(service.catalogKinds), id: uuid, active: z.enum(["true", "false"]) });

export async function setCatalogActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(activeSchema, form);
    await service.setCatalogActive(context, input.kind, input.id, input.active === "true");
    refresh(slug);
  });
}
