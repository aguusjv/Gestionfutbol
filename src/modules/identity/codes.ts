import { randomInt } from "node:crypto";

// Sin letras ni números que se confundan al copiarlos a mano.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Diez códigos de respaldo de unos 49 bits cada uno, sin guiones. */
export const createRecoveryCodes = () =>
  Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""));

export const normalizeCode = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
