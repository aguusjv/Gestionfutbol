import "server-only";
import { type Context, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import { type DocumentInput, extensionOf, type FileMime, MAX_FILE, sniff } from "./schema";
import { putFile, removeFile, signFile } from "./storage";

export type PersonDocument = {
  id: string; type: string; status: "pending" | "approved" | "rejected"; expired: boolean;
  issued_on: string | null; expires_on: string | null; has_file: boolean; reject_reason: string | null; created_at: Date;
};

export const listDocuments = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<PersonDocument[]>`
    select d.id, t.name as type, d.status, coalesce(d.expires_on < app.today(), false) as expired, d.issued_on, d.expires_on,
      d.file_path is not null as has_file, d.reject_reason, d.created_at
    from app.person_documents d join app.document_types t on t.id = d.document_type_id
    where d.person_id = ${personId} order by d.created_at desc limit 100`);

export type PendingDocument = { id: string; person_id: string; person: string; type: string; created_at: Date };

export const listPendingDocuments = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "documents.manage");
    return tx<PendingDocument[]>`
      select d.id, d.person_id, p.last_name || ', ' || p.first_name as person, t.name as type, d.created_at
      from app.person_documents d join app.document_types t on t.id = d.document_type_id
      join app.people p on p.id = d.person_id
      where d.status = 'pending' order by d.created_at limit 200`;
  });

/** Personal con permiso, o una familia para alguien a su alcance (lo decide RLS). */
export async function uploadDocument(context: Context, input: DocumentInput, file: Uint8Array | null) {
  let mime: FileMime | null = null;
  if (file) {
    const fail = (message: string) => new DomainError("invalid_input", { fields: { file: message } });
    if (file.byteLength > MAX_FILE) throw fail("El archivo supera los 4 MB.");
    mime = sniff(file);
    if (!mime) throw fail("Subí un PDF, JPG o PNG.");
  }
  const id = crypto.randomUUID();
  const path = file ? `${context.tenantId}/${id}` : null;
  let stored = false;
  try {
    await withContext(context, async (tx) => {
      const [type] = await tx<{ requires_expiry: boolean }[]>`
        select requires_expiry from app.document_types where id = ${input.typeId} and is_active`;
      if (!type) throw new DomainError("not_found");
      if (type.requires_expiry && !input.expiresOn) {
        throw new DomainError("invalid_input", { fields: { expiresOn: "Indicá hasta cuándo vale." } });
      }
      await tx`insert into app.person_documents (id, tenant_id, person_id, document_type_id, issued_on, expires_on,
          file_path, file_mime, file_size, uploaded_by)
        values (${id}, ${context.tenantId}, ${input.personId}, ${input.typeId}, ${input.issuedOn}, ${input.expiresOn},
          ${path}, ${mime}, ${file?.byteLength ?? null}, ${context.userId})`;
      await tx`select app.log_event('document.uploaded', 'person_document', ${id}::uuid)`;
      // Último paso: si el depósito falla, la fila no queda.
      if (file && path && mime) {
        await putFile(path, file, mime);
        stored = true;
      }
    });
  } catch (error) {
    if (stored && path) await removeFile(path);
    throw error;
  }
  return id;
}

export const reviewDocument = (context: Context, id: string, verdict: "approved" | "rejected", reason: string | null) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "documents.manage");
    const result = await tx`update app.person_documents set status = ${verdict}, reject_reason = ${reason},
      reviewed_by = ${context.userId}, reviewed_at = now() where id = ${id} and status = 'pending'`;
    if (result.count === 0) throw new DomainError("invalid_transition");
    await tx`select app.log_event(${`document.${verdict}`}, 'person_document', ${id}::uuid, ${reason})`;
  });

/** Enlace de 60 segundos. Hace falta permiso de archivos, o ser la persona o su tutor vigente. */
export async function openDocument(context: Context, id: string, seconds = 60) {
  const doc = await withContext(context, async (tx) => {
    const [row] = await tx<{ file_path: string; file_mime: FileMime }[]>`
      select file_path, file_mime from app.person_documents
      where id = ${id} and file_path is not null
        and (app.can('documents.files') or person_id in (select app.accessible_person_ids()))`;
    if (!row) throw new DomainError("not_found");
    await tx`select app.log_event('document.opened', 'person_document', ${id}::uuid)`;
    return row;
  });
  return signFile(doc.file_path, `documento-${id.slice(0, 8)}.${extensionOf(doc.file_mime)}`, seconds);
}
