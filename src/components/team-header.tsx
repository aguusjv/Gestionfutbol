import Link from "next/link";
import { Tabs } from "@/components/tabs";
import { buttonClass, PageHeader } from "@/components/ui";
import type { Category } from "@/modules/sports/service";

/** Sin el módulo de agenda deportiva quedan sólo los inscriptos. */
export function TeamHeader({ category: c, base, teams = true }: { category: Category; base: string; teams?: boolean }) {
  const url = `${base}/sports/${c.id}`;
  return (
    <>
      <PageHeader title={`${c.sport} ${c.name}`} back={{ href: `${base}/sports`, label: "Categorías" }}>
        {c.can_edit && <Link href={`${url}/edit`} className={buttonClass("secondary")}>Editar categoría</Link>}
      </PageHeader>
      {teams && <Tabs label="Categoría" items={[{ href: url, label: "Inscriptos" }, { href: `${url}/squad`, label: "Plantel" }, { href: `${url}/schedule`, label: "Entrenamientos y partidos" }]} />}
    </>
  );
}
