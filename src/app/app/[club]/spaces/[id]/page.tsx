import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { ActionForm, ConfirmAction, FormField, FormSelect, Submit } from "@/components/action-form";
import { SpaceForm } from "@/components/space-form";
import { Badge, PageHeader, Section } from "@/components/ui";
import { formatDateTime, today } from "@/lib/format";
import { loadOr404 } from "@/lib/load";
import { requireStaff } from "@/lib/session";
import { createBlock, removeBlock, setResourceActive } from "@/modules/facilities/actions";
import { blockKinds } from "@/modules/facilities/schema";
import { getResource } from "@/modules/facilities/service";
import { listBranches } from "@/modules/tenants/service";

export const metadata: Metadata = { title: "Espacio" };

export default async function SpacePage({ params }: PageProps<"/app/[club]/spaces/[id]">) {
  const { club: slug, id } = await params;
  const { context } = await requireStaff(slug, "facilities.manage");
  const [space, branches] = await Promise.all([loadOr404(id, (valid) => getResource(context, valid)), listBranches(context)]);
  return (
    <>
      <PageHeader title={space.name} back={{ href: `/app/${slug}/spaces`, label: "Espacios" }}>
        <ActionForm action={setResourceActive.bind(null, slug)}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="active" value={String(!space.is_active)} />
          <Submit variant="secondary">{space.is_active ? "Dejar de ofrecer" : "Volver a ofrecer"}</Submit>
        </ActionForm>
      </PageHeader>
      {!space.is_active && <p className="mb-4"><Badge>Inactivo</Badge> No se puede elegir para nada nuevo. Lo que ya estaba reservado sigue en pie.</p>}
      <Section title="Bloqueos" description="Mantenimiento, eventos u otros usos del club. Mientras dura, nadie puede reservarlo ni programar ahí.">
        {space.blocks.length > 0 && (
          <ul className="mb-6 divide-y divide-line border-y border-line">
            {space.blocks.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
                <div><p className="font-semibold">{b.title}</p><p className="text-sm text-muted">{blockKinds[b.kind]}. {formatDateTime(b.starts_at)} a {formatDateTime(b.ends_at)}</p></div>
                <ConfirmAction action={removeBlock.bind(null, slug)} fields={{ id: b.id }} label="Quitar" question="El espacio vuelve a estar disponible en ese período." confirmLabel="Quitar bloqueo" />
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={createBlock.bind(null, slug)} className="grid max-w-2xl items-start gap-4 sm:grid-cols-2 [&>div[aria-live]]:sm:col-span-2" resetOnSuccess>
          <input type="hidden" name="id" value={randomUUID()} /><input type="hidden" name="resourceId" value={id} />
          <FormSelect label="Motivo" name="kind" id="block-kind" options={Object.entries(blockKinds).map(([value, label]) => ({ value, label }))} />
          <FormField label="Detalle" name="title" maxLength={120} hint="Por ejemplo: resembrado" />
          <FormField label="Desde el" name="date" type="date" defaultValue={today()} />
          <FormField label="A las" name="time" type="time" />
          <FormField label="Hasta el" name="endDate" type="date" defaultValue={today()} />
          <FormField label="Hasta las" name="endTime" type="time" />
          <div className="sm:col-span-2"><Submit variant="secondary">Bloquear</Submit></div>
        </ActionForm>
      </Section>
      <Section title="Datos, precios y horario"><SpaceForm slug={slug} id={id} space={space} branches={branches.filter((b) => b.is_active || b.id === space.branch_id)} /></Section>
    </>
  );
}
