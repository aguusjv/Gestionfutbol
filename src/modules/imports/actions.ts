"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, runAction } from "@/lib/action";
import { DomainError } from "@/lib/errors";
import { uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import { MAX_BYTES } from "./parse";
import { type ImportField, importFields, type Mapping } from "./rows";
import * as service from "./service";

export async function startImport(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const file = form.get("file");
    const fail = (message: string) => new DomainError("invalid_input", { fields: { file: message } });
    if (!(file instanceof File) || file.size === 0) throw fail("Elegí un archivo.");
    if (file.size > MAX_BYTES) throw fail("El archivo supera los 2 MB.");
    const id = await service.startImport(context, file.name, new Uint8Array(await file.arrayBuffer()));
    redirect(`/app/${slug}/members/import/${id}`);
  });
}

export async function previewImport(slug: string, id: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const mapping: Mapping = {};
    for (const field of Object.keys(importFields) as ImportField[]) {
      const value = form.get(field);
      if (typeof value === "string" && /^\d{1,2}$/.test(value)) mapping[field] = Number(value);
    }
    await service.previewImport(context, uuid.parse(id), mapping);
    revalidatePath(`/app/${slug}/members/import/${id}`);
  });
}

export async function commitImport(slug: string, id: string): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.commitImport(context, uuid.parse(id));
    revalidatePath(`/app/${slug}`, "layout");
  });
}

export async function discardImport(slug: string, id: string): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.discardImport(context, uuid.parse(id));
    revalidatePath(`/app/${slug}`, "layout");
    redirect(`/app/${slug}/members/import`);
  });
}
