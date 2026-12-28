import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRecoveryCodes, normalizeCode } from "@/modules/identity/codes";
import { backupDate, backupKey, backupName, decryptFile, encryptFile, expiredBackups } from "../../scripts/lib/archive";
import { totp } from "../../scripts/lib/totp";

describe("copias cifradas", () => {
  let dir = "";
  const at = (name: string) => join(dir, name);
  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "clubes-test-")); });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("ida y vuelta, y rechaza otra clave, un byte cambiado o un archivo cortado", async () => {
    const key = randomBytes(32);
    for (const [name, content] of [["vacio", Buffer.alloc(0)], ["grande", randomBytes(300_000)]] as const) {
      await writeFile(at(name), content);
      await encryptFile(at(name), at(`${name}.enc`), key);
      await decryptFile(at(`${name}.enc`), at(`${name}.out`), key);
      expect((await readFile(at(`${name}.out`))).equals(content), name).toBe(true);
    }
    const sealed = await readFile(at("grande.enc"));
    expect(sealed.includes((await readFile(at("grande"))).subarray(0, 64))).toBe(false);
    await expect(decryptFile(at("grande.enc"), at("x"), randomBytes(32))).rejects.toThrow("dañada");
    const changed = Buffer.from(sealed); changed[1000]! ^= 1;
    for (const [bad, message] of [[changed, "dañada"], [sealed.subarray(0, -500), "dañada"], [sealed.subarray(0, 20), "incompleta"], [randomBytes(500), "no es una copia"]] as const) {
      await writeFile(at("malo"), bad);
      await expect(decryptFile(at("malo"), at("x"), key)).rejects.toThrow(message);
    }
    // Nunca pisa una copia existente.
    await expect(encryptFile(at("vacio"), at("grande.enc"), key)).rejects.toThrow();
    expect(() => backupKey("corta")).toThrow("BACKUP_KEY");
  });

  it("conserva 7 días, 5 semanas y 12 meses, y nunca borra la última ni lo que no conoce", () => {
    const now = new Date("2027-06-30T12:00:00Z");
    const names = Array.from({ length: 500 }, (_, i) => backupName(new Date(now.getTime() - i * 86_400_000)));
    expect(backupDate(names[0]!)).toEqual(now);
    const expired = new Set(expiredBackups([...names, "notas.txt", "clubes-viejo.backup"], now));
    const kept = names.filter((n) => !expired.has(n));
    expect(kept.slice(0, 8)).toEqual(names.slice(0, 8));
    expect(kept.length).toBeGreaterThanOrEqual(8 + 3 + 10);
    expect(kept.length).toBeLessThanOrEqual(8 + 5 + 13);
    expect(new Set(kept.map((n) => n.slice(7, 14))).size).toBe(13);
    expect(expired.has("notas.txt") || expired.has("clubes-viejo.backup")).toBe(false);
    // Aplicarlo todos los días no va perdiendo las mensuales.
    expect(expiredBackups(kept, now)).toEqual([]);
    expect(expiredBackups([names[499]!], now)).toEqual([]);
  });
});

describe("segundo factor", () => {
  it("el generador de códigos locales cumple el ejemplo de RFC 6238", () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect([59, 1111111109, 20000000000].map((s) => totp(secret, s * 1000))).toEqual(["287082", "081804", "353130"]);
  });

  it("los códigos de respaldo son distintos y se aceptan como se copien", () => {
    const codes = createRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes.every((c) => /^[a-z2-9]{10}$/.test(c))).toBe(true);
    expect(normalizeCode(` ${codes[0]!.slice(0, 5).toUpperCase()}-${codes[0]!.slice(5)} `)).toBe(codes[0]);
  });
});
