import { describe, expect, it } from "vitest";
import { asTextColor, contrast, readableOn } from "@/lib/color";
import { toCsv } from "@/lib/csv";
import { ageOn, formatDate, today } from "@/lib/format";
import { guardianshipSchema, personSchema } from "@/modules/people/schema";

describe("color de marca", () => {
  it.each(["#ffffff", "#ffff00", "#000000", "#1d4e6b", "#f0b323", "#ff0000", "#808080"])("%s siempre queda legible", (hex) => {
    expect(contrast(hex, readableOn(hex))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(asTextColor(hex), "#f3f5f4")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("CSV", () => {
  it("neutraliza fórmulas y escapa separadores", () => {
    const csv = toCsv(["a", "b"], [["=1+1", 'di "hola"; chau'], ["+54 9", "@x"], [null, " =2"]]);
    expect(csv).toBe("\uFEFFa;b\r\n'=1+1;\"di \"\"hola\"\"; chau\"\r\n'+54 9;'@x\r\n;' =2\r\n");
  });
});

describe("fechas de calendario", () => {
  it("usa el día de Argentina, no el de UTC", () => {
    expect(today(new Date("2026-12-28T01:30:00Z"))).toBe("2026-12-27");
    expect(formatDate("2014-03-09")).toBe("09/03/2014");
  });
  it("calcula la edad el día anterior y el del cumpleaños", () => {
    expect(ageOn("2008-06-15", "2026-06-14")).toBe(17);
    expect(ageOn("2008-06-15", "2026-06-15")).toBe(18);
  });
});

describe("validación de personas", () => {
  const base = { firstName: " Ana ", lastName: "Paz" };
  it("normaliza documento y campos vacíos", () => {
    expect(personSchema.parse({ ...base, documentNumber: "30.111.222", email: "", birthDate: "" }))
      .toMatchObject({ firstName: "Ana", documentType: "DNI", documentNumber: "30111222", email: null, birthDate: null });
    expect(personSchema.parse({ ...base, documentNumber: "" })).toMatchObject({ documentType: null, documentNumber: null });
  });
  it.each([
    [{ documentNumber: "123" }], [{ documentType: "CUIL", documentNumber: "30111222" }],
    [{ birthDate: "2999-01-01" }], [{ birthDate: "2026-02-30" }], [{ email: "no-es-correo" }], [{ firstName: "  " }],
  ])("rechaza %o", (extra) => {
    expect(personSchema.safeParse({ ...base, ...extra }).success).toBe(false);
  });
  it("la tutoría no puede terminar antes de empezar", () => {
    const id = "7d3f0b9e-8c1a-4e57-a2b4-0f6c9d1e2a3b";
    const value = { guardianId: id, dependentId: id, relationship: "madre", startsOn: "2026-02-01" };
    expect(guardianshipSchema.safeParse({ ...value, endsOn: "2026-01-01" }).success).toBe(false);
    expect(guardianshipSchema.safeParse({ ...value, endsOn: "" }).success).toBe(true);
  });
});
