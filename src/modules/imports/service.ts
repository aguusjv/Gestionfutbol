import "server-only";
import { type Context, type Tx, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import { parseSheet } from "./parse";
import { guessMapping, type ImportField, importFields, type Mapping, type Outcome, parseRow, plain, type RowData } from "./rows";

export type Summary = Partial<Record<Outcome | "created" | "members", number>>;
export type Batch = {
  id: string; file_name: string; status: "mapping" | "preview" | "committed" | "discarded";
  headers: string[]; mapping: Mapping; summary: Summary; created_at: Date; created_by: string; rows: number;
};
export type ImportRow = { row_number: number; label: string | null; outcome: Outcome; messages: string[]; person_id: string | null };

export async function startImport(context: Context, fileName: string, bytes: Uint8Array) {
  await withContext(context, (tx) => assertCan(tx, "people.import"));
  const { headers, rows } = await parseSheet(bytes);
  return withContext(context, async (tx) => {
    const [batch] = await tx<{ id: string }[]>`
      insert into app.import_batches (tenant_id, file_name, headers, mapping, created_by)
      values (${context.tenantId}, ${fileName.slice(-200) || "planilla"}, ${headers}, ${tx.json(guessMapping(headers))}, ${context.userId})
      returning id`;
    // +2: numeración de la planilla, contando los títulos.
    await tx`insert into app.import_rows (tenant_id, batch_id, row_number, cells)
      select ${context.tenantId}, ${batch!.id}, (r->>'n')::int, array(select jsonb_array_elements_text(r->'c'))
      from jsonb_array_elements(${tx.json(rows.map((c, i) => ({ n: i + 2, c })))}::jsonb) r`;
    await tx`select app.log_event('import.started', 'import_batch', ${batch!.id}::uuid, null, ${tx.json({ rows: rows.length })})`;
    return batch!.id;
  });
}

export const getBatch = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.import");
    const [row] = await tx<Batch[]>`
      select b.id, b.file_name, b.status, b.headers, b.mapping, b.summary, b.created_at, u.full_name as created_by,
        (select count(*)::int from app.import_rows r where r.batch_id = b.id) as rows
      from app.import_batches b left join app.users u on u.id = b.created_by where b.id = ${id}`;
    if (!row) throw new DomainError("not_found");
    return row;
  });

export const listBatches = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "people.import");
    return tx<Batch[]>`
      select b.id, b.file_name, b.status, b.headers, b.mapping, b.summary, b.created_at, u.full_name as created_by,
        (select count(*)::int from app.import_rows r where r.batch_id = b.id) as rows
      from app.import_batches b left join app.users u on u.id = b.created_by order by b.created_at desc limit 20`;
  });

export const listRows = (context: Context, batchId: string, outcome: Outcome) =>
  withContext(context, (tx) => tx<ImportRow[]>`
    select row_number, outcome, messages, person_id,
      coalesce(data->'person'->>'lastName' || ', ' || (data->'person'->>'firstName'), array_to_string(cells[1:3], ' · ')) as label
    from app.import_rows where batch_id = ${batchId} and outcome = ${outcome} order by row_number limit 200`);

type Evaluated = { row: number; outcome: Outcome; messages: string[]; data: RowData | null; personId: string | null };

const labels: Record<string, string> = { email: "correo", phone: "teléfono", address: "domicilio", birthDate: "nacimiento", lastName: "apellido", firstName: "nombre" };

