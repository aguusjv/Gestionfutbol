import { describe, expect, it } from "vitest";
import writeXlsxFile, { type Row } from "write-excel-file/node";
import { toDomainError } from "@/lib/errors";
import { guessMapping } from "@/modules/imports/rows";
import * as imports from "@/modules/imports/service";
import { personSchema } from "@/modules/people/schema";
import * as people from "@/modules/people/service";
import { admin, createClub } from "./fixtures";

const rejected = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code);
const headers = ["Apellido", "Nombre", "DNI", "Nacimiento", "Teléfono", "Nro socio", "Categoría"];
const csv = (rows: string[][], separator = ";") => new TextEncoder().encode([headers, ...rows].map((r) => r.join(separator)).join("\r\n"));

const rows = [
  ["Paz", "Ana", "30.111.222", "14/05/1984", "555-999", "", ""],          // existente, con teléfono distinto
  ["Núñez", "José", "", "", "", "", ""],                                   // posible duplicado
  ["Sosa", "Rita", "41222333", "1/2/1998", "", "500", "Activo"],           // nueva, con número
  ["Sosa", "Rita", "41222333", "01/02/1998", "", "501", "Activo"],         // repetida en la planilla
  ["Luna", "Tito", "42333444", "", "", "", "activo"],                      // nueva, número automático
  ["Vera", "Ciro", "12", "", "", "", ""],                                  // documento inválido
  ["Vera", "Olga", "43444555", "31/02/2000", "", "", ""],                  // fecha inexistente
  ["Rey", "Elsa", "44555666", "", "", "500", "Activo"],                    // número repetido
  ["Rey", "Omar", "45666777", "", "", "", "Platino"],                      // categoría inexistente
  ["", "Solo", "", "", "", "", ""],                                        // sin apellido
];

async function setup() {
  const club = await createClub();
  const { context } = await club.member("secretary");
  await people.createPerson(context, personSchema.parse({ firstName: "Ana", lastName: "Paz", documentNumber: "30111222", phone: "555-111" }));
  await people.createPerson(context, personSchema.parse({ firstName: "Jose", lastName: "Nunez" }));
  return { club, context };
}

describe("T03 · importación del padrón", () => {
  it("la vista previa es exacta, no escribe, y confirmar crea sólo lo nuevo", async () => {
    const { context } = await setup();
    const id = await imports.startImport(context, "padron.csv", csv(rows));
    await imports.previewImport(context, id, (await imports.getBatch(context, id)).mapping);
    expect((await imports.getBatch(context, id)).summary).toEqual({ existing: 1, possible_duplicate: 1, new: 2, repeated: 1, invalid: 5 });
    expect((await people.listPeople(context, {})).total).toBe(2);
    expect((await imports.listRows(context, id, "existing"))[0]!.messages[0]).toContain("teléfono");
    expect((await imports.listRows(context, id, "invalid")).map((r) => r.row_number)).toEqual([7, 8, 9, 10, 11]);

    expect(await imports.commitImport(context, id)).toMatchObject({ created: 2, members: 2 });
    expect((await people.listPeople(context, {})).total).toBe(4);
    const [ana] = (await people.listPeople(context, { q: "paz ana" })).rows;
    expect(ana!.phone).toBe("555-111");
    const numbers = await admin()`select p.last_name, m.member_number from app.memberships m join app.people p on p.id = m.person_id
      where m.tenant_id = ${context.tenantId} order by m.member_number`;
    expect(numbers.map((n) => [n.last_name, n.member_number])).toEqual([["Sosa", 500], ["Luna", 501]]);
    // Al terminar no queda copia de los datos de la planilla.
    expect(await admin()`select 1 from app.import_rows where batch_id = ${id} and (cells is not null or data is not null)`).toHaveLength(0);
  });

  it("reimportar el mismo archivo no crea nada", async () => {
    const { context } = await setup();
    for (const expected of [2, 0]) {
      const id = await imports.startImport(context, "padron.csv", csv(rows, ","));
      await imports.previewImport(context, id, (await imports.getBatch(context, id)).mapping);
      expect((await imports.commitImport(context, id)).created).toBe(expected);
    }
    expect((await people.listPeople(context, {})).total).toBe(4);
  });

  it("confirmar dos veces, o dos lotes iguales a la vez, crea una sola vez", async () => {
    const { context } = await setup();
    const ids = await Promise.all([1, 2].map(() => imports.startImport(context, "padron.csv", csv(rows))));
    for (const id of ids) await imports.previewImport(context, id, guessMapping(headers));
    const results = await Promise.all([ids[0]!, ids[0]!, ids[1]!].map((id) => rejected(imports.commitImport(context, id))));
    expect(results.sort()).toEqual(["import_changed", "ok", "ok"]);
    expect((await people.listPeople(context, {})).total).toBe(4);
  });

  it("lee XLSX con fechas y números, y CSV en Windows-1252", async () => {
    const { context } = await setup();
    const sheet = [
      headers.map((value) => ({ value })),
      [{ value: "Ibáñez" }, { value: "Noé" }, { value: 46777888, type: Number }, { value: new Date("2010-03-09T00:00:00Z"), type: Date, format: "dd/mm/yyyy" }, null, null, null],
    ];
    const buffer = await writeXlsxFile(sheet as Row[]).toBuffer();
    const latin = new Uint8Array(Buffer.from([headers, ["Peña", "Raúl", "47888999", "", "", "", ""]].map((r) => r.join(";")).join("\n"), "latin1"));
    for (const [bytes, q, birth] of [[new Uint8Array(buffer), "ibanez noe", "2010-03-09"], [latin, "peña raul", null]] as const) {
      const id = await imports.startImport(context, "archivo", bytes);
      await imports.previewImport(context, id, (await imports.getBatch(context, id)).mapping);
      await imports.commitImport(context, id);
      expect((await people.listPeople(context, { q })).rows[0]).toMatchObject({ birth_date: birth });
    }
  });

  it("exige permisos y rechaza archivos que no son planillas", async () => {
    const { club, context } = await setup();
    const treasurer = await club.member("treasurer");
    expect(await rejected(imports.startImport(treasurer.context, "x.csv", csv(rows)))).toBe("forbidden");
    expect(await rejected(imports.startImport(context, "x.pdf", new Uint8Array([0x25, 0x50, 0, 1])))).toBe("file_invalid");
    expect(await rejected(imports.startImport(context, "x.xlsx", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])))).toBe("file_invalid");
    const id = await imports.startImport(context, "x.csv", csv(rows));
    expect(await rejected(imports.commitImport(context, id))).toBe("import_changed");
    expect(await rejected(imports.previewImport(context, id, {}))).toBe("invalid_input");
    const foreign = await (await createClub()).member("admin");
    expect(await rejected(imports.getBatch(foreign.context, id))).toBe("not_found");
  });

  it("importa 5.000 filas en un tiempo razonable", async () => {
    const { context } = await setup();
    const many = Array.from({ length: 5000 }, (_, i) => [`Apellido${i}`, "Persona", String(50_000_000 + i), "", "", "", "Activo"]);
    const id = await imports.startImport(context, "grande.csv", csv(many));
    await imports.previewImport(context, id, guessMapping(headers));
    const started = performance.now();
    expect((await imports.commitImport(context, id)).created).toBe(5000);
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 40_000);
});
