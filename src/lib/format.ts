const dateTime = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short", timeStyle: "short", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires",
});

export const formatDateTime = (value: Date) => dateTime.format(value);

/** Fecha de calendario "AAAA-MM-DD" a "DD/MM/AAAA", sin pasar por una zona horaria. */
export function formatDate(value: string | null) {
  if (!value) return "—";
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
}

/** Hoy en Argentina, como "AAAA-MM-DD". */
export function today(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(now);
}

export function ageOn(birthDate: string, on: string) {
  const years = Number(on.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return on.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

const dayName = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "mar, 5 ene" a partir de una fecha de calendario. */
export const formatDay = (value: string) => dayName.format(new Date(`${value}T00:00:00Z`));
