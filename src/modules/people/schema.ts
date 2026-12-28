import { z } from "zod";
import { today } from "@/lib/format";
import { calendarDate, optionalDate, optionalEmail, optionalText, text, uuid } from "@/lib/fields";

export const documentTypes = { DNI: "DNI", CUIL: "CUIL", PASAPORTE: "Pasaporte", OTRO: "Otro" } as const;
export const relationships = { madre: "Madre", padre: "Padre", tutor_legal: "Tutor legal", otro: "Otro" } as const;

export const personSchema = z
  .object({
    firstName: text(1, 80, "Ingresá el nombre."),
    lastName: text(1, 80, "Ingresá el apellido."),
    documentType: z.enum(["DNI", "CUIL", "PASAPORTE", "OTRO"]).default("DNI"),
    documentNumber: z.string().optional().transform((v) => (v ?? "").toUpperCase().replace(/[\s.\-/]/g, "")),
    birthDate: optionalDate,
    email: optionalEmail,
    phone: optionalText(40),
    address: optionalText(200),
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    const number = value.documentNumber;
    if (number && value.documentType === "DNI" && !/^\d{7,8}$/.test(number)) issue("documentNumber", "El DNI tiene 7 u 8 números.");
    else if (number && value.documentType === "CUIL" && !/^\d{11}$/.test(number)) issue("documentNumber", "El CUIL tiene 11 números.");
    else if (number && !/^[A-Z0-9]{5,20}$/.test(number)) issue("documentNumber", "Usá entre 5 y 20 letras o números.");
    if (value.birthDate && (value.birthDate > today() || value.birthDate < "1900-01-01")) {
      issue("birthDate", "Revisá la fecha de nacimiento.");
    }
  })
  .transform((value) => ({
    ...value,
    documentNumber: value.documentNumber || null,
    documentType: value.documentNumber ? value.documentType : null,
  }));
export type PersonInput = z.output<typeof personSchema>;

export const guardianshipSchema = z
  .object({
    guardianId: uuid,
    dependentId: uuid,
    relationship: z.enum(["madre", "padre", "tutor_legal", "otro"], { error: "Elegí el vínculo." }),
    startsOn: calendarDate,
    endsOn: optionalDate,
    verified: z.literal("on").optional().transform(Boolean),
  })
  .refine((v) => !v.endsOn || v.endsOn >= v.startsOn, {
    path: ["endsOn"], message: "Tiene que ser posterior al inicio.",
  });
export type GuardianshipInput = z.output<typeof guardianshipSchema>;
