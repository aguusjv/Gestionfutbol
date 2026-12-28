import "server-only";
import { notFound } from "next/navigation";
import { z } from "zod";
import { toDomainError } from "./errors";

/** Dato de la URL o 404: un ID ajeno, inexistente o mal escrito se ven igual. */
export async function loadOr404<T>(id: string, load: (id: string) => Promise<T>) {
  if (!z.uuid().safeParse(id).success) notFound();
  try {
    return await load(id);
  } catch (error) {
    if (toDomainError(error)) notFound();
    throw error;
  }
}