/** Compara cada fila con el padrón actual y con el resto de la planilla. */
async function evaluate(tx: Tx, batchId: string, mapping: Mapping): Promise<Evaluated[]> {
  const rows = await tx<{ row_number: number; cells: string[] }[]>`
    select row_number, cells from app.import_rows where batch_id = ${batchId} order by row_number`;
  const types = new Map((await tx<{ id: string; name: string }[]>`select id, name from app.membership_types where is_active`)
    .map((t) => [plain(t.name), t.id]));
  const parsed = rows.map((r) => ({ row: r.row_number, ...parseRow(r.cells, mapping, types) }));

  type Existing = { id: string; document_type: string | null; document_number: string | null; first_name: string; last_name: string;
    birth_date: string | null; email: string | null; phone: string | null; address: string | null };
  const people = await tx<Existing[]>`
    select id, document_type, document_number, first_name, last_name, birth_date, email, phone, address from app.people`;
  const nameKey = (first: string, last: string) => `${plain(last)}|${plain(first)}`;
  const byDocument = new Map(people.filter((p) => p.document_number).map((p) => [`${p.document_type}:${p.document_number}`, p]));
  const byName = new Map<string, Existing[]>();
  for (const p of people) {
    const key = nameKey(p.first_name, p.last_name);
    byName.set(key, [...(byName.get(key) ?? []), p]);
  }
  const usedNumbers = new Set((await tx<{ n: number }[]>`select distinct member_number as n from app.memberships`).map((r) => r.n));
  const seen = new Map<string, number>();
  const seenNumbers = new Map<number, number>();

  return parsed.map(({ row, data, errors }): Evaluated => {
    const result = (outcome: Outcome, messages: string[] = [], personId: string | null = null): Evaluated =>
      ({ row, outcome, messages, data, personId });
    if (!data) return result("invalid", errors);
    const p = data.person;
    const documentKey = p.documentNumber ? `${p.documentType}:${p.documentNumber}` : null;
    const name = nameKey(p.firstName, p.lastName);
    // Sin documento, dos filas con el mismo nombre y nacimiento son la misma persona.
    const key = documentKey ?? `${name}|${p.birthDate ?? ""}`;
    const first = seen.get(key);
    if (first !== undefined) return result("repeated", [`Es la misma persona que la fila ${first}.`]);
    seen.set(key, row);

    const existing = documentKey ? byDocument.get(documentKey) : undefined;
    if (existing) {
      const pairs = { lastName: [p.lastName, existing.last_name], firstName: [p.firstName, existing.first_name],
        birthDate: [p.birthDate, existing.birth_date], email: [p.email, existing.email], phone: [p.phone, existing.phone], address: [p.address, existing.address] };
      const different = Object.entries(pairs).filter(([, [now, before]]) => now && now !== before).map(([field]) => labels[field]);
      return result("existing", different.length ? [`La planilla trae distinto: ${different.join(", ")}. La ficha no se modifica.`] : [], existing.id);
    }
    const similar = (byName.get(name) ?? []).find((x) =>
      !(documentKey && x.document_number) && (!x.birth_date || !p.birthDate || x.birth_date === p.birthDate));
    if (similar) return result("possible_duplicate", ["Ya hay una ficha con ese nombre. Revisala y, si es otra persona, cargala a mano."], similar.id);

    const number = data.membership?.number;
    if (number) {
      if (usedNumbers.has(number)) return result("invalid", [`El número de socio ${number} ya es de otra persona.`]);
      const other = seenNumbers.get(number);
      if (other !== undefined) return result("invalid", [`El número de socio ${number} también está en la fila ${other}.`]);
      seenNumbers.set(number, row);
    }
    return result("new");
  });
}

const count = (rows: Evaluated[]) => {
  const summary: Summary = {};
  for (const { outcome } of rows) summary[outcome] = (summary[outcome] ?? 0) + 1;
  return summary;
};

/* Las actualizaciones masivas ordenan las filas antes de unir: sin eso PostgreSQL compara todas contra todas. */
async function lockBatch(tx: Tx, id: string, allowed: string[]) {
  await assertCan(tx, "people.import");
  const [batch] = await tx<{ status: string; mapping: Mapping }[]>`
    select status, mapping from app.import_batches where id = ${id} for update`;
  if (!batch) throw new DomainError("not_found");
  if (!allowed.includes(batch.status)) throw new DomainError("import_changed");
  return batch;
}

export const previewImport = (context: Context, id: string, mapping: Mapping) =>
  withContext(context, async (tx) => {
    await lockBatch(tx, id, ["mapping", "preview"]);
    const missing = (Object.keys(importFields) as ImportField[]).filter((f) => "required" in importFields[f] && mapping[f] === undefined);
    if (missing.length) throw new DomainError("invalid_input", { fields: Object.fromEntries(missing.map((f) => [f, "Elegí la columna."])) });
    const columns = Object.values(mapping);
    if (new Set(columns).size !== columns.length) throw new DomainError("invalid_input", { message: "Hay una misma columna elegida para dos datos." });
    if (mapping.memberNumber !== undefined || mapping.membershipType !== undefined) await assertCan(tx, "members.manage");

    const rows = await evaluate(tx, id, mapping);
    await joinByHash(tx);
    await tx`update app.import_rows r set outcome = v->>'outcome', data = nullif(v->'data', 'null'::jsonb),
        messages = array(select jsonb_array_elements_text(v->'messages')), person_id = (v->>'personId')::uuid
      from (select e as v, (e->>'row')::int as n from jsonb_array_elements(${tx.json(rows)}::jsonb) e order by 2) x
      where r.batch_id = ${id} and r.row_number = x.n`;
    await tx`update app.import_batches set status = 'preview', mapping = ${tx.json(mapping)}, summary = ${tx.json(count(rows))} where id = ${id}`;
  });

