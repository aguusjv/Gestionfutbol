import "server-only";
import { cache } from "react";
import type { Context } from "@/lib/db";
import { loadOr404 } from "@/lib/load";
import { getPerson } from "./service";

export const loadPerson = cache((context: Context, id: string) => loadOr404(id, (valid) => getPerson(context, valid)));
