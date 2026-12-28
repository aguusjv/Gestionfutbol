"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { text, uuid } from "@/lib/fields";
import { requireClub, requireStaff } from "@/lib/session";
import { announcementSchema, type Topic, topics } from "./schema";
import * as service from "./service";

type Area = "app" | "portal";
const refresh = (area: Area, slug: string) => revalidatePath(`/${area}/${slug}`, "layout");
const areaOf = (area: Area) => (area === "app" ? "app" : "portal");

export async function openNotification(area: Area, slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    const path = await service.openNotification(context, parseForm(z.object({ id: uuid }), form).id);
    refresh(areaOf(area), slug);
    redirect(path);
  });
}

export async function markAllRead(area: Area, slug: string): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    await service.markAllRead(context);
    refresh(areaOf(area), slug);
  });
}

export async function savePreferences(area: Area, slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireClub(slug);
    await service.savePreferences(context, form.getAll("topic").filter((t): t is Topic => typeof t === "string" && t in topics));
    refresh(areaOf(area), slug);
    return { message: "Guardado." };
  });
}

/** Primero muestra a cuántas cuentas llega; recién con la confirmación se envía. */
export async function publishAnnouncement(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(announcementSchema, form);
    const audience = `${input.audience.kind}:${input.audience.id ?? ""}`;
    if (form.get("confirmed") !== audience) {
      const p = await service.previewAudience(context, input.audience);
      const items = [p.accounts === 1 ? "Lo recibe 1 cuenta." : `Lo reciben ${p.accounts} cuentas.`, input.byEmail ? "Aparece en Avisos y sale por correo a quien no lo haya desactivado." : "Aparece en Avisos, sin correo."];
      if (p.unreached > 0) items.push(p.unreached === 1 ? "1 persona del grupo no tiene cuenta en el portal y no se entera por acá." : `${p.unreached} personas del grupo no tienen cuenta en el portal y no se enteran por acá.`);
      return { message: `Para: ${p.name}`, confirm: { label: "Enviar comunicado", items, value: audience } };
    }
    const n = await service.publishAnnouncement(context, input);
    refresh("app", slug);
    refresh("portal", slug);
    return { message: n === 1 ? "Enviado a 1 cuenta." : `Enviado a ${n} cuentas.` };
  });
}

export async function withdrawAnnouncement(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") }), form);
    await service.withdrawAnnouncement(context, input.id, input.reason);
    refresh("app", slug);
    refresh("portal", slug);
  });
}
