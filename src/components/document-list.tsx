import { formatDate, formatDateTime } from "@/lib/format";
import { approveDocument, rejectDocument } from "@/modules/documents/actions";
import type { PersonDocument } from "@/modules/documents/service";
import { ActionForm, ConfirmAction, Submit } from "./action-form";
import { DocumentBadge } from "./status";
import { buttonClass, Empty } from "./ui";

export function DocumentList({ documents, slug, canOpen, canReview, empty }: {
  documents: PersonDocument[]; slug: string; canOpen: boolean; canReview?: boolean; empty: string;
}) {
  if (documents.length === 0) return <Empty title={empty} />;
  return (
    <ul className="divide-y divide-line">
      {documents.map((d) => (
        <li key={d.id} className="py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">{d.type}</span> <DocumentBadge status={d.status} expired={d.expired} />
            <span className="text-sm text-muted">
              Cargada el {formatDateTime(d.created_at)}{d.expires_on && `, vence el ${formatDate(d.expires_on)}`}{!d.has_file && ", sin archivo"}
            </span>
          </div>
          {d.reject_reason && <p>Motivo del rechazo: {d.reject_reason}</p>}
          <div className="flex flex-wrap items-start gap-x-5">
            {canOpen && d.has_file && (
              <a href={`/api/clubs/${slug}/documents/${d.id}`} className={buttonClass("ghost")}>Descargar<span className="sr-only"> {d.type}</span></a>
            )}
            {canReview && d.status === "pending" && (
              <>
                <ActionForm action={approveDocument.bind(null, slug)}>
                  <input type="hidden" name="id" value={d.id} /><Submit variant="ghost">Aprobar<span className="sr-only"> {d.type}</span></Submit>
                </ActionForm>
                <ConfirmAction action={rejectDocument.bind(null, slug)} fields={{ id: d.id }} label="Rechazar"
                  question="La familia ve el motivo en el portal y puede volver a cargarla." reason="Motivo" confirmLabel="Rechazar" />
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
