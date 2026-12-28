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
  mfa_other_club: "Esa cuenta también entra a otro club, así que no podés quitarle el segundo factor. Tiene que usar un código de respaldo.",
  invitation_invalid: "Este enlace de invitación no es válido o fue anulado.",
  invitation_used: "Esta invitación ya se usó.",
  invitation_expired: "La invitación venció. Pedí una nueva.",
  invitation_other_email: "La invitación es para otro correo. Ingresá con esa cuenta.",
  operator_cannot_join: "Las cuentas de operación de la plataforma no pueden integrar un club.",
  club_has_admin: "El club ya tiene un administrador activo; las invitaciones las hace esa persona.",
  already_linked: "Esa persona o esa cuenta ya tiene un acceso al portal activo.",
  invalid_transition: "Ese cambio de estado no es posible. Actualizá la página y revisá.",
  category_full: "No quedan lugares en la categoría.",
  category_closed: "La categoría o su temporada están cerradas.",
  not_eligible: "La fecha de nacimiento no corresponde a esta categoría.",
  person_inactive: "La persona está dada de baja en el padrón.",
  person_has_open: "Tiene una membresía o inscripciones abiertas. Cerralas antes de darla de baja.",
  already_enrolled: "Ya tiene una inscripción abierta en esa categoría.",
  already_member: "Ya tiene una membresía vigente.",
  number_taken: "Ese número de socio es o fue de otra persona.",
  in_other_family: "Ya integra un grupo familiar.",
  payer_not_member: "Quien paga tiene que integrar el grupo. Elegí primero a otra persona.",
  file_invalid: "No pudimos leer el archivo.",
  import_changed: "La importación ya terminó o cambió. Volvé a abrirla.",
  over_allocated: "El saldo cambió mientras cargabas el pago. Actualizá la página y revisá.",
  plan_changed: "Los datos cambiaron desde la vista previa. Revisala de nuevo antes de generar.",
  cash_account_closed: "Esa caja está desactivada. Elegí otra.",
  period_closed: "Esa caja ya está cerrada para esa fecha. Usá una fecha posterior al cierre.",
  closing_order: "El cierre tiene que ser posterior al último y no puede ser a futuro. Para reabrir, empezá por el último.",
  difference_needs_note: "Hay diferencia: explicala en las observaciones.",
  account_has_balance: "Todavía tiene saldo. Transferilo a otra caja antes de desactivarla.",
  entry_identified: "Ese cobro ya se asignó a un pago. Revertí primero el pago.",
  budget_exceeded: "No alcanza el presupuesto disponible. Hace falta una ampliación autorizada o un importe menor.",
  budget_closed: "Ese presupuesto está cerrado.",
  self_approval: "No podés aprobar algo que pediste o rendiste vos. Tiene que hacerlo otra persona.",
  expense_overpaid: "Supera lo que falta pagar de este gasto. Actualizá la página y revisá.",
  expense_unpaid: "Todavía falta pagar una parte. Pagala o liberá lo que no se va a usar.",
  expense_in_settlement: "El gasto está en rendición o ya se rindió. Primero hay que devolver la rendición.",
  settlement_empty: "Cargá al menos un comprobante antes de rendir.",
  settlement_short: "Los comprobantes no llegan a lo pagado. Explicá la diferencia.",
  shirt_taken: "Ese número ya lo usa otra persona del plantel.",
  activity_exists: "La categoría ya tiene una actividad en ese horario.",
  activity_not_started: "Todavía no llegó la fecha.",
  activity_recorded: "Ya tiene asistencia o resultado cargado: no se puede cambiar el horario ni el lugar.",
  player_not_eligible: "Alguien de la lista no puede participar: revisá su inscripción o su disponibilidad.",
  slot_taken: "Ese espacio ya está ocupado en ese horario.",
  slot_past: "Ese horario ya pasó.",
  outside_hours: "Ese espacio no se alquila en ese horario.",
  resource_inactive: "Ese espacio no está disponible.",
  members_only: "Ese espacio es sólo para socios con la membresía al día en el padrón.",
  slots_invalid: "Elegí otra cantidad de turnos.",
  too_far_ahead: "Todavía no se puede reservar con tanta anticipación.",
  too_many_open: "Ya tenés el máximo de reservas abiertas en ese espacio.",
  price_changed: "El precio cambió. Revisalo de nuevo antes de reservar.",
  reservation_expired: "La reserva venció porque no se registró la seña a tiempo.",
  audience_empty: "Nadie de ese grupo tiene una cuenta para recibirlo.",
  stale: "Otra persona lo cambió mientras lo editabas. Actualizá la página para no pisar sus datos.",
  line_mismatch: "El movimiento elegido no coincide con el renglón del extracto.",
  payment_repeated: "Ese envío ya se usó para otro pago. Actualizá la página y volvé a cargarlo.",
  credential_invalid: "El código no es válido o fue anulado. Buscá a la persona por nombre o documento.",
  gate_denied: "La persona ya no figura habilitada. Volvé a consultarla.",
  reason_required: "Indicá el motivo.",
  feature_off: "El plan del club no incluye esta función.",
  limit_members: "El plan del club llegó al máximo de socios activos. Para sumar más hay que cambiar de plan.",
  limit_branches: "El plan del club llegó al máximo de sedes activas. Para sumar otra hay que cambiar de plan.",
  plan_in_use: "Hay clubes con ese plan. Pasalos a otro antes de darlo de baja.",
  duplicate_plan: "Ya hay un plan con ese nombre.",
  online_unavailable: "El club no está recibiendo pagos en línea en este momento.",
  online_amount: "El importe tiene que ser mayor que cero y no superar lo que elegiste pagar.",
  online_in_progress: "Ya hay un pago en proceso por alguna de esas cuotas. Esperá a que se defina para no pagar dos veces.",
  online_failed: "Mercado Pago no respondió como esperábamos. No se cobró nada: probá de nuevo en unos minutos.",
  online_open: "Hay pagos en línea sin definir. Pausá los cobros y desconectá cuando terminen: como máximo, en un día.",
  online_refund_only: "Los pagos en línea se devuelven desde Pago en línea, para que la plata vuelva a quien pagó.",
  connection_invalid: "La autorización venció o no se completó. Empezá de nuevo desde Pago en línea.",
  connection_exists: "El club ya tiene otra cuenta conectada. Desconectala antes de sumar una nueva.",
  account_in_use: "Esa cuenta de Mercado Pago ya está conectada a otro club.",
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
    if (pg.constraint_name === "plans_name_key") return new DomainError("duplicate_plan", { fields: { name: messages.duplicate_plan } });
    const known: Record<string, ErrorCode> = {
      enrollments_open_key: "already_enrolled", memberships_open_key: "already_member",
      family_members_current_key: "in_other_family", charges_recurring_key: "plan_changed", activities_slot_key: "activity_exists", payments_entry_key: "invalid_transition", expense_approvals_once: "invalid_transition", bank_lines_movement_key: "invalid_transition", payment_connections_account_key: "account_in_use", payment_connections_club_key: "connection_exists",
    };
    return new DomainError(known[pg.constraint_name ?? ""] ?? "duplicate");
  }
  if (pg.code === "23P01" && pg.constraint_name === "memberships_number_owner") {
    return new DomainError("number_taken", { fields: { memberNumber: messages.number_taken } });
  }
  if (pg.code === "23P01" && pg.constraint_name === "occupancies_no_overlap") return new DomainError("slot_taken");
  // FK compuesta: el ID enviado es de otro club o no existe.
  if (pg.code === "23503") return new DomainError("not_found");
  if (pg.code === "23514" || pg.code === "22P02" || pg.code === "22007" || pg.code === "22008") {
    return new DomainError("invalid_input");
  }
  return undefined;
}
