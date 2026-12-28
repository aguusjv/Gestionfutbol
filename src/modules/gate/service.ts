import "server-only";
import { type Context, withContext } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan } from "@/modules/identity/service";
import type { ExceptionInput, GateResult, PolicyInput } from "./schema";

export type GatePerson = { id: string; first_name: string; last_name: string; document_tail: string | null; member_number: number | null };
export type GateCheck = {
  person_id: string; first_name: string; last_name: string; member_number: number | null; birth_year: number | null; result: GateResult; reason: string;
};
export type GateEvent = { id: string; person: string; result: GateResult; reason: string; entered: boolean; created_at: Date };

export const searchGate = (context: Context, q: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "gate.use");
    return tx<GatePerson[]>`select * from app.gate_search(${q.slice(0, 80)})`;
  });

export const checkGate = (context: Context, by: { personId: string } | { token: string }) =>
  withContext(context, async (tx) => {
    const [row] = await tx<GateCheck[]>`
      select * from app.gate_check(${"personId" in by ? by.personId : null}::uuid, ${"token" in by ? by.token : null}::text)`;
    if (!row) throw new DomainError("not_found");
    return row;
  });

export const registerAccess = (context: Context, personId: string, method: "qr" | "search", entered: boolean) =>
  withContext(context, async (tx) => {
    await tx`select app.gate_register(${personId}::uuid, ${method}, ${entered})`;
  });

export const listGateLog = (context: Context) =>
  withContext(context, (tx) => tx<GateEvent[]>`select * from app.gate_log()`);

// ───────── Excepciones y política

export type Exception = { id: string; valid_until: string; reason: string };

export const listExceptions = (context: Context, personId: string) =>
  withContext(context, (tx) => tx<Exception[]>`
    select id, valid_until, reason from app.access_exceptions
    where person_id = ${personId} and revoked_at is null and valid_until >= app.today() order by valid_until`);

export const createException = (context: Context, input: ExceptionInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "gate.override");
    await tx`insert into app.access_exceptions (tenant_id, person_id, valid_until, reason, created_by)
      values (${context.tenantId}, ${input.personId}, ${input.validUntil}, ${input.reason}, ${context.userId})`;
    await tx`select app.log_event('access.exception_created', 'person', ${input.personId}::uuid, ${input.reason}, ${tx.json({ until: input.validUntil })})`;
  });

export const revokeException = (context: Context, id: string) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "gate.override");
    const [row] = await tx<{ person_id: string }[]>`update app.access_exceptions set revoked_at = now()
      where id = ${id} and revoked_at is null returning person_id`;
    if (!row) throw new DomainError("invalid_transition");
    await tx`select app.log_event('access.exception_revoked', 'person', ${row.person_id}::uuid)`;
  });

export type Policy = { require_active: boolean; block_on_debt: boolean; grace_days: number; max_debt_minor: bigint; document_type_id: string | null };

export const getPolicy = (context: Context) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    return (await tx<Policy[]>`select require_active, block_on_debt, grace_days, max_debt_minor, document_type_id from app.access_policies`)[0]!;
  });

export const updatePolicy = (context: Context, input: PolicyInput) =>
  withContext(context, async (tx) => {
    await assertCan(tx, "settings.manage");
    await tx`update app.access_policies set require_active = ${input.requireActive}, block_on_debt = ${input.blockOnDebt},
      grace_days = ${input.graceDays}, max_debt_minor = ${input.maxDebt}, document_type_id = ${input.documentTypeId}`;
    await tx`select app.log_event('access.policy_updated', 'tenant', ${context.tenantId}::uuid, null, ${tx.json({
      require_active: input.requireActive, block_on_debt: input.blockOnDebt, grace_days: input.graceDays, max_debt_minor: String(input.maxDebt),
    })})`;
  });

// ───────── Carnet

/** Código del carnet; null si la persona está dada de baja. */
export const getCredential = (context: Context, personId: string) =>
  withContext(context, async (tx) =>
    (await tx<{ token: string | null }[]>`select app.current_credential(${personId}::uuid) as token`)[0]!.token);

export const renewCredential = (context: Context, personId: string) =>
  withContext(context, async (tx) => {
    await tx`select app.renew_credential(${personId}::uuid)`;
    await tx`select app.log_event('credential.renewed', 'person', ${personId}::uuid)`;
  });
