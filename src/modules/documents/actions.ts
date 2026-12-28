"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { DomainError } from "@/lib/errors";
import { uuid } from "@/lib/fields";
import { requireClub, requireStaff } from "@/lib/session";
import { rateLimit } from "@/modules/identity/service";
import { documentSchema, MAX_FILE, rejectSchema } from "./schema";
import * as service from "./service";

async function readFile(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_FILE) throw new DomainError("invalid_input", { fields: { file: "El archivo supera los 4 MB." } });
  return new Uint8Array(await file.arrayBuffer());
}

export async function uploadDocument(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.uploadDocument(context, parseForm(documentSchema, form), await readFile(form));
    revalidatePath(`/app/${slug}`, "layout");
    return { message: "Documentación cargada. Queda pendiente de revisión." };
  });
}

export async function uploadFromPortal(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    await rateLimit("portal-upload", context.userId, 20, 60);
    const file = await readFile(form);
    if (!file) throw new DomainError("invalid_input", { fields: { file: "Elegí un archivo." } });
    await service.uploadDocument(context, parseForm(documentSchema, form), file);
    revalidatePath(`/portal/${slug}`, "layout");
    return { message: "Recibimos el archivo. El club lo va a revisar." };
  });
}

export async function approveDocument(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.reviewDocument(context, parseForm(z.object({ id: uuid }), form).id, "approved", null);
    revalidatePath(`/app/${slug}`, "layout");
  });
}

export async function rejectDocument(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(rejectSchema, form);
    await service.reviewDocument(context, input.id, "rejected", input.reason);
    revalidatePath(`/app/${slug}`, "layout");
  });
}
