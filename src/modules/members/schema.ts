import { z } from "zod";
import { calendarDate, optionalUuid, text, uuid } from "@/lib/fields";

export const membershipStatus = { pending: "Pendiente", active: "Activo", suspended: "Suspendido", ended: "Baja" } as const;
export type MembershipStatus = keyof typeof membershipStatus;

export const reason = text(3, 300, "Indicá el motivo.");

export const membershipSchema = z.object({
  personId: uuid,
  typeId: uuid,
  startsOn: calendarDate,
  memberNumber: z.preprocess((v) => (v === "" ? undefined : v),
    z.coerce.number({ error: "Usá sólo números." }).int("Usá sólo números.").min(1, "Usá un número mayor que cero.").max(99_999_999, "El número es demasiado largo.").optional())
    .transform((v) => v ?? null),
});
export type MembershipInput = z.output<typeof membershipSchema>;

export const membershipStatusSchema = z.object({ id: uuid, status: z.enum(["active", "suspended", "ended"]), reason });
export const familySchema = z.object({ name: text(2, 80, "Ingresá un nombre para el grupo."), personId: uuid });
export const familyEditSchema = z.object({ name: text(2, 80, "Ingresá un nombre para el grupo."), payerId: optionalUuid });
