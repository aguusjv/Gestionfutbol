import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Depósitos privados de archivos. Usa la clave secreta porque el depósito no tiene
 * políticas: quien llama ya tiene que haber autorizado sobre la fila del documento.
 */
export type Bucket = "legajos" | "comprobantes";
const open = (bucket: Bucket) =>
  createClient(env().SUPABASE_URL, env().SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    .storage.from(bucket);

export async function putFile(bucket: Bucket, path: string, body: Uint8Array, contentType: string) {
  const { error } = await open(bucket).upload(path, body, { contentType, upsert: false });
  if (error) throw error;
}

export async function removeFile(bucket: Bucket, path: string) {
  await open(bucket).remove([path]);
}

/** Enlace temporal que fuerza la descarga: el navegador nunca ejecuta el archivo. */
export async function signFile(bucket: Bucket, path: string, fileName: string, seconds = 60) {
  const { data, error } = await open(bucket).createSignedUrl(path, seconds, { download: fileName });
  if (error) throw error;
  const { SUPABASE_PUBLIC_URL } = env();
  if (!SUPABASE_PUBLIC_URL) return data.signedUrl;
  const { pathname, search } = new URL(data.signedUrl);
  return new URL(pathname + search, SUPABASE_PUBLIC_URL).toString();
}
