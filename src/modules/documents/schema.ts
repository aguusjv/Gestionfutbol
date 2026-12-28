import { z } from "zod";
import { optionalDate, text, uuid } from "@/lib/fields";

export const MAX_FILE = 4 * 1024 * 1024;
const extensions = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" } as const;
export type FileMime = keyof typeof extensions;
export const extensionOf = (mime: FileMime) => extensions[mime];

/** Tipo real según los primeros bytes. No se confía en el nombre ni en lo que declara el navegador. */
export function sniff(bytes: Uint8Array): FileMime | null {
  const starts = (...signature: number[]) => signature.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  return null;
}

export const documentSchema = z.object({ personId: uuid, typeId: uuid, issuedOn: optionalDate, expiresOn: optionalDate })
  .refine((v) => !v.issuedOn || !v.expiresOn || v.expiresOn >= v.issuedOn, { path: ["expiresOn"], message: "Tiene que ser posterior a la emisión." });
export type DocumentInput = z.output<typeof documentSchema>;

export const rejectSchema = z.object({ id: uuid, reason: text(3, 300, "Indicá el motivo.") });
