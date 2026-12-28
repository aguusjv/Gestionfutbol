"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { formatDate } from "@/lib/format";
import { text, uuid } from "@/lib/fields";
import { requireStaff } from "@/lib/session";
import { guardianshipSchema, personSchema } from "./schema";
import * as service from "./service";

export async function createPerson(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(personSchema, form);
    if (form.get("confirmed") !== "yes") {
      const similar = await service.findSimilar(context, input);
      if (similar.length) {
        return {
          message: "Ya hay personas con ese nombre. Fijate que no sea la misma antes de crear otra ficha.",
          confirm: {
            label: "Es otra persona, crear ficha",
            items: similar.map((p) => `${p.last_name}, ${p.first_name}, nacimiento ${formatDate(p.birth_date)}`),
          },
        };
      }
    }
    const id = await service.createPerson(context, input);
    revalidatePath(`/app/${slug}/members`);
    redirect(`/app/${slug}/members/${id}`);
  });
}

export async function updatePerson(slug: string, id: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.updatePerson(context, uuid.parse(id), parseForm(personSchema, form));
    revalidatePath(`/app/${slug}/members`, "layout");
    redirect(`/app/${slug}/members/${id}`);
  });
}

const statusSchema = z.object({ id: uuid, status: z.enum(["active", "inactive"]) });

export async function setPersonStatus(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(statusSchema, form);
    await service.setPersonStatus(context, input.id, input.status);
    revalidatePath(`/app/${slug}/members`, "layout");
  });
}

export type PersonOption = { id: string; label: string };

/** Resultados para elegir a la otra persona del vínculo. */
export async function searchPeople(slug: string, q: string): Promise<PersonOption[]> {
  const { context } = await requireStaff(slug, "guardians.manage");
  if (typeof q !== "string" || q.trim().length < 2) return [];
  const { rows } = await service.listPeople(context, { q, status: "active" });
  return rows.slice(0, 8).map((p) => ({
    id: p.id,
    label: `${p.last_name}, ${p.first_name}${p.document_number ? ` · ${p.document_type} ${p.document_number}` : ""}`,
  }));
}

const refreshPerson = (slug: string) => revalidatePath(`/app/${slug}/members`, "layout");

export async function addGuardianship(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.addGuardianship(context, parseForm(guardianshipSchema, form));
    refreshPerson(slug);
    return { message: "Vínculo agregado." };
  });
}

export async function verifyGuardianship(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.verifyGuardianship(context, parseForm(z.object({ id: uuid }), form).id);
    refreshPerson(slug);
  });
}

const revokeSchema = z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") });

export async function revokeGuardianship(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(revokeSchema, form);
    await service.revokeGuardianship(context, input.id, input.reason);
    refreshPerson(slug);
  });
}

export async function revokePortalAccess(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.revokePortalAccess(context, parseForm(z.object({ id: uuid }), form).id);
    refreshPerson(slug);
  });
}
