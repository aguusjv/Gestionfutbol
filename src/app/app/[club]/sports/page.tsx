import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, buttonClass, Empty, PageHeader, Section } from "@/components/ui";
import { requireStaff } from "@/lib/session";
import { type Category, listCategories } from "@/modules/sports/service";

export const metadata: Metadata = { title: "Categorías" };

export default async function SportsPage({ params }: PageProps<"/app/[club]/sports">) {
  const { club, context, canSomewhere } = await requireStaff((await params).club);
  if (!canSomewhere("enrollments.read")) notFound();
  const categories = await listCategories(context);
  const groups = Map.groupBy(categories, (c) => `${c.sport}, ${c.season}`);
  const base = `/app/${club.slug}/sports`;
  return (
    <>
      <PageHeader title="Categorías">
        {canSomewhere("sports.manage") && <Link href={`${base}/new`} className={buttonClass()}>Nueva categoría</Link>}
      </PageHeader>
      {categories.length === 0 && (
        <Empty title="Todavía no hay categorías.">
          {canSomewhere("sports.manage") ? "Hacen falta una temporada y una disciplina. Después creás la primera categoría." : "Quien administra el club todavía no las creó."}
        </Empty>
      )}
      {[...groups].map(([title, list]) => (
        <Section key={title} title={title}>
          <ul className="divide-y divide-line">
            {list.map((c) => (
              <li key={c.id} className="grid items-center gap-x-6 gap-y-1 py-2 sm:grid-cols-[1fr_14rem]">
                <div>
                  <Link href={`${base}/${c.id}`} className="inline-flex min-h-8 items-center font-semibold text-brand-text underline underline-offset-4">{c.name}</Link>{" "}
                  {!(c.is_active && c.season_open) && <Badge>Cerrada</Badge>} {c.requested > 0 && <Badge tone="warn">{c.requested === 1 ? "1 pedido" : `${c.requested} pedidos`}</Badge>}
                  <p className="text-sm text-muted">{[c.schedule, c.branch, c.responsible].filter(Boolean).join(" · ") || "Sin horario cargado"}</p>
                </div>
                <Capacity category={c} />
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

function Capacity({ category: c }: { category: Category }) {
  return (
    <div className="text-sm">
      <p className="tabular-nums">{c.capacity === null ? `${c.taken} inscriptos, sin límite` : `${c.taken} de ${c.capacity} lugares`}{c.waiting > 0 && `, ${c.waiting} en espera`}</p>
      {c.capacity !== null && (
        <div aria-hidden className="mt-1 h-2 bg-line"><div className="h-full bg-brand" style={{ width: `${Math.min(100, (c.taken / c.capacity) * 100)}%` }} /></div>
      )}
    </div>
  );
}
