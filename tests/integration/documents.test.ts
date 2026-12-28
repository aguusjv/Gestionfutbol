import { describe, expect, it } from "vitest";
import { toDomainError } from "@/lib/errors";
import * as documents from "@/modules/documents/service";
import * as people from "@/modules/people/service";
import { admin, createClub } from "./fixtures";

const rejected = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => toDomainError(e)?.code);
const pdf = new TextEncoder().encode("%PDF-1.4\nprueba");

describe("T17 · legajos privados", () => {
  it("familia sube, secretaría abre y aprueba; fuera de alcance no se abre", async () => {
    const [club, other] = await Promise.all([createClub(), createClub()]);
    const f = await club.family();
    const typeId = await club.typeId("document_types", "Documento de identidad");
    const input = { personId: f.dependentId, typeId, issuedOn: null, expiresOn: null };
    const id = await documents.uploadDocument(f.tutor.context, input, pdf);

    const url = await documents.openDocument(f.staff.context, id);
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(await response.text()).toContain("%PDF-1.4");

    const stranger = await club.family();
    const coach = await club.member("coach");
    const foreign = await other.member("admin");
    for (const { context } of [stranger.tutor, coach, foreign, { context: { userId: foreign.id, tenantId: club.id } }]) {
      expect(await rejected(documents.openDocument(context, id))).toBe("not_found");
    }
    // Ni sin firma, ni con la firma adulterada.
    const path = `${process.env.SUPABASE_URL}/storage/v1/object`;
    expect((await fetch(`${path}/public/legajos/${club.id}/${id}`)).ok).toBe(false);
    expect((await fetch(url.replace(/token=[^&]{10}/, "token=xxxxxxxxxx"))).ok).toBe(false);

    await people.revokeGuardianship(f.staff.context, f.guardianshipId, "Prueba");
    expect(await rejected(documents.openDocument(f.tutor.context, id))).toBe("not_found");
    await documents.reviewDocument(f.staff.context, id, "approved", null);
    expect(await rejected(documents.reviewDocument(f.staff.context, id, "rejected", "Tarde"))).toBe("invalid_transition");
  });

  it("el enlace firmado vence", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const typeId = await club.typeId("document_types", "Documento de identidad");
    const id = await documents.uploadDocument(context, { personId: await club.person(), typeId, issuedOn: null, expiresOn: null }, pdf);
    const url = await documents.openDocument(context, id, 1);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect((await fetch(url)).ok).toBe(false);
  });

  it("rechaza archivos por contenido real y exige vencimiento cuando corresponde", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const personId = await club.person();
    const dni = await club.typeId("document_types", "Documento de identidad");
    const medical = await club.typeId("document_types", "Apto médico");
    const upload = (typeId: string, file: Uint8Array | null) => rejected(documents.uploadDocument(context, { personId, typeId, issuedOn: null, expiresOn: null }, file));
    expect(await upload(dni, new TextEncoder().encode("<html><script>alert(1)</script>"))).toBe("invalid_input");
    expect(await upload(dni, new Uint8Array(4 * 1024 * 1024 + 1))).toBe("invalid_input");
    expect(await upload(medical, null)).toBe("invalid_input");
    expect(await admin()`select 1 from app.person_documents where tenant_id = ${club.id}`).toHaveLength(0);
  });

  it("un vencido se informa como vencido aunque esté aprobado", async () => {
    const club = await createClub();
    const { context } = await club.member("secretary");
    const personId = await club.person();
    const typeId = await club.typeId("document_types", "Apto médico");
    const id = await documents.uploadDocument(context, { personId, typeId, issuedOn: "2020-01-01", expiresOn: "2021-01-01" }, null);
    await documents.reviewDocument(context, id, "approved", null);
    expect((await documents.listDocuments(context, personId))[0]).toMatchObject({ status: "approved", expired: true });
  });
});
