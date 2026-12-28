import Link from "next/link";
import { Tabs } from "@/components/tabs";
import { buttonClass, PageHeader } from "@/components/ui";
import type { Category } from "@/modules/sports/service";

export function TeamHeader({ category: c, base }: { category: Category; base: string }) {
  const url = `${base}/sports/${c.id}`;
  return (
    <>
      <PageHeader title={`${c.sport} ${c.name}`} back={{ href: `${base}/sports`, label: "Categorías" }}>
        {c.can_edit && <Link href={`${url}/edit`} className={buttonClass("secondary")}>Editar categoría</Link>}
      </PageHeader>
      <Tabs label="Categoría" items={[{ href: url, label: "Inscriptos" }, { href: `${url}/squad`, label: "Plantel" }, { href: `${url}/schedule`, label: "Entrenamientos y partidos" }]} />
    </>
  );
}
