import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { SpaceForm } from "@/components/space-form";
import { Empty, PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { listBranches } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Agregar espacio" };

export default async function NewSpace({ params }: PageProps<"/app/[club]/spaces/new">) {
  const { club, context } = await requireStaff((await params).club, "facilities.manage");
  const branches = (await listBranches(context)).filter((b) => b.is_active);
  return (
    <>
      <PageHeader title="Agregar espacio" back={{ href: `/app/${club.slug}/spaces`, label: "Espacios" }} />
      {branches.length === 0 ? <Empty title="Primero hace falta una sede.">Se carga en <Link href={`/app/${club.slug}/settings/catalog`} className="text-brand-text underline">Sedes y disciplinas</Link>.</Empty>
        : <SpaceForm slug={club.slug} id={randomUUID()} branches={branches} />}
    </>
  );
}
