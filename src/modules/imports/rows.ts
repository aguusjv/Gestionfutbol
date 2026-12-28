import { personSchema, type PersonInput } from "@/modules/people/schema";

export const importFields = {
  lastName: { label: "Apellido", required: true, aliases: ["apellido", "apellidos"] },
  firstName: { label: "Nombre", required: true, aliases: ["nombre", "nombres"] },
  documentType: { label: "Tipo de documento", aliases: ["tipo de documento", "tipo documento", "tipo doc"] },
  documentNumber: { label: "Documento", aliases: ["documento", "dni", "nro documento", "numero de documento", "nro de documento"] },
  birthDate: { label: "Fecha de nacimiento", aliases: ["nacimiento", "fecha de nacimiento", "fecha nacimiento", "f. nacimiento"] },
  email: { label: "Correo", aliases: ["correo", "email", "e-mail", "mail"] },
  phone: { label: "Teléfono", aliases: ["telefono", "celular", "tel"] },
  address: { label: "Domicilio", aliases: ["domicilio", "direccion"] },
  memberNumber: { label: "Número de socio", aliases: ["numero de socio", "nro socio", "nro de socio", "socio", "n° socio"] },
  membershipType: { label: "Categoría de socio", aliases: ["categoria", "categoria de socio", "tipo de socio"] },
  memberSince: { label: "Fecha de alta", aliases: ["alta", "fecha de alta", "fecha alta", "ingreso"] },
} as const;
export type ImportField = keyof typeof importFields;
export type Mapping = Partial<Record<ImportField, number>>;
export type Outcome = "new" | "existing" | "possible_duplicate" | "repeated" | "invalid";

export const plain = (value: string) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** Propone qué columna es cada dato según su título. */
export function guessMapping(headers: string[]): Mapping {
  const titles = headers.map(plain);
  const mapping: Mapping = {};
  for (const [field, { aliases }] of Object.entries(importFields)) {
    const index = titles.findIndex((title) => (aliases as readonly string[]).includes(title));
    if (index >= 0) mapping[field as ImportField] = index;
  }
  return mapping;
}

/** "9/3/2014" o "2014-03-09" a "2014-03-09". Undefined si no es una fecha clara. */
export function parseDate(value: string): string | null | undefined {
  if (!value) return null;
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  const iso = local ? `${local[3]}-${local[2]!.padStart(2, "0")}-${local[1]!.padStart(2, "0")}` : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? undefined : iso;
}

export type RowData = { person: PersonInput; membership: { number: number | null; typeId: string; startsOn: string | null } | null };
export type ParsedRow = { data: RowData | null; errors: string[] };

export function parseRow(cells: string[], mapping: Mapping, types: Map<string, string>): ParsedRow {
  const get = (field: ImportField) => (mapping[field] === undefined ? "" : (cells[mapping[field]] ?? "").trim());
  const errors: string[] = [];
  const date = (field: ImportField) => {
    const parsed = parseDate(get(field));
    if (parsed === undefined) errors.push(`${importFields[field].label}: usá el formato DD/MM/AAAA.`);
    return parsed ?? null;
  };
  const typeText = plain(get("documentType")).toUpperCase() || "DNI";
  const person = personSchema.safeParse({
    firstName: get("firstName"), lastName: get("lastName"),
    documentType: ["DNI", "CUIL", "PASAPORTE"].includes(typeText) ? typeText : "OTRO",
    documentNumber: get("documentNumber"), birthDate: date("birthDate") ?? "",
    email: get("email"), phone: get("phone"), address: get("address"),
  });
  if (!person.success) errors.push(...new Set(person.error.issues.map((issue) => issue.message)));

  const since = date("memberSince");
  const [number, category] = [get("memberNumber"), get("membershipType")];
  let membership: RowData["membership"] = null;
  if (number || category) {
    const typeId = types.get(plain(category));
    if (!category) errors.push("Tiene número de socio pero no categoría de socio.");
    else if (!typeId) errors.push(`La categoría de socio "${category}" no existe en el club.`);
    if (number && !/^[1-9]\d{0,7}$/.test(number)) errors.push("El número de socio no es válido.");
    if (typeId) membership = { number: number ? Number(number) : null, typeId, startsOn: since };
  }
  return errors.length || !person.success ? { data: null, errors } : { data: { person: person.data, membership }, errors };
}
