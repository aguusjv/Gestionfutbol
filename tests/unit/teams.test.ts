import { describe, expect, it } from "vitest";
import { seriesDates, trainingSchema } from "@/modules/teams/schema";

const input = { id: "5b598013-3113-4e97-ad1a-29c56d934dd8", date: "2027-02-22", time: "18:00", minutes: "90", days: ["2", "4"] };

describe("series de entrenamientos", () => {
  it("caen en los días elegidos, con los dos extremos y cruzando el mes", () => {
    expect(seriesDates("2027-02-23", "2027-03-04", [2, 4])).toEqual(["2027-02-23", "2027-02-25", "2027-03-02", "2027-03-04"]);
  });
  it("rechaza períodos sin fechas, invertidos o demasiado largos", () => {
    expect(trainingSchema.safeParse({ ...input, until: "2027-03-31" }).success).toBe(true);
    expect(trainingSchema.safeParse({ ...input, until: "2027-02-22" }).success).toBe(false);
    expect(trainingSchema.safeParse({ ...input, until: "2027-01-01" }).success).toBe(false);
    expect(trainingSchema.safeParse({ ...input, until: "2029-12-31" }).success).toBe(false);
    expect(trainingSchema.safeParse({ ...input, days: [], until: "2027-03-31" }).success).toBe(false);
  });
});
