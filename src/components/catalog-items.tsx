import { setCatalogActive } from "@/modules/tenants/actions";
import type { CatalogKind } from "@/modules/tenants/service";
import { ActionForm, Submit } from "./action-form";
import { Badge, Empty } from "./ui";

export function CatalogItems({ kind, items, slug, empty }: {
  kind: CatalogKind; slug: string; empty: string; items: { id: string; name: string; detail?: string | null; is_active: boolean }[];
}) {
  if (items.length === 0) return <Empty title={empty} />;
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={item.id} className="flex min-h-12 flex-wrap items-center justify-between gap-x-4">
          <span><strong>{item.name}</strong> {item.detail && <span className="text-muted">{item.detail}</span>} {!item.is_active && <Badge>Inactiva</Badge>}</span>
          <ActionForm action={setCatalogActive.bind(null, slug)}>
            <input type="hidden" name="kind" value={kind} />
            <input type="hidden" name="id" value={item.id} />
            <input type="hidden" name="active" value={String(!item.is_active)} />
            <Submit variant="ghost">{item.is_active ? "Desactivar" : "Activar"}<span className="sr-only"> {item.name}</span></Submit>
          </ActionForm>
        </li>
      ))}
    </ul>
  );
}
