import { describe, expect, it } from "vitest";
import { resourceSchema, weeklyDates } from "@/modules/facilities/schema";
import { freeStarts, instant, nearest, overlaps, weekStart } from "@/modules/facilities/slots";
import { announcementSchema } from "@/modules/notifications/schema";

const date = "2027-03-01"; // lunes
const busy = (from: string, to: string) => ({ resource_id: "r", starts_at: instant(date, from), ends_at: instant(date, to) });
const day = { date, opens: "10:00", closes: "14:00", step: 60, minutes: 60, now: new Date(0) };

describe("horarios", () => {
  it("la hora del club es UTC-3, y medianoche es el día siguiente", () => {
    expect(instant(date, "21:30").toISOString()).toBe("2027-03-02T00:30:00.000Z");
    expect(instant(date, "24:00")).toEqual(instant("2027-03-02", "00:00"));
  });
  it("tocar el borde no es pisarse", () => {
    expect(overlaps([busy("10:00", "11:00")], instant(date, "11:00"), instant(date, "12:00"))).toBe(false);
    expect(overlaps([busy("10:00", "11:01")], instant(date, "11:00"), instant(date, "12:00"))).toBe(true);
  });
  it("ofrece sólo comienzos libres, dentro del horario y a futuro", () => {
    expect(freeStarts({ ...day, busy: [busy("11:30", "12:30")] })).toEqual(["10:00", "13:00"]);
    expect(freeStarts({ ...day, minutes: 120, busy: [] })).toEqual(["10:00", "11:00", "12:00"]);
    expect(freeStarts({ ...day, busy: [], now: instant(date, "12:00") })).toEqual(["13:00"]);
    expect(freeStarts({ ...day, opens: "22:00", closes: "24:00", busy: [] })).toEqual(["22:00", "23:00"]);
  });
  it("propone lo más cercano, en orden", () => expect(nearest(["08:00", "15:00", "19:00", "21:00"], "18:00", 3)).toEqual(["15:00", "19:00", "21:00"]));
  it("la semana empieza el lunes", () => expect(["2027-03-01", "2027-03-07"].map(weekStart)).toEqual([date, date]));
  it("repite cada siete días, con tope", () => {
    expect(weeklyDates(date, "2027-03-20")).toEqual([date, "2027-03-08", "2027-03-15"]);
    expect(weeklyDates(date, "2099-01-01").length).toBe(53);
  });
});

describe("formularios", () => {
  const base = { id: crypto.randomUUID(), branchId: crypto.randomUUID(), name: "Cancha 1", kind: "court", capacity: "", rentable: "on", slotMinutes: "60", maxSlots: "2", memberPrice: "10.000", guestPrice: "15.000",
    depositPercent: "50", holdHours: "24", cancelHours: "24", lateFeePercent: "50", daysAhead: "30", maxOpen: "3" };
  const issues = (extra: object) => resourceSchema.safeParse({ ...base, ...extra }).error?.issues.map((i) => i.path[0]);
  it("un espacio que se alquila necesita horario, con apertura antes del cierre", () => {
    expect(issues({})).toEqual(["opens1"]);
    expect(issues({ opens1: "10:00" })).toEqual(["closes1"]);
    expect(issues({ opens1: "10:00", closes1: "09:00" })).toEqual(["closes1"]);
    expect(resourceSchema.parse({ ...base, opens0: "18:00", closes0: "00:00" }).hours).toEqual([{ weekday: 0, opens: "18:00", closes: "24:00" }]);
  });
  it("lo que no se alquila no aparece en el portal", () => expect(resourceSchema.parse({ ...base, rentable: undefined, inPortal: "on" }).inPortal).toBe(false));
  it("la audiencia de un comunicado es general o trae un identificador válido", () => {
    const parse = (audience: string) => announcementSchema.safeParse({ id: crypto.randomUUID(), title: "Título", body: "Mensaje", audience }).success;
    expect([parse("club"), parse(`sport:${crypto.randomUUID()}`), parse("sport"), parse("sport:1"), parse("club:x"), parse("otra")]).toEqual([true, true, false, false, false, false]);
  });
});
