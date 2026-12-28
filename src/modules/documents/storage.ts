import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Depósito privado de legajos. Usa la clave secreta porque el depósito no tiene
 * políticas: quien llama ya tiene que haber autorizado sobre la fila del documento.
 */
const bucket = () =>
  createClient(env().SUPABASE_URL, env().SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    .storage.from("legajos");

export async function putFile(path: string, body: Uint8Array, contentType: string) {
  const { error } = await bucket().upload(path, body, { contentType, upsert: false });
  if (error) throw error;
}

export async function removeFile(path: string) {
  await bucket().remove([path]);
}

/** Enlace temporal que fuerza la descarga: el navegador nunca ejecuta el archivo. */
export async function signFile(path: string, fileName: string, seconds = 60) {
  const { data, error } = await bucket().createSignedUrl(path, seconds, { download: fileName });
  if (error) throw error;
  return data.signedUrl;
}
