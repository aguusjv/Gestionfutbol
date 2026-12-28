/** Errores de dominio con código estable y mensaje apto para mostrar. */
const messages = {
  not_found: "No encontramos lo que buscás o no tenés acceso.",
  forbidden: "No tenés permiso para hacer esto.",
  not_authenticated: "Tu sesión venció. Volvé a ingresar.",
  invalid_input: "Revisá los datos marcados.",
  rate_limited: "Hiciste demasiados intentos. Esperá unos minutos y probá de nuevo.",
  duplicate: "Ya existe un registro con esos datos.",
  duplicate_document: "Ya hay una persona con ese documento en el club.",
  duplicate_slug: "Esa dirección ya la usa otro club.",
  last_admin: "El club no puede quedarse sin administrador.",
  own_access: "No podés cambiar tu propio acceso. Pedíselo a otro administrador.",
  invitation_invalid: "Este enlace de invitación no es válido o fue anulado.",
  invitation_used: "Esta invitación ya se usó.",
  invitation_expired: "La invitación venció. Pedí una nueva.",
  invitation_other_email: "La invitación es para otro correo. Ingresá con esa cuenta.",
  operator_cannot_join: "Las cuentas de operación de la plataforma no pueden integrar un club.",
  club_has_admin: "El club ya tiene un administrador activo; las invitaciones las hace esa persona.",
  already_linked: "Esa persona o esa cuenta ya tiene un acceso al portal activo.",
  reason_required: "Indicá el motivo.",
  unexpected: "Algo falló de nuestro lado. Probá de nuevo en un momento.",
} as const;

export type ErrorCode = keyof typeof messages;

export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly fields?: Record<string, string>;
  constructor(code: ErrorCode, options: { fields?: Record<string, string>; message?: string } = {}) {
    super(options.message ?? messages[code]);
    this.name = "DomainError";
    this.code = code;
    this.fields = options.fields;
  }
}

/** Traduce errores de PostgreSQL. Lo desconocido devuelve undefined y se registra. */
export function toDomainError(error: unknown): DomainError | undefined {
  if (error instanceof DomainError) return error;
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const pg = error as { code: string; message: string; constraint_name?: string };
  if (pg.code === "P0001" && pg.message in messages) return new DomainError(pg.message as ErrorCode);
  if (pg.code === "42501") return new DomainError("forbidden");
  if (pg.code === "23505") {
    if (pg.constraint_name === "people_document_key") {
      return new DomainError("duplicate_document", { fields: { documentNumber: messages.duplicate_document } });
    }
    if (pg.constraint_name === "tenants_slug_key") {
      return new DomainError("duplicate_slug", { fields: { slug: messages.duplicate_slug } });
    }
    return new DomainError("duplicate");
  }
  // FK compuesta: el ID enviado es de otro club o no existe.
  if (pg.code === "23503") return new DomainError("not_found");
  if (pg.code === "23514" || pg.code === "22P02" || pg.code === "22007" || pg.code === "22008") {
    return new DomainError("invalid_input");
  }
  return undefined;
}
