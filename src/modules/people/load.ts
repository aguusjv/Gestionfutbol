import "server-only";
import { notFound } from "next/navigation";
import type { Context } from "@/lib/db";
import { toDomainError } from "@/lib/errors";
import { getPerson } from "./service";

/** Ficha o 404: un ID ajeno se ve igual que uno inexistente. */
export async function loadPerson(context: Context, id: string) {
  try {
    return await getPerson(context, id);
  } catch (error) {
    if (toDomainError(error)) notFound();
    throw error;
  }
}