/** Crea sólo las filas que la vista previa mostró como nuevas y lo siguen siendo. */
/**
 * Con estadísticas viejas (base nueva, primera planilla) Postgres supone una sola fila y compara todas contra todas:
 * 5.000 filas son 25 millones de comparaciones. Vale hasta el final de la transacción.
 */
const joinByHash = (tx: Tx) => tx`set local enable_nestloop = off`;

export const commitImport = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    // Dos importaciones del mismo club van una después de la otra.
    await tx`select pg_advisory_xact_lock(hashtextextended(${`import:${context.tenantId}`}, 0))`;
    const batch = await lockBatch(tx, id, ["preview"]);
    const shown = new Set((await tx<{ n: number }[]>`
      select row_number as n from app.import_rows where batch_id = ${id} and outcome = 'new'`).map((r) => r.n));
    const rows = await evaluate(tx, id, batch.mapping);
    const create = rows.filter((r) => r.outcome === "new" && shown.has(r.row) && r.data)
      .map((r) => ({ row: r.row, id: crypto.randomUUID(), ...r.data!.person, membership: r.data!.membership }));
    const members = create.filter((r) => r.membership);
    if (members.length) await assertCan(tx, "members.manage");

    await tx`insert into app.people (id, tenant_id, first_name, last_name, document_type, document_number, birth_date, email, phone, address, created_by)
      select (v->>'id')::uuid, ${context.tenantId}, v->>'firstName', v->>'lastName', v->>'documentType', v->>'documentNumber',
        (v->>'birthDate')::date, v->>'email', v->>'phone', v->>'address', ${context.userId}
      from jsonb_array_elements(${tx.json(create)}::jsonb) v`;
    // Primero los que traen número, así los automáticos no los pisan.
    const automatic = new Set(members.filter((r) => r.membership!.number === null).map((r) => r.row));
    for (const numbered of [true, false]) {
      const list = members.filter((r) => automatic.has(r.row) !== numbered);
      if (list.length === 0) continue;
      if (!numbered) {
        const [first] = await tx<{ n: number }[]>`select app.reserve_member_numbers(${list.length}) as n`;
        list.forEach((r, i) => { r.membership!.number = first!.n + i; });
      }
      await tx`insert into app.memberships (tenant_id, person_id, membership_type_id, member_number, status, starts_on, created_by)
        select ${context.tenantId}, (v->>'id')::uuid, (v->'membership'->>'typeId')::uuid,
          (v->'membership'->>'number')::int, 'active',
          coalesce((v->'membership'->>'startsOn')::date, app.today()), ${context.userId}
        from jsonb_array_elements(${tx.json(list)}::jsonb) v`;
    }
    const ids = new Map(create.map((r) => [r.row, r.id]));
    const outcome = rows.map((r) => ({ row: r.row, outcome: r.outcome, personId: ids.get(r.row) ?? r.personId, messages: r.messages }));
    // Se conserva qué pasó con cada fila, no los datos personales de la planilla.
    await joinByHash(tx);
    await tx`update app.import_rows r set outcome = v->>'outcome', person_id = (v->>'personId')::uuid, data = null, cells = null,
        messages = array(select jsonb_array_elements_text(v->'messages'))
      from (select e as v, (e->>'row')::int as n from jsonb_array_elements(${tx.json(outcome)}::jsonb) e order by 2) x where r.batch_id = ${id} and r.row_number = x.n`;
    const summary: Summary = { ...count(rows), created: create.length, members: members.length };
    await tx`update app.import_batches set status = 'committed', summary = ${tx.json(summary)}, finished_at = now() where id = ${id}`;
    await tx`select app.log_event('import.committed', 'import_batch', ${id}::uuid, null, ${tx.json(summary)})`;
    return summary;
  });

export const discardImport = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await lockBatch(tx, id, ["mapping", "preview"]);
    await tx`update app.import_rows set cells = null, data = null where batch_id = ${id}`;
    await tx`update app.import_batches set status = 'discarded', finished_at = now() where id = ${id}`;
    await tx`select app.log_event('import.discarded', 'import_batch', ${id}::uuid)`;
  });
