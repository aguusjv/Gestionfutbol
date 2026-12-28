import { describe, expect, it } from "vitest";
import { parseSheet, unzippedSize } from "@/modules/imports/parse";
import { guessMapping, parseDate, parseRow } from "@/modules/imports/rows";
import { sniff } from "@/modules/documents/schema";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("lectura de planillas", () => {
  it("reconoce coma, punto y coma, comillas y filas vacías", async () => {
    expect(await parseSheet(bytes("Apellido,Nombre\nPaz,Ana"))).toEqual({ headers: ["Apellido", "Nombre"], rows: [["Paz", "Ana"]] });
    const { rows } = await parseSheet(bytes('Apellido;Nombre\r\n"Paz; de la";Ana\r\n;\r\n'));
    expect(rows).toEqual([["Paz; de la", "Ana"]]);
  });

  it("lee los acentos de un CSV guardado por Excel en Windows", async () => {
    const { rows } = await parseSheet(Uint8Array.from([...bytes("Apellido;Nombre\nN"), 0xfa, ...bytes("n;Jos"), 0xe9]));
    expect(rows[0]).toEqual(["Nún", "José"]);
  });

  it("no confía en un archivo que dice ser Excel y no lo es", async () => {
    expect(unzippedSize(Uint8Array.from([0x50, 0x4b, 3, 4, ...Array(40).fill(0)]))).toBe(Infinity);
    await expect(parseSheet(Uint8Array.from([0x50, 0x4b, 3, 4, ...Array(40).fill(0)]))).rejects.toThrow();
  });
});

describe("filas", () => {
  it("propone columnas sin importar acentos ni mayúsculas", () => {
    expect(guessMapping(["NOMBRES", "Apellido", "D.N.I.", "Teléfono", "Nro socio"])).toEqual({ firstName: 0, lastName: 1, phone: 3, memberNumber: 4 });
  });

  it("entiende fechas argentinas y rechaza las que no existen", () => {
    expect(parseDate("9/3/2014")).toBe("2014-03-09");
    expect(parseDate("2014-03-09")).toBe("2014-03-09");
    expect(parseDate("")).toBeNull();
    for (const bad of ["31/02/2000", "3/14/2014", "14", "9/3/14"]) expect(parseDate(bad), bad).toBeUndefined();
  });

  it("junta todos los errores de la fila", () => {
    const mapping = { lastName: 0, firstName: 1, birthDate: 2, memberNumber: 3, membershipType: 4 };
    expect(parseRow(["", "Ana", "31/02/2000", "abc", "Platino"], mapping, new Map()).errors).toHaveLength(4);
    expect(parseRow(["Paz", "Ana", "1/2/2000", "7", "Activo"], mapping, new Map([["activo", "t1"]])).data).toMatchObject({
      person: { firstName: "Ana", birthDate: "2000-02-01" }, membership: { number: 7, typeId: "t1" },
    });
  });
});

it("el tipo de archivo sale del contenido, no del nombre", () => {
  expect(sniff(bytes("%PDF-1.7"))).toBe("application/pdf");
  expect(sniff(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  expect(sniff(bytes("<html><script>"))).toBeNull();
});
