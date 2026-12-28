import type { Overview } from "./service";

/** Los pasos salen de lo que ya está cargado, así se retoma sin guardar un estado aparte. */
export const setupSteps = (o: Overview) => [
  { key: "club", done: o.has_contact, label: "Cargar los datos de contacto" },
  { key: "branch", done: o.branches > 0, label: "Agregar la primera sede" },
  { key: "sports", done: o.sports > 0, label: "Agregar las disciplinas" },
  { key: "season", done: o.seasons > 0, label: "Crear la temporada" },
  { key: "fees", done: o.fees > 0, label: "Definir las tarifas" },
  { key: "team", done: (o.staff ?? 0) > 1 || o.invites > 0, label: "Invitar a otra persona del equipo" },
  { key: "people", done: (o.people ?? 0) > 0, label: "Importar el padrón o cargar la primera persona" },
] as const;

const needed = ["settings.manage", "users.read", "users.manage", "people.read", "fees.manage"];
export const canSetUp = (can: (permission: string) => boolean) => needed.every(can);

export const commonSports = ["Fútbol", "Fútbol femenino", "Futsal", "Básquet", "Vóley", "Hockey", "Handball", "Patín", "Natación", "Tenis", "Pádel", "Gimnasia"];

/** Año calendario. Desde noviembre se propone el que viene. */
export function suggestedSeason(today: string) {
  const year = Number(today.slice(0, 4)) + (today.slice(5, 7) >= "11" ? 1 : 0);
  return { name: `Temporada ${year}`, startsOn: `${year}-01-01`, endsOn: `${year}-12-31` };
}
