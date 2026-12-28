import "server-only";
import { createHash, randomBytes } from "node:crypto";

/** 256 bits al azar. En la base sólo se guarda el hash. */
export function createToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
