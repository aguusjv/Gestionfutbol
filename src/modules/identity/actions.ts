"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { uuid } from "@/lib/fields";
import { logger } from "@/lib/logger";
import { authClient, requestInfo, requireAccount, requireStaff } from "@/lib/session";
import { createInvitedAccount } from "./admin";
import * as schema from "./schema";
import * as service from "./service";

const badCredentials = () =>
  new DomainError("invalid_input", { message: "El correo o la contraseña no coinciden." });

const inviteLink = (token: string) => `${env().APP_URL}/invite/${token}`;

export async function login(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const input = parseForm(schema.loginSchema, form);
    const { ip, correlationId } = await requestInfo();
    await service.rateLimit("login", input.email, 10, 15);
    if (ip !== "direct") await service.rateLimit("login-ip", ip, 100, 15);
    const supabase = await authClient();
    const { data, error } = await supabase.auth.signInWithPassword(input);
    if (error || !data.user) {
      if (error && error.status !== 400) throw error;
      logger.warn("login_failed", { correlationId });
      throw badCredentials();
    }
    await service.logLogin(data.user.id, correlationId);
    redirect(schema.safeNext(input.next));
  });
}

export async function logout() {
  const supabase = await authClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}

export async function requestRecovery(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { email } = parseForm(schema.recoverSchema, form);
    await service.rateLimit("recover", email, 3, 15);
    const supabase = await authClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) logger.error("recovery_failed", error);
    // Misma respuesta exista o no la cuenta.
    return { message: "Si ese correo tiene una cuenta, te enviamos un enlace. Revisá también el correo no deseado." };
  });
}

export async function resetPassword(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const input = parseForm(schema.resetSchema, form);
    const supabase = await authClient();
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: input.token });
    if (error) throw new DomainError("invalid_input", { message: "El enlace venció o ya se usó. Pedí uno nuevo." });
    const update = await supabase.auth.updateUser({ password: input.password });
    if (update.error) {
      await supabase.auth.signOut({ scope: "local" });
      if (update.error.code === "weak_password" || update.error.code === "same_password") {
        throw new DomainError("invalid_input", { message: "Esa contraseña no se puede usar. Pedí otro enlace y elegí una distinta." });
      }
      throw update.error;
    }
    // Quien tuviera una sesión abierta con la contraseña anterior queda afuera.
    await supabase.auth.signOut({ scope: "others" });
    redirect("/clubs");
  });
}

const landing = (result: { slug: string; kind: "staff" | "portal" }) =>
  result.kind === "staff" ? `/app/${result.slug}/dashboard` : `/portal/${result.slug}`;

export async function acceptAsNewAccount(token: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const input = parseForm(schema.signupSchema, form);
    const invitation = await service.peekInvitation(token);
    if (invitation?.state !== "pending") throw new DomainError("invitation_invalid");
    await createInvitedAccount(invitation.email, input.password);
    const supabase = await authClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email: invitation.email, password: input.password });
    if (error) throw error;
    redirect(landing(await service.acceptInvitation(data.user.id, token, input.fullName)));
  });
}

export async function acceptAsCurrentAccount(token: string): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    redirect(landing(await service.acceptInvitation(userId, token)));
  });
}

// ───────── Administración del club

export async function inviteStaff(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.inviteStaffSchema, form);
    const token = await service.inviteStaff(context, { ...input, branchId: null });
    revalidatePath(`/app/${slug}/settings/users`);
    return { link: inviteLink(token) };
  });
}

export async function invitePortal(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.invitePortalSchema, form);
    const token = await service.invitePortal(context, input);
    revalidatePath(`/app/${slug}/members/${input.personId}`);
    return { link: inviteLink(token) };
  });
}

const idForm = z.object({ id: uuid });

export async function revokeInvitation(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.revokeInvitation(context, parseForm(idForm, form).id);
    revalidatePath(`/app/${slug}`, "layout");
  });
}

export async function assignRole(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.assignRoleSchema, form);
    await service.assignRole(context, { ...input, branchId: null });
    revalidatePath(`/app/${slug}/settings/users`);
    return { message: "Rol asignado." };
  });
}

export async function removeAssignment(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.removeAssignment(context, parseForm(idForm, form).id);
    revalidatePath(`/app/${slug}/settings/users`);
  });
}

export async function revokeUser(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.revokeUser(context, parseForm(idForm, form).id);
    revalidatePath(`/app/${slug}/settings/users`);
  });
}

export async function saveRolePermissions(slug: string, roleId: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    await service.setRolePermissions(context, uuid.parse(roleId), form.getAll("permission").map(String));
    revalidatePath(`/app/${slug}`, "layout");
    return { message: "Permisos guardados. Ya están vigentes." };
  });
}
