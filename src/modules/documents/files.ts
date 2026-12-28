import "server-only";
import { DomainError } from "@/lib/errors";
import { MAX_FILE, sniff } from "./schema";

const fail = (message: string) => new DomainError("invalid_input", { fields: { file: message } });

/** Archivo opcional de un formulario. */
export async function readFile(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_FILE) throw fail("El archivo supera los 4 MB.");
  return new Uint8Array(await file.arrayBuffer());
}

export function checkFile(file: Uint8Array) {
  if (file.byteLength > MAX_FILE) throw fail("El archivo supera los 4 MB.");
  const mime = sniff(file);
  if (!mime) throw fail("Subí un PDF, JPG o PNG.");
  return mime;
}
