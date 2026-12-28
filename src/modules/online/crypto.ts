import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const VERSION = "v1";

/** AES-256-GCM. La base guarda sólo el resultado: sin la clave del servidor no sirve. */
export function seal(value: string, key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function open(sealed: string, key: string) {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || body === undefined) throw new Error("Autorización guardada con un formato desconocido.");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), Buffer.from(iv, "base64url"), { authTagLength: 16 });
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** PKCE: el código de autorización sólo lo puede canjear quien empezó el pedido. */
export function pkce() {
  const verifier = randomBytes(48).toString("base64url");
  return { state: randomBytes(32).toString("base64url"), verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/** Texto que firma Mercado Pago: lo que falta se omite. Igual que WebhookSignatureValidator de su SDK 3.7. */
export const signedText = (dataId: string | null, requestId: string | null, ts: string) =>
  `${dataId ? `id:${dataId};` : ""}${requestId ? `request-id:${requestId};` : ""}ts:${ts};`;

/** `x-signature` tiene la forma `ts=…,v1=…`. Una firma vieja y válida no se rechaza: repetir un aviso no cambia nada. */
export function validSignature(header: string | null, dataId: string | null, requestId: string | null, secret: string) {
  const parts = new Map((header ?? "").split(",").map((part) => { const [key, ...rest] = part.split("="); return [key!.trim(), rest.join("=").trim()]; }));
  const ts = parts.get("ts"), received = parts.get("v1");
  if (!ts || !/^\d{1,16}$/.test(ts) || !received || !/^[0-9a-f]{64}$/.test(received)) return false;
  // La documentación vieja pide el identificador en minúsculas y el SDK lo usa como llega.
  return [...new Set([dataId, dataId?.toLowerCase() ?? null])].some((id) =>
    timingSafeEqual(createHmac("sha256", secret).update(signedText(id, requestId, ts)).digest(), Buffer.from(received, "hex")));
}
