"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import { branchSchema, clubSettingsSchema, sportSchema } from "./schema";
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

const activeSchema = z.object({ kind: z.enum(["branch", "sport"]), id: uuid, active: z.enum(["true", "false"]) });

export async function setCatalogActive(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(activeSchema, form);
    await service.setCatalogActive(context, input.kind, input.id, input.active === "true");
    refresh(slug);
  });
}
