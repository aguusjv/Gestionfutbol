import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { open, pkce, seal, signedText, validSignature } from "@/modules/online/crypto";
import { stateOf, toDecimal, toMinor } from "@/modules/online/mercadopago";
import { suggestedSeason } from "@/modules/tenants/setup";

const KEY = "ab".repeat(32), SECRET = "clave-de-prueba-larga";
const sign = (id: string | null, request: string | null, ts = "1742505638683") => `ts=${ts},v1=${createHmac("sha256", SECRET).update(signedText(id, request, ts)).digest("hex")}`;

describe("firma de las notificaciones", () => {
  it("acepta la correcta, también con el identificador en minúsculas o sin x-request-id", () => {
    expect(validSignature(sign("ORD1", "r1"), "ORD1", "r1", SECRET)).toBe(true);
    expect(validSignature(sign("ord1", "r1"), "ORD1", "r1", SECRET)).toBe(true);
    expect(validSignature(sign("ORD1", null), "ORD1", null, SECRET)).toBe(true);
  });
  it("rechaza otra orden, otro pedido, otra clave, otra fecha y formatos raros", () => {
    const good = sign("ORD1", "r1");
    expect(validSignature(good, "ORD2", "r1", SECRET)).toBe(false);
    expect(validSignature(good, "ORD1", "r2", SECRET)).toBe(false);
    expect(validSignature(good, "ORD1", "r1", "otra-clave-de-prueba")).toBe(false);
    expect(validSignature(good.replace("1742505638683", "1742505638684"), "ORD1", "r1", SECRET)).toBe(false);
    for (const bad of [null, "", "ts=1", `v1=${"0".repeat(64)}`, "ts=x,v1=y", "ts=1,v1=00", "=,="]) expect(validSignature(bad, "ORD1", "r1", SECRET)).toBe(false);
  });
});

describe("autorizaciones guardadas", () => {
  it("se cifran distinto cada vez y no se abren alteradas ni con otra clave", () => {
    const a = seal("APP_USR-secreto", KEY);
    expect(a).not.toContain("secreto");
    expect(seal("APP_USR-secreto", KEY)).not.toBe(a);
    expect(open(a, KEY)).toBe("APP_USR-secreto");
    expect(() => open(a, "cd".repeat(32))).toThrow();
    expect(() => open(`${a.slice(0, -2)}AA`, KEY)).toThrow();
    expect(() => open("v0.a.b.c", KEY)).toThrow();
  });
  it("la clave PKCE cumple el largo que pide el proveedor", () => {
    const { verifier, state } = pkce();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    expect(state.length).toBeGreaterThan(40);
  });
});

describe("importes y estados del proveedor", () => {
  it("van y vuelven en centavos exactos", () => {
    for (const [minor, text] of [[1n, "0.01"], [10n, "0.10"], [2880000n, "28800.00"], [100000000005n, "1000000000.05"]] as const) {
      expect(toDecimal(minor)).toBe(text);
      expect(toMinor(text)).toBe(minor);
    }
    expect(toMinor(41.5)).toBe(4150n);
    expect(toMinor(28800)).toBe(2880000n);
    for (const bad of ["", "-1", "1,5", "1.005", "1e5", "abc"]) expect(() => toMinor(bad)).toThrow();
  });
  it("un estado desconocido queda en proceso: ni acredita ni anula", () => {
    expect(stateOf("processed")).toBe("approved");
    expect(stateOf("algo_nuevo")).toBe("pending");
    expect(stateOf("action_required")).toBe("pending");
  });
});

it("la temporada sugerida es la que viene desde noviembre", () => {
  expect(suggestedSeason("2026-10-31").name).toBe("Temporada 2026");
  expect(suggestedSeason("2026-11-01")).toEqual({ name: "Temporada 2027", startsOn: "2027-01-01", endsOn: "2027-12-31" });
});
