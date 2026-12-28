"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { renderSVG } from "uqr";
import { z } from "zod";
import { type ActionState, parseForm, runAction } from "@/lib/action";
import { env } from "@/lib/env";
import { DomainError } from "@/lib/errors";
import { safeNext, uuid } from "@/lib/fields";
import { logger } from "@/lib/logger";
import { authClient, requestInfo, requireAccount, requireSession, requireStaff } from "@/lib/session";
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
    redirect(safeNext(input.next));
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
    // Con segundo factor el formulario se envía dos veces: la segunda ya no tiene enlace, pero sí la sesión que abrió.
    if (error && !(await isRecoverySession(supabase))) throw new DomainError("invalid_input", { message: "El enlace venció o ya se usó. Pedí uno nuevo." });
    const { data: factors } = await supabase.auth.mfa.listFactors();
    if (factors?.totp.length) {
      if (!input.code) throw new DomainError("invalid_input", { message: "Tu cuenta tiene segundo factor.", fields: { code: "Escribí el código de tu aplicación." } });
      await checkCode(supabase, input.code);
    }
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

type Auth = Awaited<ReturnType<typeof authClient>>;

/** La sesión nació del enlace de recuperación, no de una contraseña. */
async function isRecoverySession(supabase: Auth) {
  const { data } = await supabase.auth.getClaims();
  const methods = ((data?.claims.amr ?? []) as { method: string }[]).map((m) => m.method);
  return methods.includes("otp") && !methods.includes("password");
}

/** Comprueba el código del teléfono y deja la sesión verificada. */
async function checkCode(supabase: Auth, code: string, factorId?: string) {
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) redirect("/login");
  await service.rateLimit("mfa", user.user.id, 10, 15);
  const id = factorId ?? user.user.factors?.find((f) => f.factor_type === "totp" && f.status === "verified")?.id;
  if (!id) throw new DomainError("invalid_transition");
  let { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code });
  // Dos verificaciones simultáneas de la misma cuenta pueden trabarse entre sí en Supabase Auth: se repite una vez.
  if (error && (error.status ?? 0) >= 500) ({ error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code }));
  if (!error) return;
  // Verificar en un equipo cierra las sesiones a medio verificar en los demás.
  if (error.code === "session_not_found" || error.name === "AuthSessionMissingError") redirect("/login");
  if (error.code !== "mfa_verification_failed" && error.code !== "mfa_verification_rejected") throw error;
  logger.warn("mfa_failed");
  throw new DomainError("invalid_input", { fields: { code: "El código no coincide o ya cambió. Probá con el que se ve ahora." } });
}

// ───────── Segundo factor

export async function verifySecondFactor(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const input = parseForm(schema.verifySchema, form);
    await requireSession();
    await checkCode(await authClient(), input.code);
    redirect(safeNext(input.next));
  });
}

export async function startSecondFactor(): Promise<ActionState> {
  return runAction(async () => {
    const account = await requireSession();
    if (account.enrolled) throw new DomainError("invalid_transition");
    await service.rateLimit("mfa-setup", account.userId, 10, 15);
    const supabase = await authClient();
    // Un alta que quedó a medias no sirve: el secreto no se puede volver a mostrar.
    const { data: factors } = await supabase.auth.mfa.listFactors();
    for (const factor of factors?.all ?? []) await supabase.auth.mfa.unenroll({ factorId: factor.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Gestión Clubes", friendlyName: "Teléfono" });
    if (error) throw error;
    const qr = `data:image/svg+xml;base64,${Buffer.from(renderSVG(data.totp.uri, { ecc: "M", border: 3 })).toString("base64")}`;
    return { setup: { factorId: data.id, secret: data.totp.secret, qr } };
  });
}

export async function finishSecondFactor(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const input = parseForm(schema.setupSchema, form);
    const { userId, enrolled } = await requireSession();
    if (enrolled) throw new DomainError("invalid_transition");
    await checkCode(await authClient(), input.code, input.factorId);
    return { codes: await service.renewRecoveryCodes(userId) };
  });
}

export async function renewRecoveryCodes(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId } = await requireAccount();
    await checkCode(await authClient(), parseForm(schema.verifySchema, form).code);
    return { codes: await service.renewRecoveryCodes(userId) };
  });
}

/** Cambio de teléfono, o baja para quien no está obligado. */
export async function removeSecondFactor(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { userId, sessionId } = await requireAccount();
    await checkCode(await authClient(), parseForm(schema.verifySchema, form).code);
    await service.removeOwnMfa(userId, sessionId);
    revalidatePath("/security");
    return {};
  });
}

export async function redeemRecoveryCode(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { code } = parseForm(schema.recoveryCodeSchema, form);
    const { userId, sessionId } = await requireSession();
    await service.rateLimit("mfa-recovery", userId, 5, 60);
    if (!(await service.redeemRecoveryCode(userId, sessionId, code))) throw new DomainError("invalid_input", { fields: { code: "Ese código no es válido o ya se usó." } });
    redirect("/security");
  });
}

export async function resetMfa(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const { context } = await requireStaff(slug);
    const input = parseForm(schema.resetMfaSchema, form);
    await service.resetMfa(context, input.id, input.reason);
    revalidatePath(`/app/${slug}/settings/users`);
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
